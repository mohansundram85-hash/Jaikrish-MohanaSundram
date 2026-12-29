import {
  createEmptyBoard,
  evaluateAllCandidates,
  findImmediateThreats,
  findNewTriads,
  LETTERS,
  TOTAL_CELLS,
} from './engine.ts';
import type { CandidateMove, CellValue, Difficulty, Letter, PlayerSide, Triad } from './types.ts';

export type RobotDifficulty = 'easy' | 'medium' | 'hard';

export interface RobotProfile {
  id: RobotDifficulty;
  name: string;
  label: string;
  subtitle: string;
  description: string;
  highlights: string[];
  engineDifficulty: Difficulty;
}

export const ROBOT_PROFILES: Record<RobotDifficulty, RobotProfile> = {
  easy: {
    id: 'easy',
    name: 'ABC Rookie',
    label: 'EASY',
    subtitle: 'Beginner Robot',
    description:
      'Friendly starting opponent for learning the 100-box board, ABC/CBA patterns, and turn timing.',
    highlights: [
      'Makes mostly simple valid moves',
      'Spots basic ABC/CBA scoring chances',
      'Occasionally misses strategic threats',
    ],
    engineDifficulty: 'gentle',
  },
  medium: {
    id: 'medium',
    name: 'ABC Strategist',
    label: 'MEDIUM',
    subtitle: 'Smart Robot',
    description:
      'Balanced tactical opponent that takes immediate triads and actively avoids setting up your points.',
    highlights: [
      'Captures immediate scoring opportunities',
      'Blocks obvious counter-scoring gifts',
      'Uses center-control board positioning',
    ],
    engineDifficulty: 'club',
  },
  hard: {
    id: 'hard',
    name: 'ABC Master',
    label: 'HARD',
    subtitle: 'Advanced Robot',
    description:
      'Deep-evaluating rival that looks ahead across all four directions to maximize net triad value.',
    highlights: [
      'Looks ahead at opponent reply positions',
      'Prioritizes multi-axis ABC/CBA pressure',
      'Minimizes forced concessions fairly',
    ],
    engineDifficulty: 'master',
  },
};

export interface RobotMatchState {
  board: CellValue[];
  triads: Triad[];
  triadKeys: string[];
  playerScore: number;
  rivalScore: number;
  turn: PlayerSide;
  moveCount: number;
  lastMoveIndex: number | null;
  status: 'active' | 'finished';
  winner: '' | 'player' | 'rival' | 'draw';
}

export interface RobotMoveResult {
  nextState: RobotMatchState;
  pointsScored: number;
  triadsFormed: Triad[];
}

export function createInitialRobotMatch(): RobotMatchState {
  return {
    board: createEmptyBoard(),
    triads: [],
    triadKeys: [],
    playerScore: 0,
    rivalScore: 0,
    turn: 'player',
    moveCount: 0,
    lastMoveIndex: null,
    status: 'active',
    winner: '',
  };
}

/**
 * Pure strategic move selector for all three robot difficulty tiers.
 * Uses only public board state and existing game-engine evaluation helpers.
 * Never mutates board state or scores directly.
 */
