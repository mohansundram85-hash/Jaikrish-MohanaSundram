import React, { useMemo, useState } from 'react';
import { RefreshCw, Star, Trophy } from 'lucide-react';
import type { LeaderboardRow } from '../game/types';

interface StandingsViewProps {
  rows: LeaderboardRow[];
  currentUserId: string;
  friendIds?: string[];
  isSignedIn: boolean;
  loading: boolean;
  onRefresh: () => void;
  onRequestSignIn: () => void;
}

export const StandingsView: React.FC<StandingsViewProps> = ({
  rows,
  currentUserId,
  friendIds = [],
  isSignedIn,
  loading,
  onRefresh,
  onRequestSignIn,
}) => {
  const [boardTab, setBoardTab] = useState<'global' | 'friends' | 'academy'>('global');

  const displayRows = useMemo(() => {
    const friendSet = new Set([...friendIds, currentUserId]);
    const base =
      boardTab === 'friends' ? rows.filter((r) => friendSet.has(r.ownerId)) : rows.slice();
    if (boardTab === 'academy') {
      return base.sort((a, b) => b.starsTotal - a.starsTotal || b.rating - a.rating);
    }
    return base.sort((a, b) => b.rating - a.rating || b.wins - a.wins);
  }, [rows, friendIds, currentUserId, boardTab]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 mb-5 border-b border-[#FAF8F3]/15">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#FAF8F3]">
            Leaderboard &amp; Standings
          </h1>
          <p className="text-sm text-[#D8CFC0] mt-1.5">
            Community rankings based on player match ratings and Academy mastery stars
            (rules-validated; server replay verification requires backend Admin access).
          </p>
        </div>
        {isSignedIn && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FAF8F3]/10 text-[#FAF8F3] border border-[#FAF8F3]/20 text-xs font-semibold hover:bg-[#FAF8F3]/20 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        )}
      </div>

      {!isSignedIn ? (
        <div className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-10 text-center border border-[#DDD5C6] shadow-xl">
          <Trophy className="w-10 h-10 text-[#C69C4E] mx-auto mb-3" />
          <h2 className="font-display text-2xl font-semibold">
            Sign in to join the standings
          </h2>
          <p className="text-sm text-[#566166] mt-2 max-w-md mx-auto leading-relaxed">
            Claim your permanent username to compete against other players, sync your match
            rating, and preserve your Academy stars forever.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="mt-6 px-6 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] transition-colors cursor-pointer"
          >
            Sign In &amp; Claim Username
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'global', label: 'Global Rating' },
                { id: 'friends', label: 'Friends' },
                { id: 'academy', label: 'Academy Stars' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setBoardTab(t.id)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  boardTab === t.id
                    ? 'bg-[#FAF8F3] text-[#132A2E]'
                    : 'bg-[#0D1E21]/70 text-[#D8CFC0] border border-[#FAF8F3]/15 hover:text-[#FAF8F3]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="bg-[#FAF8F3] text-[#1C2326] rounded-xl border border-[#DDD5C6] shadow-[0_14px_36px_rgba(0,0,0,0.25)] overflow-x-auto">
            {loading ? (
              <div className="p-10 text-center text-sm text-[#566166]">
                Loading standings...
              </div>
            ) : displayRows.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#566166]">
                {boardTab === 'friends'
                  ? 'Add friends in the Social tab to compare rankings side by side.'
                  : 'No ranked players yet. Complete a match to appear first on the table.'}
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E5DEC9] bg-[#F2ECE1] text-xs font-semibold text-[#566166]">
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Player</th>
                    <th className="py-3 px-4 text-right">Rating</th>
                    <th className="py-3 px-4 text-right">Wins</th>
                    <th className="py-3 px-4 text-right">Best Score</th>
                    <th className="py-3 px-4 text-right">Stars</th>
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((row, idx) => {
                    const isMe = row.ownerId === currentUserId;
                    return (
                      <tr
                        key={row.ownerId}
                        className={`border-b border-[#ECE6D8] last:border-b-0 text-sm ${
                          isMe ? 'bg-[#E6EFEA]/70 font-semibold' : 'hover:bg-[#F7F3EB]'
                        }`}
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-[#566166]">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#1C2326]">
                          {row.username}
                          {isMe && (
                            <span className="ml-2 text-xs font-normal text-[#047857]">
                              (You)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#1D4ED8] font-semibold">
                          {row.rating}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {row.wins}/{row.matchesPlayed}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {row.bestScore}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <span className="inline-flex items-center gap-1 text-[#92400E]">
                            <Star className="w-3.5 h-3.5 fill-[#C69C4E] text-[#B45309]" />
                            {row.starsTotal}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
