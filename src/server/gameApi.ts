import { computeNewAchievements, computeRankTitle } from '../game/achievements.ts';
import { findNewTriads, TOTAL_CELLS } from '../game/engine.ts';
import type {
  CellValue,
  Difficulty,
  Letter,
  PlayerProfileData,
  PlayerSide,
} from '../game/types.ts';

export class ApiHttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.code = code;
  }
}

export interface ServerRoomDoc {
  roomCode: string;
  hostId: string;
  hostUsername: string;
  guestId: string;
  guestUsername: string;
  status: 'waiting' | 'active' | 'finished' | 'cancelled';
  ruleMode: 'alternating';
  isPublic: boolean;
  board: string[];
  triadKeys: string[];
  triadOwners: Array<'host' | 'guest'>;
  hostScore: number;
  guestScore: number;
  turnSide: 'host' | 'guest';
  moveCount: number;
  lastMoveIndex: number;
  winnerSide: '' | 'host' | 'guest' | 'draw';
}

export interface MoveReceiptDoc {
  requestId: string;
  userId: string;
  index: number;
  letter: Letter;
  pointsScored: number;
  moveCount: number;
  nextTurnSide: 'host' | 'guest';
  status: 'active' | 'finished';
  winnerSide: '' | 'host' | 'guest' | 'draw';
}

export interface ServerMoveResponse {
  pointsScored: number;
  moveCount: number;
  nextTurnSide: 'host' | 'guest';
  status: 'active' | 'finished';
  winnerSide: '' | 'host' | 'guest' | 'draw';
  hostScore: number;
  guestScore: number;
  replayed: boolean;
}

export interface RoomMoveStore {
  getRoom: (roomCode: string) => Promise<ServerRoomDoc | null>;
  getReceipt: (roomCode: string, requestId: string) => Promise<MoveReceiptDoc | null>;
  saveMove: (
    roomCode: string,
    roomUpdate: Pick<
      ServerRoomDoc,
      | 'board'
      | 'triadKeys'
      | 'triadOwners'
      | 'hostScore'
      | 'guestScore'
      | 'turnSide'
      | 'moveCount'
      | 'lastMoveIndex'
      | 'status'
      | 'winnerSide'
    >,
    receipt: MoveReceiptDoc
  ) => void;
}

const ALLOWED_MOVE_KEYS = new Set(['index', 'letter', 'expectedMoveCount', 'requestId']);
const ALLOWED_SOLO_KEYS = new Set([
  'matchId',
  'difficulty',
  'moves',
  'bestMoves',
  'inaccuracies',
  'mistakes',
  'blunders',
]);

const REQUEST_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;
const MATCH_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function assertObjectWithAllowedKeys(
  body: unknown,
  allowedKeys: ReadonlySet<string>,
  label: string
): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiHttpError(400, 'INVALID_BODY', `${label} must be a JSON object.`);
  }
  const obj = body as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) {
      throw new ApiHttpError(
        400,
        'FORGED_FIELDS',
        `Field "${key}" is not accepted from the client.`
      );
    }
  }
  return obj;
}

function normalizeBoard(raw: unknown): CellValue[] {
  if (!Array.isArray(raw) || raw.length !== TOTAL_CELLS) {
    throw new ApiHttpError(500, 'INVALID_BOARD_STATE', 'Room board state is invalid.');
  }
  const board: CellValue[] = [];
  for (let i = 0; i < TOTAL_CELLS; i++) {
    const val = raw[i];
    if (val === '' || val === null) {
      board.push(null);
    } else if (val === 'A' || val === 'B' || val === 'C') {
      board.push(val);
    } else {
      throw new ApiHttpError(500, 'INVALID_BOARD_STATE', 'Room board contains an invalid value.');
    }
  }
  return board;
}

