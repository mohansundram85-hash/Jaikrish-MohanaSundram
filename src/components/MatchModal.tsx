import React from 'react';
import { Award, RotateCcw } from 'lucide-react';
import type { MoveRecord } from '../game/types';

interface MatchModalProps {
  open: boolean;
  playerScore: number;
  rivalScore: number;
  bestCombo: number;
  ratingDelta: number;
  xpEarned: number;
  moveHistory: MoveRecord[];
  saveNotice?: string | null;
  onReviewMistakes: () => void;
  onPlayAgain: () => void;
  onGoAcademy: () => void;
}

export const MatchModal: React.FC<MatchModalProps> = ({
  open,
  playerScore,
  rivalScore,
  bestCombo,
  ratingDelta,
  xpEarned,
  moveHistory,
  saveNotice = null,
  onReviewMistakes,
  onPlayAgain,
  onGoAcademy,
}) => {
  if (!open) return null;

  const outcome =
    playerScore > rivalScore ? 'win' : playerScore < rivalScore ? 'loss' : 'draw';

  const playerMoves = moveHistory.filter((m) => m.side === 'player' && m.analysis);
  const counts = {
    strong: playerMoves.filter(
      (m) => m.analysis?.grade === 'Brilliant' || m.analysis?.grade === 'Best'
    ).length,
    good: playerMoves.filter((m) => m.analysis?.grade === 'Good').length,
    inaccuracy: playerMoves.filter((m) => m.analysis?.grade === 'Inaccuracy').length,
    mistake: playerMoves.filter((m) => m.analysis?.grade === 'Mistake').length,
    blunder: playerMoves.filter((m) => m.analysis?.grade === 'Blunder').length,
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0D1E21]/80 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="match-summary-title"
    >
      <div className="w-full max-w-lg bg-[#FAF8F3] text-[#1C2326] rounded-xl p-7 shadow-2xl border border-[#DDD5C6]">
        <div className="flex items-center justify-between gap-4 border-b border-[#E5DEC9] pb-4 mb-5">
          <div>
            <p className="text-xs font-medium text-[#566166]">
              100-Box Match Complete
            </p>
            <h2
              id="match-summary-title"
              className="font-display text-3xl font-semibold mt-0.5 text-[#1C2326]"
            >
              {outcome === 'win'
                ? 'Victory'
                : outcome === 'loss'
                  ? 'Match Lost'
                  : 'Drawn Match'}
            </h2>
          </div>
          <Award
            className={`w-10 h-10 shrink-0 ${
              outcome === 'win'
                ? 'text-[#047857]'
                : outcome === 'draw'
                  ? 'text-[#B45309]'
                  : 'text-[#566166]'
            }`}
          />
        </div>

        {/* Clean numeric scoreboard */}
        <div className="grid grid-cols-3 gap-4 mb-6 text-center">
          <div className="bg-[#F2ECE1] rounded-lg py-3 px-2">
            <div className="text-xs text-[#566166]">You</div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#1D4ED8] mt-0.5">
              {playerScore}
            </div>
          </div>
          <div className="bg-[#F2ECE1] rounded-lg py-3 px-2">
            <div className="text-xs text-[#566166]">Rival</div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#C2410C] mt-0.5">
              {rivalScore}
            </div>
          </div>
          <div className="bg-[#F2ECE1] rounded-lg py-3 px-2">
            <div className="text-xs text-[#566166]">Best Strike</div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#1C2326] mt-0.5">
              +{bestCombo}
            </div>
          </div>
        </div>

        {/* Teacher Accuracy Breakdown */}
        <div className="mb-6">
          <div className="flex items-center justify-between text-xs text-[#566166] mb-2">
            <span className="font-semibold text-[#1C2326]">Teacher Move Review</span>
            <span className="font-mono tabular-nums">
              {ratingDelta >= 0 ? `+${ratingDelta}` : ratingDelta} rating · +{xpEarned} XP
            </span>
          </div>
          <div className="grid grid-cols-5 gap-2 text-center">
            <div className="py-2 rounded-md bg-[#E6EFEA]">
              <div className="font-mono text-base font-bold tabular-nums text-[#047857]">
                {counts.strong}
              </div>
              <div className="text-[11px] text-[#0F4D36]">Best</div>
            </div>
            <div className="py-2 rounded-md bg-[#ECEAE4]">
              <div className="font-mono text-base font-bold tabular-nums text-[#1C2326]">
                {counts.good}
              </div>
              <div className="text-[11px] text-[#566166]">Good</div>
            </div>
            <div className="py-2 rounded-md bg-[#FEF3C7]">
              <div className="font-mono text-base font-bold tabular-nums text-[#B45309]">
                {counts.inaccuracy}
              </div>
              <div className="text-[11px] text-[#92400E]">Soft</div>
            </div>
            <div className="py-2 rounded-md bg-[#FFEDD5]">
              <div className="font-mono text-base font-bold tabular-nums text-[#C2410C]">
                {counts.mistake}
              </div>
              <div className="text-[11px] text-[#9A3412]">Mistake</div>
            </div>
            <div className="py-2 rounded-md bg-[#FEE2E2]">
              <div className="font-mono text-base font-bold tabular-nums text-[#B91C1C]">
                {counts.blunder}
              </div>
              <div className="text-[11px] text-[#991B1B]">Blunder</div>
            </div>
          </div>
        </div>

        {saveNotice && (
          <div className="mb-5 rounded-lg bg-[#FEF3C7] border border-[#F59E0B]/50 px-3.5 py-2.5 text-xs text-[#92400E] leading-relaxed">
            {saveNotice}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onReviewMistakes}
            className="px-4 py-2.5 rounded-lg border border-[#C9BFA9] bg-white text-sm font-semibold text-[#1C2326] hover:bg-[#F2ECE1] transition-colors cursor-pointer whitespace-nowrap"
          >
            Review Board
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onGoAcademy}
              className="px-4 py-2.5 rounded-lg text-sm font-medium text-[#566166] hover:bg-[#EDE6D6] transition-colors cursor-pointer whitespace-nowrap"
            >
              Open Academy
            </button>
            <button
              type="button"
              onClick={onPlayAgain}
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Play Again
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
