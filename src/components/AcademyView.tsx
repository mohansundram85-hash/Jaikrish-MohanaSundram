import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Lightbulb, RotateCcw, Star } from 'lucide-react';
import {
  ACADEMY_LESSONS,
  buildLessonBoard,
  evaluateLessonAttempt,
  type LessonAttemptResult,
} from '../game/academy';
import { gameAudio } from '../game/audio';
import { buildTriadsFromPlacement, formatCoordIndex } from '../game/engine';
import type {
  AcademyLesson,
  AcademyTier,
  BoardLineOverlay,
  BoardOverlay,
  CellValue,
  Letter,
  Triad,
} from '../game/types';
import { Board100 } from './Board100';

interface AcademyViewProps {
  completedLessons: string[];
  lessonStars: Record<string, number>;
  onCompleteLesson: (lessonId: string, starsEarned: number, xpReward: number) => void;
}

const TIERS: AcademyTier[] = ['Foundation', 'Tactics', 'Strategy', 'Master'];

const TIER_DESC: Record<AcademyTier, string> = {
  Foundation: 'Master A/B/C lines, reverse CBA reads, and diagonal bridges.',
  Tactics: 'Double intersections, safe placements, and corner endpoint forks.',
  Strategy: 'Triple forks, letter risk checks, and high-value chain timing.',
  Master: 'Four-axis strikes, damage control, and dense blindspot calculation.',
};

