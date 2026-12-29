import React from 'react';
import { BOARD_SIZE, indexToRC } from '../game/engine';
import type {
  BoardLineOverlay,
  BoardOverlay,
  CellValue,
  Letter,
  Triad,
} from '../game/types';

interface Board100Props {
  board: CellValue[];
  triads: Triad[];
  selectedLetter: Letter;
  disabled?: boolean;
  lastMoveIndex?: number | null;
  overlays?: BoardOverlay[];
  lineOverlays?: BoardLineOverlay[];
  scorePop?: { index: number; points: number; key: number } | null;
  onCellClick: (index: number) => void;
}

const LETTER_COLOR: Record<Letter, string> = {
  A: 'text-[#1D4ED8]',
  B: 'text-[#047857]',
  C: 'text-[#B45309]',
};

const GHOST_COLOR: Record<Letter, string> = {
  A: 'text-[#1D4ED8]/45',
  B: 'text-[#047857]/45',
  C: 'text-[#B45309]/45',
};

function cellCenterPercent(index: number): { x: number; y: number } {
  const { row, col } = indexToRC(index);
  return {
    x: (col + 0.5) * 10,
    y: (row + 0.5) * 10,
  };
}

export const Board100: React.FC<Board100Props> = ({
  board,
  triads,
  selectedLetter,
  disabled = false,
  lastMoveIndex = null,
  overlays = [],
  lineOverlays = [],
  scorePop = null,
  onCellClick,
}) => {
  const overlayByIndex = React.useMemo(() => {
    const map = new Map<number, BoardOverlay>();
    for (const o of overlays) {
      map.set(o.index, o);
    }
    return map;
  }, [overlays]);

  return (
    <div className="w-full max-w-[604px] mx-auto select-none">
      {/* Walnut bezel frame */}
      <div className="rounded-xl bg-[#2D231C] p-2.5 sm:p-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.45)] border border-[#4A3A2E]">
        {/* Top column coordinate strip (1-10) */}
        <div className="grid grid-cols-[20px_1fr] sm:grid-cols-[24px_1fr] items-center mb-1">
          <span aria-hidden="true" />
          <div className="grid grid-cols-10 text-center font-mono text-[10px] sm:text-[11px] text-[#D8CFC0]/80 tabular-nums">
            {Array.from({ length: BOARD_SIZE }, (_, col) => (
              <span key={col}>{col + 1}</span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-[20px_1fr] sm:grid-cols-[24px_1fr] gap-1 items-stretch">
          {/* Left row coordinate strip (1-10) */}
          <div className="grid grid-rows-10 items-center text-center font-mono text-[10px] sm:text-[11px] text-[#D8CFC0]/80 tabular-nums">
            {Array.from({ length: BOARD_SIZE }, (_, row) => (
              <span key={row}>{row + 1}</span>
            ))}
          </div>

          {/* Interactive 10x10 ivory board */}
          <div
            className="relative aspect-square w-full bg-[#FAF8F3] rounded-md overflow-hidden border border-[#C9BFA9]"
            role="grid"
            aria-label="10 by 10 ABC game board"
          >
            <div className="grid grid-cols-10 grid-rows-10 w-full h-full">
              {board.map((value, idx) => {
                const { row, col } = indexToRC(idx);
                const isLast = lastMoveIndex === idx;
                const overlay = overlayByIndex.get(idx);
                const canClick = !disabled && value === null;

                let ringClass = '';
                if (overlay?.kind === 'mistake') {
                  ringClass = 'ring-2 ring-inset ring-[#DC2626] bg-[#FEE2E2]/70';
                } else if (overlay?.kind === 'gift') {
                  ringClass = 'ring-2 ring-inset ring-[#D97706] bg-[#FEF3C7]/80';
                } else if (overlay?.kind === 'best' || overlay?.kind === 'hint') {
                  ringClass = 'ring-2 ring-inset ring-[#047857] bg-[#D1FAE5]/70';
                } else if (overlay?.kind === 'lesson') {
                  ringClass = 'ring-2 ring-inset ring-[#1D4ED8] bg-[#DBEAFE]/60';
                } else if (isLast) {
                  ringClass = 'bg-[#EDE6D6]';
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    role="gridcell"
                    disabled={!canClick}
                    onClick={() => canClick && onCellClick(idx)}
                    aria-label={`Row ${row + 1}, Column ${col + 1}, ${
                      value ? `contains ${value}` : 'empty'
                    }`}
                    className={`group relative flex items-center justify-center border-r border-b border-[#DDD5C6] last:border-r-0 transition-[background-color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D4ED8] ${ringClass} ${
                      canClick
                        ? 'cursor-pointer hover:bg-[#EFEAE0]'
                        : 'cursor-default'
                    }`}
                    style={{
                      borderRightWidth: col === 9 ? 0 : 1,
                      borderBottomWidth: row === 9 ? 0 : 1,
                    }}
                  >
                    {value !== null && (
                      <span
                        className={`relative z-10 font-sans font-bold text-[19px] sm:text-[26px] md:text-[28px] leading-none animate-tile-pop ${LETTER_COLOR[value]}`}
                      >
                        {value}
                      </span>
                    )}

                    {/* Ghost overlay letter from Teacher/Hint */}
                    {value === null && overlay?.letter && (
                      <span
                        className={`relative z-10 font-sans font-bold text-[18px] sm:text-[24px] leading-none ${
                          overlay.kind === 'gift'
                            ? 'text-[#B45309]'
                            : overlay.kind === 'best' || overlay.kind === 'hint'
                              ? 'text-[#047857]'
                              : 'text-[#1D4ED8]'
                        }`}
                      >
                        {overlay.letter}
                      </span>
                    )}

                    {/* Small label tag on gift/best overlays */}
                    {overlay?.label && (
                      <span
                        className={`absolute top-0.5 right-0.5 z-20 font-mono text-[8px] sm:text-[9px] font-semibold leading-none px-0.5 rounded ${
                          overlay.kind === 'gift'
                            ? 'bg-[#D97706] text-white'
                            : 'bg-[#047857] text-white'
                        }`}
                      >
                        {overlay.label}
                      </span>
                    )}

                    {/* Subtle hover ghost of active letter on empty cells */}
                    {canClick && !overlay?.letter && (
                      <span
                        className={`opacity-0 group-hover:opacity-100 transition-opacity duration-100 font-sans font-bold text-[18px] sm:text-[24px] leading-none pointer-events-none ${GHOST_COLOR[selectedLetter]}`}
                      >
                        {selectedLetter}
                      </span>
                    )}

                    {/* Subtle corner dot marking last played tile */}
                    {isLast && !overlay && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full bg-[#2D231C]/50"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* SVG layer for scored ABC/CBA triad lines and Teacher teaching lines */}
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full z-20"
              aria-hidden="true"
            >
              {triads.map((t) => {
                const start = cellCenterPercent(t.cells[0]);
                const end = cellCenterPercent(t.cells[2]);
                const stroke = t.owner === 'player' ? '#1D4ED8' : '#C2410C';
                return (
                  <line
                    key={t.id}
                    x1={start.x}
                    y1={start.y}
                    x2={end.x}
                    y2={end.y}
                    stroke={stroke}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeOpacity="0.62"
                  />
                );
              })}

              {lineOverlays.map((lo, idx) => {
                const start = cellCenterPercent(lo.cells[0]);
                const end = cellCenterPercent(lo.cells[2]);
                const stroke =
                  lo.kind === 'mistake-gift'
                    ? '#D97706'
                    : lo.kind === 'missed-best'
                      ? '#047857'
                      : '#1D4ED8';
                return (
                  <line
                    key={`${lo.kind}-${idx}-${lo.cells.join('-')}`}
                    x1={start.x}
                    y1={start.y}
                    x2={end.x}
                    y2={end.y}
                    stroke={stroke}
                    strokeWidth="1.4"
                    strokeDasharray="2.4 1.6"
                    strokeLinecap="round"
                    strokeOpacity="0.92"
                  />
                );
              })}
            </svg>

            {/* Floating +pts indicator on score */}
            {scorePop && (
              <div
                key={scorePop.key}
                className="pointer-events-none absolute z-30 font-mono font-bold text-sm sm:text-base text-[#1D4ED8] bg-[#FAF8F3]/95 border border-[#1D4ED8]/40 rounded-md px-1.5 py-0.5 shadow-sm animate-score-float"
                style={{
                  left: `${cellCenterPercent(scorePop.index).x}%`,
                  top: `${Math.max(8, cellCenterPercent(scorePop.index).y - 6)}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                +{scorePop.points}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
