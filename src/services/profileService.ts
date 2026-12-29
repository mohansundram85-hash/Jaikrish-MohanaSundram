import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  Difficulty,
  LeaderboardRow,
  MatchSummaryRecord,
  PlayerProfileData,
  RuleMode,
} from '../game/types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const LOCAL_GUEST_KEY = 'abc100_guest_profile_v1';
const LOCAL_MATCHES_KEY = 'abc100_guest_matches_v1';

export const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

export function createDefaultProfile(
  ownerId: string,
  username: string,
  isLocalGuest = false
): PlayerProfileData {
  return {
    ownerId,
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
    isLocalGuest,
  };
}

export function loadLocalGuestProfile(): PlayerProfileData {
  try {
    const raw = localStorage.getItem(LOCAL_GUEST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PlayerProfileData;
      return { ...createDefaultProfile('local-guest', 'GuestPlayer', true), ...parsed, isLocalGuest: true };
    }
  } catch {
    // ignore storage errors
  }
  return createDefaultProfile('local-guest', 'GuestPlayer', true);
}

export function saveLocalGuestProfile(profile: PlayerProfileData): void {
  try {
    localStorage.setItem(LOCAL_GUEST_KEY, JSON.stringify({ ...profile, isLocalGuest: true }));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalMatches(): MatchSummaryRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_MATCHES_KEY);
    if (raw) return JSON.parse(raw) as MatchSummaryRecord[];
  } catch {
    // ignore
  }
  return [];
}

