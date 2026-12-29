import { computeNewAchievements, computeRankTitle } from '../game/achievements.ts';
import { ACADEMY_LESSONS, evaluateLessonAttempt } from '../game/academy.ts';
import { TOTAL_CELLS } from '../game/engine.ts';
import type {
  Difficulty,
  Letter,
  NotificationCategory,
  PlayerProfileData,
} from '../game/types.ts';
import { ApiHttpError, type ServerRoomDoc } from './gameApi.ts';

export const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
export const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;
export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INVITE_TTL_MS = 15 * 60 * 1000;

const NOTIFICATION_CATEGORIES: ReadonlySet<string> = new Set([
  'friend_request',
  'friend_accepted',
  'game_invite',
  'invite_accepted',
  'opponent_joined',
  'match_started',
  'match_completed',
  'tournament',
  'rematch',
]);

export function assertAllowedKeys(
  body: unknown,
  allowed: ReadonlySet<string>,
  label: string
): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiHttpError(400, 'INVALID_BODY', `${label} must be a JSON object.`);
  }
  const obj = body as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new ApiHttpError(
        400,
        'FORGED_FIELDS',
        `Field "${key}" is not accepted from the client.`
      );
    }
  }
  return obj;
}

export function buildPairId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}_${uidB}` : `${uidB}_${uidA}`;
}

export function generateRoomCode(rand: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
  }
  return code;
}

export function validateUsernameInput(raw: unknown): { clean: string; key: string } {
  if (typeof raw !== 'string') {
    throw new ApiHttpError(400, 'INVALID_USERNAME', 'Username must be a string.');
  }
  const clean = raw.trim();
  if (!USERNAME_REGEX.test(clean)) {
    throw new ApiHttpError(
      400,
      'INVALID_USERNAME',
      'Username must be 3–20 characters using letters, numbers, and underscores only.'
    );
  }
  return { clean, key: clean.toLowerCase() };
}

export function validateRoomCodeInput(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new ApiHttpError(400, 'INVALID_ROOM_CODE', 'Room code must be 6 letters or numbers.');
  }
  const code = raw.trim().toUpperCase();
  if (!ROOM_CODE_REGEX.test(code)) {
    throw new ApiHttpError(400, 'INVALID_ROOM_CODE', 'Room code must be 6 letters or numbers.');
  }
  return code;
}

export function validateUidInput(raw: unknown, label = 'Target user ID'): string {
  if (typeof raw !== 'string' || !VALID_ID_REGEX.test(raw.trim())) {
    throw new ApiHttpError(400, 'INVALID_USER_ID', `${label} is invalid.`);
  }
  return raw.trim();
}

// ---- Pure Validators & Business Rules (reusable by Express + automated tests) ----

export function buildFreshRoomDoc(
  roomCode: string,
  hostId: string,
  hostUsername: string,
  isPublic: boolean
): ServerRoomDoc {
  return {
    roomCode,
    hostId,
    hostUsername,
    guestId: '',
    guestUsername: '',
    status: 'waiting',
    ruleMode: 'alternating',
    isPublic,
    board: Array<string>(TOTAL_CELLS).fill(''),
    triadKeys: [],
    triadOwners: [],
    hostScore: 0,
    guestScore: 0,
    turnSide: 'host',
    moveCount: 0,
    lastMoveIndex: -1,
    winnerSide: '',
  };
}

export function buildFreshProfile(userId: string, username: string): PlayerProfileData {
  return {
    ownerId: userId,
    username,
    usernameKey: username.toLowerCase(),
    rankTitle: 'Novice',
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
    isLocalGuest: false,
  };
}

export function validateRoomCreateBody(body: unknown): { isPublic: boolean } {
  const obj = assertAllowedKeys(body ?? {}, new Set(['isPublic']), 'Room create payload');
  if (obj.isPublic !== undefined && typeof obj.isPublic !== 'boolean') {
    throw new ApiHttpError(400, 'INVALID_VISIBILITY', 'isPublic must be a boolean.');
  }
  return { isPublic: obj.isPublic ?? true };
}

export function computeRoomJoinUpdate(
  room: ServerRoomDoc,
  guestId: string,
  guestUsername: string
): { guestId: string; guestUsername: string; status: 'active' } {
  if (room.status !== 'waiting') {
    throw new ApiHttpError(409, 'ROOM_NOT_WAITING', 'This room is already active or closed.');
  }
  if (room.hostId === guestId) {
    throw new ApiHttpError(409, 'ALREADY_IN_ROOM', 'You are already the host of this room.');
  }
  if (room.guestId) {
    throw new ApiHttpError(409, 'ROOM_FULL', 'This room already has two players.');
  }
  return { guestId, guestUsername, status: 'active' };
}

export function computeRoomCloseUpdate(
  room: ServerRoomDoc,
  userId: string
): { status: 'cancelled' | 'finished'; winnerSide?: 'host' | 'guest' } {
  if (room.status === 'waiting') {
    if (room.hostId !== userId) {
      throw new ApiHttpError(403, 'NOT_HOST', 'Only the room host can cancel a waiting room.');
    }
    return { status: 'cancelled' };
  }
  if (room.status === 'active') {
    if (room.hostId !== userId && room.guestId !== userId) {
      throw new ApiHttpError(403, 'NOT_MEMBER', 'Only room participants can resign.');
    }
    return {
      status: 'finished',
      winnerSide: room.hostId === userId ? 'guest' : 'host',
    };
  }
  throw new ApiHttpError(409, 'ALREADY_CLOSED', 'This room is already closed.');
}

export function validateAcademyProgressBody(body: unknown): {
  lessonId: string;
  index: number;
  letter: Letter;
  hintsUsed: number;
} {
  const obj = assertAllowedKeys(
    body,
    new Set(['lessonId', 'index', 'letter', 'hintsUsed']),
    'Academy progress payload'
  );
  const { lessonId, index, letter, hintsUsed } = obj;
  if (typeof lessonId !== 'string' || !ACADEMY_LESSONS.some((l) => l.id === lessonId)) {
    throw new ApiHttpError(400, 'INVALID_LESSON', 'Unknown Academy lesson ID.');
  }
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= TOTAL_CELLS) {
    throw new ApiHttpError(400, 'INVALID_CELL', 'Cell index must be an integer from 0 to 99.');
  }
  if (letter !== 'A' && letter !== 'B' && letter !== 'C') {
    throw new ApiHttpError(400, 'INVALID_LETTER', 'Letter must be A, B, or C.');
  }
  const safeHints =
    typeof hintsUsed === 'number' && Number.isInteger(hintsUsed) && hintsUsed >= 0 && hintsUsed <= 3
      ? hintsUsed
      : 0;
  return { lessonId, index, letter, hintsUsed: safeHints };
}

export function computeVerifiedAcademyUpdate(
  profile: PlayerProfileData,
  body: unknown
): { profile: PlayerProfileData; lessonId: string; starsEarned: number; xpAwarded: number } {
  const req = validateAcademyProgressBody(body);
  const lesson = ACADEMY_LESSONS.find((l) => l.id === req.lessonId);
  if (!lesson) {
    throw new ApiHttpError(400, 'INVALID_LESSON', 'Unknown Academy lesson ID.');
  }

  const attempt = evaluateLessonAttempt(lesson, req.index, req.letter);
  if (!attempt.passed) {
    throw new ApiHttpError(400, 'SOLUTION_INVALID', attempt.headline);
  }

  const earnedStars = req.hintsUsed === 0 ? 3 : req.hintsUsed === 1 ? 2 : 1;
  const alreadyCompleted = profile.lessonsCompleted.includes(lesson.id);
  const prevStars = profile.lessonStars[lesson.id] ?? 0;
  const nextStars = Math.max(prevStars, earnedStars);
  const starGain = Math.max(0, nextStars - prevStars);
  const xpAwarded = alreadyCompleted ? 0 : lesson.xpReward;

  const lessonsCompleted = alreadyCompleted
    ? profile.lessonsCompleted
    : [...profile.lessonsCompleted, lesson.id];
  const lessonStars = { ...profile.lessonStars, [lesson.id]: nextStars };
  const starsTotal = profile.starsTotal + starGain;
  const xp = Math.min(1_000_000, profile.xp + xpAwarded);

  const nextProfile: PlayerProfileData = {
    ...profile,
    xp,
    starsTotal,
    lessonsCompleted,
    lessonStars,
  };
  nextProfile.rankTitle = computeRankTitle(nextProfile.xp, nextProfile.lessonsCompleted.length);
  nextProfile.achievements = computeNewAchievements(nextProfile);

  return { profile: nextProfile, lessonId: lesson.id, starsEarned: nextStars, xpAwarded };
}

export function validateSoloStartBody(body: unknown): { difficulty: Difficulty } {
  const obj = assertAllowedKeys(body ?? {}, new Set(['difficulty']), 'Solo start payload');
  const difficulty = obj.difficulty;
  if (difficulty !== 'gentle' && difficulty !== 'club' && difficulty !== 'master') {
    throw new ApiHttpError(400, 'INVALID_DIFFICULTY', 'Difficulty must be gentle, club, or master.');
  }
  return { difficulty };
}

export function validateNotificationCategory(raw: unknown): NotificationCategory {
  if (typeof raw !== 'string' || !NOTIFICATION_CATEGORIES.has(raw)) {
    throw new ApiHttpError(400, 'INVALID_CATEGORY', 'Unsupported notification category.');
  }
  return raw as NotificationCategory;
}

export function validateReportBody(body: unknown): { targetUid: string; reason: string } {
  const obj = assertAllowedKeys(body, new Set(['targetUid', 'reason']), 'Report payload');
  const targetUid = validateUidInput(obj.targetUid);
  if (typeof obj.reason !== 'string') {
    throw new ApiHttpError(400, 'INVALID_REASON', 'Please provide a brief report reason.');
  }
  const reason = obj.reason.trim();
  if (reason.length < 3 || reason.length > 240) {
    throw new ApiHttpError(400, 'INVALID_REASON', 'Report reason must be 3–240 characters.');
  }
  return { targetUid, reason };
}

export function validateTournamentCreateBody(body: unknown): {
  title: string;
  tier: 'daily' | 'weekly' | 'seasonal' | 'private';
  isPrivate: boolean;
  maxPlayers: 4 | 8;
} {
  const obj = assertAllowedKeys(
    body,
    new Set(['title', 'tier', 'isPrivate', 'maxPlayers']),
    'Tournament create payload'
  );
  if (typeof obj.title !== 'string') {
    throw new ApiHttpError(400, 'INVALID_TITLE', 'Tournament title is required.');
  }
  const title = obj.title.trim();
  if (title.length < 3 || title.length > 60) {
    throw new ApiHttpError(400, 'INVALID_TITLE', 'Tournament title must be 3–60 characters.');
  }
  const tier = obj.tier;
  if (tier !== 'daily' && tier !== 'weekly' && tier !== 'seasonal' && tier !== 'private') {
    throw new ApiHttpError(400, 'INVALID_TIER', 'Invalid tournament tier.');
  }
  if (typeof obj.isPrivate !== 'boolean') {
    throw new ApiHttpError(400, 'INVALID_VISIBILITY', 'isPrivate must be a boolean.');
  }
  if (obj.maxPlayers !== 4 && obj.maxPlayers !== 8) {
    throw new ApiHttpError(400, 'INVALID_SIZE', 'Tournament bracket size must be 4 or 8.');
  }
  return { title, tier, isPrivate: obj.isPrivate, maxPlayers: obj.maxPlayers };
}

export function validateFriendRespondAction(raw: unknown): 'accept' | 'decline' | 'cancel' | 'remove' {
  if (raw !== 'accept' && raw !== 'decline' && raw !== 'cancel' && raw !== 'remove') {
    throw new ApiHttpError(400, 'INVALID_ACTION', 'Action must be accept, decline, cancel, or remove.');
  }
  return raw;
}

export function assertFriendActionAuthorized(
  doc: { userA: string; userB: string; requesterId: string; status: string },
  userId: string,
  action: 'accept' | 'decline' | 'cancel' | 'remove'
): void {
  if (doc.userA !== userId && doc.userB !== userId) {
    throw new ApiHttpError(403, 'NOT_MEMBER', 'You are not part of this friendship record.');
  }
  if (action === 'accept' || action === 'decline') {
    if (doc.status !== 'pending') {
      throw new ApiHttpError(409, 'NOT_PENDING', 'This request is no longer pending.');
    }
    if (doc.requesterId === userId) {
      throw new ApiHttpError(403, 'CANNOT_SELF_RESPOND', 'You cannot accept or decline your own request.');
    }
  } else if (action === 'cancel') {
    if (doc.status !== 'pending' || doc.requesterId !== userId) {
      throw new ApiHttpError(403, 'CANNOT_CANCEL', 'Only the sender can cancel a pending request.');
    }
  }
}

export function assertInviteActionAuthorized(
  invite: { inviterId: string; inviteeId: string; status: string; expiresAtMs: number },
  userId: string,
  action: 'accepted' | 'rejected' | 'cancelled' | 'expired',
  nowMs = Date.now()
): void {
  if (invite.status !== 'pending') {
    throw new ApiHttpError(409, 'INVITE_NOT_PENDING', 'This invitation is no longer pending.');
  }
  if (action === 'cancelled') {
    if (invite.inviterId !== userId) {
      throw new ApiHttpError(403, 'NOT_INVITER', 'Only the sender can cancel this invitation.');
    }
    return;
  }
  if (invite.inviteeId !== userId) {
    throw new ApiHttpError(403, 'NOT_INVITEE', 'Only the invited player can respond to this invitation.');
  }
  if (action === 'accepted' && invite.expiresAtMs > 0 && nowMs > invite.expiresAtMs) {
    throw new ApiHttpError(409, 'INVITE_EXPIRED', 'This invitation has expired.');
  }
}
