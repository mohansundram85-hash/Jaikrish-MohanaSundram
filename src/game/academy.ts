import {
  createEmptyBoard,
  evaluateAllCandidates,
  evaluateCandidateMove,
  formatCoord,
  formatCoordIndex,
  rcToIndex,
} from './engine.ts';
import type { AcademyLesson, CellValue, Letter, Triad } from './types.ts';

export const ACADEMY_LESSONS: AcademyLesson[] = [
  // ---- TIER 1: FOUNDATION ----
  {
    id: 'foundation-1',
    order: 1,
    tier: 'Foundation',
    title: 'Your First ABC Line',
    subtitle: 'Score by completing three consecutive letters.',
    goalText: 'Place the missing letter to complete ABC horizontally for +1 point.',
    conceptSummary:
      'Every straight line of A-B-C or C-B-A scores 1 point. Check horizontally, vertically, and both diagonals.',
    setupCells: [
      { row: 4, col: 3, letter: 'A' },
      { row: 4, col: 4, letter: 'B' },
      { row: 1, col: 1, letter: 'A' },
      { row: 8, col: 8, letter: 'C' },
    ],
    evaluator: { type: 'min_score', minPoints: 1 },
    hints: [
      'Two letters of a scoring line are already touching in the middle of the board.',
      'Look at row 5 (R5), right after the B tile.',
      'Select letter C and click (R5, C6) to complete A-B-C.',
    ],
    solutionExplain:
      'C at (R5, C6) completes horizontal ABC along R5 (C4-C5-C6). Each completed triad rewards +1 point, and the turn always passes to your opponent.',
    xpReward: 40,
  },
  {
    id: 'foundation-2',
    order: 2,
    tier: 'Foundation',
    title: 'Reading Backwards: CBA',
    subtitle: 'Lines score in both forward and reverse order.',
    goalText: 'Complete a vertical CBA triad for +1 point.',
    conceptSummary:
      'C-B-A scores identically to A-B-C. Always read upward, downward, left, right, and diagonally.',
    setupCells: [
      { row: 2, col: 6, letter: 'C' },
      { row: 3, col: 6, letter: 'B' },
      { row: 7, col: 1, letter: 'A' },
      { row: 7, col: 2, letter: 'A' },
      { row: 1, col: 8, letter: 'C' },
    ],
    evaluator: { type: 'min_score', minPoints: 1 },
    hints: [
      'Scan vertically along column 7 (C7).',
      'There is a C above a B on column 7 — you need the third letter below the B.',
      'Place A at (R5, C7) to finish vertical C-B-A.',
    ],
    solutionExplain:
      'A at (R5, C7) finishes vertical CBA from (R3, C7) down to (R5, C7). Reverse lines are easy to miss if you only scan for ABC.',
    xpReward: 40,
  },
  {
    id: 'foundation-3',
    order: 3,
    tier: 'Foundation',
    title: 'The Diagonal Bridge',
    subtitle: 'Spot hidden B gaps across diagonals.',
    goalText: 'Fill the hollow diagonal bridge to score +1 point.',
    conceptSummary:
      'Whenever A and C sit diagonally with exactly one empty square between them, placing B in the center scores immediately.',
    setupCells: [
      { row: 2, col: 2, letter: 'A' },
      { row: 4, col: 4, letter: 'C' },
      { row: 6, col: 2, letter: 'B' },
      { row: 2, col: 7, letter: 'B' },
      { row: 8, col: 5, letter: 'A' },
    ],
    evaluator: { type: 'min_score', minPoints: 1 },
    hints: [
      'Look along the main diagonal running down and right from (R3, C3).',
      'An A and a C have one empty square trapped right between them.',
      'Place B at (R4, C4) to bridge A and C diagonally.',
    ],
    solutionExplain:
      'B at (R4, C4) bridges A at (R3, C3) and C at (R5, C5) along the diagonal. Diagonal bridges are the #1 source of surprise points.',
    xpReward: 50,
  },

  // ---- TIER 2: TACTICS ----
  {
    id: 'tactics-1',
    order: 4,
    tier: 'Tactics',
    title: 'The Double Intersection',
    subtitle: 'Score two triads with a single letter.',
    goalText: 'Find the single move that scores at least +2 points at once.',
    conceptSummary:
      'One placement can sit at the crossing of two lines. Placing B between two separate A-C pairs doubles your reward immediately.',
    setupCells: [
      { row: 4, col: 3, letter: 'A' },
      { row: 4, col: 5, letter: 'C' },
      { row: 3, col: 4, letter: 'C' },
      { row: 5, col: 4, letter: 'A' },
      { row: 1, col: 1, letter: 'A' },
      { row: 1, col: 2, letter: 'B' },
    ],
    evaluator: { type: 'min_score', minPoints: 2 },
    hints: [
      'There is a tempting +1 move on row 2, but a bigger crossing waits in the center.',
      'Look at (R5, C5) where a horizontal A_C and vertical C_A meet.',
      'Place B at (R5, C5) to score both ABC and CBA simultaneously (+2).',
    ],
    solutionExplain:
      'Don’t grab the first +1 you see! B at (R5, C5) completes both horizontal ABC and vertical CBA at the exact same moment for +2 points.',
    xpReward: 65,
  },
  {
    id: 'tactics-2',
    order: 5,
    tier: 'Tactics',
    title: 'Keep Your Guard Up',
    subtitle: 'Place safely without handing over a free point.',
    goalText: 'Place any letter in the center area (R4–R6, C4–C6) or anywhere with ZERO gifts.',
    conceptSummary:
      'When no score is available, discipline wins. Avoid placing B beside a single A or C, and avoid leaving an A _ C hollow gap.',
    setupCells: [
      { row: 3, col: 3, letter: 'A' },
      { row: 3, col: 6, letter: 'C' },
      { row: 6, col: 3, letter: 'C' },
      { row: 6, col: 6, letter: 'A' },
      { row: 4, col: 4, letter: 'A' },
      { row: 4, col: 5, letter: 'C' },
    ],
    evaluator: { type: 'safe_move', mustBeZeroGifts: true },
    hints: [
      'Avoid dropping B next to any lone A or C, because it lets your opponent finish the line.',
      'Notice that dropping A or C near existing A/C tiles with a 1-box gap creates a hollow B bridge!',
      'Safe quiet squares near the edges (like A at (R1, C1) or C at (R9, C9)) leave zero threats.',
    ],
    solutionExplain:
      'Every safe placement protects your scoreline. Before clicking, always ask: "If I put this letter here, can my opponent complete ABC or CBA on the next turn?"',
    xpReward: 65,
  },
  {
    id: 'tactics-3',
    order: 6,
    tier: 'Tactics',
    title: 'Corner Endpoint Strike',
    subtitle: 'One A or C can finish two crossing rays.',
    goalText: 'Score +2 points using an A or C — not a B!',
    conceptSummary:
      'Beginners only look for B intersections, but an A or C placed at the shared corner of two B-C or B-A rays scores +2 just as well.',
    setupCells: [
      { row: 3, col: 3, letter: 'B' },
      { row: 3, col: 4, letter: 'C' },
      { row: 4, col: 2, letter: 'B' },
      { row: 5, col: 2, letter: 'C' },
      { row: 7, col: 7, letter: 'A' },
      { row: 7, col: 8, letter: 'B' },
    ],
    evaluator: { type: 'min_score', minPoints: 2 },
    hints: [
      'Two separate B-C lines point straight toward the same empty square.',
      'Inspect (R4, C3) in the upper-left quadrant.',
      'Place A at (R4, C3) to finish horizontal ABC and vertical ABC together (+2).',
    ],
    solutionExplain:
      'A at (R4, C3) serves as the starting A for both row 4 (A-B-C) and column 3 (A-B-C). Endpoint forks are lethal.',
    xpReward: 75,
  },

  // ---- TIER 3: STRATEGY ----
  {
    id: 'strategy-1',
    order: 7,
    tier: 'Strategy',
    title: 'The Triple Fork',
    subtitle: 'One decisive letter claims three lines at once.',
    goalText: 'Find the single move that scores +3 points in one turn.',
    conceptSummary:
      'In tight positions, one center B can complete horizontal, vertical, and diagonal triads simultaneously. Train your eye to scan all 4 axes.',
    setupCells: [
      { row: 4, col: 3, letter: 'A' },
      { row: 4, col: 5, letter: 'C' },
      { row: 3, col: 4, letter: 'A' },
      { row: 5, col: 4, letter: 'C' },
      { row: 3, col: 3, letter: 'C' },
      { row: 5, col: 5, letter: 'A' },
      { row: 1, col: 7, letter: 'A' },
      { row: 1, col: 8, letter: 'B' },
    ],
    evaluator: { type: 'min_score', minPoints: 3 },
    hints: [
      'Three separate A_C / C_A bridges cross at a single center cell.',
      'Focus straight on (R5, C5) and count horizontal, vertical, and diagonal pairs.',
      'Play B at (R5, C5) for a massive +3 strike.',
    ],
    solutionExplain:
      'B at (R5, C5) simultaneously completes horizontal ABC, vertical ABC, and diagonal CBA for +3 points — a classic three-axis intersection.',
    xpReward: 95,
  },
  {
    id: 'strategy-2',
    order: 8,
    tier: 'Strategy',
    title: 'Defuse the Center Square',
    subtitle: 'Pick the ONE safe letter when two letters blunder.',
    goalText: 'Play on a square where choosing the right letter avoids giving away a triad.',
    conceptSummary:
      'Not all letters carry equal risk. On the exact same square, placing A might lose +1 while placing C stays completely safe.',
    setupCells: [
      { row: 4, col: 4, letter: 'A' },
      { row: 4, col: 2, letter: 'C' },
      { row: 2, col: 4, letter: 'C' },
      { row: 6, col: 4, letter: 'A' },
      { row: 3, col: 5, letter: 'B' },
      { row: 5, col: 3, letter: 'B' },
    ],
    evaluator: { type: 'exact_best', minPoints: 1 },
    hints: [
      'Before playing defensively, check if an immediate 1-point completion exists on row 5.',
      'Look along row 5 near column 7 (C7) for a C-B-_ pattern, or check the hollow bridges.',
      'Play A at (R5, C7) to score +1 safely with zero gifts handed to your opponent.',
    ],
    solutionExplain:
      'Always scan scoring threats before shifting to defense! A at (R5, C7) claims the +1 immediately without exposing a new threat.',
    xpReward: 95,
  },
  {
    id: 'strategy-3',
    order: 9,
    tier: 'Strategy',
    title: 'Four-Way Priority',
    subtitle: 'Pick the highest-value crossing over a decoy.',
    goalText: 'Score at least +3 points by ignoring the smaller +1 and +2 decoys.',
    conceptSummary:
      'Strong players compare ALL scoring lines before moving. Grabbing a +1 first can delay a +4 cluster sitting right in the center.',
    setupCells: [
      { row: 2, col: 2, letter: 'A' },
      { row: 2, col: 3, letter: 'B' },
      { row: 5, col: 5, letter: 'B' },
      { row: 5, col: 6, letter: 'A' },
      { row: 4, col: 4, letter: 'B' },
      { row: 3, col: 4, letter: 'A' },
      { row: 6, col: 4, letter: 'B' },
      { row: 7, col: 4, letter: 'A' },
      { row: 4, col: 5, letter: 'B' },
      { row: 3, col: 6, letter: 'A' },
    ],
    evaluator: { type: 'min_score', minPoints: 3 },
    hints: [
      'Count how many B-A rays converge on the exact same empty C square near the center.',
      'Check (R6, C5) carefully along vertical, horizontal, and diagonal lines.',
      'Play C at (R6, C5) to trigger a rare +4 strike across four converging CBA rays.',
    ],
    solutionExplain:
      'C at (R6, C5) triggers FOUR converging B-A rays simultaneously — vertical up, vertical down, horizontal right, and diagonal up-right — for +4 points!',
    xpReward: 110,
  },

  // ---- TIER 4: MASTER ----
  {
    id: 'master-1',
    order: 10,
    tier: 'Master',
    title: 'The Four-Axis Masterpiece',
    subtitle: 'Complete all four directions with one tile.',
    goalText: 'Find the rare +4 move that completes horizontal, vertical, and BOTH diagonals.',
    conceptSummary:
      'The highest single-tile strike in ABC 100 is +4 — one letter bridging all four scoring axes at the same instant.',
    setupCells: [
      { row: 4, col: 3, letter: 'A' },
      { row: 4, col: 5, letter: 'C' },
      { row: 3, col: 4, letter: 'A' },
      { row: 5, col: 4, letter: 'C' },
      { row: 3, col: 3, letter: 'A' },
      { row: 5, col: 5, letter: 'C' },
      { row: 3, col: 5, letter: 'C' },
      { row: 5, col: 3, letter: 'A' },
      { row: 1, col: 1, letter: 'A' },
      { row: 1, col: 2, letter: 'B' },
      { row: 8, col: 8, letter: 'C' },
      { row: 8, col: 7, letter: 'B' },
    ],
    evaluator: { type: 'min_score', minPoints: 4 },
    hints: [
      'Ignore the +1 temptations in the corners — a full compass star sits at the center.',
      'Count all four axes meeting at (R5, C5).',
      'Place B at (R5, C5) to score +4 across all four axes simultaneously.',
    ],
    solutionExplain:
      'B at (R5, C5) completes all four lines — horizontal ABC, vertical ABC, diagonal ↘ ABC, and diagonal ↙ CBA — for +4 points in one move.',
    xpReward: 140,
  },
  {
    id: 'master-2',
    order: 11,
    tier: 'Master',
    title: 'Precision Damage Control',
    subtitle: 'When forced to concede, minimize the reply.',
    goalText: 'Find a move that gives your opponent AT MOST +1 point on this tight board.',
    conceptSummary:
      'In winning endgames, you often avoid losing a 3-point fork by finding a calm 1-point concession instead.',
    setupCells: [
      { row: 0, col: 0, letter: 'A' },
      { row: 0, col: 2, letter: 'A' },
      { row: 0, col: 4, letter: 'C' },
      { row: 0, col: 6, letter: 'C' },
      { row: 0, col: 8, letter: 'A' },
      { row: 2, col: 0, letter: 'C' },
      { row: 2, col: 2, letter: 'A' },
      { row: 2, col: 4, letter: 'A' },
      { row: 2, col: 6, letter: 'C' },
      { row: 2, col: 8, letter: 'C' },
      { row: 4, col: 1, letter: 'B' },
      { row: 4, col: 4, letter: 'A' },
      { row: 4, col: 7, letter: 'B' },
      { row: 6, col: 2, letter: 'A' },
      { row: 6, col: 5, letter: 'C' },
      { row: 6, col: 8, letter: 'A' },
    ],
    evaluator: { type: 'avoid_blunder', maxGiftPoints: 0 },
    hints: [
      'First check row 3 for an existing A _ C bridge before defending blindly.',
      'Placing B at (R3, C6) scores +1 immediately and stays completely safe.',
      'Even if you prefer defense, avoid putting B beside lone A or C tiles in the middle.',
    ],
    solutionExplain:
      'Great defense starts by checking if you already have a safe scoring move. B at (R3, C6) claims +1 while keeping zero gifts open.',
    xpReward: 140,
  },
  {
    id: 'master-3',
    order: 12,
    tier: 'Master',
    title: 'Grandmaster Blindspot',
    subtitle: 'Spot the hidden reverse double behind the decoys.',
    goalText: 'Find the single best move on this dense 24-tile board.',
    conceptSummary:
      'Master players slow down on dense boards, ignore noisy decoys, and compare exact immediate points minus opponent counter-gifts.',
    setupCells: [
      { row: 1, col: 1, letter: 'A' },
      { row: 1, col: 2, letter: 'B' },
      { row: 1, col: 5, letter: 'C' },
      { row: 1, col: 6, letter: 'B' },
      { row: 2, col: 4, letter: 'A' },
      { row: 2, col: 7, letter: 'C' },
      { row: 3, col: 2, letter: 'B' },
      { row: 3, col: 4, letter: 'B' },
      { row: 3, col: 6, letter: 'A' },
      { row: 4, col: 1, letter: 'C' },
      { row: 4, col: 5, letter: 'B' },
      { row: 4, col: 7, letter: 'B' },
      { row: 5, col: 2, letter: 'A' },
      { row: 5, col: 3, letter: 'B' },
      { row: 5, col: 6, letter: 'C' },
      { row: 6, col: 1, letter: 'B' },
      { row: 6, col: 4, letter: 'C' },
      { row: 6, col: 7, letter: 'A' },
      { row: 7, col: 2, letter: 'C' },
      { row: 7, col: 5, letter: 'A' },
      { row: 7, col: 6, letter: 'B' },
      { row: 8, col: 3, letter: 'A' },
      { row: 8, col: 4, letter: 'B' },
      { row: 8, col: 7, letter: 'C' },
    ],
    evaluator: { type: 'exact_best' },
    hints: [
      'Multiple +1 moves exist — only one square scores higher while controlling the board.',
      'Check intersections near columns 4–6 in the lower half of the grid.',
      'Compare every candidate that completes more than one triad at once.',
    ],
    solutionExplain:
      'On dense boards, scanning systematically across every crossing finds the hidden highest-value move that casual players rush past.',
    xpReward: 180,
  },
];

