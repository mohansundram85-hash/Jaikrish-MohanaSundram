import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, DoorOpen, Plus, RefreshCw, Users, XCircle } from 'lucide-react';
import { gameAudio } from '../game/audio';
import type { GameRoomData, Letter, PlayerProfileData, Triad } from '../game/types';
import {
  closeGameRoom,
  createGameRoom,
  joinGameRoom,
  listWaitingRooms,
  RoomMoveError,
  submitRoomMove,
  subscribeToRoom,
} from '../services/roomService';
import {
  buildInviteShareUrl,
  clearMatchmakingEntry,
  findOrQueueQuickMatch,
  sendNotification,
} from '../services/socialService';
import { Board100 } from './Board100';
import { isSafeErrorText, toSafePlayerError } from '../utils/safeError';

function toFriendlyRoomError(err: unknown, fallback: string): string {
  if (err instanceof RoomMoveError) {
    return isSafeErrorText(err.message) ? err.message : fallback;
  }
  if (err instanceof Error) {
    // Handle structured JSON error emitted by handleFirestoreError cleanly for players
    if (err.message.startsWith('{') && err.message.includes('"operationType"')) {
      try {
        const parsed = JSON.parse(err.message) as { error?: string };
        const raw = parsed.error ?? '';
        if (raw.includes('permission-denied') || raw.includes('PERMISSION_DENIED')) {
          return 'Move rejected by game security rules. Wait for the board to sync and try again.';
        }
        const lower = raw.toLowerCase();
        if (lower.includes('unavailable') || lower.includes('network') || lower.includes('offline') || lower.includes('could not reach')) {
          return 'Network error while saving your move. Please check your connection and retry.';
        }
        if (raw.includes('aborted') || raw.includes('contention')) {
          return 'Another update arrived at the same time. Please try again.';
        }
      } catch {
        // fall through to generic fallback
      }
      return fallback;
    }
    const safe = toSafePlayerError(err, fallback, 'social');
    if (safe !== fallback) return safe;
    return isSafeErrorText(err.message) ? err.message : fallback;
  }
  return fallback;
}

interface RoomsViewProps {
  profile: PlayerProfileData;
  isSignedIn: boolean;
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
  onOpenSocial?: () => void;
  onRequestSignIn: () => void;
}

