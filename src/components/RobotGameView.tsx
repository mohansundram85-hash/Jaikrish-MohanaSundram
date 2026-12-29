import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, Home, Pause, RotateCcw, Shield, Sparkles, Trophy } from 'lucide-react';
import { gameAudio } from '../game/audio';
import {
  applyValidatedRobotMatchMove,
  createInitialRobotMatch,
  ROBOT_PROFILES,
  selectRobotMove,
  type RobotDifficulty,
  type RobotMatchState,
} from '../game/robot';
import type { Letter } from '../game/types';
import { Board100 } from './Board100';

interface RobotGameViewProps {
  playerName: string;
  onGoHome: () => void;
}

const DIFFICULTY_ORDER: RobotDifficulty[] = ['easy', 'medium', 'hard'];

const DIFFICULTY_STYLES: Record<
  RobotDifficulty,
  { badge: string; accent: string; ring: string }
> = {
  easy: {
    badge: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
    accent: 'text-[#047857]',
    ring: 'border-[#047857] ring-2 ring-[#047857]/25',
  },
  medium: {
    badge: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
    accent: 'text-[#1D4ED8]',
    ring: 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/25',
  },
  hard: {
    badge: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    accent: 'text-[#B45309]',
    ring: 'border-[#B45309] ring-2 ring-[#B45309]/25',
  },
};