function assertSingleCellTransition(
  prevBoard: readonly CellValue[],
  nextBoardRaw: readonly string[],
  targetIndex: number,
  letter: Letter
): void {
  let changed = 0;
  for (let i = 0; i < TOTAL_CELLS; i++) {
    const prevStr = prevBoard[i] ?? '';
    const nextStr = nextBoardRaw[i];
    if (i === targetIndex) {
      if (prevStr !== '' || nextStr !== letter) {
        throw new ApiHttpError(409, 'INVALID_TRANSITION', 'Target square transition failed.');
      }
      changed++;
    } else if (prevStr !== nextStr) {
      throw new ApiHttpError(
        409,
        'BOARD_TAMPERED',
        'Previously played board squares must remain unchanged.'
      );
    }
  }
  if (changed !== 1) {
    throw new ApiHttpError(409, 'INVALID_TRANSITION', 'Exactly one cell must change per move.');
  }
}

export function validateMoveRequestBody(body: unknown): {
  index: number;
  letter: Letter;
  expectedMoveCount: number;
  requestId: string;
} {
  const obj = assertObjectWithAllowedKeys(body, ALLOWED_MOVE_KEYS, 'Move payload');
  const { index, letter, expectedMoveCount, requestId } = obj;

  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= TOTAL_CELLS) {
    throw new ApiHttpError(400, 'INVALID_CELL', 'Cell index must be an integer from 0 to 99.');
  }
  if (letter !== 'A' && letter !== 'B' && letter !== 'C') {
    throw new ApiHttpError(400, 'INVALID_LETTER', 'Letter must be exactly A, B, or C.');
  }
  if (
    typeof expectedMoveCount !== 'number' ||
    !Number.isInteger(expectedMoveCount) ||
    expectedMoveCount < 0 ||
    expectedMoveCount >= TOTAL_CELLS
  ) {
    throw new ApiHttpError(
      400,
      'INVALID_MOVE_COUNT',
      'expectedMoveCount must be an integer from 0 to 99.'
    );
  }
  if (typeof requestId !== 'string' || !REQUEST_ID_REGEX.test(requestId)) {
    throw new ApiHttpError(
      400,
      'INVALID_REQUEST_ID',
      'requestId must be 8–64 alphanumeric, dash, or underscore characters.'
    );
  }

  return { index, letter, expectedMoveCount, requestId };
}

/**
 * Authoritative room move handler executed inside a Firestore transaction.
 * Never trusts client-supplied scores, boards, triads, turn states, or winners.
 */