export function selectRobotMove(
  board: readonly CellValue[],
  existingTriadKeys: ReadonlySet<string>,
  difficulty: RobotDifficulty,
  rng: () => number = Math.random
): CandidateMove | null {
  if (!Array.isArray(board) || board.length !== TOTAL_CELLS) {
    return null;
  }

  const candidates = evaluateAllCandidates(board, existingTriadKeys);
  if (candidates.length === 0) return null;

  const scoring = candidates
    .filter((c) => c.immediatePts > 0)
    .sort((a, b) => b.immediatePts - a.immediatePts || b.evalScore - a.evalScore);

  const safe = candidates.filter((c) => c.giftsCreated.length === 0);

  if (difficulty === 'easy') {
    // Spots basic scoring ~65% of the time; otherwise plays a simple open move
    if (scoring.length > 0 && rng() < 0.65) {
      return scoring[0];
    }
    if (safe.length > 0 && rng() < 0.5) {
      const poolSize = Math.min(safe.length, 20);
      return safe[Math.floor(rng() * poolSize)];
    }
    const poolSize = Math.min(candidates.length, 32);
    return candidates[Math.floor(rng() * poolSize)];
  }

  if (difficulty === 'medium') {
    // Always takes immediate best triad if it does not concede an even bigger reply
    if (scoring.length > 0) {
      const netSorted = [...scoring].sort(
        (a, b) =>
          b.immediatePts - b.maxSingleGiftPoints - (a.immediatePts - a.maxSingleGiftPoints) ||
          b.evalScore - a.evalScore
      );
      if (netSorted[0].immediatePts >= netSorted[0].maxSingleGiftPoints) {
        return netSorted[0];
      }
    }
    if (safe.length > 0) {
      const poolSize = Math.min(safe.length, 8);
      return safe[Math.floor(rng() * poolSize)];
    }
    // Forced to give a point: choose lowest opponent reply gift
    return candidates[0];
  }

  // HARD — Bounded 1-ply lookahead evaluating immediate points minus opponent's strongest reply
  // across ALL empty squares and ALL 3 letters (horizontal, vertical, and both diagonals).
  const shortlist: CandidateMove[] = [];
  const seenKeys = new Set<string>();
  const addUnique = (list: CandidateMove[], cap: number) => {
    for (const c of list.slice(0, cap)) {
      const key = `${c.index}:${c.letter}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        shortlist.push(c);
      }
    }
  };
  addUnique(scoring, 10);
  addUnique(safe, 10);
  addUnique(candidates, 8);

  let bestMove = shortlist[0];
  let bestScore = -Infinity;

  for (const cand of shortlist) {
    const simBoard = board.slice();
    simBoard[cand.index] = cand.letter;

    const gained = findNewTriads(board, cand.index, cand.letter, existingTriadKeys);
    const nextKeys = new Set(existingTriadKeys);
    for (const g of gained) nextKeys.add(g.id);

    // Find opponent's strongest immediate reply across all 4 axes and A/B/C
    const oppThreats = findImmediateThreats(simBoard, nextKeys);
    const bestOppReply = oppThreats.length > 0 ? oppThreats[0].points : 0;
    const totalOppThreats = oppThreats.reduce((sum, t) => sum + t.points, 0);

    // Mild positional bias toward center control and preserving flexible lines
    const distFromCenter = Math.abs(cand.row - 4.5) + Math.abs(cand.col - 4.5);
    const posBonus = (9 - distFromCenter) * 0.015;

    const netScore =
      gained.length * 1.4 -
      bestOppReply * 1.35 -
      totalOppThreats * 0.08 +
      posBonus;

    if (netScore > bestScore) {
      bestScore = netScore;
      bestMove = cand;
    }
  }

  return bestMove;
}

/**
 * Validated single-move transition shared by both the human player and the robot
 * inside local Robot Mode. Recomputes scoring strictly through findNewTriads().
 * Enforces: 10×10 board, A/B/C only, empty cells only, exact turn ownership,
 * one turn switch per valid move, zero extra turns after scoring, and move-100 lock.
 */
export function applyValidatedRobotMatchMove(
  state: RobotMatchState,
  actor: PlayerSide,
  index: number,
  letter: unknown
): RobotMoveResult {
  if (state.status !== 'active' || state.moveCount >= TOTAL_CELLS) {
    throw new Error('This match is already completed.');
  }
  if (state.turn !== actor) {
    throw new Error(actor === 'rival' ? 'Robot can only move during its turn.' : 'Wait for your turn.');
  }
  if (!Number.isInteger(index) || index < 0 || index >= TOTAL_CELLS) {
    throw new Error('Selected square is outside the 10×10 board.');
  }
  if (letter !== 'A' && letter !== 'B' && letter !== 'C') {
    throw new Error('Only A, B, or C letters are allowed.');
  }
  if (state.board[index] !== null) {
    throw new Error('That square is already occupied.');
  }

  const validLetter: Letter = letter;
  const existingKeys = new Set(state.triadKeys);
  const nextMoveCount = state.moveCount + 1;
  const matches = findNewTriads(state.board, index, validLetter, existingKeys);

  const formed: Triad[] = matches.map((m) => ({
    id: m.id,
    cells: m.cells,
    letters: m.letters,
    owner: actor,
    moveNumber: nextMoveCount,
  }));

  const nextBoard = state.board.slice();
  nextBoard[index] = validLetter;

  const nextTriads = [...state.triads, ...formed];
  const nextTriadKeys = [...state.triadKeys, ...formed.map((t) => t.id)];
  const nextPlayerScore =
    actor === 'player' ? state.playerScore + formed.length : state.playerScore;
  const nextRivalScore =
    actor === 'rival' ? state.rivalScore + formed.length : state.rivalScore;

  // Exactly one turn switch per valid move — scoring NEVER grants an extra turn
  const nextTurn: PlayerSide = actor === 'player' ? 'rival' : 'player';
  const finished = nextMoveCount >= TOTAL_CELLS;
  const winner: RobotMatchState['winner'] = !finished
    ? ''
    : nextPlayerScore > nextRivalScore
      ? 'player'
      : nextRivalScore > nextPlayerScore
        ? 'rival'
        : 'draw';

  return {
    nextState: {
      board: nextBoard,
      triads: nextTriads,
      triadKeys: nextTriadKeys,
      playerScore: nextPlayerScore,
      rivalScore: nextRivalScore,
      turn: nextTurn,
      moveCount: nextMoveCount,
      lastMoveIndex: index,
      status: finished ? 'finished' : 'active',
      winner,
    },
    pointsScored: formed.length,
    triadsFormed: formed,
  };
}

export function isValidRobotLetter(val: unknown): val is Letter {
  return typeof val === 'string' && (LETTERS as readonly string[]).includes(val);
}
