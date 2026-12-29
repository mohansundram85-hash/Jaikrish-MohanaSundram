import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { findNewTriads, TOTAL_CELLS } from '../game/engine';
import type { CellValue, GameRoomData, Letter } from '../game/types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

function parseRoomDoc(data: Record<string, unknown>): GameRoomData {
  const rawBoard = Array.isArray(data.board) ? data.board : [];
  const board: CellValue[] = Array.from({ length: TOTAL_CELLS }, (_, idx) => {
    const val = rawBoard[idx];
    return val === 'A' || val === 'B' || val === 'C' ? val : null;
  });

  const triadKeys = Array.isArray(data.triadKeys)
    ? data.triadKeys.filter((k): k is string => typeof k === 'string')
    : [];
  const triadOwners = Array.isArray(data.triadOwners)
    ? data.triadOwners.filter((o): o is 'host' | 'guest' => o === 'host' || o === 'guest')
    : [];

  return {
    roomCode: String(data.roomCode ?? ''),
    hostId: String(data.hostId ?? ''),
    hostUsername: String(data.hostUsername ?? ''),
    guestId: String(data.guestId ?? ''),
    guestUsername: String(data.guestUsername ?? ''),
    status: (data.status as GameRoomData['status']) ?? 'waiting',
    ruleMode: 'alternating',
    isPublic: Boolean(data.isPublic),
    board,
    triadKeys,
    triadOwners,
    hostScore: Number(data.hostScore ?? 0),
    guestScore: Number(data.guestScore ?? 0),
    turnSide: data.turnSide === 'guest' ? 'guest' : 'host',
    moveCount: Number(data.moveCount ?? 0),
    lastMoveIndex: Number(data.lastMoveIndex ?? -1),
    winnerSide:
      data.winnerSide === 'host' ||
      data.winnerSide === 'guest' ||
      data.winnerSide === 'draw'
        ? data.winnerSide
        : '',
  };
}

