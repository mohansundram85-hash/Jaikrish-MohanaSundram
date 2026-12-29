import React, { useState } from 'react';
import { Eye, EyeOff, Lightbulb, RotateCcw } from 'lucide-react';
import { formatCoord } from '../game/engine';
import type { HintData, MoveGrade, MoveRecord, TeacherAnalysis } from '../game/types';

interface TeacherPanelProps {
  latestAnalysis: TeacherAnalysis | null;
  activeHint: HintData | null;
  hintTierUsed: 0 | 1 | 2 | 3;
  showOverlayOnBoard: boolean;
  isReviewing: boolean;
  moveHistory: MoveRecord[];
  selectedReviewMove: number | null;
  canHint: boolean;
  onToggleOverlay: () => void;
  onRequestHint: () => void;
  onSelectReviewMove: (moveNumber: number | null) => void;
  onExitReview: () => void;
}

const GRADE_STYLE: Record<MoveGrade, { label: string; cls: string }> = {
  Brilliant: { label: 'Brilliant', cls: 'text-[#047857]' },
  Best: { label: 'Best move', cls: 'text-[#047857]' },
  Good: { label: 'Good move', cls: 'text-[#1C2326]' },
  Inaccuracy: { label: 'Soft move', cls: 'text-[#B45309]' },
  Mistake: { label: 'Mistake', cls: 'text-[#C2410C]' },
  Blunder: { label: 'Blunder', cls: 'text-[#B91C1C]' },
};

const TEACHER_IMG = '/src/assets/images/teacher_portrait_1798522112379.jpg';

