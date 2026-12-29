import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  BlockRecord,
  FriendshipRecord,
  GameInviteRecord,
  MatchmakingEntry,
  NotificationCategory,
  NotificationItem,
  NotificationPreferences,
  PresenceRecord,
  TournamentRecord,
} from '../game/types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const NOTIF_PREFS_KEY = 'abc100_notif_prefs_v1';
const INVITE_TTL_MS = 15 * 60 * 1000; // 15-minute invitation expiry
const spamCooldowns = new Map<string, number>();

export function defaultNotificationPrefs(): NotificationPreferences {
  return {
    friendRequests: true,
    gameInvites: true,
    matchUpdates: true,
    tournaments: true,
  };
}

export function loadNotificationPrefs(): NotificationPreferences {
  try {
    const raw = localStorage.getItem(NOTIF_PREFS_KEY);
    if (raw) {
      return { ...defaultNotificationPrefs(), ...(JSON.parse(raw) as Partial<NotificationPreferences>) };
    }
  } catch {
    // ignore storage errors
  }
  return defaultNotificationPrefs();
}

export function saveNotificationPrefs(prefs: NotificationPreferences): void {
  try {
    localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function buildPairId(uid1: string, uid2: string): string {
  return uid1 < uid2 ? `${uid1}_${uid2}` : `${uid2}_${uid1}`;
}

export function buildInviteShareUrl(roomCode: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('invite', roomCode.toUpperCase());
  return url.toString();
}

function checkClientCooldown(key: string, cooldownMs = 4000): void {
  const now = Date.now();
  const prev = spamCooldowns.get(key) ?? 0;
  if (now - prev < cooldownMs) {
    throw new Error('Please wait a few seconds before sending another request.');
  }
  spamCooldowns.set(key, now);
}

// ---- Presence ----
export async function updatePresence(username: string, online: boolean): Promise<void> {
  const user = auth.currentUser;
  if (!user || !username) return;
  try {
    await setDoc(doc(db, 'presence', user.uid), {
      userId: user.uid,
      username,
      online,
      lastSeen: serverTimestamp(),
    });
  } catch {
    // Presence updates are best-effort and never block gameplay
  }
}

export async function fetchPresenceMap(userIds: string[]): Promise<Record<string, PresenceRecord>> {
  const out: Record<string, PresenceRecord> = {};
  if (!auth.currentUser || userIds.length === 0) return out;
  await Promise.all(
    userIds.slice(0, 30).map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, 'presence', uid));
        if (!snap.exists()) return;
        const d = snap.data();
        const ts = d.lastSeen?.toMillis ? (d.lastSeen.toMillis() as number) : 0;
        const recentlyActive = ts > 0 && Date.now() - ts < 5 * 60 * 1000;
        out[uid] = {
          userId: uid,
          username: String(d.username ?? ''),
          online: Boolean(d.online) && recentlyActive,
          lastSeenMs: ts,
        };
      } catch {
        // ignore missing presence
      }
    })
  );
  return out;
}

