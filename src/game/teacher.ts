import {
  countSafeMoves,
  evaluateAllCandidates,
  evaluateCandidateMove,
  findImmediateThreats,
  formatCoord,
  formatCoordIndex,
} from './engine';
import type {
  CellValue,
  HintData,
  Letter,
  MoveGrade,
  PlayerSide,
  TeacherAnalysis,
} from './types';

function pluralPts(n: number): string {
  return n === 1 ? '1 point' : `${n} points`;
}

function pluralTriads(n: number): string {
  return n === 1 ? '1 triad' : `${n} triads`;
}

/**
 * Generates a genuinely useful, board-aware tactical review of a real move.
 * Explains exact coordinates, missed ABC/CBA completions, and concrete opponent replies.
 */
export function analyzeMove(
  boardBefore: readonly CellValue[],
  triadKeysBefore: ReadonlySet<string>,
  placedIndex: number,
  placedLetter: Letter,
  side: PlayerSide,
  moveNumber: number
): TeacherAnalysis {
  const candidates = evaluateAllCandidates(boardBefore, triadKeysBefore);
  const bestMove = candidates[0];
  const actual = evaluateCandidateMove(
    boardBefore,
    placedIndex,
    placedLetter,
    triadKeysBefore
  );

  const safeMovesRemaining = countSafeMoves(boardBefore, triadKeysBefore);
  const scoringMoves = candidates.filter((c) => c.immediatePts > 0);
  const missedWin =
    scoringMoves.length > 0 && actual.immediatePts < scoringMoves[0].immediatePts
      ? scoringMoves[0]
      : null;

  const delta = Math.max(0, bestMove.evalScore - actual.evalScore);
  const actualCoord = formatCoord(actual.row, actual.col);
  const bestCoord = formatCoord(bestMove.row, bestMove.col);

  let grade: MoveGrade = 'Good';
  if (actual.immediatePts >= 2 && delta <= 0.15) {
    grade = 'Brilliant';
  } else if (delta <= 0.08 && actual.totalGiftPoints === bestMove.totalGiftPoints) {
    grade = 'Best';
  } else if (actual.immediatePts === 0 && actual.maxSingleGiftPoints >= 2) {
    grade = 'Blunder';
  } else if (missedWin && missedWin.immediatePts - actual.immediatePts >= 2) {
    grade = 'Blunder';
  } else if (actual.immediatePts === 0 && actual.totalGiftPoints >= 1 && bestMove.totalGiftPoints === 0) {
    grade = 'Mistake';
  } else if (missedWin && missedWin.immediatePts > actual.immediatePts) {
    grade = 'Mistake';
  } else if (delta >= 0.45) {
    grade = 'Inaccuracy';
  } else {
    grade = 'Good';
  }

  let headline = '';
  let explanation = '';

  const topGift = actual.giftsCreated[0] ?? null;

  if (actual.immediatePts >= 2 && delta <= 0.15) {
    const words = actual.immediateTriads.map((t) => t.letters).join(' + ');
    headline = `Multi-triad strike (+${actual.immediatePts})`;
    explanation =
      `${placedLetter} at ${actualCoord} completed ${words} simultaneously for ${pluralPts(actual.immediatePts)}` +
      (actual.totalGiftPoints === 0
        ? ' while leaving zero new threats for your opponent.'
        : `. It does open ${pluralPts(actual.totalGiftPoints)} elsewhere, though with the combo scored it remains the strongest play.`);
  } else if (missedWin) {
    const missedCoord = formatCoord(missedWin.row, missedWin.col);
    const missedWords = missedWin.immediateTriads.map((t) => t.letters).join(' and ');
    headline = `Missed +${missedWin.immediatePts} scoring move`;
    explanation =
      `${placedLetter} at ${actualCoord} scored ${actual.immediatePts}, but ${missedWin.letter} at ${missedCoord} would have completed ${missedWords} for ${pluralPts(missedWin.immediatePts)}.` +
      (topGift
        ? ` In addition, your move now allows ${topGift.replyLetter} at ${formatCoord(topGift.targetRow, topGift.targetCol)} (${topGift.patternLabel}).`
        : '');
  } else if (actual.immediatePts === 0 && topGift && bestMove.totalGiftPoints === 0) {
    const replyCoord = formatCoord(topGift.targetRow, topGift.targetCol);
    const anchorSummary = topGift.anchorCells
      .filter((idx) => idx !== placedIndex)
      .slice(0, 2)
      .map((idx) => `${boardBefore[idx]} at ${formatCoordIndex(idx)}`)
      .join(' and ');

    headline =
      actual.maxSingleGiftPoints >= 2
        ? `Handed over a ${actual.maxSingleGiftPoints}-point fork`
        : 'Gave your opponent a free triad';

    explanation =
      `Placing ${placedLetter} at ${actualCoord}` +
      (anchorSummary ? ` connects with ${anchorSummary}` : '') +
      `, letting your opponent play ${topGift.replyLetter} at ${replyCoord} to score ${topGift.triads.map((t) => t.letters).join(' + ')}` +
      ` (+${topGift.points}). Safer alternatives like ${bestMove.letter} at ${bestCoord} leave zero gifts.`;
  } else if (actual.immediatePts === 0 && safeMovesRemaining === 0) {
    if (actual.maxSingleGiftPoints <= bestMove.maxSingleGiftPoints) {
      headline = 'Best forced sacrifice';
      explanation = `No zero-gift moves remain on the board. ${placedLetter} at ${actualCoord} caps your opponent's best immediate reply at +${actual.maxSingleGiftPoints}.`;
    } else {
      headline = 'Costlier sacrifice than necessary';
      explanation = `Every remaining square gives up points, so damage control matters. ${placedLetter} at ${actualCoord} allows +${actual.maxSingleGiftPoints}, whereas ${bestMove.letter} at ${bestCoord} limits your opponent to +${bestMove.maxSingleGiftPoints}.`;
    }
  } else if (actual.immediatePts === 1) {
    const word = actual.immediateTriads[0]?.letters ?? 'ABC';
    headline = `Clean +1 ${word} triad`;
    explanation =
      `${placedLetter} at ${actualCoord} scored ${word} for 1 point` +
      (topGift
        ? `. Watch ${formatCoord(topGift.targetRow, topGift.targetCol)} — your opponent can reply with ${topGift.replyLetter} for +${topGift.points} on their turn.`
        : ' and created zero new gifts.');
  } else {
    headline = 'Disciplined safe placement';
    explanation = `${placedLetter} at ${actualCoord} leaves zero new ABC/CBA opportunities for your opponent. (${safeMovesRemaining} safe letter placements were available.)`;
  }

  return {
    moveNumber,
    side,
    actualMove: {
      index: placedIndex,
      row: actual.row,
      col: actual.col,
      letter: placedLetter,
      immediatePts: actual.immediatePts,
      giftsCreated: actual.giftsCreated,
      totalGiftPoints: actual.totalGiftPoints,
      evalScore: actual.evalScore,
    },
    bestMove,
    missedWin,
    grade,
    delta,
    headline,
    explanation,
    safeMovesRemaining,
    boardSnapshotBefore: boardBefore.slice(),
    triadKeysBefore: Array.from(triadKeysBefore),
  };
}