export async function processAuthoritativeRoomMove(params: {
  roomCodeRaw: string;
  userId: string;
  body: unknown;
  runTx: (fn: (store: RoomMoveStore) => Promise<ServerMoveResponse>) => Promise<ServerMoveResponse>;
}): Promise<ServerMoveResponse> {
  if (!params.userId) {
    throw new ApiHttpError(401, 'UNAUTHENTICATED', 'Valid Google Sign-In token required.');
  }
  const roomCode = params.roomCodeRaw.trim().toUpperCase();
  if (!ROOM_CODE_REGEX.test(roomCode)) {
    throw new ApiHttpError(400, 'INVALID_ROOM_CODE', 'Room code must be 6 letters or numbers.');
  }

  const req = validateMoveRequestBody(params.body);

  return params.runTx(async (store) => {
    const room = await store.getRoom(roomCode);
    if (!room) {
      throw new ApiHttpError(404, 'ROOM_NOT_FOUND', 'Game room not found.');
    }

    const isHost = room.hostId === params.userId;
    const isGuest = room.guestId === params.userId;
    if (!isHost && !isGuest) {
      throw new ApiHttpError(403, 'NOT_MEMBER', 'Only players in this room can make moves.');
    }

    // Idempotency check: safely replay duplicate HTTP retries without double-applying
    const existingReceipt = await store.getReceipt(roomCode, req.requestId);
    if (existingReceipt) {
      if (
        existingReceipt.userId !== params.userId ||
        existingReceipt.index !== req.index ||
        existingReceipt.letter !== req.letter
      ) {
        throw new ApiHttpError(
          409,
          'REQUEST_ID_CONFLICT',
          'requestId was already used for a different move.'
        );
      }
      return {
        pointsScored: existingReceipt.pointsScored,
        moveCount: existingReceipt.moveCount,
        nextTurnSide: existingReceipt.nextTurnSide,
        status: existingReceipt.status,
        winnerSide: existingReceipt.winnerSide,
        hostScore: room.hostScore,
        guestScore: room.guestScore,
        replayed: true,
      };
    }

    if (room.status !== 'active') {
      throw new ApiHttpError(409, 'NOT_ACTIVE', 'This match is not active.');
    }
    if (room.ruleMode !== 'alternating') {
      throw new ApiHttpError(500, 'INVALID_RULE_MODE', 'Unsupported room rule mode.');
    }

    if (
      (room.turnSide === 'host' && !isHost) ||
      (room.turnSide === 'guest' && !isGuest)
    ) {
      throw new ApiHttpError(409, 'WRONG_TURN', 'It is not your turn.');
    }

    const board = normalizeBoard(room.board);
    const occupiedCount = board.reduce((acc, cell) => (cell === null ? acc : acc + 1), 0);
    if (
      !Number.isInteger(room.moveCount) ||
      room.moveCount < 0 ||
      room.moveCount >= TOTAL_CELLS ||
      occupiedCount !== room.moveCount
    ) {
      throw new ApiHttpError(500, 'INVALID_BOARD_STATE', 'Room move count is out of sync.');
    }

    if (room.moveCount !== req.expectedMoveCount) {
      throw new ApiHttpError(
        409,
        'STALE_MOVE',
        'The board updated before your move arrived. Please try again.'
      );
    }

    if (board[req.index] !== null) {
      throw new ApiHttpError(409, 'CELL_OCCUPIED', 'That cell is already occupied.');
    }

    const existingTriadSet = new Set(room.triadKeys);
    if (
      existingTriadSet.size !== room.triadKeys.length ||
      room.triadKeys.length !== room.triadOwners.length ||
      room.hostScore + room.guestScore !== room.triadKeys.length
    ) {
      throw new ApiHttpError(
        500,
        'INVALID_TRIAD_STATE',
        'Existing triad records are inconsistent.'
      );
    }

    // Recompute ABC/CBA triads independently on the server across all 4 directions
    const newlyFormed = findNewTriads(board, req.index, req.letter, existingTriadSet);
    const nextBoard = board.map((cell, idx) =>
      idx === req.index ? req.letter : cell ?? ''
    );
    assertSingleCellTransition(board, nextBoard, req.index, req.letter);

    const nextTriadKeys = [...room.triadKeys, ...newlyFormed.map((m) => m.id)];
    const nextTriadOwners: Array<'host' | 'guest'> = [
      ...room.triadOwners,
      ...newlyFormed.map(() => room.turnSide),
    ];

    const nextHostScore =
      room.turnSide === 'host' ? room.hostScore + newlyFormed.length : room.hostScore;
    const nextGuestScore =
      room.turnSide === 'guest' ? room.guestScore + newlyFormed.length : room.guestScore;

    const nextMoveCount = room.moveCount + 1;
    // Strictly one turn = one letter; points NEVER grant an extra turn
    const nextTurnSide: 'host' | 'guest' = room.turnSide === 'host' ? 'guest' : 'host';
    const finished = nextMoveCount >= TOTAL_CELLS;
    const winnerSide: '' | 'host' | 'guest' | 'draw' = !finished
      ? ''
      : nextHostScore > nextGuestScore
        ? 'host'
        : nextGuestScore > nextHostScore
          ? 'guest'
          : 'draw';
    const status: 'active' | 'finished' = finished ? 'finished' : 'active';

    const receipt: MoveReceiptDoc = {
      requestId: req.requestId,
      userId: params.userId,
      index: req.index,
      letter: req.letter,
      pointsScored: newlyFormed.length,
      moveCount: nextMoveCount,
      nextTurnSide,
      status,
      winnerSide,
    };

    store.saveMove(
      roomCode,
      {
        board: nextBoard,
        triadKeys: nextTriadKeys,
        triadOwners: nextTriadOwners,
        hostScore: nextHostScore,
        guestScore: nextGuestScore,
        turnSide: nextTurnSide,
        moveCount: nextMoveCount,
        lastMoveIndex: req.index,
        status,
        winnerSide,
      },
      receipt
    );

    return {
      pointsScored: newlyFormed.length,
      moveCount: nextMoveCount,
      nextTurnSide,
      status,
      winnerSide,
      hostScore: nextHostScore,
      guestScore: nextGuestScore,
      replayed: false,
    };
  });
}

export interface SoloMoveEntry {
  side: PlayerSide;
  index: number;
  letter: Letter;
}