export function buildLessonBoard(lesson: AcademyLesson): {
  board: CellValue[];
  triads: Triad[];
  triadKeys: Set<string>;
} {
  const board = createEmptyBoard();
  for (const s of lesson.setupCells) {
    board[rcToIndex(s.row, s.col)] = s.letter;
  }
  return { board, triads: [], triadKeys: new Set<string>() };
}

export interface LessonAttemptResult {
  passed: boolean;
  headline: string;
  explanation: string;
  pointsScored: number;
  bestIndex: number;
  bestLetter: Letter;
  giftTargetIndex: number | null;
  giftReplyLetter: Letter | null;
}

export function evaluateLessonAttempt(
  lesson: AcademyLesson,
  index: number,
  letter: Letter
): LessonAttemptResult {
  const { board, triadKeys } = buildLessonBoard(lesson);
  const all = evaluateAllCandidates(board, triadKeys);
  const best = all[0];
  const actual = evaluateCandidateMove(board, index, letter, triadKeys);

  const actualCoord = formatCoord(actual.row, actual.col);
  const bestCoord = formatCoord(best.row, best.col);
  const firstGift = actual.giftsCreated[0] ?? null;

  let passed = false;
  switch (lesson.evaluator.type) {
    case 'min_score':
      passed = actual.immediatePts >= lesson.evaluator.minPoints;
      break;
    case 'safe_move':
      passed =
        actual.totalGiftPoints === 0 &&
        (!lesson.evaluator.requireSpecificLetter ||
          letter === lesson.evaluator.requireSpecificLetter);
      break;
    case 'avoid_blunder':
      passed = actual.maxSingleGiftPoints <= lesson.evaluator.maxGiftPoints;
      break;
    case 'forced_sacrifice':
      passed = actual.maxSingleGiftPoints <= lesson.evaluator.maxReplyPoints;
      break;
    case 'exact_best':
      passed =
        actual.immediatePts >= best.immediatePts &&
        actual.maxSingleGiftPoints <= best.maxSingleGiftPoints;
      break;
  }

  if (passed) {
    return {
      passed: true,
      headline:
        actual.immediatePts >= 2
          ? `Solved with a +${actual.immediatePts} strike`
          : actual.immediatePts === 1
            ? `Solved: +1 triad completed`
            : 'Solved: Disciplined safe play',
      explanation: lesson.solutionExplain,
      pointsScored: actual.immediatePts,
      bestIndex: index,
      bestLetter: letter,
      giftTargetIndex: null,
      giftReplyLetter: null,
    };
  }

  // Build specific, honest, board-grounded coaching message
  let headline = 'Not the target move yet';
  let explanation = '';

  if (lesson.evaluator.type === 'min_score') {
    headline = `Only scored +${actual.immediatePts} (need +${lesson.evaluator.minPoints})`;
    explanation =
      `${letter} at ${actualCoord} scores ${actual.immediatePts}.` +
      (firstGift
        ? ` Worse, it lets your opponent play ${firstGift.replyLetter} at ${formatCoord(firstGift.targetRow, firstGift.targetCol)} for +${firstGift.points}.`
        : '') +
      ` Scan carefully for an empty cell completing ${lesson.evaluator.minPoints >= 2 ? 'multiple crossing lines' : 'ABC or CBA'}.`;
  } else if (lesson.evaluator.type === 'safe_move' || lesson.evaluator.type === 'avoid_blunder') {
    headline = 'That placement creates a threat';
    explanation = firstGift
      ? `${letter} at ${actualCoord} pairs with ${firstGift.anchorCells
          .filter((c) => c !== index)
          .slice(0, 2)
          .map((c) => `${board[c]} at ${formatCoordIndex(c)}`)
          .join(' and ')} — allowing ${firstGift.replyLetter} at ${formatCoord(firstGift.targetRow, firstGift.targetCol)} (${firstGift.patternLabel}) for +${firstGift.points}.`
      : `${letter} at ${actualCoord} is not safe here. Look for a calmer square.`;
  } else {
    headline = `Found +${actual.immediatePts}, better move exists`;
    explanation =
      actual.immediatePts < best.immediatePts
        ? `${letter} at ${actualCoord} only scores +${actual.immediatePts}, while the board holds a +${best.immediatePts} play. Keep scanning all four directions.`
        : firstGift
          ? `${letter} at ${actualCoord} allows ${firstGift.replyLetter} at ${formatCoord(firstGift.targetRow, firstGift.targetCol)} (+${firstGift.points}), whereas ${best.letter} at ${bestCoord} controls the reply better.`
          : `Compare all intersections carefully — there is a stronger move than ${letter} at ${actualCoord}.`;
  }

  return {
    passed: false,
    headline,
    explanation,
    pointsScored: actual.immediatePts,
    bestIndex: best.index,
    bestLetter: best.letter,
    giftTargetIndex: firstGift?.targetIndex ?? null,
    giftReplyLetter: firstGift?.replyLetter ?? null,
  };
}
