import React, { useState } from 'react';
import { Check, Lock, X } from 'lucide-react';
import {
  checkUsernameAvailable,
  claimPermanentUsername,
  sanitizeUsernameError,
} from '../services/profileService';
import type { PlayerProfileData } from '../game/types';
import { toSafePlayerError } from '../utils/safeError';

interface UsernameModalProps {
  open: boolean;
  onSuccess: (profile: PlayerProfileData) => void;
  onCancel: () => void;
}

export const UsernameModal: React.FC<UsernameModalProps> = ({
  open,
  onSuccess,
  onCancel,
}) => {
  const [username, setUsername] = useState('');
  const [status, setStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'saving'>('idle');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleCheck = async () => {
    const clean = username.trim();
    const validationErr = sanitizeUsernameError(clean);
    if (validationErr) {
      setError(validationErr);
      setStatus('idle');
      return;
    }
    setError(null);
    setStatus('checking');
    try {
      const ok = await checkUsernameAvailable(clean);
      setStatus(ok ? 'available' : 'taken');
      if (!ok) {
        setError(`"${clean}" is already taken. Try another name.`);
      }
    } catch {
      setStatus('idle');
      setError('Could not verify availability right now. Try again.');
    }
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = username.trim();
    const validationErr = sanitizeUsernameError(clean);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    setStatus('saving');
    try {
      const created = await claimPermanentUsername(clean);
      onSuccess(created);
    } catch (err) {
      setStatus('idle');
      setError(toSafePlayerError(err, 'Unable to claim username right now. Please try again.', 'username'));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0D1E21]/80 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="claim-username-title"
    >
      <div className="w-full max-w-md bg-[#FAF8F3] text-[#1C2326] rounded-xl p-6 sm:p-7 shadow-2xl border border-[#DDD5C6]">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2
              id="claim-username-title"
              className="font-display text-2xl font-semibold text-[#1C2326]"
            >
              Claim Your Permanent Username
            </h2>
            <p className="text-sm text-[#566166] mt-1">
              New cloud profiles start fairly at Rating 1000. All matches, Academy mastery,
              and achievements you earn afterward are saved permanently.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-md text-[#566166] hover:bg-[#EDE6D6] hover:text-[#1C2326] transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleClaim} className="space-y-4">
          <div>
            <label
              htmlFor="permanent-username-input"
              className="block text-xs font-semibold text-[#1C2326] mb-1.5"
            >
              Username (3–20 characters, letters, numbers, underscores)
            </label>
            <div className="flex gap-2">
              <input
                id="permanent-username-input"
                type="text"
                autoFocus
                maxLength={20}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setStatus('idle');
                  setError(null);
                }}
                placeholder="e.g. Elena_V"
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg bg-white border border-[#C9BFA9] text-sm font-mono text-[#1C2326] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
              <button
                type="button"
                onClick={handleCheck}
                disabled={status === 'checking' || status === 'saving'}
                className="px-3.5 py-2.5 rounded-lg border border-[#C9BFA9] bg-[#F2ECE1] text-xs font-semibold text-[#1C2326] hover:bg-[#E7DEC9] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {status === 'checking' ? 'Checking...' : 'Check'}
              </button>
            </div>
            {status === 'available' && !error && (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#047857]">
                <Check className="w-3.5 h-3.5" />
                This username is available.
              </p>
            )}
            {error && (
              <p className="mt-2 text-xs font-medium text-[#B91C1C]">{error}</p>
            )}
          </div>

          <div className="flex items-start gap-2 text-xs text-[#566166] bg-[#F2ECE1] rounded-lg px-3.5 py-2.5">
            <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#566166]" />
            <span>
              Usernames are permanent and cannot be renamed later so rivals and standings stay
              trustworthy.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 rounded-lg text-sm font-medium text-[#566166] hover:bg-[#EDE6D6] transition-colors cursor-pointer"
            >
              Later
            </button>
            <button
              type="submit"
              disabled={status === 'saving' || status === 'checking'}
              className="px-5 py-2.5 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {status === 'saving' ? 'Locking in...' : 'Claim Permanently'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