// ---- Notifications ----
export async function sendNotification(params: {
  recipientId: string;
  senderUsername: string;
  category: NotificationCategory;
  title: string;
  body: string;
  actionCode?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || params.recipientId === user.uid) return;
  const id = `n_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, 'notifications', params.recipientId, 'items', id), {
      recipientId: params.recipientId,
      senderId: user.uid,
      senderUsername: params.senderUsername,
      category: params.category,
      title: params.title.slice(0, 80),
      body: params.body.slice(0, 200),
      actionCode: (params.actionCode ?? '').slice(0, 64),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Notification delivery must not break core friend/room action
  }
}

export function subscribeToNotifications(
  userId: string,
  onUpdate: (items: NotificationItem[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'notifications', userId, 'items'),
    orderBy('createdAt', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: NotificationItem[] = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          recipientId: String(x.recipientId ?? userId),
          senderId: String(x.senderId ?? ''),
          senderUsername: String(x.senderUsername ?? ''),
          category: (x.category as NotificationCategory) ?? 'match_completed',
          title: String(x.title ?? ''),
          body: String(x.body ?? ''),
          actionCode: x.actionCode ? String(x.actionCode) : undefined,
          read: Boolean(x.read),
          createdAtMs: x.createdAt?.toMillis ? (x.createdAt.toMillis() as number) : Date.now(),
        };
      });
      onUpdate(items);
    },
    () => {
      onUpdate([]);
    }
  );
}

export async function markNotificationRead(userId: string, notifId: string): Promise<void> {
  await updateDoc(doc(db, 'notifications', userId, 'items', notifId), { read: true });
}

export async function deleteNotification(userId: string, notifId: string): Promise<void> {
  await deleteDoc(doc(db, 'notifications', userId, 'items', notifId));
}

// ---- Player Search & Friends ----
export async function searchPlayerByUsername(
  rawUsername: string
): Promise<{ uid: string; username: string } | null> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required to search players.');
  const key = rawUsername.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(key)) {
    throw new Error('Enter a valid username (3–20 letters, numbers, or underscores).');
  }
  const snap = await getDoc(doc(db, 'usernames', key));
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    uid: String(d.ownerId),
    username: String(d.displayUsername),
  };
}

export async function fetchFriendships(userId: string): Promise<FriendshipRecord[]> {
  if (!auth.currentUser) return [];
  const qA = query(collection(db, 'friends'), where('userA', '==', userId), limit(50));
  const qB = query(collection(db, 'friends'), where('userB', '==', userId), limit(50));
  const [snapA, snapB] = await Promise.all([getDocs(qA), getDocs(qB)]);
  const merged = new Map<string, FriendshipRecord>();
  for (const s of [...snapA.docs, ...snapB.docs]) {
    const d = s.data();
    merged.set(s.id, {
      pairId: s.id,
      userA: String(d.userA),
      userB: String(d.userB),
      usernameA: String(d.usernameA),
      usernameB: String(d.usernameB),
      requesterId: String(d.requesterId),
      status: d.status === 'accepted' ? 'accepted' : 'pending',
      createdAtMs: d.createdAt?.toMillis ? (d.createdAt.toMillis() as number) : 0,
      updatedAtMs: d.updatedAt?.toMillis ? (d.updatedAt.toMillis() as number) : 0,
    });
  }
  return Array.from(merged.values());
}

export async function sendFriendRequest(
  myUsername: string,
  targetUid: string,
  targetUsername: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  if (targetUid === user.uid) throw new Error('You cannot add yourself as a friend.');
  checkClientCooldown(`fr_${targetUid}`, 5000);

  const pairId = buildPairId(user.uid, targetUid);
  const existing = await getDoc(doc(db, 'friends', pairId));
  if (existing.exists()) {
    throw new Error('A friend request or friendship already exists with this player.');
  }

  const userA = user.uid < targetUid ? user.uid : targetUid;
  const userB = user.uid < targetUid ? targetUid : user.uid;
  const usernameA = user.uid < targetUid ? myUsername : targetUsername;
  const usernameB = user.uid < targetUid ? targetUsername : myUsername;

  try {
    await setDoc(doc(db, 'friends', pairId), {
      pairId,
      userA,
      userB,
      usernameA,
      usernameB,
      requesterId: user.uid,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await sendNotification({
      recipientId: targetUid,
      senderUsername: myUsername,
      category: 'friend_request',
      title: 'New Friend Request',
      body: `${myUsername} wants to connect with you.`,
      actionCode: pairId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `friends/${pairId}`);
  }
}

export async function acceptFriendRequest(
  record: FriendshipRecord,
  myUsername: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  try {
    await updateDoc(doc(db, 'friends', record.pairId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    await sendNotification({
      recipientId: record.requesterId,
      senderUsername: myUsername,
      category: 'friend_accepted',
      title: 'Friend Request Accepted',
      body: `${myUsername} accepted your friend request.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `friends/${record.pairId}`);
  }
}