export function saveLocalMatch(match: MatchSummaryRecord): MatchSummaryRecord[] {
  const next = [match, ...loadLocalMatches()].slice(0, 20);
  try {
    localStorage.setItem(LOCAL_MATCHES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function sanitizeUsernameError(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length < 3) return 'Username must be at least 3 characters.';
  if (trimmed.length > 20) return 'Username must be 20 characters or fewer.';
  if (!USERNAME_REGEX.test(trimmed)) {
    return 'Use letters, numbers, and underscores only.';
  }
  return null;
}

export async function checkUsernameAvailable(username: string): Promise<boolean> {
  const key = username.trim().toLowerCase();
  if (!key || !/^[a-z0-9_]{3,20}$/.test(key)) return false;
  const path = `usernames/${key}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', key));
    return !snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchPlayerProfile(userId: string): Promise<PlayerProfileData | null> {
  const path = `players/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'players', userId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      ownerId: d.ownerId,
      username: d.username,
      usernameKey: d.usernameKey,
      rankTitle: d.rankTitle,
      xp: Number(d.xp ?? 0),
      rating: Number(d.rating ?? 1000),
      matchesPlayed: Number(d.matchesPlayed ?? 0),
      matchesWon: Number(d.matchesWon ?? 0),
      bestScore: Number(d.bestScore ?? 0),
      bestCombo: Number(d.bestCombo ?? 0),
      totalTriads: Number(d.totalTriads ?? 0),
      bestMoveCount: Number(d.bestMoveCount ?? 0),
      mistakeCount: Number(d.mistakeCount ?? 0),
      blunderCount: Number(d.blunderCount ?? 0),
      starsTotal: Number(d.starsTotal ?? 0),
      lessonsCompleted: Array.isArray(d.lessonsCompleted) ? d.lessonsCompleted : [],
      lessonStars: d.lessonStars && typeof d.lessonStars === 'object' ? d.lessonStars : {},
      achievements: Array.isArray(d.achievements) ? d.achievements : [],
      isLocalGuest: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Atomically claims a permanent unique username and creates a clean player profile + leaderboard entry.
 * Starting stats are strictly fixed (rating 1000, all counters 0) so no client can inject forged points.
 */
export async function claimPermanentUsername(
  desiredUsername: string
): Promise<PlayerProfileData> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');

  const clean = desiredUsername.trim();
  const validationErr = sanitizeUsernameError(clean);
  if (validationErr) throw new Error(validationErr);

  const key = clean.toLowerCase();
  const available = await checkUsernameAvailable(clean);
  if (!available) {
    throw new Error(`"${clean}" is already taken. Try another username.`);
  }

  const fresh = createDefaultProfile(user.uid, clean, false);

  const batch = writeBatch(db);
  batch.set(doc(db, 'usernames', key), {
    ownerId: user.uid,
    displayUsername: clean,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'players', user.uid), {
    ownerId: user.uid,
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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'leaderboard', user.uid), {
    ownerId: user.uid,
    username: clean,
    rating: 1000,
    wins: 0,
    matchesPlayed: 0,
    lessonsCount: 0,
    starsTotal: 0,
    bestScore: 0,
    isPublic: true,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `players/${user.uid}`);
  }

  return fresh;
}

export async function syncProfileStats(profile: PlayerProfileData): Promise<void> {
  if (profile.isLocalGuest || !auth.currentUser) {
    saveLocalGuestProfile(profile);
    return;
  }

  const uid = auth.currentUser.uid;
  const clampedMatches = Math.min(100000, Math.max(0, Math.round(profile.matchesPlayed)));
  const clampedWins = Math.min(clampedMatches, Math.max(0, Math.round(profile.matchesWon)));
  const clampedRating = Math.min(5000, Math.max(0, Math.round(profile.rating)));
  const clampedBestScore = Math.min(100, Math.max(0, Math.round(profile.bestScore)));
  const clampedLessons = profile.lessonsCompleted.slice(0, 24);
  const clampedStars = Math.min(clampedLessons.length * 3, Math.max(0, Math.round(profile.starsTotal)));

  // Atomic batch keeps /players and /leaderboard strictly synchronized per Firestore rules getAfter()
  const batch = writeBatch(db);
  batch.update(doc(db, 'players', uid), {
    rankTitle: profile.rankTitle,
    xp: Math.min(1000000, Math.max(0, Math.round(profile.xp))),
    rating: clampedRating,
    matchesPlayed: clampedMatches,
    matchesWon: clampedWins,
    bestScore: clampedBestScore,
    bestCombo: Math.min(4, Math.max(0, Math.round(profile.bestCombo))),
    totalTriads: Math.min(1000000, Math.max(0, Math.round(profile.totalTriads))),
    bestMoveCount: Math.min(1000000, Math.max(0, Math.round(profile.bestMoveCount))),
    mistakeCount: Math.min(1000000, Math.max(0, Math.round(profile.mistakeCount))),
    blunderCount: Math.min(1000000, Math.max(0, Math.round(profile.blunderCount))),
    starsTotal: clampedStars,
    lessonsCompleted: clampedLessons,
    lessonStars: profile.lessonStars,
    achievements: profile.achievements.slice(0, 24),
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'leaderboard', uid), {
    rating: clampedRating,
    wins: clampedWins,
    matchesPlayed: clampedMatches,
    lessonsCount: clampedLessons.length,
    starsTotal: clampedStars,
    bestScore: clampedBestScore,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function createActiveMatch(
  profile: PlayerProfileData,
  difficulty: Difficulty
): Promise<string> {
  const id = `m_${Date.now()}`;
  if (profile.isLocalGuest || !auth.currentUser) {
    return id;
  }

  const uid = auth.currentUser.uid;
  const path = `players/${uid}/matches/${id}`;
  try {
    await setDoc(doc(db, 'players', uid, 'matches', id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
  return id;
}

export async function recordCompletedMatch(
  profile: PlayerProfileData,
  payload: {
    matchId?: string | null;
    difficulty: Difficulty;
    ruleMode: RuleMode;
    playerScore: number;
    rivalScore: number;
    outcome: 'win' | 'loss' | 'draw';
    bestCombo: number;
    bestMoves: number;
    inaccuracies: number;
    mistakes: number;
    blunders: number;
    totalMoves: number;
  }
): Promise<MatchSummaryRecord> {
  const id = payload.matchId || `m_${Date.now()}`;
  const summary: MatchSummaryRecord = {
    id,
    ownerId: profile.ownerId,
    status: 'completed',
    difficulty: payload.difficulty,
    ruleMode: 'alternating',
    playerScore: payload.playerScore,
    rivalScore: payload.rivalScore,
    outcome: payload.outcome,
    bestCombo: payload.bestCombo,
    bestMoves: payload.bestMoves,
    inaccuracies: payload.inaccuracies,
    mistakes: payload.mistakes,
    blunders: payload.blunders,
    totalMoves: payload.totalMoves,
    createdAtLabel: new Date().toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    }),
  };

  if (profile.isLocalGuest || !auth.currentUser) {
    saveLocalMatch(summary);
    return summary;
  }

  const uid = auth.currentUser.uid;
  const path = `players/${uid}/matches/${id}`;
  try {
    if (payload.matchId) {
      await updateDoc(doc(db, 'players', uid, 'matches', id), {
        status: 'completed',
        playerScore: Math.min(100, Math.max(0, payload.playerScore)),
        rivalScore: Math.min(100, Math.max(0, payload.rivalScore)),
        outcome: payload.outcome,
        bestCombo: Math.min(4, Math.max(0, payload.bestCombo)),
        bestMoves: Math.min(100, Math.max(0, payload.bestMoves)),
        inaccuracies: Math.min(100, Math.max(0, payload.inaccuracies)),
        mistakes: Math.min(100, Math.max(0, payload.mistakes)),
        blunders: Math.min(100, Math.max(0, payload.blunders)),
        totalMoves: Math.min(100, Math.max(1, Math.round(payload.totalMoves))),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'players', uid, 'matches', id), {
        ownerId: uid,
        status: 'completed',
        difficulty: payload.difficulty,
        ruleMode: 'alternating',
        playerScore: Math.min(100, Math.max(0, payload.playerScore)),
        rivalScore: Math.min(100, Math.max(0, payload.rivalScore)),
        outcome: payload.outcome,
        bestCombo: Math.min(4, Math.max(0, payload.bestCombo)),
        bestMoves: Math.min(100, Math.max(0, payload.bestMoves)),
        inaccuracies: Math.min(100, Math.max(0, payload.inaccuracies)),
        mistakes: Math.min(100, Math.max(0, payload.mistakes)),
        blunders: Math.min(100, Math.max(0, payload.blunders)),
        totalMoves: Math.min(100, Math.max(1, Math.round(payload.totalMoves))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return summary;
}

/**
 * Sends a completed 100-move solo match replay to the authoritative server endpoint
 * for deterministic score, combo, XP, and rating verification before updating standings.
 */
export async function verifyAndSaveSoloMatch(
  profile: PlayerProfileData,
  payload: {
    matchId: string;
    difficulty: Difficulty;
    moves: Array<{ side: 'player' | 'rival'; index: number; letter: 'A' | 'B' | 'C' }>;
    bestMoves: number;
    inaccuracies: number;
    mistakes: number;
    blunders: number;
  }
): Promise<{ summary: MatchSummaryRecord; profile: PlayerProfileData }> {
  const user = auth.currentUser;
  if (!user || profile.isLocalGuest) {
    throw new Error('Sign in required to submit verified match results.');
  }

  const idToken = await user.getIdToken();
  const response = await fetch('/api/matches/solo/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : 'Server verification unavailable; leaderboard was not updated.'
    );
  }

  const rawSummary = data.summary as Record<string, unknown>;
  const rawProfile = data.profile as PlayerProfileData;

  const summary: MatchSummaryRecord = {
    id: String(rawSummary.matchId ?? payload.matchId),
    ownerId: user.uid,
    status: 'completed',
    difficulty: payload.difficulty,
    ruleMode: 'alternating',
    playerScore: Number(rawSummary.playerScore ?? 0),
    rivalScore: Number(rawSummary.rivalScore ?? 0),
    outcome: (rawSummary.outcome as 'win' | 'loss' | 'draw') ?? 'draw',
    bestCombo: Number(rawSummary.bestCombo ?? 0),
    bestMoves: Number(rawSummary.bestMoves ?? 0),
    inaccuracies: Number(rawSummary.inaccuracies ?? 0),
    mistakes: Number(rawSummary.mistakes ?? 0),
    blunders: Number(rawSummary.blunders ?? 0),
    totalMoves: Number(rawSummary.totalMoves ?? 100),
    createdAtLabel: new Date().toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    }),
  };

  return { summary, profile: { ...rawProfile, isLocalGuest: false } };
}

export async function fetchPlayerMatches(userId: string): Promise<MatchSummaryRecord[]> {
  if (!auth.currentUser || userId === 'local-guest') {
    return loadLocalMatches();
  }
  const path = `players/${userId}/matches`;
  try {
    const q = query(
      collection(db, 'players', userId, 'matches'),
      where('ownerId', '==', userId),
      limit(25)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const ts = d.createdAt?.toDate ? (d.createdAt.toDate() as Date) : null;
      return {
        id: docSnap.id,
        ownerId: d.ownerId,
        status: (d.status === 'active' ? 'active' : 'completed') as 'active' | 'completed',
        difficulty: d.difficulty as Difficulty,
        ruleMode: 'alternating' as RuleMode,
        playerScore: Number(d.playerScore ?? 0),
        rivalScore: Number(d.rivalScore ?? 0),
        outcome: (d.outcome ?? 'in_progress') as 'in_progress' | 'win' | 'loss' | 'draw',
        bestCombo: Number(d.bestCombo ?? 0),
        bestMoves: Number(d.bestMoves ?? 0),
        inaccuracies: Number(d.inaccuracies ?? 0),
        mistakes: Number(d.mistakes ?? 0),
        blunders: Number(d.blunders ?? 0),
        totalMoves: Number(d.totalMoves ?? 0),
        createdAtLabel: ts
          ? ts.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
          : 'Recent',
        _sortMs: ts ? ts.getTime() : 0,
      };
    });
    rows.sort((a, b) => b._sortMs - a._sortMs);
    return rows.map(({ _sortMs: _, ...rest }) => rest);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchLeaderboard(): Promise<LeaderboardRow[]> {
  if (!auth.currentUser) return [];
  const path = 'leaderboard';
  try {
    const q = query(
      collection(db, 'leaderboard'),
      where('isPublic', '==', true),
      limit(50)
    );
    const snap = await getDocs(q);
    const rows: LeaderboardRow[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        ownerId: d.ownerId,
        username: d.username,
        rating: Number(d.rating ?? 1000),
        wins: Number(d.wins ?? 0),
        matchesPlayed: Number(d.matchesPlayed ?? 0),
        lessonsCount: Number(d.lessonsCount ?? 0),
        starsTotal: Number(d.starsTotal ?? 0),
        bestScore: Number(d.bestScore ?? 0),
      };
    });
    rows.sort((a, b) => b.rating - a.rating || b.starsTotal - a.starsTotal);
    return rows.slice(0, 25);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