export const TeacherPanel: React.FC<TeacherPanelProps> = ({
  latestAnalysis,
  activeHint,
  hintTierUsed,
  showOverlayOnBoard,
  isReviewing,
  moveHistory,
  selectedReviewMove,
  canHint,
  onToggleOverlay,
  onRequestHint,
  onSelectReviewMove,
  onExitReview,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const playerMoves = moveHistory.filter((m) => m.side === 'player' && m.analysis);
  const mistakesOnly = playerMoves.filter(
    (m) =>
      m.analysis?.grade === 'Blunder' ||
      m.analysis?.grade === 'Mistake' ||
      m.analysis?.grade === 'Inaccuracy'
  );

  const hasVisualizableMistake =
    latestAnalysis &&
    (latestAnalysis.actualMove.giftsCreated.length > 0 || latestAnalysis.missedWin !== null);

  return (
    <aside className="flex flex-col h-full bg-[#FAF8F3] text-[#1C2326] rounded-xl border border-[#DDD5C6] shadow-[0_14px_36px_rgba(0,0,0,0.28)] overflow-hidden">
      {/* Mentor header */}
      <div className="flex items-center gap-3.5 px-5 py-4 border-b border-[#E5DEC9] bg-[#F2ECE1]">
        {!imgFailed ? (
          <img
            src={TEACHER_IMG}
            alt="Academy teacher portrait"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-12 h-12 rounded-lg object-cover border border-[#D8CFC0] shrink-0"
          />
        ) : (
          <div className="w-12 h-12 rounded-lg bg-[#132A2E] text-[#FAF8F3] flex items-center justify-center font-display font-semibold text-lg shrink-0">
            T
          </div>
        )}
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold leading-tight text-[#1C2326]">
            Board Teacher
          </h2>
          <p className="text-xs text-[#566166] mt-0.5 truncate">
            Live tactical reading · Exact ABC/CBA audit
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto panel-scroll p-5 space-y-5">
        {/* Reviewing past move notice */}
        {isReviewing && (
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5DEC9]">
            <span className="text-xs font-semibold text-[#1D4ED8]">
              Inspecting move #{selectedReviewMove}
            </span>
            <button
              type="button"
              onClick={onExitReview}
              className="flex items-center gap-1 text-xs font-semibold text-[#1C2326] hover:text-[#1D4ED8] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Return to live
            </button>
          </div>
        )}

        {/* Active live hint */}
        {activeHint && !isReviewing && (
          <div className="rounded-lg bg-[#EAF2EE] border border-[#C5DDD0] p-4 animate-subtle-fade">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-semibold text-[#047857]">
                Hint {activeHint.tier} of 3
              </span>
              {activeHint.highlightIndex !== null && (
                <span className="text-xs font-mono text-[#0F4D36] tabular-nums">
                  {activeHint.highlightLetter ? `${activeHint.highlightLetter} · ` : ''}
                  R{Math.floor(activeHint.highlightIndex / 10) + 1}, C
                  {(activeHint.highlightIndex % 10) + 1}
                </span>
              )}
            </div>
            <p className="text-sm font-semibold text-[#1C2326] leading-snug">
              {activeHint.headline}
            </p>
            <p className="text-xs text-[#3D4E47] mt-1.5 leading-relaxed">
              {activeHint.detail}
            </p>
          </div>
        )}

        {/* Primary move analysis */}
        {latestAnalysis ? (
          <div className="space-y-3 animate-subtle-fade">
            <div className="flex items-baseline justify-between gap-2">
              <span
                className={`text-xs font-bold ${GRADE_STYLE[latestAnalysis.grade].cls}`}
              >
                {GRADE_STYLE[latestAnalysis.grade].label}
              </span>
              <span className="font-mono text-xs text-[#566166] tabular-nums">
                Move #{latestAnalysis.moveNumber} · {latestAnalysis.actualMove.letter} at{' '}
                {formatCoord(latestAnalysis.actualMove.row, latestAnalysis.actualMove.col)}
              </span>
            </div>

            <h3 className="font-display text-lg font-semibold leading-snug text-[#1C2326]">
              {latestAnalysis.headline}
            </h3>

            <p className="text-sm text-[#3E474B] leading-relaxed">
              {latestAnalysis.explanation}
            </p>

            {/* Concrete Gift / Better Move breakdown */}
            {(latestAnalysis.actualMove.giftsCreated.length > 0 ||
              latestAnalysis.missedWin !== null) && (
              <div className="pt-2 space-y-2 border-t border-[#E5DEC9]">
                {latestAnalysis.actualMove.giftsCreated.slice(0, 2).map((gift, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-xs gap-2"
                  >
                    <span className="text-[#92400E] font-medium">
                      Opponent reply: {gift.replyLetter} at{' '}
                      <span className="font-mono">
                        {formatCoord(gift.targetRow, gift.targetCol)}
                      </span>
                    </span>
                    <span className="font-mono font-semibold text-[#C2410C] tabular-nums shrink-0">
                      +{gift.points}
                    </span>
                  </div>
                ))}

                {latestAnalysis.missedWin && (
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-[#0F4D36] font-medium">
                      Stronger play: {latestAnalysis.missedWin.letter} at{' '}
                      <span className="font-mono">
                        {formatCoord(
                          latestAnalysis.missedWin.row,
                          latestAnalysis.missedWin.col
                        )}
                      </span>
                    </span>
                    <span className="font-mono font-semibold text-[#047857] tabular-nums shrink-0">
                      +{latestAnalysis.missedWin.immediatePts}
                    </span>
                  </div>
                )}

                {hasVisualizableMistake && (
                  <button
                    type="button"
                    onClick={onToggleOverlay}
                    className="mt-2 w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-[#C9BFA9] bg-white text-xs font-semibold text-[#1C2326] hover:bg-[#F2ECE1] transition-colors cursor-pointer"
                  >
                    {showOverlayOnBoard ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Hide Board Diagram
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Show on Board
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="py-4 space-y-2 text-sm text-[#566166] leading-relaxed">
            <p className="font-semibold text-[#1C2326]">Ready to analyze your first move.</p>
            <p>
              Pick <strong className="text-[#1D4ED8]">A</strong>,{' '}
              <strong className="text-[#047857]">B</strong>, or{' '}
              <strong className="text-[#B45309]">C</strong> and place it on any of the 100
              boxes. After each turn, the teacher reads all four directions and flags any
              missed triad or free gift.
            </p>
          </div>
        )}

        {/* Hint button */}
        <div className="pt-2 border-t border-[#E5DEC9]">
          <button
            type="button"
            onClick={onRequestHint}
            disabled={!canHint || hintTierUsed >= 3 || isReviewing}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold hover:bg-[#1C3C42] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Lightbulb className="w-3.5 h-3.5" />
            {hintTierUsed === 0
              ? 'Ask for Hint (1/3)'
              : hintTierUsed === 1
                ? 'Show Target Square (2/3)'
                : hintTierUsed === 2
                  ? 'Reveal Best Move (3/3)'
                  : 'All Hints Shown'}
          </button>
        </div>

        {/* Clickable Move Review Log */}
        {playerMoves.length > 0 && (
          <div className="pt-3 border-t border-[#E5DEC9]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#1C2326]">
                Review Your Moves
              </span>
              <span className="text-[11px] font-mono text-[#566166] tabular-nums">
                {mistakesOnly.length} flagged
              </span>
            </div>
            <div className="max-h-44 overflow-y-auto panel-scroll space-y-1 pr-1">
              {[...playerMoves].reverse().map((m) => {
                const grade = m.analysis!.grade;
                const active = selectedReviewMove === m.moveNumber;
                return (
                  <button
                    key={m.moveNumber}
                    type="button"
                    onClick={() =>
                      onSelectReviewMove(active ? null : m.moveNumber)
                    }
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#132A2E] text-[#FAF8F3]'
                        : 'hover:bg-[#EDE6D6] text-[#1C2326]'
                    }`}
                  >
                    <span className="font-mono tabular-nums truncate">
                      #{m.moveNumber} · {m.letter} {formatCoord(m.row, m.col)}
                    </span>
                    <span
                      className={`font-semibold shrink-0 ${
                        active ? 'text-[#FAF8F3]' : GRADE_STYLE[grade].cls
                      }`}
                    >
                      {grade}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