export const RoomsView: React.FC<RoomsViewProps> = ({
  profile,
  isSignedIn,
  initialRoomCode = null,
  onClearInitialRoomCode,
  onOpenSocial,
  onRequestSignIn,
}) => {
  const [rooms, setRooms] = useState<GameRoomData[]>([]);
  const [loading, setLoading] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<GameRoomData | null>(null);
  const [selectedLetter, setSelectedLetter] = useState<Letter>('A');
  const [busy, setBusy] = useState(false);
  const [submittingMove, setSubmittingMove] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const moveInFlightRef = useRef(false);

  const canUseRooms = isSignedIn && !profile.isLocalGuest;

  const refreshRooms = useCallback(async () => {
    if (!canUseRooms) return;
    setLoading(true);
    setError(null);
    try {
      const list = await listWaitingRooms();
      setRooms(list);
    } catch (err) {
      setError(toFriendlyRoomError(err, 'Unable to load rooms.'));
    } finally {
      setLoading(false);
    }
  }, [canUseRooms]);

  useEffect(() => {
    if (canUseRooms && !activeCode) {
      void refreshRooms();
    }
  }, [canUseRooms, activeCode, refreshRooms]);

  useEffect(() => {
    if (!activeCode || !canUseRooms) return;
    const unsub = subscribeToRoom(
      activeCode,
      (updated) => {
        setActiveRoom(updated);
      },
      (err) => {
        setError(toFriendlyRoomError(err, 'Unable to sync room updates.'));
      }
    );
    return () => unsub();
  }, [activeCode, canUseRooms]);

  // Convert stored triadKeys ("i0-i1-i2") into SVG triad overlays for Board100
  const roomTriads: Triad[] = useMemo(() => {
    if (!activeRoom) return [];
    return activeRoom.triadKeys.map((key, idx) => {
      const parts = key.split('-').map((n) => Number(n));
      const cells: [number, number, number] = [
        parts[0] ?? 0,
        parts[1] ?? 0,
        parts[2] ?? 0,
      ];
      const ownerSide = activeRoom.triadOwners[idx] === 'guest' ? 'guest' : 'host';
      const isMyTriad =
        (ownerSide === 'host' && activeRoom.hostId === profile.ownerId) ||
        (ownerSide === 'guest' && activeRoom.guestId === profile.ownerId);
      return {
        id: key,
        cells,
        letters: 'ABC',
        owner: isMyTriad ? 'player' : 'rival',
        moveNumber: idx + 1,
      };
    });
  }, [activeRoom, profile.ownerId]);

  const handleCreate = async () => {
    if (!canUseRooms) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createGameRoom(profile.username, isPublic);
      setActiveRoom(created);
      setActiveCode(created.roomCode);
    } catch (err) {
      setError(toFriendlyRoomError(err, 'Could not create room.'));
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = useCallback(async (codeToJoin: string) => {
    if (!canUseRooms) return;
    setBusy(true);
    setError(null);
    try {
      const joined = await joinGameRoom(codeToJoin, profile.username);
      setActiveRoom(joined);
      setActiveCode(joined.roomCode);
      setJoinCode('');
      void clearMatchmakingEntry();
    } catch (err) {
      setError(toFriendlyRoomError(err, 'Could not join room.'));
    } finally {
      setBusy(false);
    }
  }, [canUseRooms, profile.username]);

  // Auto-open room when arriving from a game invitation or ?invite=CODE link (auth still strictly enforced!)
  useEffect(() => {
    if (canUseRooms && initialRoomCode && /^[A-Z0-9]{6}$/.test(initialRoomCode)) {
      void handleJoin(initialRoomCode);
      onClearInitialRoomCode?.();
    }
  }, [canUseRooms, initialRoomCode, onClearInitialRoomCode, handleJoin]);

  const handleQuickMatch = async () => {
    if (!canUseRooms) return;
    setBusy(true);
    setError(null);
    try {
      const res = await findOrQueueQuickMatch(profile.username, (name) =>
        createGameRoom(name, true)
      );
      if (res.matched) {
        const joined = await joinGameRoom(res.roomCode, profile.username);
        setActiveRoom(joined);
        setActiveCode(joined.roomCode);
      } else {
        setActiveCode(res.roomCode);
      }
    } catch (err) {
      setError(toFriendlyRoomError(err, 'Quick Match could not start right now.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRematch = async () => {
    if (!activeRoom || !canUseRooms) return;
    const opponentId =
      activeRoom.hostId === profile.ownerId ? activeRoom.guestId : activeRoom.hostId;
    setBusy(true);
    setError(null);
    try {
      const next = await createGameRoom(profile.username, false);
      if (opponentId) {
        await sendNotification({
          recipientId: opponentId,
          senderUsername: profile.username,
          category: 'rematch',
          title: 'Rematch Request',
          body: `${profile.username} invited you to a rematch in room ${next.roomCode}.`,
          actionCode: next.roomCode,
        });
      }
      setActiveRoom(next);
      setActiveCode(next.roomCode);
    } catch (err) {
      setError(toFriendlyRoomError(err, 'Could not create rematch room.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCellClick = async (index: number) => {
    if (!activeRoom || busy || moveInFlightRef.current) return;
    moveInFlightRef.current = true;
    setBusy(true);
    setSubmittingMove(true);
    setError(null);
    try {
      const result = await submitRoomMove(
        activeRoom,
        index,
        selectedLetter,
        activeRoom.moveCount
      );
      gameAudio.playPlace(selectedLetter, result.pointsScored > 0);
    } catch (err) {
      setError(toFriendlyRoomError(err, 'Move could not be saved. Please try again.'));
    } finally {
      moveInFlightRef.current = false;
      setSubmittingMove(false);
      setBusy(false);
    }
  };

  const handleCopyCode = () => {
    if (!activeRoom) return;
    void navigator.clipboard?.writeText(buildInviteShareUrl(activeRoom.roomCode));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  if (!canUseRooms) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-10 text-center border border-[#DDD5C6] shadow-xl">
          <Users className="w-10 h-10 text-[#132A2E] mx-auto mb-3" />
          <h1 className="font-display text-3xl font-semibold">Online Game Rooms</h1>
          <p className="text-sm text-[#566166] mt-2 max-w-md mx-auto leading-relaxed">
            Sign in and claim a permanent username to create or join live 100-box matches
            against other players with strict alternating one-letter turns.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="mt-6 px-6 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] transition-colors cursor-pointer"
          >
            Sign In &amp; Claim Username
          </button>
        </div>
      </div>
    );
  }

  // Active multiplayer room board view
  if (activeRoom) {
    const isHost = activeRoom.hostId === profile.ownerId;
    const mySide: 'host' | 'guest' = isHost ? 'host' : 'guest';
    const isMyTurn =
      activeRoom.status === 'active' && activeRoom.turnSide === mySide;

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0D1E21]/70 border border-[#FAF8F3]/12 rounded-xl px-4 py-3">
          <div className="flex items-center gap-4">
            <div>
              <div className="text-[11px] text-[#D8CFC0]/80">Room Code</div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="flex items-center gap-1.5 font-mono text-lg font-bold text-[#FAF8F3] hover:text-[#E8C87A] cursor-pointer"
              >
                {activeRoom.roomCode}
                <Copy className="w-3.5 h-3.5" />
                {copied && (
                  <span className="text-[11px] font-sans font-medium text-[#7FE0B8]">
                    Copied
                  </span>
                )}
              </button>
            </div>
            <div className="h-8 w-px bg-[#FAF8F3]/15" aria-hidden="true" />
            <div className="text-sm">
              <span className="font-semibold text-[#7FB2FF]">
                {activeRoom.hostUsername}
              </span>{' '}
              <span className="font-mono tabular-nums font-bold text-[#FAF8F3]">
                {activeRoom.hostScore}
              </span>
              <span className="text-[#D8CFC0]/60 mx-2">vs</span>
              <span className="font-semibold text-[#F4976C]">
                {activeRoom.guestUsername || 'Waiting...'}
              </span>{' '}
              <span className="font-mono tabular-nums font-bold text-[#FAF8F3]">
                {activeRoom.guestScore}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-[#E8C87A]">
              {activeRoom.status === 'waiting'
                ? 'Waiting for opponent'
                : activeRoom.status === 'cancelled'
                  ? 'Room cancelled'
                  : activeRoom.status === 'finished'
                    ? activeRoom.winnerSide === 'draw'
                      ? 'Draw'
                      : activeRoom.winnerSide === mySide
                        ? 'You won'
                        : 'Opponent won'
                    : isMyTurn
                      ? 'Your turn (1 letter)'
                      : "Opponent's turn"}
            </span>
            {(activeRoom.status === 'waiting' || activeRoom.status === 'active') && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  void closeGameRoom(activeRoom).catch((err) => {
                    setError(toFriendlyRoomError(err, 'Could not close the room right now.'));
                  });
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#FAF8F3]/20 text-xs text-[#D8CFC0] hover:text-[#FAF8F3] hover:bg-[#FAF8F3]/10 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                {activeRoom.status === 'waiting' ? 'Cancel' : 'Resign'}
              </button>
            )}
            {activeRoom.status === 'finished' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRematch()}
                className="px-3 py-1.5 rounded-lg bg-[#047857] text-xs font-semibold text-white hover:bg-[#065F46] cursor-pointer"
              >
                Rematch
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (activeRoom.status === 'waiting') {
                  void clearMatchmakingEntry();
                }
                setActiveCode(null);
                setActiveRoom(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#FAF8F3]/15 text-xs font-semibold text-[#FAF8F3] hover:bg-[#FAF8F3]/25 cursor-pointer"
            >
              Lobby
            </button>
          </div>
        </div>

        {error && (
          <div className="max-w-[604px] mx-auto text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-lg px-4 py-2">
            {error}
          </div>
        )}

        <Board100
          board={activeRoom.board}
          triads={roomTriads}
          selectedLetter={selectedLetter}
          disabled={!isMyTurn || busy}
          lastMoveIndex={activeRoom.lastMoveIndex >= 0 ? activeRoom.lastMoveIndex : null}
          onCellClick={(idx) => void handleCellClick(idx)}
        />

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
          <span className="font-mono text-xs text-[#D8CFC0] tabular-nums">
            {submittingMove
              ? 'Saving move...'
              : `${activeRoom.moveCount}/100 moves · 1 letter per turn`}
          </span>
        </div>
      </div>
    );
  }

  // Lobby view
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#FAF8F3]/15">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#FAF8F3]">
            Online Game Rooms
          </h1>
          <p className="text-sm text-[#D8CFC0] mt-1">
            Live 100-box matches synced through Firestore. Strictly one letter per turn.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleQuickMatch()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C69C4E] text-[#132A2E] text-xs font-bold hover:bg-[#D6B067] cursor-pointer disabled:opacity-50"
          >
            Quick Match
          </button>
          {onOpenSocial && (
            <button
              type="button"
              onClick={onOpenSocial}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FAF8F3]/15 border border-[#FAF8F3]/25 text-xs font-semibold text-[#FAF8F3] hover:bg-[#FAF8F3]/25 cursor-pointer"
            >
              Play With Friends
            </button>
          )}
          <button
            type="button"
            onClick={() => void refreshRooms()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FAF8F3]/10 border border-[#FAF8F3]/20 text-xs font-semibold text-[#FAF8F3] hover:bg-[#FAF8F3]/20 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Create room */}
        <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6] space-y-4">
          <h2 className="font-display text-2xl font-semibold">Create a Room</h2>
          <p className="text-sm text-[#566166] leading-relaxed">
            Share the generated 6-character code with a friend or list your room publicly.
          </p>
          <label className="flex items-center gap-2 text-xs font-medium text-[#1C2326] cursor-pointer">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="rounded border-[#C9BFA9]"
            />
            List in public waiting rooms
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCreate()}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] cursor-pointer disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            {busy ? 'Creating...' : 'Create Room'}
          </button>
        </section>

        {/* Join by code */}
        <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6] space-y-4">
          <h2 className="font-display text-2xl font-semibold">Join by Code</h2>
          <p className="text-sm text-[#566166] leading-relaxed">
            Enter a friend’s 6-character room code to enter the board immediately.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={6}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="ABC234"
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg bg-white border border-[#C9BFA9] font-mono text-sm uppercase tracking-wider text-[#1C2326] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
            <button
              type="button"
              disabled={busy || joinCode.trim().length !== 6}
              onClick={() => void handleJoin(joinCode)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] cursor-pointer disabled:opacity-50"
            >
              <DoorOpen className="w-4 h-4" />
              Join
            </button>
          </div>
        </section>
      </div>

      {/* Public Rooms Table */}
      <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl border border-[#DDD5C6] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#F2ECE1] border-b border-[#E5DEC9] flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">Open Rooms</h2>
          <span className="font-mono text-xs text-[#566166] tabular-nums">
            {rooms.length}
          </span>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-[#566166]">Loading rooms...</div>
        ) : rooms.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#566166]">
            No waiting rooms right now. Create one above to invite an opponent.
          </div>
        ) : (
          <div className="divide-y divide-[#ECE6D8]">
            {rooms.map((r) => (
              <div
                key={r.roomCode}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm"
              >
                <div>
                  <span className="font-mono font-bold text-[#1C2326] mr-3">
                    {r.roomCode}
                  </span>
                  <span className="text-[#566166]">
                    Hosted by <strong className="text-[#1C2326]">{r.hostUsername}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleJoin(r.roomCode)}
                  className="px-4 py-1.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold hover:bg-[#1C3C42] cursor-pointer"
                >
                  {r.hostId === profile.ownerId || r.guestId === profile.ownerId
                    ? 'Resume'
                    : 'Join Room'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