export const AcademyView: React.FC<AcademyViewProps> = ({
  completedLessons,
  lessonStars,
  onCompleteLesson,
}) => {
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [selectedLetter, setSelectedLetter] = useState<Letter>('B');
  const [board, setBoard] = useState<CellValue[]>([]);
  const [triads, setTriads] = useState<Triad[]>([]);
  const [hintsShown, setHintsShown] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [result, setResult] = useState<LessonAttemptResult | null>(null);
  const [lastPlaced, setLastPlaced] = useState<number | null>(null);

  const activeLesson: AcademyLesson | null = useMemo(
    () => ACADEMY_LESSONS.find((l) => l.id === selectedLessonId) ?? null,
    [selectedLessonId]
  );

  const openLesson = (lesson: AcademyLesson) => {
    const setup = buildLessonBoard(lesson);
    setSelectedLessonId(lesson.id);
    setBoard(setup.board);
    setTriads(setup.triads);
    setHintsShown(0);
    setAttempts(0);
    setResult(null);
    setLastPlaced(null);
    setSelectedLetter(lesson.id === 'foundation-1' ? 'C' : lesson.id === 'foundation-2' ? 'A' : 'B');
  };

  const handleReset = () => {
    if (!activeLesson) return;
    const setup = buildLessonBoard(activeLesson);
    setBoard(setup.board);
    setTriads(setup.triads);
    setResult(null);
    setLastPlaced(null);
  };

  const handleCellClick = (index: number) => {
    if (!activeLesson || result?.passed) return;
    const setup = buildLessonBoard(activeLesson);
    if (setup.board[index] !== null) return;

    const evaluation = evaluateLessonAttempt(activeLesson, index, selectedLetter);
    const nextBoard = setup.board.slice();
    nextBoard[index] = selectedLetter;
    const newTriads = buildTriadsFromPlacement(
      setup.board,
      index,
      selectedLetter,
      'player',
      1,
      setup.triadKeys
    );

    setBoard(nextBoard);
    setTriads(newTriads);
    setLastPlaced(index);
    setAttempts((prev) => prev + 1);
    setResult(evaluation);

    if (evaluation.passed) {
      gameAudio.playScore(Math.max(2, evaluation.pointsScored));
      const stars = hintsShown === 0 && attempts === 0 ? 3 : hintsShown <= 1 ? 2 : 1;
      onCompleteLesson(activeLesson.id, stars, activeLesson.xpReward);
    } else {
      gameAudio.playMistake();
    }
  };

  const overlays: BoardOverlay[] = useMemo(() => {
    if (!result || result.passed) return [];
    const list: BoardOverlay[] = [];
    if (lastPlaced !== null) {
      list.push({ kind: 'mistake', index: lastPlaced });
    }
    if (result.giftTargetIndex !== null) {
      list.push({
        kind: 'gift',
        index: result.giftTargetIndex,
        letter: result.giftReplyLetter ?? undefined,
        label: 'Gift',
      });
    }
    return list;
  }, [result, lastPlaced]);

  const lineOverlays: BoardLineOverlay[] = useMemo(() => {
    return [];
  }, []);

  // Curriculum grid view
  if (!activeLesson) {
    const totalStars = Object.values(lessonStars).reduce((a, b) => a + b, 0);
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-6 mb-8 border-b border-[#FAF8F3]/15">
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#FAF8F3]">
              Learning Academy
            </h1>
            <p className="text-sm text-[#D8CFC0] mt-1.5 max-w-2xl">
              Twelve hands-on lessons played directly on the real 100-box board. Every mistake
              is explained with exact coordinates and real tactical threats.
            </p>
            <p className="text-xs text-[#D8CFC0]/75 mt-1.5 max-w-2xl">
              Lessons are graded in your browser and saved via Firestore security rules (not
              server-verified while running on Starter Tier).
            </p>
          </div>
          <div className="flex items-center gap-6 text-sm text-[#FAF8F3] font-mono tabular-nums">
            <span>
              {completedLessons.length}/12 lessons
            </span>
            <span className="flex items-center gap-1.5 text-[#E8C87A]">
              <Star className="w-4 h-4 fill-[#E8C87A]" />
              {totalStars}/36 stars
            </span>
          </div>
        </div>

        <div className="space-y-9">
          {TIERS.map((tier) => {
            const lessons = ACADEMY_LESSONS.filter((l) => l.tier === tier);
            return (
              <section key={tier}>
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                  <h2 className="font-display text-2xl font-semibold text-[#FAF8F3]">
                    {tier}
                  </h2>
                  <p className="text-xs text-[#D8CFC0]/90">{TIER_DESC[tier]}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {lessons.map((lesson) => {
                    const done = completedLessons.includes(lesson.id);
                    const stars = lessonStars[lesson.id] ?? 0;
                    return (
                      <button
                        key={lesson.id}
                        type="button"
                        onClick={() => openLesson(lesson)}
                        className="group text-left bg-[#FAF8F3] text-[#1C2326] rounded-xl p-5 border border-[#DDD5C6] shadow-[0_10px_28px_rgba(0,0,0,0.22)] hover:-translate-y-0.5 transition-transform duration-150 flex flex-col justify-between cursor-pointer"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs text-[#566166] mb-2">
                            <span className="font-mono tabular-nums">
                              Lesson {String(lesson.order).padStart(2, '0')}
                            </span>
                            <span className="font-mono tabular-nums">
                              +{lesson.xpReward} XP
                            </span>
                          </div>
                          <h3 className="font-display text-xl font-semibold text-[#1C2326] group-hover:text-[#1D4ED8] transition-colors">
                            {lesson.title}
                          </h3>
                          <p className="text-sm text-[#566166] mt-1.5 leading-relaxed">
                            {lesson.subtitle}
                          </p>
                        </div>

                        <div className="flex items-center justify-between pt-4 mt-5 border-t border-[#E5DEC9]">
                          <div className="flex items-center gap-1">
                            {[1, 2, 3].map((n) => (
                              <Star
                                key={n}
                                className={`w-4 h-4 ${
                                  n <= stars
                                    ? 'text-[#B45309] fill-[#C69C4E]'
                                    : 'text-[#C9BFA9]'
                                }`}
                              />
                            ))}
                          </div>
                          <span
                            className={`text-xs font-semibold flex items-center gap-1 ${
                              done ? 'text-[#047857]' : 'text-[#132A2E]'
                            }`}
                          >
                            {done ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                Solved
                              </>
                            ) : (
                              <>
                                Start
                                <ChevronRight className="w-3.5 h-3.5" />
                              </>
                            )}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    );
  }

  // Active lesson interactive board view
  const nextLesson =
    ACADEMY_LESSONS.find((l) => l.order === activeLesson.order + 1) ?? null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      <div className="mb-4">
        <button
          type="button"
          onClick={() => setSelectedLessonId(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D8CFC0] hover:text-[#FAF8F3] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Academy Curriculum
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
        <div className="space-y-4">
          {/* Letter picker bar */}
          <div className="max-w-[604px] mx-auto flex flex-wrap items-center justify-between gap-3 bg-[#0D1E21]/60 border border-[#FAF8F3]/12 rounded-xl px-4 py-2.5">
            <span className="text-xs font-medium text-[#D8CFC0]">
              Choose letter to place:
            </span>
            <div className="flex items-center gap-2">
              {(['A', 'B', 'C'] as const).map((letter) => {
                const active = selectedLetter === letter;
                const tone =
                  letter === 'A'
                    ? active
                      ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                      : 'bg-[#FAF8F3] text-[#1D4ED8] border-[#D8CFC0]'
                    : letter === 'B'
                      ? active
                        ? 'bg-[#047857] text-white border-[#047857]'
                        : 'bg-[#FAF8F3] text-[#047857] border-[#D8CFC0]'
                      : active
                        ? 'bg-[#B45309] text-white border-[#B45309]'
                        : 'bg-[#FAF8F3] text-[#B45309] border-[#D8CFC0]';
                return (
                  <button
                    key={letter}
                    type="button"
                    onClick={() => setSelectedLetter(letter)}
                    className={`w-11 h-10 rounded-lg border font-bold text-lg transition-transform duration-150 cursor-pointer ${tone} ${
                      active ? 'scale-105 shadow-md' : 'hover:scale-102'
                    }`}
                  >
                    {letter}
                  </button>
                );
              })}
            </div>
          </div>

          <Board100
            board={board}
            triads={triads}
            selectedLetter={selectedLetter}
            disabled={Boolean(result?.passed)}
            lastMoveIndex={lastPlaced}
            overlays={overlays}
            lineOverlays={lineOverlays}
            onCellClick={handleCellClick}
          />
        </div>

        {/* Academy Coaching Card */}
        <aside className="bg-[#FAF8F3] text-[#1C2326] rounded-xl border border-[#DDD5C6] shadow-[0_14px_36px_rgba(0,0,0,0.28)] overflow-hidden">
          <div className="px-5 py-4 bg-[#F2ECE1] border-b border-[#E5DEC9]">
            <div className="text-xs font-mono text-[#566166] tabular-nums">
              {activeLesson.tier} · Lesson {String(activeLesson.order).padStart(2, '0')}
            </div>
            <h1 className="font-display text-2xl font-semibold text-[#1C2326] mt-0.5">
              {activeLesson.title}
            </h1>
          </div>

          <div className="p-5 space-y-5">
            <div>
              <h2 className="text-xs font-semibold text-[#566166] mb-1">Challenge Goal</h2>
              <p className="text-sm font-semibold text-[#1C2326] leading-relaxed">
                {activeLesson.goalText}
              </p>
            </div>

            <div className="text-sm text-[#3E474B] leading-relaxed border-t border-[#E5DEC9] pt-4">
              {activeLesson.conceptSummary}
            </div>

            {/* Result feedback */}
            {result && (
              <div
                className={`rounded-lg p-4 border animate-subtle-fade ${
                  result.passed
                    ? 'bg-[#E6EFEA] border-[#BFD9CB] text-[#0F4D36]'
                    : 'bg-[#FEF2F2] border-[#FECACA] text-[#7F1D1D]'
                }`}
              >
                <div className="font-display text-lg font-semibold leading-snug">
                  {result.headline}
                </div>
                <p className="text-xs leading-relaxed mt-1.5 opacity-95">
                  {result.explanation}
                </p>
                {!result.passed && lastPlaced !== null && (
                  <p className="text-xs font-mono mt-2">
                    Your try: {selectedLetter} at {formatCoordIndex(lastPlaced)}
                  </p>
                )}
              </div>
            )}

            {/* Hints */}
            {hintsShown > 0 && (
              <div className="space-y-2 border-t border-[#E5DEC9] pt-4">
                {activeLesson.hints.slice(0, hintsShown).map((hint, idx) => (
                  <div
                    key={idx}
                    className="text-xs text-[#3D4E47] bg-[#F2ECE1] rounded-md px-3 py-2 leading-relaxed"
                  >
                    <strong className="font-semibold text-[#1C2326]">
                      Hint {idx + 1}:
                    </strong>{' '}
                    {hint}
                  </div>
                ))}
              </div>
            )}

            {/* Controls */}
            <div className="space-y-2 pt-2">
              {result?.passed ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-3.5 py-2.5 rounded-lg border border-[#C9BFA9] bg-white text-xs font-semibold text-[#1C2326] hover:bg-[#F2ECE1] cursor-pointer"
                  >
                    Replay
                  </button>
                  {nextLesson ? (
                    <button
                      type="button"
                      onClick={() => openLesson(nextLesson)}
                      className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] cursor-pointer"
                    >
                      Next Lesson
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSelectedLessonId(null)}
                      className="flex-1 px-4 py-2.5 rounded-lg bg-[#047857] text-white text-sm font-semibold hover:bg-[#065F46] cursor-pointer"
                    >
                      All Lessons Complete
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#C9BFA9] bg-white text-xs font-semibold text-[#1C2326] hover:bg-[#F2ECE1] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                  <button
                    type="button"
                    disabled={hintsShown >= 3}
                    onClick={() => setHintsShown((h) => Math.min(3, h + 1))}
                    className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold hover:bg-[#1C3C42] cursor-pointer disabled:opacity-45"
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    {hintsShown >= 3 ? 'All Hints Shown' : `Show Hint (${hintsShown}/3)`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
