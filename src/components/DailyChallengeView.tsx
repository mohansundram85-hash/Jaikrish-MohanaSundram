import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock, RotateCcw } from 'lucide-react';
import { getDailyChallenge } from '../game/dailyChallenge';
import {
  createEmptyBoard,
  evaluateAllCandidates,
  findNewGiftsCreatedByMove,
  findNewTriads,
  rcToIndex,
} from '../game/engine';
import type { Letter, Triad } from '../game/types';
import { Board100 } from './Board100';

const STORAGE_KEY = 'abc100_daily_completed_v1';

export const DailyChallengeView: React.FC = () => {
  const challenge = useMemo(() => getDailyChallenge(), []);
  const [timedMode, setTimedMode] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(challenge.timeLimitSeconds);
  const [selectedLetter, setSelectedLetter] = useState<Letter>('A');
  const [solved, setSolved] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === challenge.dateKey;
    } catch {
      return false;
    }
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [placedIndex, setPlacedIndex] = useState<number | null>(null);
  const [placedLetter, setPlacedLetter] = useState<Letter | null>(null);

  const baseBoard = useMemo(() => {
    const b = createEmptyBoard();
    for (const c of challenge.lesson.setupCells) {
      b[rcToIndex(c.row, c.col)] = c.letter;
    }
    return b;
  }, [challenge]);

  const activeBoard = useMemo(() => {
    if (placedIndex === null || placedLetter === null) return baseBoard;
    const next = baseBoard.slice();
    next[placedIndex] = placedLetter;
    return next;
  }, [baseBoard, placedIndex, placedLetter]);

  const triads: Triad[] = useMemo(() => {
    if (placedIndex === null || placedLetter === null) return [];
    return findNewTriads(baseBoard, placedIndex, placedLetter, new Set()).map((m) => ({
      ...m,
      owner: 'player',
      moveNumber: 1,
    }));
  }, [baseBoard, placedIndex, placedLetter]);

  useEffect(() => {
    if (!timedMode || solved || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timedMode, solved, secondsLeft]);

  const handleCellClick = (index: number) => {
    if (baseBoard[index] !== null || (timedMode && secondsLeft <= 0)) return;
    setPlacedIndex(index);
    setPlacedLetter(selectedLetter);

    const formed = findNewTriads(baseBoard, index, selectedLetter, new Set());
    const gifts = findNewGiftsCreatedByMove(baseBoard, index, selectedLetter, new Set());
    const ev = challenge.lesson.evaluator;
    const best = evaluateAllCandidates(baseBoard, new Set())[0];

    let passed = false;
    if (ev.type === 'min_score') passed = formed.length >= ev.minPoints;
    else if (ev.type === 'safe_move') passed = gifts.length === 0;
    else if (ev.type === 'avoid_blunder')
      passed = gifts.every((g) => g.points <= ev.maxGiftPoints);
    else if (ev.type === 'exact_best')
      passed = formed.length >= (best?.immediatePts ?? 0) && gifts.length === 0;
    else if (ev.type === 'forced_sacrifice')
      passed = gifts.every((g) => g.points <= ev.maxReplyPoints);

    if (passed) {
      setSolved(true);
      setFeedback(`Challenge solved! ${challenge.lesson.solutionExplain}`);
      try {
        localStorage.setItem(STORAGE_KEY, challenge.dateKey);
      } catch {
        // ignore storage errors
      }
    } else {
      setFeedback(
        `Not quite (${formed.length} pts, ${gifts.length} gift${gifts.length === 1 ? '' : 's'}). Try another square or letter.`
      );
    }
  };

  const handleReset = () => {
    setPlacedIndex(null);
    setPlacedLetter(null);
    setFeedback(null);
    setSecondsLeft(challenge.timeLimitSeconds);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#FAF8F3]/15">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs text-[#E8C87A] font-mono mb-1">
            <Calendar className="w-3.5 h-3.5" />
            {challenge.dateKey} (UTC)
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#FAF8F3]">
            {challenge.title}
          </h1>
          <p className="text-sm text-[#D8CFC0] mt-1">{challenge.lesson.goalText}</p>
        </div>

        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs text-[#D8CFC0] cursor-pointer">
            <input
              type="checkbox"
              checked={timedMode}
              onChange={(e) => {
                setTimedMode(e.target.checked);
                setSecondsLeft(challenge.timeLimitSeconds);
              }}
            />
            Time Challenge
          </label>
          {timedMode && (
            <span className="inline-flex items-center gap-1 font-mono text-sm font-bold text-[#FAF8F3] tabular-nums bg-[#0D1E21]/80 px-3 py-1.5 rounded-lg border border-[#FAF8F3]/15">
              <Clock className="w-3.5 h-3.5 text-[#E8C87A]" />
              {secondsLeft}s
            </span>
          )}
        </div>
      </div>

      {solved && (
        <div className="max-w-[604px] mx-auto bg-[#064E3B]/50 border border-[#10B981]/45 rounded-xl px-4 py-3 text-sm text-[#D1FAE5] flex items-center gap-2.5">
          <CheckCircle2 className="w-5 h-5 text-[#34D399] shrink-0" />
          <span>Daily challenge completed for {challenge.dateKey}!</span>
        </div>
      )}

      <Board100
        board={activeBoard}
        triads={triads}
        selectedLetter={selectedLetter}
        disabled={timedMode && secondsLeft <= 0 && !solved}
        lastMoveIndex={placedIndex}
        onCellClick={handleCellClick}
      />

      <div className="max-w-[604px] mx-auto flex flex-wrap items-center justify-between gap-3 bg-[#0D1E21]/65 border border-[#FAF8F3]/12 rounded-xl px-4 py-2.5">
        <div className="flex items-center gap-2">
          {(['A', 'B', 'C'] as const).map((letter) => (
            <button
              key={letter}
              type="button"
              onClick={() => setSelectedLetter(letter)}
              className={`w-12 h-10 rounded-lg border font-bold text-lg cursor-pointer ${
                selectedLetter === letter
                  ? letter === 'A'
                    ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                    : letter === 'B'
                      ? 'bg-[#047857] text-white border-[#047857]'
                      : 'bg-[#B45309] text-white border-[#B45309]'
                  : 'bg-[#FAF8F3] text-[#1C2326] border-[#D8CFC0]'
              }`}
            >
              {letter}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FAF8F3]/12 border border-[#FAF8F3]/20 text-xs font-semibold text-[#FAF8F3] hover:bg-[#FAF8F3]/20 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      {feedback && (
        <div className="max-w-[604px] mx-auto bg-[#FAF8F3] text-[#1C2326] rounded-xl p-4 border border-[#DDD5C6] text-sm leading-relaxed">
          {feedback}
        </div>
      )}
    </div>
  );
};
