import type express from 'express';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import type { PlayerProfileData } from '../game/types.ts';
import { adminDb, verifyBearerToken } from './firebaseAdmin.ts';
import { ApiHttpError, createRateLimiter, type ServerRoomDoc } from './gameApi.ts';
import {
  assertAllowedKeys,
  assertFriendActionAuthorized,
  assertInviteActionAuthorized,
  buildFreshProfile,
  buildFreshRoomDoc,
  buildPairId,
  computeRoomCloseUpdate,
  computeRoomJoinUpdate,
  computeVerifiedAcademyUpdate,
  generateRoomCode,
  INVITE_TTL_MS,
  VALID_ID_REGEX,
  validateFriendRespondAction,
  validateRoomCodeInput,
  validateRoomCreateBody,
  validateSoloStartBody,
  validateTournamentCreateBody,
  validateUidInput,
  validateUsernameInput,
  validateReportBody,
} from './platformApi.ts';

function readProfileDoc(data: Record<string, unknown>): PlayerProfileData {
  return {
    ownerId: String(data.ownerId),
    username: String(data.username),
    usernameKey: String(data.usernameKey),
    rankTitle: data.rankTitle as PlayerProfileData['rankTitle'],
    xp: Number(data.xp ?? 0),
    rating: Number(data.rating ?? 1000),
    matchesPlayed: Number(data.matchesPlayed ?? 0),
    matchesWon: Number(data.matchesWon ?? 0),
    bestScore: Number(data.bestScore ?? 0),
    bestCombo: Number(data.bestCombo ?? 0),
    totalTriads: Number(data.totalTriads ?? 0),
    bestMoveCount: Number(data.bestMoveCount ?? 0),
    mistakeCount: Number(data.mistakeCount ?? 0),
    blunderCount: Number(data.blunderCount ?? 0),
    starsTotal: Number(data.starsTotal ?? 0),
    lessonsCompleted: Array.isArray(data.lessonsCompleted)
      ? (data.lessonsCompleted as string[])
      : [],
    lessonStars:
      data.lessonStars && typeof data.lessonStars === 'object'
        ? (data.lessonStars as Record<string, number>)
        : {},
    achievements: Array.isArray(data.achievements) ? (data.achievements as string[]) : [],
    isLocalGuest: false,
  };
}