export async function removeFriendship(pairId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'friends', pairId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friends/${pairId}`);
  }
}

export async function fetchBlocks(userId: string): Promise<BlockRecord[]> {
  if (!auth.currentUser) return [];
  const q = query(collection(db, 'blocks'), where('blockerId', '==', userId), limit(50));
  const snap = await getDocs(q);
  return snap.docs.map((s) => {
    const d = s.data();
    return {
      blockId: s.id,
      blockerId: String(d.blockerId),
      blockedId: String(d.blockedId),
      blockedUsername: String(d.blockedUsername),
    };
  });
}

export async function blockPlayer(targetUid: string, targetUsername: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || targetUid === user.uid) return;
  const blockId = `${user.uid}_${targetUid}`;
  await setDoc(doc(db, 'blocks', blockId), {
    blockId,
    blockerId: user.uid,
    blockedId: targetUid,
    blockedUsername: targetUsername,
    createdAt: serverTimestamp(),
  });
  // Clean up existing friendship if any
  try {
    await deleteDoc(doc(db, 'friends', buildPairId(user.uid, targetUid)));
  } catch {
    // ignore if none exists
  }
}

export async function unblockPlayer(blockId: string): Promise<void> {
  await deleteDoc(doc(db, 'blocks', blockId));
}

export async function reportPlayer(
  targetUid: string,
  targetUsername: string,
  reason: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const trimmed = reason.trim();
  if (trimmed.length < 3) throw new Error('Please describe the issue briefly.');
  checkClientCooldown(`rep_${targetUid}`, 15000);
  const id = `r_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'reports', id), {
    reporterId: user.uid,
    reportedId: targetUid,
    reportedUsername: targetUsername,
    reason: trimmed.slice(0, 240),
    createdAt: serverTimestamp(),
  });
}

// ---- Private Game Invitations ----
export async function sendGameInvite(params: {
  inviterUsername: string;
  inviteeId: string;
  inviteeUsername: string;
  roomCode: string;
}): Promise<GameInviteRecord> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  if (params.inviteeId === user.uid) {
    throw new Error('You cannot invite yourself.');
  }
  const normalizedCode = params.roomCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(normalizedCode)) {
    throw new Error('Invalid room code.');
  }
  checkClientCooldown(`inv_${params.inviteeId}`, 5000);

  // Prevent sending an invitation to a player you have blocked
  const myBlockSnap = await getDoc(doc(db, 'blocks', `${user.uid}_${params.inviteeId}`));
  if (myBlockSnap.exists()) {
    throw new Error('Unblock this player before sending a game invitation.');
  }

  // Prevent duplicate active invitations to the same friend for the same room
  const existingQ = query(
    collection(db, 'invites'),
    where('inviterId', '==', user.uid),
    limit(30)
  );
  const existingSnap = await getDocs(existingQ);
  const now = Date.now();
  const duplicate = existingSnap.docs.some((s) => {
    const d = s.data();
    const exp = d.expiresAt?.toMillis ? (d.expiresAt.toMillis() as number) : 0;
    return (
      d.inviteeId === params.inviteeId &&
      d.status === 'pending' &&
      (exp === 0 || exp > now) &&
      d.roomCode === normalizedCode
    );
  });
  if (duplicate) {
    throw new Error('You already sent a pending invitation to this player for that room.');
  }

  const id = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const expiresAtMs = Date.now() + INVITE_TTL_MS;
  await setDoc(doc(db, 'invites', id), {
    inviterId: user.uid,
    inviterUsername: params.inviterUsername,
    inviteeId: params.inviteeId,
    inviteeUsername: params.inviteeUsername,
    roomCode: normalizedCode,
    status: 'pending',
    expiresAt: Timestamp.fromMillis(expiresAtMs),
    createdAt: serverTimestamp(),
  });

  await sendNotification({
    recipientId: params.inviteeId,
    senderUsername: params.inviterUsername,
    category: 'game_invite',
    title: 'Game Invitation',
    body: `${params.inviterUsername} invited you to private room ${normalizedCode}.`,
    actionCode: normalizedCode,
  });

  return {
    id,
    inviterId: user.uid,
    inviterUsername: params.inviterUsername,
    inviteeId: params.inviteeId,
    inviteeUsername: params.inviteeUsername,
    roomCode: normalizedCode,
    status: 'pending',
    expiresAtMs,
    createdAtMs: Date.now(),
  };
}

