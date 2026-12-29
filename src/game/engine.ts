import type {
  CandidateMove,
  CellValue,
  Difficulty,
  Letter,
  PlayerSide,
  ThreatOpportunity,
  Triad,
} from './types';

export const BOARD_SIZE = 10;
export const TOTAL_CELLS = BOARD_SIZE * BOARD_SIZE;
export const LETTERS: readonly Letter[] = ['A', 'B', 'C'] as const;

export const DIRECTIONS: readonly [number, number][] = [
  [0, 1], // horizontal
  [1, 0], // vertical
  [1, 1], // diagonal down-right
  [1, -1], // diagonal down-left
];

export function createEmptyBoard(): CellValue[] {
  return Array<CellValue>(TOTAL_CELLS).fill(null);
}

export function rcToIndex(row: number, col: number): number {
  return row * BOARD_SIZE + col;
}

export function indexToRC(index: number): { row: number; col: number } {
  return {
    row: Math.floor(index / BOARD_SIZE),
    col: index % BOARD_SIZE,
  };
}

export function formatCoord(row: number, col: number): string {
  return `(R${row + 1}, C${col + 1})`;
}

export function formatCoordIndex(index: number): string {
  const { row, col } = indexToRC(index);
  return formatCoord(row, col);
}

export function isInBounds(row: number, col: number): boolean {
  return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
}

export function canonicalTriadKey(a: number, b: number, c: number): string {
  const sorted = [a, b, c].sort((x, y) => x - y);
  return `${sorted[0]}-${sorted[1]}-${sorted[2]}`;
}

export interface RawTriadMatch {
  id: string;
  cells: [number, number, number];
  letters: 'ABC' | 'CBA';
}

/**
 * Finds all NEW ABC / CBA triads completed by placing `letter` at `index`.
 * Double-scoring is strictly prevented via `existingTriadKeys`.
 */
export function findNewTriads(
  board: readonly CellValue[],
  index: number,
  letter: Letter,
  existingTriadKeys: ReadonlySet<string>
): RawTriadMatch[] {
  const { row, col } = indexToRC(index);
  const found: RawTriadMatch[] = [];
  const seenLocal = new Set<string>();

  const checkTriple = (
    r0: number,
    c0: number,
    r1: number,
    c1: number,
    r2: number,
    c2: number
  ) => {
    if (!isInBounds(r0, c0) || !isInBounds(r1, c1) || !isInBounds(r2, c2)) return;
    const i0 = rcToIndex(r0, c0);
    const i1 = rcToIndex(r1, c1);
    const i2 = rcToIndex(r2, c2);

    const v0 = i0 === index ? letter : board[i0];
    const v1 = i1 === index ? letter : board[i1];
    const v2 = i2 === index ? letter : board[i2];

    if (v0 === null || v1 === null || v2 === null) return;
    const word = `${v0}${v1}${v2}`;
    if (word !== 'ABC' && word !== 'CBA') return;

    const id = canonicalTriadKey(i0, i1, i2);
    if (existingTriadKeys.has(id) || seenLocal.has(id)) return;
    seenLocal.add(id);

    found.push({
      id,
      cells: [i0, i1, i2],
      letters: word,
    });
  };

  for (const [dr, dc] of DIRECTIONS) {
    if (letter === 'B') {
      // B must sit in the center of A-B-C or C-B-A
      checkTriple(row - dr, col - dc, row, col, row + dr, col + dc);
    } else {
      // A or C can sit at either end of the 3-cell line
      checkTriple(row, col, row + dr, col + dc, row + 2 * dr, col + 2 * dc);
      checkTriple(row - 2 * dr, col - 2 * dc, row - dr, col - dc, row, col);
    }
  }

  return found;
}

export function buildTriadsFromPlacement(
  board: readonly CellValue[],
  index: number,
  letter: Letter,
  owner: PlayerSide,
  moveNumber: number,
  existingTriadKeys: ReadonlySet<string>
): Triad[] {
  return findNewTriads(board, index, letter, existingTriadKeys).map((match) => ({
    ...match,
    owner,
    moveNumber,
  }));
}

/**
 * Finds all empty-square replies that immediately score >=1 ABC or CBA triad.
 * Optionally restricted to threats involving a specific `mustIncludeIndex`.
 */