export async function createGameRoom(
  hostUsername: string,
  isPublic = true
): Promise<GameRoomData> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in and claim a permanent username first.');

  // Pick a guaranteed unused 6-char room code
  let roomCode = generateRoomCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await getDoc(doc(db, 'rooms', roomCode));
    if (!existing.exists()) break;
    roomCode = generateRoomCode();
  }

  const emptyBoard = Array<string>(TOTAL_CELLS).fill('');
  const path = `rooms/${roomCode}`;
  try {
    await setDoc(doc(db, 'rooms', roomCode), {
      roomCode,
      hostId: user.uid,
      hostUsername,
      guestId: '',
      guestUsername: '',
      status: 'waiting',
      ruleMode: 'alternating',
      isPublic,
      board: emptyBoard,
      triadKeys: [],
      triadOwners: [],
      hostScore: 0,
      guestScore: 0,
      turnSide: 'host',
      moveCount: 0,
      lastMoveIndex: -1,
      winnerSide: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    roomCode,
    hostId: user.uid,
    hostUsername,
    guestId: '',
    guestUsername: '',
    status: 'waiting',
    ruleMode: 'alternating',
    isPublic,
    board: Array<CellValue>(TOTAL_CELLS).fill(null),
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

export async function listWaitingRooms(): Promise<GameRoomData[]> {
  if (!auth.currentUser) return [];
  const path = 'rooms';
  try {
    const q = query(
      collection(db, 'rooms'),
      where('isPublic', '==', true),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => parseRoomDoc(d.data()))
      .filter((r) => r.status === 'waiting' || r.hostId === auth.currentUser?.uid || r.guestId === auth.currentUser?.uid)
      .slice(0, 20);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface RoomJoinUpdatePayload {
  guestId: string;
  guestUsername: string;
  status: 'active';
}

export interface RoomJoinTransactionContext {
  getRoom: (roomCode: string) => Promise<GameRoomData | null>;
  updateRoom: (roomCode: string, payload: RoomJoinUpdatePayload) => void;
}

/**
 * Pure join validator executed against the latest room snapshot inside a
 * Firestore transaction. Enforces 2-player maximum and prevents two players
 * from claiming the same final guest slot simultaneously.
 */
export function computeValidatedRoomJoin(
  latestRoom: GameRoomData,
  params: { userId: string; guestUsername: string }
): { room: GameRoomData; update: RoomJoinUpdatePayload | null } {
  const { userId, guestUsername } = params;
  if (!userId || typeof userId !== 'string') {
    throw new RoomMoveError('UNAUTHENTICATED', 'Sign in required to join a room.');
  }
  if (!/^[A-Z0-9]{6}$/.test(latestRoom.roomCode)) {
    throw new RoomMoveError('INVALID_ROOM_CODE', 'Room code must be 6 letters or numbers.');
  }

  // Existing host or guest may safely re-enter their own room without modifying it
  if (latestRoom.hostId === userId || latestRoom.guestId === userId) {
    return { room: latestRoom, update: null };
  }

  if (latestRoom.status !== 'waiting' || latestRoom.guestId !== '') {
    throw new RoomMoveError(
      'NOT_ACTIVE',
      'That room is already full, active, or finished.'
    );
  }

  const cleanName = guestUsername.trim();
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanName)) {
    throw new RoomMoveError(
      'INVALID_BOARD_STATE',
      'A valid permanent username is required to join a room.'
    );
  }

  const update: RoomJoinUpdatePayload = {
    guestId: userId,
    guestUsername: cleanName,
    status: 'active',
  };

  return {
    room: { ...latestRoom, ...update },
    update,
  };
}

/**
 * Shared atomic room-join executor used by both Firestore runTransaction and unit tests.
 */
export async function executeRoomJoinTransaction(
  params: { roomCode: string; userId: string; guestUsername: string },
  runTx: (fn: (tx: RoomJoinTransactionContext) => Promise<GameRoomData>) => Promise<GameRoomData>
): Promise<GameRoomData> {
  const code = params.roomCode.trim().toUpperCase();
  if (!params.userId) {
    throw new RoomMoveError('UNAUTHENTICATED', 'Sign in and claim a permanent username first.');
  }
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    throw new RoomMoveError('INVALID_ROOM_CODE', 'Room code must be 6 letters or numbers.');
  }

  return runTx(async (tx) => {
    const latestRoom = await tx.getRoom(code);
    if (!latestRoom) {
      throw new RoomMoveError('ROOM_NOT_FOUND', `No room found with code ${code}.`);
    }
    const { room, update } = computeValidatedRoomJoin(latestRoom, {
      userId: params.userId,
      guestUsername: params.guestUsername,
    });
    if (update) {
      tx.updateRoom(code, update);
    }
    return room;
  });
}

function mapClientTransactionError(err: unknown, fallback: string): RoomMoveError {
  if (err instanceof RoomMoveError) {
    return err;
  }
  const code = (err as { code?: string })?.code ?? '';
  const msg = err instanceof Error ? err.message : String(err);
  if (code === 'permission-denied' || msg.includes('permission-denied') || msg.includes('PERMISSION_DENIED')) {
    return new RoomMoveError(
      'NOT_MEMBER',
      'Action rejected by Firestore security rules. Please sync the room and try again.'
    );
  }
  if (code === 'aborted' || code === 'failed-precondition' || msg.includes('aborted') || msg.includes('contention')) {
    return new RoomMoveError(
      'STALE_MOVE',
      'Another player updated the room at the same moment. Please try again.'
    );
  }
  if (code === 'unavailable' || msg.toLowerCase().includes('offline') || msg.toLowerCase().includes('network')) {
    return new RoomMoveError(
      'INVALID_BOARD_STATE',
      'Network error while saving to Firestore. Please check your connection and retry.'
    );
  }
  return new RoomMoveError('INVALID_BOARD_STATE', fallback);
}

export async function joinGameRoom(
  rawCode: string,
  guestUsername: string
): Promise<GameRoomData> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in and claim a permanent username first.');

  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    throw new Error('Room code must be 6 letters or numbers.');
  }

  try {
    return await executeRoomJoinTransaction(
      { roomCode: code, userId: user.uid, guestUsername },
      async (fn) =>
        runTransaction(db, async (tx) => {
          const roomRef = doc(db, 'rooms', code);
          return fn({
            getRoom: async () => {
              const snap = await tx.get(roomRef);
              if (!snap.exists()) return null;
              return parseRoomDoc(snap.data());
            },
            updateRoom: (_roomCode, payload) => {
              tx.update(roomRef, {
                guestId: payload.guestId,
                guestUsername: payload.guestUsername,
                status: payload.status,
                updatedAt: serverTimestamp(),
              });
            },
          });
        })
    );
  } catch (error) {
    throw mapClientTransactionError(error, 'Could not join room right now. Please try again.');
  }
}