export async function fetchInvites(userId: string): Promise<GameInviteRecord[]> {
  if (!auth.currentUser) return [];
  const qIn = query(collection(db, 'invites'), where('inviteeId', '==', userId), limit(30));
  const qOut = query(collection(db, 'invites'), where('inviterId', '==', userId), limit(30));
  const [snapIn, snapOut] = await Promise.all([getDocs(qIn), getDocs(qOut)]);
  const now = Date.now();
  const map = new Map<string, GameInviteRecord>();
  for (const s of [...snapIn.docs, ...snapOut.docs]) {
    const d = s.data();
    const expiresAtMs = d.expiresAt?.toMillis ? (d.expiresAt.toMillis() as number) : 0;
    const rawStatus = String(d.status ?? 'pending') as GameInviteRecord['status'];
    const effectiveStatus: GameInviteRecord['status'] =
      rawStatus === 'pending' && expiresAtMs > 0 && now > expiresAtMs ? 'expired' : rawStatus;
    map.set(s.id, {
      id: s.id,
      inviterId: String(d.inviterId),
      inviterUsername: String(d.inviterUsername),
      inviteeId: String(d.inviteeId),
      inviteeUsername: String(d.inviteeUsername),
      roomCode: String(d.roomCode),
      status: effectiveStatus,
      expiresAtMs,
      createdAtMs: d.createdAt?.toMillis ? (d.createdAt.toMillis() as number) : 0,
    });
  }
  return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function respondToInvite(
  invite: GameInviteRecord,
  action: 'accepted' | 'rejected' | 'cancelled' | 'expired',
  myUsername: string
): Promise<void> {
  await updateDoc(doc(db, 'invites', invite.id), { status: action });
  if (action === 'accepted') {
    await sendNotification({
      recipientId: invite.inviterId,
      senderUsername: myUsername,
      category: 'invite_accepted',
      title: 'Invitation Accepted',
      body: `${myUsername} joined room ${invite.roomCode}.`,
      actionCode: invite.roomCode,
    });
  }
}

// ---- Matchmaking Queue ----
export async function findOrQueueQuickMatch(
  username: string,
  createPublicRoomFn: (username: string) => Promise<{ roomCode: string }>
): Promise<{ roomCode: string; matched: boolean }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');

  const q = query(collection(db, 'matchmaking'), where('status', '==', 'searching'), limit(15));
  const snap = await getDocs(q);
  const candidate = snap.docs.find((d) => d.id !== user.uid && d.data().roomCode);
  if (candidate) {
    return { roomCode: String(candidate.data().roomCode), matched: true };
  }

  const created = await createPublicRoomFn(username);
  await setDoc(doc(db, 'matchmaking', user.uid), {
    userId: user.uid,
    username,
    status: 'searching',
    roomCode: created.roomCode,
    updatedAt: serverTimestamp(),
  });
  return { roomCode: created.roomCode, matched: false };
}

export async function clearMatchmakingEntry(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await deleteDoc(doc(db, 'matchmaking', user.uid));
  } catch {
    // ignore if absent
  }
}

export async function fetchMyMatchmakingStatus(userId: string): Promise<MatchmakingEntry | null> {
  const snap = await getDoc(doc(db, 'matchmaking', userId));
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    userId: String(d.userId),
    username: String(d.username),
    status: d.status as MatchmakingEntry['status'],
    roomCode: String(d.roomCode ?? ''),
    updatedAtMs: d.updatedAt?.toMillis ? (d.updatedAt.toMillis() as number) : 0,
  };
}

