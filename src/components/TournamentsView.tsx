import React, { useCallback, useEffect, useState } from 'react';
import { Award, Plus, RefreshCw, Trophy, Users } from 'lucide-react';
import type { PlayerProfileData, TournamentRecord } from '../game/types';
import {
  advanceTournamentStatus,
  createTournament,
  fetchTournaments,
  joinTournament,
  leaveTournament,
} from '../services/socialService';
import { toSafePlayerError } from '../utils/safeError';

interface TournamentsViewProps {
  profile: PlayerProfileData;
  isSignedIn: boolean;
  onRequestSignIn: () => void;
}

export const TournamentsView: React.FC<TournamentsViewProps> = ({
  profile,
  isSignedIn,
  onRequestSignIn,
}) => {
  const [tournaments, setTournaments] = useState<TournamentRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState('');
  const [tier, setTier] = useState<TournamentRecord['tier']>('daily');
  const [maxPlayers, setMaxPlayers] = useState<4 | 8>(4);
  const [isPrivate, setIsPrivate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canUse = isSignedIn && !profile.isLocalGuest;

  const refresh = useCallback(async () => {
    if (!canUse) return;
    setLoading(true);
    setError(null);
    try {
      setTournaments(await fetchTournaments());
    } catch (err) {
      setError(toSafePlayerError(err, 'Unable to load tournaments right now.', 'social'));
    } finally {
      setLoading(false);
    }
  }, [canUse]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createTournament({
        title,
        tier,
        hostUsername: profile.username,
        isPrivate,
        maxPlayers,
      });
      setTitle('');
      await refresh();
    } catch (err) {
      setError(toSafePlayerError(err, 'Could not create tournament right now.', 'social'));
    }
  };

  if (!canUse) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-10 text-center border border-[#DDD5C6] shadow-xl">
          <Trophy className="w-10 h-10 text-[#C69C4E] mx-auto mb-3" />
          <h1 className="font-display text-3xl font-semibold">Free Community Tournaments</h1>
          <p className="text-sm text-[#566166] mt-2 max-w-md mx-auto leading-relaxed">
            Sign in with Google to host or join free daily, weekly, seasonal, and private
            friend brackets for non-cash championship crests and titles.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="mt-6 px-6 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] cursor-pointer"
          >
            Sign In &amp; Claim Username
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#FAF8F3]/15">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#FAF8F3]">
            Tournaments
          </h1>
          <p className="text-sm text-[#D8CFC0] mt-1">
            Free-entry brackets with non-cash Academy badges and titles.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FAF8F3]/10 border border-[#FAF8F3]/20 text-xs font-semibold text-[#FAF8F3] hover:bg-[#FAF8F3]/20 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      {/* Host tournament form */}
      <form
        onSubmit={(e) => void handleCreate(e)}
        className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
      >
        <div className="lg:col-span-2">
          <label className="block text-xs font-semibold text-[#566166] mb-1">
            Tournament Name
          </label>
          <input
            type="text"
            required
            maxLength={60}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Friday Evening Cup"
            className="w-full px-3 py-2 rounded-lg bg-white border border-[#C9BFA9] text-sm focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#566166] mb-1">Tier</label>
          <select
            value={tier}
            onChange={(e) => setTier(e.target.value as TournamentRecord['tier'])}
            className="w-full px-3 py-2 rounded-lg bg-white border border-[#C9BFA9] text-sm"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="seasonal">Seasonal</option>
            <option value="private">Private Friends</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#566166] mb-1">Bracket Size</label>
          <select
            value={maxPlayers}
            onChange={(e) => setMaxPlayers(Number(e.target.value) === 8 ? 8 : 4)}
            className="w-full px-3 py-2 rounded-lg bg-white border border-[#C9BFA9] text-sm"
          >
            <option value={4}>4 Players</option>
            <option value={8}>8 Players</option>
          </select>
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Host Free
        </button>
        <label className="sm:col-span-2 lg:col-span-5 flex items-center gap-2 text-xs text-[#566166] cursor-pointer">
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(e) => setIsPrivate(e.target.checked)}
          />
          Private invite-only bracket (only visible to host &amp; registered players)
        </label>
      </form>

      {/* Tournament List & Simple Bracket Pairing */}
      <div className="space-y-4">
        {tournaments.length === 0 ? (
          <div className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-10 text-center border border-[#DDD5C6] text-sm text-[#566166]">
            No tournaments scheduled yet. Host the first free bracket above.
          </div>
        ) : (
          tournaments.map((t) => {
            const joined = t.participantIds.includes(profile.ownerId);
            const isHost = t.hostId === profile.ownerId;
            const pairs: Array<[string, string]> = [];
            for (let i = 0; i < t.participantIds.length; i += 2) {
              const a = t.participantUsernames[t.participantIds[i]] ?? 'TBD';
              const b = t.participantIds[i + 1]
                ? t.participantUsernames[t.participantIds[i + 1]] ?? 'TBD'
                : 'BYE';
              pairs.push([a, b]);
            }
            return (
              <section
                key={t.id}
                className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-5 border border-[#DDD5C6] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-2xl font-semibold">{t.title}</h2>
                      <span className="text-xs font-semibold uppercase tracking-wide text-[#92400E]">
                        {t.tier}
                      </span>
                    </div>
                    <p className="text-xs text-[#566166] mt-0.5 flex flex-wrap items-center gap-3">
                      <span>Hosted by {t.hostUsername}</span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {t.participantIds.length}/{t.maxPlayers}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Award className="w-3.5 h-3.5 text-[#B45309]" />
                        {t.rewardLabel}
                      </span>
                      <span className="capitalize font-semibold text-[#132A2E]">
                        {t.status}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {t.status === 'open' && !joined && t.participantIds.length < t.maxPlayers && (
                      <button
                        type="button"
                        onClick={() =>
                          void joinTournament(t, profile.username)
                            .then(() => refresh())
                            .catch((err) =>
                              setError(
                                toSafePlayerError(err, 'Unable to register right now.', 'social')
                              )
                            )
                        }
                        className="px-4 py-1.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-xs font-semibold cursor-pointer"
                      >
                        Register Free
                      </button>
                    )}
                    {t.status === 'open' && joined && !isHost && (
                      <button
                        type="button"
                        onClick={() =>
                          void leaveTournament(t)
                            .then(() => refresh())
                            .catch((err) =>
                              setError(
                                toSafePlayerError(err, 'Unable to withdraw right now.', 'social')
                              )
                            )
                        }
                        className="px-4 py-1.5 rounded-lg border border-[#C9BFA9] text-xs font-semibold text-[#566166] cursor-pointer"
                      >
                        Withdraw
                      </button>
                    )}
                    {isHost && t.status === 'open' && t.participantIds.length >= 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          void advanceTournamentStatus(t, 'active')
                            .then(() => refresh())
                            .catch((err) =>
                              setError(
                                toSafePlayerError(err, 'Unable to start bracket right now.', 'social')
                              )
                            )
                        }
                        className="px-4 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer"
                      >
                        Start Bracket
                      </button>
                    )}
                  </div>
                </div>

                {pairs.length > 0 && (
                  <div className="pt-3 border-t border-[#ECE6D8] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {pairs.map(([a, b], idx) => (
                      <div
                        key={idx}
                        className="rounded-lg bg-[#F2ECE1] border border-[#E5DEC9] px-3.5 py-2 flex items-center justify-between text-xs font-medium"
                      >
                        <span className="font-mono text-[#78716C]">Match {idx + 1}</span>
                        <span>
                          <strong>{a}</strong> <span className="text-[#78716C]">vs</span>{' '}
                          <strong>{b}</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
};