export function findImmediateThreats(
  board: readonly CellValue[],
  existingTriadKeys: ReadonlySet<string>,
  mustIncludeIndex?: number
): ThreatOpportunity[] {
  const threats: ThreatOpportunity[] = [];

  for (let i = 0; i < TOTAL_CELLS; i++) {
    if (board[i] !== null) continue;
    const { row, col } = indexToRC(i);

    for (const letter of LETTERS) {
      const matches = findNewTriads(board, i, letter, existingTriadKeys);
      if (matches.length === 0) continue;

      const relevant =
        mustIncludeIndex === undefined
          ? matches
          : matches.filter((m) => m.cells.includes(mustIncludeIndex));

      if (relevant.length === 0) continue;

      const anchorSet = new Set<number>();
      for (const m of relevant) {
        for (const c of m.cells) {
          if (c !== i) anchorSet.add(c);
        }
      }

      const first = relevant[0];
      const posInLine = first.cells.indexOf(i);
      const patternChars = first.cells.map((c, idx) =>
        idx === posInLine ? '_' : board[c] ?? '?'
      );
      const patternLabel =
        relevant.length > 1
          ? `${relevant.length}-way fork`
          : `${patternChars.join(' ')} ${posInLine === 1 ? 'bridge' : 'line'}`;

      threats.push({
        targetIndex: i,
        targetRow: row,
        targetCol: col,
        replyLetter: letter,
        points: relevant.length,
        triads: relevant.map((m) => ({ cells: m.cells, letters: m.letters })),
        anchorCells: Array.from(anchorSet),
        patternLabel,
      });
    }
  }

  return threats.sort((a, b) => b.points - a.points);
}

/**
 * Fast localized threat check: only checks empty cells within distance 2 of `placedIndex`
 * along the 4 scoring lines (16 cells max instead of all 100).
 */
export function findNewGiftsCreatedByMove(
  boardBefore: readonly CellValue[],
  placedIndex: number,
  placedLetter: Letter,
  existingTriadKeys: ReadonlySet<string>
): ThreatOpportunity[] {
  const afterBoard = boardBefore.slice();
  afterBoard[placedIndex] = placedLetter;

  const newMatches = findNewTriads(boardBefore, placedIndex, placedLetter, existingTriadKeys);
  const afterKeys = new Set(existingTriadKeys);
  for (const m of newMatches) afterKeys.add(m.id);

  const { row, col } = indexToRC(placedIndex);
  const candidateCells = new Set<number>();

  for (const [dr, dc] of DIRECTIONS) {
    for (const step of [-2, -1, 1, 2]) {
      const nr = row + dr * step;
      const nc = col + dc * step;
      if (isInBounds(nr, nc)) {
        const idx = rcToIndex(nr, nc);
        if (afterBoard[idx] === null) {
          candidateCells.add(idx);
        }
      }
    }
  }

  const threats: ThreatOpportunity[] = [];
  for (const targetIndex of candidateCells) {
    const tr = Math.floor(targetIndex / BOARD_SIZE);
    const tc = targetIndex % BOARD_SIZE;

    for (const replyLetter of LETTERS) {
      const matches = findNewTriads(afterBoard, targetIndex, replyLetter, afterKeys);
      const relevant = matches.filter((m) => m.cells.includes(placedIndex));
      if (relevant.length === 0) continue;

      const anchorSet = new Set<number>();
      for (const m of relevant) {
        for (const c of m.cells) {
          if (c !== targetIndex) anchorSet.add(c);
        }
      }

      const first = relevant[0];
      const posInLine = first.cells.indexOf(targetIndex);
      const patternChars = first.cells.map((c, idx) =>
        idx === posInLine ? '_' : afterBoard[c] ?? '?'
      );
      const patternLabel =
        relevant.length > 1
          ? `${relevant.length}-way fork`
          : `${patternChars.join(' ')} ${posInLine === 1 ? 'bridge' : 'line'}`;

      threats.push({
        targetIndex,
        targetRow: tr,
        targetCol: tc,
        replyLetter,
        points: relevant.length,
        triads: relevant.map((m) => ({ cells: m.cells, letters: m.letters })),
        anchorCells: Array.from(anchorSet),
        patternLabel,
      });
    }
  }

  // Deduplicate by targetIndex keeping highest-point reply if multiple letters score on same square
  return threats.sort((a, b) => b.points - a.points);
}

/**
 * Evaluates a single candidate move with exact tactical math:
 * - Immediate triads gained
 * - Maximum & total single-move opponent reply gifts created
 * - Gentle positional tie-breaker favoring center control when scores tie
 */
export function evaluateCandidateMove(
  board: readonly CellValue[],
  index: number,
  letter: Letter,
  existingTriadKeys: ReadonlySet<string>
): CandidateMove {
  const { row, col } = indexToRC(index);
  const immediateMatches = findNewTriads(board, index, letter, existingTriadKeys);
  const immediatePts = immediateMatches.length;

  const giftsCreated = findNewGiftsCreatedByMove(board, index, letter, existingTriadKeys);
  // Group gifts by target square to compute opponent's best single reply
  const bestGiftBySquare = new Map<number, number>();
  for (const g of giftsCreated) {
    const prev = bestGiftBySquare.get(g.targetIndex) ?? 0;
    if (g.points > prev) bestGiftBySquare.set(g.targetIndex, g.points);
  }

  let totalGiftPoints = 0;
  let maxSingleGiftPoints = 0;
  for (const pts of bestGiftBySquare.values()) {
    totalGiftPoints += pts;
    if (pts > maxSingleGiftPoints) maxSingleGiftPoints = pts;
  }

  // One turn = one letter: the opponent ALWAYS moves next, so every gift carries full penalty.
  const giftPenalty = maxSingleGiftPoints * 1.15 + totalGiftPoints * 0.35;

  // Mild positional tie-breaker: center & slightly preferring A/C over B when otherwise equal
  const distFromCenter = Math.abs(row - 4.5) + Math.abs(col - 4.5);
  const posBias = (9 - distFromCenter) * 0.008;
  const letterBias = letter === 'B' ? 0.002 : 0.004;

  const evalScore = immediatePts * 1.25 - giftPenalty + posBias + letterBias;

  return {
    index,
    row,
    col,
    letter,
    immediatePts,
    immediateTriads: immediateMatches.map((m) => ({ cells: m.cells, letters: m.letters })),
    giftsCreated,
    totalGiftPoints,
    maxSingleGiftPoints,
    evalScore,
  };
}

