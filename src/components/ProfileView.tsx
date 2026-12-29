import React, { useState } from 'react';
import { Award, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { ACHIEVEMENTS } from '../game/achievements';
import type { MatchSummaryRecord, PlayerProfileData } from '../game/types';

interface ProfileViewProps {
  profile: PlayerProfileData;
  matches: MatchSummaryRecord[];
  isSignedIn: boolean;
  onRequestSignIn: () => void;
  onSignOut: () => void;
}

const EMBLEM_IMG = '/src/assets/images/rank_emblem_1798522113148.jpg';

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  matches,
  isSignedIn,
  onRequestSignIn,
  onSignOut,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const winRate =
    profile.matchesPlayed > 0
      ? Math.round((profile.matchesWon / profile.matchesPlayed) * 100)
      : 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Permanent Identity Hero Card */}
      <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 sm:p-8 border border-[#DDD5C6] shadow-[0_14px_36px_rgba(0,0,0,0.25)] flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          {!imgFailed ? (
            <img
              src={EMBLEM_IMG}
              alt="ABC 100 Academy rank emblem"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-20 h-20 rounded-xl object-cover border border-[#D8CFC0] shrink-0"
            />
          ) : (
            <div className="w-20 h-20 rounded-xl bg-[#132A2E] text-[#C69C4E] flex items-center justify-center font-display text-3xl font-semibold shrink-0">
              A
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-3xl font-semibold text-[#1C2326]">
                {profile.username}
              </h1>
              {profile.isLocalGuest ? (
                <span className="text-xs font-medium text-[#92400E]">
                  Local Guest
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#047857]">
                  <Lock className="w-3.5 h-3.5" />
                  Permanent ID
                </span>
              )}
            </div>
            <p className="text-sm text-[#566166] mt-1">
              Level {Math.max(1, Math.floor(profile.xp / 200) + 1)} · {profile.rankTitle} ·{' '}
              {profile.xp} XP · Rating{' '}
              <span className="font-mono tabular-nums font-semibold text-[#1C2326]">
                {profile.rating}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {profile.isLocalGuest || !isSignedIn ? (
            <button
              type="button"
              onClick={onRequestSignIn}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4" />
              Save Permanent Username
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#C9BFA9] bg-white text-xs font-semibold text-[#566166] hover:text-[#1C2326] hover:bg-[#F2ECE1] transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          )}
        </div>
      </section>

      {/* Core Statistics Strip */}
      <section className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {[
          { label: 'Matches Played', val: profile.matchesPlayed },
          { label: 'Win Rate', val: `${winRate}%` },
          { label: 'Best Score', val: profile.bestScore },
          { label: 'Best Strike', val: `+${profile.bestCombo}` },
          { label: 'Academy Stars', val: `${profile.starsTotal}/36` },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-[#FAF8F3] text-[#1C2326] rounded-xl px-4 py-4 border border-[#DDD5C6]"
          >
            <div className="text-xs text-[#566166]">{stat.label}</div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#1C2326] mt-1">
              {stat.val}
            </div>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Achievements */}
        <section className="lg:col-span-3 bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6]">
          <div className="flex items-center justify-between border-b border-[#E5DEC9] pb-3 mb-4">
            <h2 className="font-display text-2xl font-semibold">Achievements</h2>
            <span className="font-mono text-xs text-[#566166] tabular-nums">
              {profile.achievements.length}/{ACHIEVEMENTS.length} unlocked
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {ACHIEVEMENTS.map((ach) => {
              const unlocked = profile.achievements.includes(ach.id);
              return (
                <div
                  key={ach.id}
                  className={`rounded-lg p-3.5 border transition-colors ${
                    unlocked
                      ? 'bg-[#F2ECE1] border-[#C69C4E]/60'
                      : 'bg-white/60 border-[#E5DEC9] opacity-65'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#1C2326]">
                      {ach.title}
                    </span>
                    <Award
                      className={`w-4 h-4 shrink-0 ${
                        unlocked ? 'text-[#B45309]' : 'text-[#A8A29E]'
                      }`}
                    />
                  </div>
                  <p className="text-xs text-[#566166] mt-1 leading-relaxed">
                    {ach.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Match History */}
        <section className="lg:col-span-2 bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6]">
          <div className="flex items-center justify-between border-b border-[#E5DEC9] pb-3 mb-4">
            <h2 className="font-display text-2xl font-semibold">Recent Matches</h2>
            <span className="font-mono text-xs text-[#566166] tabular-nums">
              {matches.length}
            </span>
          </div>
          {matches.length === 0 ? (
            <p className="text-sm text-[#566166] leading-relaxed py-6">
              Finish a 100-box match to build your permanent score and accuracy log.
            </p>
          ) : (
            <div className="space-y-2 max-h-[380px] overflow-y-auto panel-scroll pr-1">
              {matches.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-3 py-2.5 border-b border-[#ECE6D8] last:border-b-0 text-sm"
                >
                  <div>
                    <div className="font-semibold text-[#1C2326] capitalize">
                      {m.outcome === 'win'
                        ? 'Victory'
                        : m.outcome === 'loss'
                          ? 'Loss'
                          : 'Draw'}{' '}
                      <span className="font-normal text-xs text-[#566166]">
                        · {m.difficulty}
                      </span>
                    </div>
                    <div className="text-xs text-[#566166] font-mono tabular-nums">
                      {m.createdAtLabel} · {m.blunders} blunder
                      {m.blunders === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="font-mono font-bold tabular-nums text-base">
                    <span className="text-[#1D4ED8]">{m.playerScore}</span>
                    <span className="text-[#A8A29E] mx-1">–</span>
                    <span className="text-[#C2410C]">{m.rivalScore}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