// ---- Free, Non-Cash Tournaments ----
export async function fetchTournaments(): Promise<TournamentRecord[]> {
  if (!auth.currentUser) return [];
  const q = query(collection(db, 'tournaments'), where('isPrivate', '==', false), limit(25));
  const qMine = query(collection(db, 'tournaments'), where('hostId', '==', auth.currentUser.uid), limit(25));
  const [snapPub, snapMine] = await Promise.all([getDocs(q), getDocs(qMine)]);
  const map = new Map<string, TournamentRecord>();
  for (const s of [...snapPub.docs, ...snapMine.docs]) {
    const d = s.data();
    map.set(s.id, {
      id: s.id,
      title: String(d.title ?? ''),
      tier: (d.tier as TournamentRecord['tier']) ?? 'daily',
      status: (d.status as TournamentRecord['status']) ?? 'open',
      hostId: String(d.hostId ?? ''),
      hostUsername: String(d.hostUsername ?? ''),
      isPrivate: Boolean(d.isPrivate),
      maxPlayers: d.maxPlayers === 8 ? 8 : 4,
      participantIds: Array.isArray(d.participantIds) ? (d.participantIds as string[]) : [],
      participantUsernames:
        d.participantUsernames && typeof d.participantUsernames === 'object'
          ? (d.participantUsernames as Record<string, string>)
          : {},
      championId: String(d.championId ?? ''),
      rewardLabel: String(d.rewardLabel ?? 'Academy Crest & Title'),
      startsAtMs: Number(d.startsAtMs ?? Date.now()),
      createdAtMs: d.createdAt?.toMillis ? (d.createdAt.toMillis() as number) : Date.now(),
    });
  }
  return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function createTournament(params: {
  title: string;
  tier: TournamentRecord['tier'];
  hostUsername: string;
  isPrivate: boolean;
  maxPlayers: 4 | 8;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const title = params.title.trim();
  if (title.length < 3 || title.length > 60) {
    throw new Error('Tournament title must be 3–60 characters.');
  }
  const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  await setDoc(doc(db, 'tournaments', id), {
    title,
    tier: params.tier,
    status: 'open',
    hostId: user.uid,
    hostUsername: params.hostUsername,
    isPrivate: params.isPrivate,
    maxPlayers: params.maxPlayers,
    participantIds: [user.uid],
    participantUsernames: { [user.uid]: params.hostUsername },
    championId: '',
    rewardLabel: 'Champion Badge & Title',
    startsAtMs: Date.now() + 60 * 60 * 1000,
    createdAt: serverTimestamp(),
  });
  return id;
}

export async function joinTournament(
  t: TournamentRecord,
  myUsername: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  if (t.participantIds.includes(user.uid)) return;
  if (t.participantIds.length >= t.maxPlayers) {
    throw new Error('This tournament is already full.');
  }
  await updateDoc(doc(db, 'tournaments', t.id), {
    participantIds: [...t.participantIds, user.uid],
    participantUsernames: { ...t.participantUsernames, [user.uid]: myUsername },
  });
}

export async function leaveTournament(t: TournamentRecord): Promise<void> {
  const user = auth.currentUser;
  if (!user || t.hostId === user.uid) return;
  const nextIds = t.participantIds.filter((id) => id !== user.uid);
  const nextNames = { ...t.participantUsernames };
  delete nextNames[user.uid];
  await updateDoc(doc(db, 'tournaments', t.id), {
    participantIds: nextIds,
    participantUsernames: nextNames,
  });
}

export async function advanceTournamentStatus(
  t: TournamentRecord,
  status: 'active' | 'completed',
  championId = ''
): Promise<void> {
  await updateDoc(doc(db, 'tournaments', t.id), { status, championId });
}