export function subscribeToRoom(
  roomCode: string,
  onUpdate: (room: GameRoomData | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const code = roomCode.trim().toUpperCase();
  const path = `rooms/${code}`;
  return onSnapshot(
    doc(db, 'rooms', code),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(parseRoomDoc(snap.data()));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export type RoomMoveErrorCode =
  | 'UNAUTHENTICATED'
  | 'INVALID_ROOM_CODE'
  | 'ROOM_NOT_FOUND'
  | 'NOT_ACTIVE'
  | 'NOT_MEMBER'
  | 'WRONG_TURN'
  | 'INVALID_LETTER'
  | 'INVALID_CELL'
  | 'CELL_OCCUPIED'
  | 'STALE_MOVE'
  | 'INVALID_BOARD_STATE'
  | 'DUPLICATE_SUBMISSION';

export class RoomMoveError extends Error {
  readonly code: RoomMoveErrorCode;

  constructor(code: RoomMoveErrorCode, message: string) {
    super(message);
    this.name = 'RoomMoveError';
    this.code = code;
  }
}

export interface RoomMoveResult {
  pointsScored: number;
  moveCount: number;
  nextTurnSide: 'host' | 'guest';
  status: 'active' | 'finished';
  winnerSide: '' | 'host' | 'guest' | 'draw';
}

export interface RoomMoveUpdatePayload {
  board: string[];
  triadKeys: string[];
  triadOwners: Array<'host' | 'guest'>;
  hostScore: number;
  guestScore: number;
  turnSide: 'host' | 'guest';
  moveCount: number;
  lastMoveIndex: number;
  status: 'active' | 'finished';
  winnerSide: '' | 'host' | 'guest' | 'draw';
}

export interface ValidatedRoomMove {
  update: RoomMoveUpdatePayload;
  result: RoomMoveResult;
}

const activeMoveLocks = new Set<string>();

/**
 * Pure move validator & state transition builder executed against the latest
 * room snapshot read inside a Firestore transaction.
 * Strictly enforces: one turn = one letter; points = rewards only, zero extra turns.
 */
export function computeValidatedRoomMove(
  latestRoom: GameRoomData,
  params: {
    userId: string;
    index: number;
    letter: unknown;
    expectedMoveCount: number;
  }
): ValidatedRoomMove {
  const { userId, index, letter, expectedMoveCount } = params;

  if (!userId || typeof userId !== 'string') {
    throw new RoomMoveError('UNAUTHENTICATED', 'Sign in required to submit a move.');
  }
  if (!/^[A-Z0-9]{6}$/.test(latestRoom.roomCode)) {
    throw new RoomMoveError('INVALID_ROOM_CODE', 'Invalid room code.');
  }
  if (latestRoom.status !== 'active') {
    throw new RoomMoveError('NOT_ACTIVE', 'This match is not active.');
  }
  if (latestRoom.ruleMode !== 'alternating') {
    throw new RoomMoveError('INVALID_BOARD_STATE', 'Unsupported room rule mode.');
  }

  const isHost = latestRoom.hostId === userId;
  const isGuest = latestRoom.guestId === userId;
  if (!isHost && !isGuest) {
    throw new RoomMoveError('NOT_MEMBER', 'Only players in this room can make moves.');
  }
  if (
    (latestRoom.turnSide === 'host' && !isHost) ||
    (latestRoom.turnSide === 'guest' && !isGuest)
  ) {
    throw new RoomMoveError('WRONG_TURN', 'Wait for your turn before placing a letter.');
  }

  if (letter !== 'A' && letter !== 'B' && letter !== 'C') {
    throw new RoomMoveError('INVALID_LETTER', 'Choose exactly one letter: A, B, or C.');
  }
  if (!Number.isInteger(index) || index < 0 || index >= TOTAL_CELLS) {
    throw new RoomMoveError('INVALID_CELL', 'Selected cell is outside the 10×10 board.');
  }

  if (!Array.isArray(latestRoom.board) || latestRoom.board.length !== TOTAL_CELLS) {
    throw new RoomMoveError('INVALID_BOARD_STATE', 'Room board state is invalid.');
  }

  if (
    !Number.isInteger(latestRoom.moveCount) ||
    latestRoom.moveCount < 0 ||
    latestRoom.moveCount >= TOTAL_CELLS
  ) {
    throw new RoomMoveError('INVALID_BOARD_STATE', 'Room move count is out of bounds.');
  }

  const occupiedCount = latestRoom.board.reduce(
    (count, cell) => (cell === null ? count : count + 1),
    0
  );
  if (occupiedCount !== latestRoom.moveCount) {
    throw new RoomMoveError(
      'INVALID_BOARD_STATE',
      'Room board is out of sync with the move count.'
    );
  }

  if (!Number.isInteger(expectedMoveCount) || latestRoom.moveCount !== expectedMoveCount) {
    throw new RoomMoveError(
      'STALE_MOVE',
      'The board updated before your move arrived. Please try again.'
    );
  }

  if (
    latestRoom.triadKeys.length !== latestRoom.triadOwners.length ||
    latestRoom.hostScore + latestRoom.guestScore !== latestRoom.triadKeys.length
  ) {
    throw new RoomMoveError(
      'INVALID_BOARD_STATE',
      'Room score data is out of sync with recorded triads.'
    );
  }

  if (latestRoom.board[index] !== null) {
    throw new RoomMoveError('CELL_OCCUPIED', 'That cell is already occupied.');
  }

  // Recompute newly completed ABC/CBA triads using existing engine logic (deduped via canonical keys)
  const existingKeys = new Set(latestRoom.triadKeys);
  const formed = findNewTriads(latestRoom.board, index, letter, existingKeys);

  const nextBoard = latestRoom.board.map((c, idx) =>
    idx === index ? letter : c ?? ''
  );
  const nextTriadKeys = [...latestRoom.triadKeys, ...formed.map((m) => m.id)];
  const nextTriadOwners: Array<'host' | 'guest'> = [
    ...latestRoom.triadOwners,
    ...formed.map(() => latestRoom.turnSide),
  ];

  const nextHostScore =
    latestRoom.turnSide === 'host'
      ? latestRoom.hostScore + formed.length
      : latestRoom.hostScore;
  const nextGuestScore =
    latestRoom.turnSide === 'guest'
      ? latestRoom.guestScore + formed.length
      : latestRoom.guestScore;

  const nextMoveCount = latestRoom.moveCount + 1;
  // Strictly alternate turns — scoring NEVER grants an extra turn
  const nextTurnSide: 'host' | 'guest' =
    latestRoom.turnSide === 'host' ? 'guest' : 'host';
  const finished = nextMoveCount >= TOTAL_CELLS;
  const winnerSide: '' | 'host' | 'guest' | 'draw' = !finished
    ? ''
    : nextHostScore > nextGuestScore
      ? 'host'
      : nextGuestScore > nextHostScore
        ? 'guest'
        : 'draw';

  const status: 'active' | 'finished' = finished ? 'finished' : 'active';

  return {
    update: {
      board: nextBoard,
      triadKeys: nextTriadKeys,
      triadOwners: nextTriadOwners,
      hostScore: nextHostScore,
      guestScore: nextGuestScore,
      turnSide: nextTurnSide,
      moveCount: nextMoveCount,
      lastMoveIndex: index,
      status,
      winnerSide,
    },
    result: {
      pointsScored: formed.length,
      moveCount: nextMoveCount,
      nextTurnSide,
      status,
      winnerSide,
    },
  };
}

export interface RoomTransactionContext {
  getRoom: (roomCode: string) => Promise<GameRoomData | null>;
  updateRoom: (roomCode: string, payload: RoomMoveUpdatePayload) => void;
}

/**
 * Shared atomic move executor used by both Firestore runTransaction and unit tests.
 * Prevents simultaneous submissions per room from the same client via an in-flight lock.
 */
export async function executeRoomMoveTransaction(
  params: {
    roomCode: string;
    userId: string;
    index: number;
    letter: unknown;
    expectedMoveCount: number;
  },
  runTx: (fn: (tx: RoomTransactionContext) => Promise<RoomMoveResult>) => Promise<RoomMoveResult>,
  lockSet: Set<string> = activeMoveLocks
): Promise<RoomMoveResult> {
  const code = params.roomCode.trim().toUpperCase();
  if (!params.userId) {
    throw new RoomMoveError('UNAUTHENTICATED', 'Sign in required to submit a move.');
  }
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    throw new RoomMoveError('INVALID_ROOM_CODE', 'Invalid room code.');
  }
  if (lockSet.has(code)) {
    throw new RoomMoveError(
      'DUPLICATE_SUBMISSION',
      'Your previous move is still being saved. Please wait.'
    );
  }

  lockSet.add(code);
  try {
    return await runTx(async (tx) => {
      const latestRoom = await tx.getRoom(code);
      if (!latestRoom) {
        throw new RoomMoveError('ROOM_NOT_FOUND', `No room found with code ${code}.`);
      }

      const validated = computeValidatedRoomMove(latestRoom, {
        userId: params.userId,
        index: params.index,
        letter: params.letter,
        expectedMoveCount: params.expectedMoveCount,
      });

      tx.updateRoom(code, validated.update);
      return validated.result;
    });
  } finally {
    lockSet.delete(code);
  }
}

function createMoveRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mv_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

const submittedMoveRequestIds = new Set<string>();

/**
 * Submits one move in an online room using an atomic Firestore Client SDK
 * runTransaction() backed by executeRoomMoveTransaction() and computeValidatedRoomMove().
 * Enforces signed-in membership, turn ownership, A/B/C only, empty cells,
 * stale-move rejection, duplicate-request protection, 4-axis ABC/CBA scoring
 * with zero extra turns, and move-100 completion under existing firestore.rules.
 *
 * Starter Tier note: Client transactions are rules-validated, not server-authoritative.
 */
export async function submitRoomMove(
  room: GameRoomData,
  index: number,
  letter: Letter,
  expectedMoveCount = room.moveCount,
  requestId = createMoveRequestId()
): Promise<RoomMoveResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new RoomMoveError('UNAUTHENTICATED', 'Sign in required to submit a move.');
  }

  const code = room.roomCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    throw new RoomMoveError('INVALID_ROOM_CODE', 'Invalid room code.');
  }

  const reqKey = `${code}:${requestId}`;
  if (submittedMoveRequestIds.has(reqKey)) {
    throw new RoomMoveError(
      'DUPLICATE_SUBMISSION',
      'That move request was already submitted.'
    );
  }

  try {
    const result = await executeRoomMoveTransaction(
      {
        roomCode: code,
        userId: user.uid,
        index,
        letter,
        expectedMoveCount,
      },
      async (fn) =>
        runTransaction(db, async (tx) => {
          const roomRef = doc(db, 'rooms', code);
          return fn({
            getRoom: async () => {
              const snap = await tx.get(roomRef);
              if (!snap.exists()) return null;
              return parseRoomDoc(snap.data());
            },
            updateRoom: (_roomCode, payload) => {
              tx.update(roomRef, {
                ...payload,
                updatedAt: serverTimestamp(),
              });
            },
          });
        })
    );
    if (submittedMoveRequestIds.size > 500) {
      submittedMoveRequestIds.clear();
    }
    submittedMoveRequestIds.add(reqKey);
    return result;
  } catch (error) {
    throw mapClientTransactionError(
      error,
      'Unable to save move right now. Wait for the board to sync and try again.'
    );
  }
}

export async function closeGameRoom(room: GameRoomData): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const path = `rooms/${room.roomCode}`;
  try {
    if (room.status === 'waiting' && room.hostId === user.uid) {
      await updateDoc(doc(db, 'rooms', room.roomCode), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
    } else if (room.status === 'active') {
      const winnerSide = room.hostId === user.uid ? 'guest' : 'host';
      await updateDoc(doc(db, 'rooms', room.roomCode), {
        status: 'finished',
        winnerSide,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
