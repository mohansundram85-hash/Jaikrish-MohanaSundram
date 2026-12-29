import React, { useState } from 'react';
import { Bell, Settings as SettingsIcon, ShieldCheck, Volume2 } from 'lucide-react';
import type { NotificationPreferences } from '../game/types';

interface SettingsViewProps {
  muted: boolean;
  onToggleMute: () => void;
  notifPrefs: NotificationPreferences;
  onChangeNotifPrefs: (next: NotificationPreferences) => void;
}

type DiagStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'connected' }
  | { state: 'unavailable'; category: string };

export const SettingsView: React.FC<SettingsViewProps> = ({
  muted,
  onToggleMute,
  notifPrefs,
  onChangeNotifPrefs,
}) => {
  const [diag, setDiag] = useState<DiagStatus>({ state: 'idle' });

  const togglePref = (key: keyof NotificationPreferences) => {
    onChangeNotifPrefs({ ...notifPrefs, [key]: !notifPrefs[key] });
  };

  const checkServerDiagnostics = async () => {
    setDiag({ state: 'checking' });
    try {
      const res = await fetch('/api/diagnostics/firestore');
      const data = (await res.json()) as {
        firestoreStatus?: string;
        errorCategory?: string | null;
      };
      if (res.ok && data.firestoreStatus === 'connected') {
        setDiag({ state: 'connected' });
      } else {
        setDiag({
          state: 'unavailable',
          category:
            typeof data.errorCategory === 'string' && data.errorCategory
              ? data.errorCategory
              : 'UNAVAILABLE',
        });
      }
    } catch {
      setDiag({ state: 'unavailable', category: 'NETWORK_ERROR' });
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="pb-4 border-b border-[#FAF8F3]/15">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#FAF8F3] flex items-center gap-3">
          <SettingsIcon className="w-7 h-7 text-[#C69C4E]" />
          Settings
        </h1>
        <p className="text-sm text-[#D8CFC0] mt-1">
          Audio cues, notifications, and platform status.
        </p>
      </div>

      <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6] space-y-4">
        <h2 className="font-display text-xl font-semibold flex items-center gap-2">
          <Volume2 className="w-5 h-5 text-[#132A2E]" />
          Sound &amp; Gameplay
        </h2>
        <label className="flex items-center justify-between gap-4 py-2 text-sm cursor-pointer">
          <span>Enable board placement &amp; triad audio cues</span>
          <input type="checkbox" checked={!muted} onChange={onToggleMute} className="w-4 h-4" />
        </label>
        <p className="text-xs text-[#566166]">
          Core rules are locked globally: 10×10 board, A/B/C letters, ABC/CBA scoring, one
          letter per turn, and zero extra turns after scoring.
        </p>
      </section>

      <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6] space-y-3">
        <h2 className="font-display text-xl font-semibold flex items-center gap-2">
          <Bell className="w-5 h-5 text-[#132A2E]" />
          Notifications
        </h2>
        {(
          [
            { key: 'friendRequests', label: 'Friend requests & acceptances' },
            { key: 'gameInvites', label: 'Private room game invitations' },
            { key: 'matchUpdates', label: 'Match starts, joins, and rematches' },
            { key: 'tournaments', label: 'Tournament announcements' },
          ] as const
        ).map((item) => (
          <label
            key={item.key}
            className="flex items-center justify-between gap-4 py-2 border-b border-[#ECE6D8] last:border-b-0 text-sm cursor-pointer"
          >
            <span>{item.label}</span>
            <input
              type="checkbox"
              checked={notifPrefs[item.key]}
              onChange={() => togglePref(item.key)}
              className="w-4 h-4"
            />
          </label>
        ))}
      </section>

      <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6] space-y-3 text-xs text-[#4A555A] leading-relaxed">
        <h2 className="font-display text-xl font-semibold text-[#1C2326] flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#132A2E]" />
          Runtime &amp; Verification Status
        </h2>
        <p>
          Online two-player rooms use atomic Firestore client transactions enforced by
          security rules. Ranked cloud solo-match verification requires server-side database
          permissions that are unavailable on Starter Tier; local solo history continues to
          save on your device without awarding unverified ranked XP or rating.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => void checkServerDiagnostics()}
            disabled={diag.state === 'checking'}
            className="px-3.5 py-1.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] font-semibold hover:bg-[#1C3C42] disabled:opacity-50 cursor-pointer"
          >
            {diag.state === 'checking' ? 'Checking...' : 'Check Server Verification Status'}
          </button>
          {diag.state === 'connected' && (
            <span className="font-semibold text-[#047857]">
              Server database verification: Connected
            </span>
          )}
          {diag.state === 'unavailable' && (
            <span className="font-semibold text-[#92400E]">
              Server database verification: Unavailable ({diag.category})
            </span>
          )}
        </div>
      </section>

      <section className="bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 border border-[#DDD5C6] space-y-2.5 text-xs text-[#4A555A] leading-relaxed">
        <h2 className="font-display text-xl font-semibold text-[#1C2326]">
          Community &amp; Safety
        </h2>
        <p>
          ABC 100 Academy is a free, non-cash strategy game with no wagering, paid entry
          fees, or cash prizes. Other players can see your chosen username and public
          leaderboard standings, never your private email address.
        </p>
        <p>
          You can block or report players at any time from the Social view. Formal Privacy
          Policy, Terms of Service, support contact, and account-deletion workflows must be
          reviewed and provided by the site operator prior to public launch.
        </p>
      </section>
    </div>
  );
};