export interface VerifiedSoloSummary {
  matchId: string;
  difficulty: Difficulty;
  playerScore: number;
  rivalScore: number;
  outcome: 'win' | 'loss' | 'draw';
  bestCombo: number;
  bestMoves: number;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
  totalMoves: number;
  xpEarned: number;
  ratingDelta: number;
}

export interface SoloVerifyStore {
  getProfile: (userId: string) => Promise<PlayerProfileData | null>;
  getMatchStatus: (userId: string, matchId: string) => Promise<'missing' | 'active' | 'completed'>;
  saveVerifiedSoloMatch: (
    userId: string,
    summary: VerifiedSoloSummary,
    nextProfile: PlayerProfileData
  ) => void;
}

function clampNonNegInt(val: unknown, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.min(max, Math.max(0, Math.round(val)));
}

/**
 * Deterministically replays all 100 moves of a solo match on the server to compute
 * authoritative scores, combo, outcome, XP, and rating delta.
 */
export function replayAndVerifySoloMatch(body: unknown): VerifiedSoloSummary {
  const obj = assertObjectWithAllowedKeys(body, ALLOWED_SOLO_KEYS, 'Solo match payload');
  const { matchId, difficulty, moves, bestMoves, inaccuracies, mistakes, blunders } = obj;

  if (typeof matchId !== 'string' || !MATCH_ID_REGEX.test(matchId)) {
    throw new ApiHttpError(400, 'INVALID_MATCH_ID', 'Invalid match identifier.');
  }
  if (difficulty !== 'gentle' && difficulty !== 'club' && difficulty !== 'master') {
    throw new ApiHttpError(400, 'INVALID_DIFFICULTY', 'Invalid difficulty tier.');
  }
  if (!Array.isArray(moves) || moves.length !== TOTAL_CELLS) {
    throw new ApiHttpError(
      400,
      'INCOMPLETE_MATCH',
      'Solo match verification requires exactly 100 alternating moves.'
    );
  }

  const board: CellValue[] = Array<CellValue>(TOTAL_CELLS).fill(null);
  const triadKeys = new Set<string>();
  let playerScore = 0;
  let rivalScore = 0;
  let bestCombo = 0;

  for (let moveIdx = 0; moveIdx < TOTAL_CELLS; moveIdx++) {
    const rawMove = moves[moveIdx];
    if (!rawMove || typeof rawMove !== 'object' || Array.isArray(rawMove)) {
      throw new ApiHttpError(400, 'INVALID_MOVE_LIST', `Invalid move at position ${moveIdx + 1}.`);
    }
    const m = rawMove as Partial<SoloMoveEntry>;
    const expectedSide: PlayerSide = moveIdx % 2 === 0 ? 'player' : 'rival';
    if (m.side !== expectedSide) {
      throw new ApiHttpError(
        400,
        'INVALID_TURN_ORDER',
        `Move ${moveIdx + 1} must belong to ${expectedSide}.`
      );
    }
    if (typeof m.index !== 'number' || !Number.isInteger(m.index) || m.index < 0 || m.index >= TOTAL_CELLS) {
      throw new ApiHttpError(400, 'INVALID_CELL', `Invalid board cell at move ${moveIdx + 1}.`);
    }
    if (m.letter !== 'A' && m.letter !== 'B' && m.letter !== 'C') {
      throw new ApiHttpError(400, 'INVALID_LETTER', `Invalid letter at move ${moveIdx + 1}.`);
    }
    if (board[m.index] !== null) {
      throw new ApiHttpError(400, 'DUPLICATE_CELL', `Cell ${m.index} was played more than once.`);
    }

    const formed = findNewTriads(board, m.index, m.letter, triadKeys);
    board[m.index] = m.letter;
    for (const triad of formed) {
      triadKeys.add(triad.id);
    }

    if (expectedSide === 'player') {
      playerScore += formed.length;
      if (formed.length > bestCombo) bestCombo = formed.length;
    } else {
      rivalScore += formed.length;
    }
  }

  const outcome: 'win' | 'loss' | 'draw' =
    playerScore > rivalScore ? 'win' : playerScore < rivalScore ? 'loss' : 'draw';

  const diffMult = difficulty === 'master' ? 1.45 : difficulty === 'club' ? 1.15 : 0.9;
  const ratingDelta =
    outcome === 'win'
      ? Math.round(18 * diffMult)
      : outcome === 'draw'
        ? 4
        : -Math.round(14 / diffMult);
  const xpEarned = Math.round(
    (outcome === 'win' ? 120 : outcome === 'draw' ? 75 : 45) * diffMult + playerScore * 2
  );

  return {
    matchId,
    difficulty,
    playerScore,
    rivalScore,
    outcome,
    bestCombo: Math.min(4, bestCombo),
    bestMoves: clampNonNegInt(bestMoves, 50),
    inaccuracies: clampNonNegInt(inaccuracies, 50),
    mistakes: clampNonNegInt(mistakes, 50),
    blunders: clampNonNegInt(blunders, 50),
    totalMoves: TOTAL_CELLS,
    xpEarned,
    ratingDelta,
  };
}