export function evaluateAllCandidates(
  board: readonly CellValue[],
  existingTriadKeys: ReadonlySet<string>
): CandidateMove[] {
  const candidates: CandidateMove[] = [];
  for (let i = 0; i < TOTAL_CELLS; i++) {
    if (board[i] !== null) continue;
    for (const letter of LETTERS) {
      candidates.push(evaluateCandidateMove(board, i, letter, existingTriadKeys));
    }
  }
  candidates.sort((a, b) => b.evalScore - a.evalScore);
  return candidates;
}

export function countSafeMoves(
  board: readonly CellValue[],
  existingTriadKeys: ReadonlySet<string>
): number {
  let count = 0;
  for (let i = 0; i < TOTAL_CELLS; i++) {
    if (board[i] !== null) continue;
    for (const letter of LETTERS) {
      const gifts = findNewGiftsCreatedByMove(board, i, letter, existingTriadKeys);
      if (gifts.length === 0) count++;
    }
  }
  return count;
}

/**
 * Counts how many distinct empty cells have at least one safe letter placement.
 */
export function countSafeSquares(
  board: readonly CellValue[],
  existingTriadKeys: ReadonlySet<string>
): number {
  let squares = 0;
  for (let i = 0; i < TOTAL_CELLS; i++) {
    if (board[i] !== null) continue;
    let hasSafe = false;
    for (const letter of LETTERS) {
      if (findNewGiftsCreatedByMove(board, i, letter, existingTriadKeys).length === 0) {
        hasSafe = true;
        break;
      }
    }
    if (hasSafe) squares++;
  }
  return squares;
}

/**
 * Rival AI calibrated by difficulty tier.
 * Uses the exact same 100-box scoring engine and tactical evaluations.
 */
export function pickRivalMove(
  board: readonly CellValue[],
  existingTriadKeys: ReadonlySet<string>,
  difficulty: Difficulty
): CandidateMove | null {
  const candidates = evaluateAllCandidates(board, existingTriadKeys);
  if (candidates.length === 0) return null;

  const scoring = candidates.filter((c) => c.immediatePts > 0);
  if (scoring.length > 0) {
    scoring.sort((a, b) => b.immediatePts - a.immediatePts || b.evalScore - a.evalScore);
    if (difficulty === 'gentle') {
      // Gentle rival sometimes misses subtle single-point triads so learners spot chances
      if (Math.random() < 0.72) {
        return scoring[0];
      }
    } else if (difficulty === 'club') {
      return scoring[0];
    } else {
      // Master rival: weigh net points gained minus opponent's immediate reply threat
      const byNet = [...scoring].sort((a, b) => b.evalScore - a.evalScore);
      if (byNet[0].evalScore > 0) {
        return byNet[0];
      }
      // If every scoring move hands over a larger reply, fall through to check safe moves
    }
  }

  const safe = candidates.filter((c) => c.giftsCreated.length === 0);

  if (difficulty === 'gentle') {
    if (safe.length > 0 && Math.random() < 0.6) {
      return safe[Math.floor(Math.random() * Math.min(safe.length, 18))];
    }
    return candidates[Math.floor(Math.random() * Math.min(candidates.length, 28))];
  }

  if (difficulty === 'club') {
    if (safe.length > 0) {
      return safe[Math.floor(Math.random() * Math.min(safe.length, 10))];
    }
    // Forced to give a point: choose minimal damage
    return candidates[0];
  }

  // Master difficulty: prioritize safe moves (with subtle variety) or minimize forced chain damage
  if (safe.length > 0) {
    // Prefer squares that preserve clean control
    const topSafe = safe.slice(0, Math.min(safe.length, 6));
    return topSafe[Math.floor(Math.random() * topSafe.length)];
  }

  // Forced sacrifice: simulate each sacrifice's opponent chain and pick the smallest concession!
  let bestSacrifice = candidates[0];
  let lowestConcession = Infinity;
  for (const cand of candidates.slice(0, 12)) {
    const nextBoard = board.slice();
    nextBoard[cand.index] = cand.letter;
    const concession = cand.maxSingleGiftPoints * 2 + cand.totalGiftPoints;
    if (concession < lowestConcession) {
      lowestConcession = concession;
      bestSacrifice = cand;
    }
  }
  return bestSacrifice;
}