export const RobotGameView: React.FC<RobotGameViewProps> = ({
  playerName,
  onGoHome,
}) => {
  const [selectedDifficulty, setSelectedDifficulty] = useState<RobotDifficulty>('medium');
  const [inMatch, setInMatch] = useState(false);
  const [matchState, setMatchState] = useState<RobotMatchState>(() => createInitialRobotMatch());
  const [selectedLetter, setSelectedLetter] = useState<Letter>('A');
  const [statusMessage, setStatusMessage] = useState('Your turn');
  const [error, setError] = useState<string | null>(null);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [paused, setPaused] = useState(false);

  const robotTimerRef = useRef<number | null>(null);
  const matchStateRef = useRef<RobotMatchState>(matchState);
  matchStateRef.current = matchState;

  const activeRobot = ROBOT_PROFILES[selectedDifficulty];

  const clearRobotTimer = useCallback(() => {
    if (robotTimerRef.current !== null) {
      window.clearTimeout(robotTimerRef.current);
      robotTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearRobotTimer, [clearRobotTimer]);

  // Keyboard shortcuts for A / B / C letter switching during active robot match
  useEffect(() => {
    if (!inMatch || matchState.status !== 'active' || paused || showExitConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toUpperCase();
      if (key === 'A' || key === 'B' || key === 'C') {
        setSelectedLetter(key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inMatch, matchState.status, paused, showExitConfirm]);

  const startMatch = (diff: RobotDifficulty = selectedDifficulty) => {
    clearRobotTimer();
    setSelectedDifficulty(diff);
    setMatchState(createInitialRobotMatch());
    setSelectedLetter('A');
    setStatusMessage('Your turn');
    setError(null);
    setPaused(false);
    setShowExitConfirm(false);
    setInMatch(true);
  };

  // Trigger robot move strictly on rival's turn inside active local match
  useEffect(() => {
    if (!inMatch || paused || showExitConfirm) return;
    if (matchState.status !== 'active' || matchState.turn !== 'rival') return;

    setStatusMessage('Robot is thinking...');
    const delayMs =
      selectedDifficulty === 'easy' ? 420 : selectedDifficulty === 'medium' ? 520 : 620;

    robotTimerRef.current = window.setTimeout(() => {
      robotTimerRef.current = null;
      const latest = matchStateRef.current;
      if (latest.status !== 'active' || latest.turn !== 'rival') return;

      const choice = selectRobotMove(
        latest.board,
        new Set(latest.triadKeys),
        selectedDifficulty
      );
      if (!choice) return;

      try {
        const result = applyValidatedRobotMatchMove(
          latest,
          'rival',
          choice.index,
          choice.letter
        );
        gameAudio.playPlace(choice.letter, result.pointsScored > 0);
        setMatchState(result.nextState);
        if (result.nextState.status === 'finished') {
          setStatusMessage('Match completed!');
        } else if (result.pointsScored > 0) {
          setStatusMessage(`Robot scored! (+${result.pointsScored}) · Your turn`);
        } else {
          setStatusMessage('Your turn');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Robot move could not be applied.');
      }
    }, delayMs);

    return clearRobotTimer;
  }, [inMatch, paused, showExitConfirm, matchState.status, matchState.turn, matchState.moveCount, selectedDifficulty, clearRobotTimer]);

  const handlePlayerCellClick = (index: number) => {
    if (
      !inMatch ||
      paused ||
      showExitConfirm ||
      matchState.status !== 'active' ||
      matchState.turn !== 'player'
    ) {
      return;
    }
    setError(null);
    try {
      const result = applyValidatedRobotMatchMove(
        matchState,
        'player',
        index,
        selectedLetter
      );
      gameAudio.playPlace(selectedLetter, result.pointsScored > 0);
      setMatchState(result.nextState);
      if (result.nextState.status === 'finished') {
        setStatusMessage('Match completed!');
      } else if (result.pointsScored > 0) {
        setStatusMessage(`You scored! (+${result.pointsScored}) · Robot is thinking...`);
      } else {
        setStatusMessage('Robot is thinking...');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid move.');
    }
  };

  const handleRequestExit = (action: 'home' | 'difficulty') => {
    if (matchState.status === 'active' && matchState.moveCount > 0) {
      setShowExitConfirm(true);
      setPaused(true);
      pendingExitActionRef.current = action;
      return;
    }
    clearRobotTimer();
    if (action === 'home') {
      onGoHome();
    } else {
      setInMatch(false);
    }
  };

  const pendingExitActionRef = useRef<'home' | 'difficulty'>('home');

  // ---- DIFFICULTY SELECTION SCREEN ----
  if (!inMatch) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#FAF8F3]/15">
          <div>
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D8CFC0] hover:text-[#FAF8F3] mb-2 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Home
            </button>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#FAF8F3] flex items-center gap-3">
              <Bot className="w-8 h-8 text-[#C69C4E]" />
              Play with Robot
            </h1>
            <p className="text-sm text-[#D8CFC0] mt-1.5 max-w-2xl">
              Challenge an ABC 100 robot rival on the classic 10×10 board. Practice matches run
              locally on your device without affecting online multiplayer rooms.
            </p>
          </div>
          <div className="text-xs text-[#D8CFC0] bg-[#0D1E21]/70 border border-[#FAF8F3]/15 rounded-lg px-3.5 py-2">
            Playing as <strong className="text-[#FAF8F3]">{playerName}</strong>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {DIFFICULTY_ORDER.map((diffId) => {
            const profile = ROBOT_PROFILES[diffId];
            const style = DIFFICULTY_STYLES[diffId];
            const selected = selectedDifficulty === diffId;
            return (
              <button
                key={diffId}
                type="button"
                onClick={() => setSelectedDifficulty(diffId)}
                className={`text-left bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border transition-all cursor-pointer flex flex-col justify-between shadow-lg ${
                  selected ? style.ring : 'border-[#DDD5C6] hover:border-[#C69C4E]'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-bold tracking-wider px-2.5 py-0.5 rounded-full border ${style.badge}`}
                    >
                      {profile.label}
                    </span>
                    {diffId === 'hard' ? (
                      <Trophy className={`w-4 h-4 ${style.accent}`} />
                    ) : diffId === 'medium' ? (
                      <Shield className={`w-4 h-4 ${style.accent}`} />
                    ) : (
                      <Sparkles className={`w-4 h-4 ${style.accent}`} />
                    )}
                  </div>
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-[#1C2326]">
                      {profile.name}
                    </h2>
                    <p className={`text-xs font-semibold ${style.accent}`}>
                      {profile.subtitle}
                    </p>
                  </div>
                  <p className="text-xs text-[#4A555A] leading-relaxed">
                    {profile.description}
                  </p>
                  <ul className="space-y-1.5 pt-1 text-xs text-[#1C2326]">
                    {profile.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 bg-current ${style.accent}`} />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mt-5 pt-3 border-t border-[#ECE6D8] text-xs font-semibold flex items-center justify-between">
                  <span className={selected ? style.accent : 'text-[#566166]'}>
                    {selected ? 'Selected opponent' : 'Select difficulty'}
                  </span>
                  <span className="font-mono text-[#78716C]">10×10</span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="bg-[#0D1E21]/70 border border-[#FAF8F3]/15 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-[#D8CFC0] space-y-1 max-w-xl">
            <p className="font-semibold text-[#FAF8F3]">
              Ready: {playerName} vs {activeRobot.name} ({activeRobot.label})
            </p>
            <p>
              Exact rules: 10×10 board (100 cells) · A, B, or C only · ABC/CBA scoring in all
              4 directions · One letter per turn · Zero extra turns after scoring.
            </p>
          </div>
          <button
            type="button"
            onClick={() => startMatch(selectedDifficulty)}
            className="px-7 py-3 rounded-lg bg-[#FAF8F3] text-[#132A2E] text-sm font-bold hover:bg-[#EDE6D6] transition-colors shadow-lg cursor-pointer whitespace-nowrap"
          >
            Start Match vs {activeRobot.name}
          </button>
        </div>
      </div>
    );
  }

  // ---- ACTIVE ROBOT MATCH VIEW ----
  const isPlayerTurn = matchState.status === 'active' && matchState.turn === 'player';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
      {/* Match HUD header */}
      <div className="max-w-[604px] mx-auto flex flex-wrap items-center justify-between gap-3 bg-[#0D1E21]/75 border border-[#FAF8F3]/15 rounded-xl px-4 py-3">
        <div className="flex items-center gap-4">
          <div>
            <div className="text-[11px] text-[#D8CFC0]/80">{playerName}</div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#7FB2FF] leading-tight">
              {matchState.playerScore}
            </div>
          </div>
          <div className="h-7 w-px bg-[#FAF8F3]/15" aria-hidden="true" />
          <div>
            <div className="text-[11px] text-[#D8CFC0]/80 flex items-center gap-1.5">
              <span>{activeRobot.name}</span>
              <span className="font-mono text-[10px] uppercase text-[#E8C87A]">
                ({activeRobot.label})
              </span>
            </div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#F4976C] leading-tight">
              {matchState.rivalScore}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            disabled={matchState.status === 'finished'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FAF8F3]/20 text-xs text-[#D8CFC0] hover:text-[#FAF8F3] hover:bg-[#FAF8F3]/10 cursor-pointer disabled:opacity-40"
            title={paused ? 'Resume match' : 'Pause match'}
          >
            <Pause className="w-3.5 h-3.5" />
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            onClick={() => startMatch(selectedDifficulty)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FAF8F3]/20 text-xs text-[#D8CFC0] hover:text-[#FAF8F3] hover:bg-[#FAF8F3]/10 cursor-pointer"
            title="Restart match"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restart
          </button>
          <button
            type="button"
            onClick={() => handleRequestExit('home')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FAF8F3]/15 text-xs font-semibold text-[#FAF8F3] hover:bg-[#FAF8F3]/25 cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
            Home
          </button>
        </div>
      </div>

      {/* Live status strip */}
      <div className="max-w-[604px] mx-auto flex items-center justify-between gap-3 px-4 py-2 rounded-lg bg-[#0D1E21]/55 border border-[#FAF8F3]/10 text-xs">
        <span className="font-semibold text-[#E8C87A]">
          {paused ? 'Match paused' : statusMessage}
        </span>
        <span className="font-mono text-[#D8CFC0] tabular-nums">
          {matchState.moveCount}/100 moves
        </span>
      </div>

      {error && (
        <div className="max-w-[604px] mx-auto text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-lg px-4 py-2">
          {error}
        </div>
      )}

      {/* 10x10 Board */}
      <Board100
        board={matchState.board}
        triads={matchState.triads}
        selectedLetter={selectedLetter}
        disabled={!isPlayerTurn || paused}
        lastMoveIndex={matchState.lastMoveIndex}
        onCellClick={handlePlayerCellClick}
      />

      {/* Letter picker */}
      <div className="max-w-[604px] mx-auto flex flex-wrap items-center justify-between gap-3 bg-[#0D1E21]/65 border border-[#FAF8F3]/12 rounded-xl px-4 py-2.5">
        <div className="flex items-center gap-2">
          {(['A', 'B', 'C'] as const).map((letter) => {
            const active = selectedLetter === letter;
            const style =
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
                className={`w-12 h-10 rounded-lg border font-bold text-lg cursor-pointer ${style}`}
              >
                {letter}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => handleRequestExit('difficulty')}
          className="text-xs font-semibold text-[#D8CFC0] hover:text-[#FAF8F3] cursor-pointer"
        >
          Change Difficulty
        </button>
      </div>

      {/* Exit confirmation modal */}
      {showExitConfirm && (
        <div
          className="fixed inset-0 z-50 bg-[#0B191C]/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6] shadow-2xl space-y-4">
            <h2 className="font-display text-2xl font-semibold">Leave current match?</h2>
            <p className="text-xs text-[#566166] leading-relaxed">
              Your local progress against {activeRobot.name} ({matchState.moveCount}/100 moves)
              will be cleared if you leave.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowExitConfirm(false);
                  setPaused(false);
                }}
                className="px-4 py-2 rounded-lg border border-[#C9BFA9] text-xs font-semibold text-[#566166] cursor-pointer"
              >
                Keep Playing
              </button>
              <button
                type="button"
                onClick={() => {
                  clearRobotTimer();
                  setShowExitConfirm(false);
                  setPaused(false);
                  if (pendingExitActionRef.current === 'home') {
                    onGoHome();
                  } else {
                    setInMatch(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#B45309] text-white text-xs font-semibold cursor-pointer"
              >
                Leave Match
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Final match recap modal */}
      {matchState.status === 'finished' && (
        <div
          className="fixed inset-0 z-50 bg-[#0B191C]/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[#FAF8F3] text-[#1C2326] rounded-xl p-7 border border-[#DDD5C6] shadow-2xl text-center space-y-5">
            <Trophy className="w-10 h-10 text-[#C69C4E] mx-auto" />
            <div>
              <h2 className="font-display text-3xl font-semibold">
                {matchState.winner === 'player'
                  ? 'Victory!'
                  : matchState.winner === 'rival'
                    ? `${activeRobot.name} Wins`
                    : 'Draw Match!'}
              </h2>
              <p className="text-xs text-[#566166] mt-1">
                100/100 moves completed against {activeRobot.name} ({activeRobot.label}).
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 bg-[#F2ECE1] rounded-xl p-4 border border-[#E5DEC9]">
              <div>
                <div className="text-xs text-[#566166] truncate">{playerName}</div>
                <div className="font-mono text-3xl font-bold text-[#1D4ED8] tabular-nums">
                  {matchState.playerScore}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#566166] truncate">{activeRobot.name}</div>
                <div className="font-mono text-3xl font-bold text-[#B45309] tabular-nums">
                  {matchState.rivalScore}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-[#78716C]">
              Practice robot matches run locally and do not modify ranked ratings or multiplayer rooms.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => startMatch(selectedDifficulty)}
                className="px-5 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-bold hover:bg-[#1C3C42] cursor-pointer"
              >
                Restart Match
              </button>
              <button
                type="button"
                onClick={() => setInMatch(false)}
                className="px-4 py-2.5 rounded-lg border border-[#C9BFA9] text-xs font-semibold text-[#1C2326] cursor-pointer"
              >
                Change Difficulty
              </button>
              <button
                type="button"
                onClick={onGoHome}
                className="px-4 py-2.5 rounded-lg border border-[#C9BFA9] text-xs font-semibold text-[#566166] cursor-pointer"
              >
                Return Home
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