export function registerPlatformRoutes(
  app: express.Express,
  sendApiError: (res: express.Response, err: unknown, routeName: string) => void
): void {
  const writeLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });
  const socialLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });

  async function requireAuth(req: express.Request): Promise<{ uid: string }> {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      throw new ApiHttpError(401, 'UNAUTHENTICATED', 'Valid Google Sign-In token required.');
    }
    return { uid: decoded.uid };
  }

  function checkLimit(limiter: (k: string) => boolean, key: string): void {
    if (!limiter(key)) {
      throw new ApiHttpError(429, 'RATE_LIMITED', 'Too many requests. Please slow down.');
    }
  }

  // ---- A. Authoritative Room Lifecycle ----
  app.post('/api/rooms', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `room_create:${uid}:${req.ip}`);
      const { isPublic } = validateRoomCreateBody(req.body);

      const created = await adminDb.runTransaction(async (tx) => {
        const playerSnap = await tx.get(adminDb.collection('players').doc(uid));
        if (!playerSnap.exists) {
          throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
        }
        const username = String(playerSnap.data()?.username ?? '');

        let roomCode = '';
        for (let attempt = 0; attempt < 8; attempt++) {
          const candidate = generateRoomCode();
          const snap = await tx.get(adminDb.collection('rooms').doc(candidate));
          if (!snap.exists) {
            roomCode = candidate;
            break;
          }
        }
        if (!roomCode) {
          throw new ApiHttpError(503, 'ROOM_CODE_EXHAUSTED', 'Could not allocate a unique room code.');
        }

        const roomDoc = buildFreshRoomDoc(roomCode, uid, username, isPublic);
        tx.set(adminDb.collection('rooms').doc(roomCode), {
          ...roomDoc,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return roomDoc;
      });

      res.status(201).json({ room: created });
    } catch (err) {
      sendApiError(res, err, 'POST /api/rooms');
    }
  });

  app.post('/api/rooms/:roomCode/join', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `room_join:${uid}:${req.ip}`);
      const roomCode = validateRoomCodeInput(req.params.roomCode);

      const joined = await adminDb.runTransaction(async (tx) => {
        const roomRef = adminDb.collection('rooms').doc(roomCode);
        const [roomSnap, playerSnap] = await Promise.all([
          tx.get(roomRef),
          tx.get(adminDb.collection('players').doc(uid)),
        ]);
        if (!playerSnap.exists) {
          throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
        }
        if (!roomSnap.exists) {
          throw new ApiHttpError(404, 'ROOM_NOT_FOUND', 'Game room not found.');
        }
        const room = roomSnap.data() as ServerRoomDoc;
        if (room.hostId === uid || room.guestId === uid) {
          return room;
        }
        const guestUsername = String(playerSnap.data()?.username ?? '');
        const update = computeRoomJoinUpdate(room, uid, guestUsername);
        tx.update(roomRef, { ...update, updatedAt: FieldValue.serverTimestamp() });
        return { ...room, ...update };
      });

      res.json({ room: joined });
    } catch (err) {
      sendApiError(res, err, 'POST /api/rooms/:roomCode/join');
    }
  });

  app.post('/api/rooms/:roomCode/close', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `room_close:${uid}:${req.ip}`);
      const roomCode = validateRoomCodeInput(req.params.roomCode);

      const result = await adminDb.runTransaction(async (tx) => {
        const roomRef = adminDb.collection('rooms').doc(roomCode);
        const snap = await tx.get(roomRef);
        if (!snap.exists) {
          throw new ApiHttpError(404, 'ROOM_NOT_FOUND', 'Game room not found.');
        }
        const room = snap.data() as ServerRoomDoc;
        const update = computeRoomCloseUpdate(room, uid);
        tx.update(roomRef, { ...update, updatedAt: FieldValue.serverTimestamp() });
        return update;
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      sendApiError(res, err, 'POST /api/rooms/:roomCode/close');
    }
  });

  // ---- B. Atomic Unique Username & Profile Creation ----
  app.post('/api/profile/username', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `username:${uid}:${req.ip}`);
      const obj = assertAllowedKeys(req.body, new Set(['username']), 'Username claim payload');
      const { clean, key } = validateUsernameInput(obj.username);

      const profile = await adminDb.runTransaction(async (tx) => {
        const usernameRef = adminDb.collection('usernames').doc(key);
        const playerRef = adminDb.collection('players').doc(uid);
        const leaderboardRef = adminDb.collection('leaderboard').doc(uid);

        const [usernameSnap, playerSnap] = await Promise.all([
          tx.get(usernameRef),
          tx.get(playerRef),
        ]);
        if (playerSnap.exists) {
          throw new ApiHttpError(409, 'PROFILE_EXISTS', 'You already claimed a permanent username.');
        }
        if (usernameSnap.exists) {
          throw new ApiHttpError(409, 'USERNAME_TAKEN', `"${clean}" is already taken.`);
        }

        const fresh = buildFreshProfile(uid, clean);
        tx.set(usernameRef, {
          ownerId: uid,
          displayUsername: clean,
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(playerRef, {
          ownerId: uid,
          username: clean,
          usernameKey: key,
          rankTitle: fresh.rankTitle,
          xp: 0,
          rating: 1000,
          matchesPlayed: 0,
          matchesWon: 0,
          bestScore: 0,
          bestCombo: 0,
          totalTriads: 0,
          bestMoveCount: 0,
          mistakeCount: 0,
          blunderCount: 0,
          starsTotal: 0,
          lessonsCompleted: [],
          lessonStars: {},
          achievements: [],
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(leaderboardRef, {
          ownerId: uid,
          username: clean,
          rating: 1000,
          wins: 0,
          matchesPlayed: 0,
          lessonsCount: 0,
          starsTotal: 0,
          bestScore: 0,
          isPublic: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return fresh;
      });

      res.status(201).json({ profile });
    } catch (err) {
      sendApiError(res, err, 'POST /api/profile/username');
    }
  });

  // ---- C. Server-Verified Academy Lesson Progress ----
  app.post('/api/academy/progress', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `academy:${uid}:${req.ip}`);

      const result = await adminDb.runTransaction(async (tx) => {
        const playerRef = adminDb.collection('players').doc(uid);
        const leaderboardRef = adminDb.collection('leaderboard').doc(uid);
        const snap = await tx.get(playerRef);
        if (!snap.exists) {
          throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
        }
        const current = readProfileDoc(snap.data() as Record<string, unknown>);
        const updated = computeVerifiedAcademyUpdate(current, req.body);

        tx.update(playerRef, {
          rankTitle: updated.profile.rankTitle,
          xp: updated.profile.xp,
          starsTotal: updated.profile.starsTotal,
          lessonsCompleted: updated.profile.lessonsCompleted,
          lessonStars: updated.profile.lessonStars,
          achievements: updated.profile.achievements,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.update(leaderboardRef, {
          lessonsCount: updated.profile.lessonsCompleted.length,
          starsTotal: updated.profile.starsTotal,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return updated;
      });

      res.json(result);
    } catch (err) {
      sendApiError(res, err, 'POST /api/academy/progress');
    }
  });

  // ---- D. Active Solo Match Creation ----
  app.post('/api/matches/solo/start', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `solo_start:${uid}:${req.ip}`);
      const { difficulty } = validateSoloStartBody(req.body);
      const matchId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      const playerRef = adminDb.collection('players').doc(uid);
      const playerSnap = await playerRef.get();
      if (!playerSnap.exists) {
        throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
      }
      await playerRef.collection('matches').doc(matchId).set({
        ownerId: uid,
        status: 'active',
        difficulty,
        ruleMode: 'alternating',
        playerScore: 0,
        rivalScore: 0,
        outcome: 'in_progress',
        bestCombo: 0,
        bestMoves: 0,
        inaccuracies: 0,
        mistakes: 0,
        blunders: 0,
        totalMoves: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      res.status(201).json({ matchId, difficulty });
    } catch (err) {
      sendApiError(res, err, 'POST /api/matches/solo/start');
    }
  });

  // ---- E. Social, Friends, Invites, Notifications, Presence, Tournaments & Matchmaking ----
  app.post('/api/social/friends/request', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `fr:${uid}:${req.ip}`);
      const obj = assertAllowedKeys(req.body, new Set(['targetUid']), 'Friend request payload');
      const targetUid = validateUidInput(obj.targetUid);
      if (targetUid === uid) {
        throw new ApiHttpError(400, 'SELF_REQUEST', 'You cannot add yourself as a friend.');
      }

      const pairId = buildPairId(uid, targetUid);
      await adminDb.runTransaction(async (tx) => {
        const friendRef = adminDb.collection('friends').doc(pairId);
        const [meSnap, themSnap, blockAB, blockBA, existing] = await Promise.all([
          tx.get(adminDb.collection('players').doc(uid)),
          tx.get(adminDb.collection('players').doc(targetUid)),
          tx.get(adminDb.collection('blocks').doc(`${uid}_${targetUid}`)),
          tx.get(adminDb.collection('blocks').doc(`${targetUid}_${uid}`)),
          tx.get(friendRef),
        ]);
        if (!meSnap.exists) {
          throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
        }
        if (!themSnap.exists) {
          throw new ApiHttpError(404, 'TARGET_NOT_FOUND', 'Player not found.');
        }
        if (blockAB.exists || blockBA.exists) {
          throw new ApiHttpError(403, 'BLOCKED', 'Friend requests are blocked between these players.');
        }
        if (existing.exists) {
          throw new ApiHttpError(409, 'DUPLICATE_REQUEST', 'A request or friendship already exists.');
        }
        const myName = String(meSnap.data()?.username);
        const theirName = String(themSnap.data()?.username);
        const userA = uid < targetUid ? uid : targetUid;
        const userB = uid < targetUid ? targetUid : uid;

        tx.set(friendRef, {
          pairId,
          userA,
          userB,
          usernameA: uid < targetUid ? myName : theirName,
          usernameB: uid < targetUid ? theirName : myName,
          requesterId: uid,
          status: 'pending',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        const notifId = `n_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        tx.set(adminDb.collection('notifications').doc(targetUid).collection('items').doc(notifId), {
          recipientId: targetUid,
          senderId: uid,
          senderUsername: myName,
          category: 'friend_request',
          title: 'New Friend Request',
          body: `${myName} wants to connect with you.`,
          actionCode: pairId,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      res.status(201).json({ ok: true, pairId });
    } catch (err) {
      sendApiError(res, err, 'POST /api/social/friends/request');
    }
  });

  app.post('/api/social/friends/respond', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `fr_resp:${uid}:${req.ip}`);
      const obj = assertAllowedKeys(
        req.body,
        new Set(['pairId', 'action']),
        'Friend response payload'
      );
      const pairId = validateUidInput(obj.pairId, 'Friendship ID');
      const action = validateFriendRespondAction(obj.action);

      await adminDb.runTransaction(async (tx) => {
        const ref = adminDb.collection('friends').doc(pairId);
        const snap = await tx.get(ref);
        if (!snap.exists) {
          throw new ApiHttpError(404, 'NOT_FOUND', 'Friendship record not found.');
        }
        const docData = snap.data() as {
          userA: string;
          userB: string;
          usernameA: string;
          usernameB: string;
          requesterId: string;
          status: string;
        };
        assertFriendActionAuthorized(docData, uid, action);

        if (action === 'accept') {
          tx.update(ref, { status: 'accepted', updatedAt: FieldValue.serverTimestamp() });
          const myName = docData.userA === uid ? docData.usernameA : docData.usernameB;
          const notifId = `n_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          tx.set(
            adminDb.collection('notifications').doc(docData.requesterId).collection('items').doc(notifId),
            {
              recipientId: docData.requesterId,
              senderId: uid,
              senderUsername: myName,
              category: 'friend_accepted',
              title: 'Friend Request Accepted',
              body: `${myName} accepted your friend request.`,
              actionCode: pairId,
              read: false,
              createdAt: FieldValue.serverTimestamp(),
            }
          );
        } else {
          tx.delete(ref);
        }
      });

      res.json({ ok: true, action });
    } catch (err) {
      sendApiError(res, err, 'POST /api/social/friends/respond');
    }
  });

  app.post('/api/social/blocks', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `block:${uid}:${req.ip}`);
      const obj = assertAllowedKeys(req.body, new Set(['targetUid']), 'Block payload');
      const targetUid = validateUidInput(obj.targetUid);
      if (targetUid === uid) {
        throw new ApiHttpError(400, 'SELF_BLOCK', 'You cannot block yourself.');
      }

      const blockId = `${uid}_${targetUid}`;
      await adminDb.runTransaction(async (tx) => {
        const targetSnap = await tx.get(adminDb.collection('players').doc(targetUid));
        if (!targetSnap.exists) {
          throw new ApiHttpError(404, 'TARGET_NOT_FOUND', 'Player not found.');
        }
        tx.set(adminDb.collection('blocks').doc(blockId), {
          blockId,
          blockerId: uid,
          blockedId: targetUid,
          blockedUsername: String(targetSnap.data()?.username ?? ''),
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.delete(adminDb.collection('friends').doc(buildPairId(uid, targetUid)));
      });

      res.status(201).json({ ok: true, blockId });
    } catch (err) {
      sendApiError(res, err, 'POST /api/social/blocks');
    }
  });

  app.delete('/api/social/blocks/:blockedUid', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `unblock:${uid}:${req.ip}`);
      const targetUid = validateUidInput(req.params.blockedUid);
      await adminDb.collection('blocks').doc(`${uid}_${targetUid}`).delete();
      res.json({ ok: true });
    } catch (err) {
      sendApiError(res, err, 'DELETE /api/social/blocks/:blockedUid');
    }
  });

  app.post('/api/social/reports', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `report:${uid}:${req.ip}`);
      const { targetUid, reason } = validateReportBody(req.body);
      if (targetUid === uid) {
        throw new ApiHttpError(400, 'SELF_REPORT', 'You cannot report yourself.');
      }
      const targetSnap = await adminDb.collection('players').doc(targetUid).get();
      if (!targetSnap.exists) {
        throw new ApiHttpError(404, 'TARGET_NOT_FOUND', 'Player not found.');
      }
      const reportId = `r_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await adminDb.collection('reports').doc(reportId).set({
        reporterId: uid,
        reportedId: targetUid,
        reportedUsername: String(targetSnap.data()?.username ?? ''),
        reason,
        createdAt: FieldValue.serverTimestamp(),
      });
      res.status(201).json({ ok: true, reportId });
    } catch (err) {
      sendApiError(res, err, 'POST /api/social/reports');
    }
  });

  app.post('/api/social/invites', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `invite:${uid}:${req.ip}`);
      const obj = assertAllowedKeys(
        req.body,
        new Set(['inviteeId', 'roomCode']),
        'Game invite payload'
      );
      const inviteeId = validateUidInput(obj.inviteeId, 'Invitee UID');
      const roomCode = validateRoomCodeInput(obj.roomCode);
      if (inviteeId === uid) {
        throw new ApiHttpError(400, 'SELF_INVITE', 'You cannot invite yourself.');
      }

      const inviteId = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const expiresAtMs = Date.now() + INVITE_TTL_MS;
      await adminDb.runTransaction(async (tx) => {
        const [roomSnap, meSnap, themSnap, blockAB, blockBA] = await Promise.all([
          tx.get(adminDb.collection('rooms').doc(roomCode)),
          tx.get(adminDb.collection('players').doc(uid)),
          tx.get(adminDb.collection('players').doc(inviteeId)),
          tx.get(adminDb.collection('blocks').doc(`${uid}_${inviteeId}`)),
          tx.get(adminDb.collection('blocks').doc(`${inviteeId}_${uid}`)),
        ]);
        if (!meSnap.exists || !themSnap.exists) {
          throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Player profile not found.');
        }
        if (blockAB.exists || blockBA.exists) {
          throw new ApiHttpError(403, 'BLOCKED', 'Invitations are blocked between these players.');
        }
        if (!roomSnap.exists) {
          throw new ApiHttpError(404, 'ROOM_NOT_FOUND', 'Game room not found.');
        }
        const room = roomSnap.data() as ServerRoomDoc;
        if (room.hostId !== uid || room.status !== 'waiting') {
          throw new ApiHttpError(409, 'INVALID_ROOM', 'Only the host of a waiting room can invite players.');
        }
        const inviterUsername = String(meSnap.data()?.username);
        const inviteeUsername = String(themSnap.data()?.username);

        tx.set(adminDb.collection('invites').doc(inviteId), {
          inviterId: uid,
          inviterUsername,
          inviteeId,
          inviteeUsername,
          roomCode,
          status: 'pending',
          expiresAt: Timestamp.fromMillis(expiresAtMs),
          createdAt: FieldValue.serverTimestamp(),
        });
        const notifId = `n_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        tx.set(adminDb.collection('notifications').doc(inviteeId).collection('items').doc(notifId), {
          recipientId: inviteeId,
          senderId: uid,
          senderUsername: inviterUsername,
          category: 'game_invite',
          title: 'Game Invitation',
          body: `${inviterUsername} invited you to private room ${roomCode}.`,
          actionCode: roomCode,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      res.status(201).json({ ok: true, inviteId, expiresAtMs });
    } catch (err) {
      sendApiError(res, err, 'POST /api/social/invites');
    }
  });

  app.post('/api/social/invites/:inviteId/respond', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `invite_resp:${uid}:${req.ip}`);
      const inviteId = validateUidInput(req.params.inviteId, 'Invite ID');
      const obj = assertAllowedKeys(req.body, new Set(['action']), 'Invite response payload');
      const action = obj.action;
      if (action !== 'accepted' && action !== 'rejected' && action !== 'cancelled' && action !== 'expired') {
        throw new ApiHttpError(400, 'INVALID_ACTION', 'Invalid invite action.');
      }

      await adminDb.runTransaction(async (tx) => {
        const ref = adminDb.collection('invites').doc(inviteId);
        const snap = await tx.get(ref);
        if (!snap.exists) {
          throw new ApiHttpError(404, 'INVITE_NOT_FOUND', 'Invitation not found.');
        }
        const d = snap.data() as {
          inviterId: string;
          inviteeId: string;
          inviteeUsername: string;
          roomCode: string;
          status: string;
          expiresAt?: { toMillis?: () => number };
        };
        assertInviteActionAuthorized(
          {
            inviterId: d.inviterId,
            inviteeId: d.inviteeId,
            status: d.status,
            expiresAtMs: d.expiresAt?.toMillis ? d.expiresAt.toMillis() : 0,
          },
          uid,
          action
        );
        tx.update(ref, { status: action });
        if (action === 'accepted') {
          const notifId = `n_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          tx.set(
            adminDb.collection('notifications').doc(d.inviterId).collection('items').doc(notifId),
            {
              recipientId: d.inviterId,
              senderId: uid,
              senderUsername: d.inviteeUsername,
              category: 'invite_accepted',
              title: 'Invitation Accepted',
              body: `${d.inviteeUsername} accepted your invite to room ${d.roomCode}.`,
              actionCode: d.roomCode,
              read: false,
              createdAt: FieldValue.serverTimestamp(),
            }
          );
        }
      });

      res.json({ ok: true, action });
    } catch (err) {
      sendApiError(res, err, 'POST /api/social/invites/:inviteId/respond');
    }
  });

  app.post('/api/social/notifications/read', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `notif_read:${uid}:${req.ip}`);
      const obj = assertAllowedKeys(req.body, new Set(['notifId']), 'Notification read payload');
      const notifId = validateUidInput(obj.notifId, 'Notification ID');
      const ref = adminDb.collection('notifications').doc(uid).collection('items').doc(notifId);
      await ref.update({ read: true });
      res.json({ ok: true });
    } catch (err) {
      sendApiError(res, err, 'POST /api/social/notifications/read');
    }
  });

  app.delete('/api/social/notifications/:notifId', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `notif_del:${uid}:${req.ip}`);
      const notifId = validateUidInput(req.params.notifId, 'Notification ID');
      await adminDb.collection('notifications').doc(uid).collection('items').doc(notifId).delete();
      res.json({ ok: true });
    } catch (err) {
      sendApiError(res, err, 'DELETE /api/social/notifications/:notifId');
    }
  });

  app.post('/api/social/presence', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(socialLimiter, `presence:${uid}:${req.ip}`);
      const obj = assertAllowedKeys(req.body, new Set(['online']), 'Presence payload');
      if (typeof obj.online !== 'boolean') {
        throw new ApiHttpError(400, 'INVALID_PRESENCE', 'online must be a boolean.');
      }
      const playerSnap = await adminDb.collection('players').doc(uid).get();
      if (!playerSnap.exists) {
        throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
      }
      await adminDb.collection('presence').doc(uid).set({
        userId: uid,
        username: String(playerSnap.data()?.username ?? ''),
        online: obj.online,
        lastSeen: FieldValue.serverTimestamp(),
      });
      res.json({ ok: true });
    } catch (err) {
      sendApiError(res, err, 'POST /api/social/presence');
    }
  });

  app.post('/api/tournaments', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `t_create:${uid}:${req.ip}`);
      const data = validateTournamentCreateBody(req.body);
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      const playerSnap = await adminDb.collection('players').doc(uid).get();
      if (!playerSnap.exists) {
        throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
      }
      const hostUsername = String(playerSnap.data()?.username ?? '');

      await adminDb.collection('tournaments').doc(id).set({
        title: data.title,
        tier: data.tier,
        status: 'open',
        hostId: uid,
        hostUsername,
        isPrivate: data.isPrivate,
        maxPlayers: data.maxPlayers,
        participantIds: [uid],
        participantUsernames: { [uid]: hostUsername },
        championId: '',
        rewardLabel: 'Champion Badge & Title',
        startsAtMs: Date.now() + 60 * 60 * 1000,
        createdAt: FieldValue.serverTimestamp(),
      });
      res.status(201).json({ ok: true, id });
    } catch (err) {
      sendApiError(res, err, 'POST /api/tournaments');
    }
  });

  app.post('/api/tournaments/:id/join', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `t_join:${uid}:${req.ip}`);
      const id = req.params.id;
      if (!VALID_ID_REGEX.test(id)) {
        throw new ApiHttpError(400, 'INVALID_TOURNAMENT_ID', 'Invalid tournament ID.');
      }

      await adminDb.runTransaction(async (tx) => {
        const ref = adminDb.collection('tournaments').doc(id);
        const [tSnap, pSnap] = await Promise.all([
          tx.get(ref),
          tx.get(adminDb.collection('players').doc(uid)),
        ]);
        if (!pSnap.exists) {
          throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
        }
        if (!tSnap.exists) {
          throw new ApiHttpError(404, 'TOURNAMENT_NOT_FOUND', 'Tournament not found.');
        }
        const t = tSnap.data() as {
          status: string;
          isPrivate?: boolean;
          maxPlayers: number;
          participantIds: string[];
          participantUsernames: Record<string, string>;
        };
        if (t.status !== 'open') {
          throw new ApiHttpError(409, 'TOURNAMENT_CLOSED', 'Registration is closed.');
        }
        if (t.participantIds.includes(uid)) return;
        if (t.isPrivate) {
          throw new ApiHttpError(403, 'PRIVATE_TOURNAMENT', 'This tournament is invite-only.');
        }
        if (t.participantIds.length >= t.maxPlayers) {
          throw new ApiHttpError(409, 'TOURNAMENT_FULL', 'This tournament is full.');
        }
        tx.update(ref, {
          participantIds: [...t.participantIds, uid],
          participantUsernames: {
            ...t.participantUsernames,
            [uid]: String(pSnap.data()?.username ?? ''),
          },
        });
      });

      res.json({ ok: true });
    } catch (err) {
      sendApiError(res, err, 'POST /api/tournaments/:id/join');
    }
  });

  app.post('/api/tournaments/:id/leave', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `t_leave:${uid}:${req.ip}`);
      const id = req.params.id;
      if (!VALID_ID_REGEX.test(id)) {
        throw new ApiHttpError(400, 'INVALID_TOURNAMENT_ID', 'Invalid tournament ID.');
      }

      await adminDb.runTransaction(async (tx) => {
        const ref = adminDb.collection('tournaments').doc(id);
        const snap = await tx.get(ref);
        if (!snap.exists) {
          throw new ApiHttpError(404, 'TOURNAMENT_NOT_FOUND', 'Tournament not found.');
        }
        const t = snap.data() as {
          status: string;
          hostId: string;
          participantIds: string[];
          participantUsernames: Record<string, string>;
        };
        if (t.status !== 'open') {
          throw new ApiHttpError(409, 'TOURNAMENT_LOCKED', 'Cannot withdraw after bracket starts.');
        }
        if (t.hostId === uid) {
          throw new ApiHttpError(409, 'HOST_CANNOT_LEAVE', 'The tournament host cannot leave.');
        }
        if (!t.participantIds.includes(uid)) return;
        const nextNames = { ...t.participantUsernames };
        delete nextNames[uid];
        tx.update(ref, {
          participantIds: t.participantIds.filter((p) => p !== uid),
          participantUsernames: nextNames,
        });
      });

      res.json({ ok: true });
    } catch (err) {
      sendApiError(res, err, 'POST /api/tournaments/:id/leave');
    }
  });

  app.post('/api/tournaments/:id/status', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `t_status:${uid}:${req.ip}`);
      const id = req.params.id;
      if (!VALID_ID_REGEX.test(id)) {
        throw new ApiHttpError(400, 'INVALID_TOURNAMENT_ID', 'Invalid tournament ID.');
      }
      const obj = assertAllowedKeys(
        req.body,
        new Set(['status', 'championId']),
        'Tournament status payload'
      );
      const nextStatus = obj.status;
      const championId = typeof obj.championId === 'string' ? obj.championId.trim() : '';

      await adminDb.runTransaction(async (tx) => {
        const ref = adminDb.collection('tournaments').doc(id);
        const snap = await tx.get(ref);
        if (!snap.exists) {
          throw new ApiHttpError(404, 'TOURNAMENT_NOT_FOUND', 'Tournament not found.');
        }
        const t = snap.data() as {
          hostId: string;
          status: string;
          participantIds: string[];
        };
        if (t.hostId !== uid) {
          throw new ApiHttpError(403, 'NOT_HOST', 'Only the tournament host can update status.');
        }
        if (t.status === 'open' && nextStatus === 'active' && championId === '') {
          tx.update(ref, { status: 'active', championId: '' });
          return;
        }
        if (
          t.status === 'active' &&
          nextStatus === 'completed' &&
          (championId === '' || t.participantIds.includes(championId))
        ) {
          tx.update(ref, { status: 'completed', championId });
          return;
        }
        throw new ApiHttpError(409, 'INVALID_TRANSITION', 'Invalid tournament status transition.');
      });

      res.json({ ok: true });
    } catch (err) {
      sendApiError(res, err, 'POST /api/tournaments/:id/status');
    }
  });

  app.post('/api/matchmaking/join', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `mm_join:${uid}:${req.ip}`);

      const result = await adminDb.runTransaction(async (tx) => {
        const playerSnap = await tx.get(adminDb.collection('players').doc(uid));
        if (!playerSnap.exists) {
          throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
        }
        const username = String(playerSnap.data()?.username ?? '');
        const queueSnap = await tx.get(
          adminDb.collection('matchmaking').where('status', '==', 'searching').limit(15)
        );
        const candidate = queueSnap.docs.find((d) => d.id !== uid && d.data().roomCode);
        if (candidate) {
          const roomCode = String(candidate.data().roomCode);
          tx.delete(adminDb.collection('matchmaking').doc(candidate.id));
          tx.delete(adminDb.collection('matchmaking').doc(uid));
          return { matched: true, roomCode };
        }

        let roomCode = '';
        for (let i = 0; i < 6; i++) {
          const code = generateRoomCode();
          const rs = await tx.get(adminDb.collection('rooms').doc(code));
          if (!rs.exists) {
            roomCode = code;
            break;
          }
        }
        if (!roomCode) {
          throw new ApiHttpError(503, 'ROOM_CODE_EXHAUSTED', 'Could not allocate room code.');
        }
        const roomDoc = buildFreshRoomDoc(roomCode, uid, username, true);
        tx.set(adminDb.collection('rooms').doc(roomCode), {
          ...roomDoc,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(adminDb.collection('matchmaking').doc(uid), {
          userId: uid,
          username,
          status: 'searching',
          roomCode,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { matched: false, roomCode };
      });

      res.json(result);
    } catch (err) {
      sendApiError(res, err, 'POST /api/matchmaking/join');
    }
  });

  app.delete('/api/matchmaking', async (req, res) => {
    try {
      const { uid } = await requireAuth(req);
      checkLimit(writeLimiter, `mm_del:${uid}:${req.ip}`);
      await adminDb.collection('matchmaking').doc(uid).delete();
      res.json({ ok: true });
    } catch (err) {
      sendApiError(res, err, 'DELETE /api/matchmaking');
    }
  });
}