/**
 * Generates a 3-tier tactical hint based on the live 100-box board.
 */
export function buildLiveHint(
  board: readonly CellValue[],
  existingTriadKeys: ReadonlySet<string>,
  tier: 1 | 2 | 3
): HintData {
  const candidates = evaluateAllCandidates(board, existingTriadKeys);
  if (candidates.length === 0) {
    return {
      tier,
      headline: 'Board is complete',
      detail: 'All 100 boxes are filled. Review the final score and teacher notes.',
      highlightIndex: null,
      highlightLetter: null,
      previewTriads: [],
    };
  }

  const best = candidates[0];
  const immediate = findImmediateThreats(board, existingTriadKeys);
  const safeCount = countSafeMoves(board, existingTriadKeys);
  const coord = formatCoord(best.row, best.col);

  if (tier === 1) {
    if (immediate.length > 0) {
      const top = immediate[0];
      return {
        tier: 1,
        headline: `An immediate +${top.points} score is on the board`,
        detail: `Scan for ${top.patternLabel} patterns where one missing letter completes ABC or CBA.`,
        highlightIndex: null,
        highlightLetter: null,
        previewTriads: [],
      };
    }
    if (safeCount === 0) {
      return {
        tier: 1,
        headline: 'Forced endgame position',
        detail: `No safe moves remain. Choose the letter that limits your opponent's reply to +${best.maxSingleGiftPoints} or less.`,
        highlightIndex: null,
        highlightLetter: null,
        previewTriads: [],
      };
    }
    return {
      tier: 1,
      headline: 'Focus on safety — no immediate score exists',
      detail: `There are ${safeCount} safe placements that hand your opponent zero threats. Avoid placing B beside an lone A or C unless protected.`,
      highlightIndex: null,
      highlightLetter: null,
      previewTriads: [],
    };
  }

  if (tier === 2) {
    return {
      tier: 2,
      headline: `Look at row ${best.row + 1}, column ${best.col + 1}`,
      detail:
        best.immediatePts > 0
          ? `This square can score ${pluralTriads(best.immediatePts)} right away with the right letter.`
          : `Square ${coord} offers a strong ${best.totalGiftPoints === 0 ? 'zero-gift safe' : 'damage-limiting'} move.`,
      highlightIndex: best.index,
      highlightLetter: null,
      previewTriads: [],
    };
  }

  return {
    tier: 3,
    headline: `Recommended: ${best.letter} at ${coord}`,
    detail:
      best.immediatePts > 0
        ? `Completes ${best.immediateTriads.map((t) => t.letters).join(' + ')} for +${best.immediatePts} immediately${best.totalGiftPoints === 0 ? ' with zero new gifts.' : '.'}`
        : best.totalGiftPoints === 0
          ? `Places ${best.letter} safely at ${coord} without creating any A-B-_, _-B-C, or A-_-C threats.`
          : `Forced position: minimizes opponent's best reply to +${best.maxSingleGiftPoints}.`,
    highlightIndex: best.index,
    highlightLetter: best.letter,
    previewTriads: best.immediateTriads,
  };
}