export async function processVerifiedSoloMatch(params: {
  userId: string;
  body: unknown;
  runTx: (
    fn: (store: SoloVerifyStore) => Promise<{ summary: VerifiedSoloSummary; profile: PlayerProfileData }>
  ) => Promise<{ summary: VerifiedSoloSummary; profile: PlayerProfileData }>;
}): Promise<{ summary: VerifiedSoloSummary; profile: PlayerProfileData }> {
  if (!params.userId) {
    throw new ApiHttpError(401, 'UNAUTHENTICATED', 'Valid Google Sign-In token required.');
  }

  const summary = replayAndVerifySoloMatch(params.body);

  return params.runTx(async (store) => {
    const profile = await store.getProfile(params.userId);
    if (!profile) {
      throw new ApiHttpError(404, 'PROFILE_NOT_FOUND', 'Claim a permanent username first.');
    }

    const matchStatus = await store.getMatchStatus(params.userId, summary.matchId);
    if (matchStatus === 'completed') {
      throw new ApiHttpError(
        409,
        'MATCH_ALREADY_COMPLETED',
        'This match has already been verified and locked.'
      );
    }

    const nextProfile: PlayerProfileData = {
      ...profile,
      xp: Math.min(1000000, profile.xp + summary.xpEarned),
      rating: Math.min(5000, Math.max(400, profile.rating + summary.ratingDelta)),
      matchesPlayed: Math.min(100000, profile.matchesPlayed + 1),
      matchesWon: Math.min(
        100000,
        profile.matchesWon + (summary.outcome === 'win' ? 1 : 0)
      ),
      bestScore: Math.max(profile.bestScore, summary.playerScore),
      bestCombo: Math.min(4, Math.max(profile.bestCombo, summary.bestCombo)),
      totalTriads: Math.min(1000000, profile.totalTriads + summary.playerScore),
      bestMoveCount: Math.min(1000000, profile.bestMoveCount + summary.bestMoves),
      mistakeCount: Math.min(1000000, profile.mistakeCount + summary.mistakes),
      blunderCount: Math.min(1000000, profile.blunderCount + summary.blunders),
    };
    nextProfile.rankTitle = computeRankTitle(
      nextProfile.xp,
      nextProfile.lessonsCompleted.length
    );
    nextProfile.achievements = computeNewAchievements(nextProfile, {
      lastMatchOutcome: summary.outcome,
      lastMatchDifficulty: summary.difficulty,
      lastMatchBlunders: summary.blunders,
      lastMatchCombo: summary.bestCombo,
      lastMatchTriads: summary.playerScore,
    });

    store.saveVerifiedSoloMatch(params.userId, summary, nextProfile);
    return { summary, profile: nextProfile };
  });
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return function checkLimit(key: string, now = Date.now()): boolean {
    const existing = hits.get(key);
    if (!existing || now >= existing.resetAt) {
      hits.set(key, { count: 1, resetAt: now + options.windowMs });
      // Light cleanup to keep memory bounded
      if (hits.size > 5000) {
        for (const [k, v] of hits.entries()) {
          if (now >= v.resetAt) hits.delete(k);
        }
      }
      return true;
    }
    if (existing.count >= options.maxRequests) {
      return false;
    }
    existing.count++;
    return true;
  };
}
