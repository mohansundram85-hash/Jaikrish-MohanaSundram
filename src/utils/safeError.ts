export type SafeErrorContext = 'username' | 'friend_request' | 'social';

const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const SENSITIVE_PATTERN =
  /authInfo|operationType|providerInfo|userId|firebase|firestore|permission[-_ ]denied|missing or insufficient|projects\/|databases\/|disco-xenolalia|ai-studio-|\bat\s+\S+\s+\(/i;

const KNOWN_SAFE_MESSAGES = [
  'Please sign in first.',
  'Sign in first.',
  'Sign in required to search players.',
  'Sign in required.',
  'You cannot add yourself as a friend.',
  'Please wait a few seconds before sending another request.',
  'Enter a valid username (3–20 letters, numbers, or underscores).',
  'Please describe the issue briefly.',
  'Username must be at least 3 characters.',
  'Username must be 20 characters or fewer.',
  'Use letters, numbers, and underscores only.',
  'That invitation has expired.',
  'You cannot invite yourself.',
  'Invalid room code.',
  'Unblock this player before sending a game invitation.',
  'You already sent a pending invitation to this player for that room.',
];

function extractRawErrorDetails(err: unknown): {
  code: string;
  message: string;
  wasSerializedDiag: boolean;
} {
  const code =
    typeof (err as { code?: unknown })?.code === 'string'
      ? (err as { code: string }).code
      : '';
  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : '';

  const trimmed = rawMessage.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: unknown;
        operationType?: unknown;
        authInfo?: unknown;
      };
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        ('operationType' in parsed || 'authInfo' in parsed || 'error' in parsed)
      ) {
        return {
          code,
          message: typeof parsed.error === 'string' ? parsed.error : '',
          wasSerializedDiag: true,
        };
      }
    } catch {
      return { code, message: '', wasSerializedDiag: true };
    }
  }

  return { code, message: rawMessage, wasSerializedDiag: false };
}

function isSafeUserString(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 160) return false;
  if (clean.includes('{') || clean.includes('}') || clean.includes('\n')) return false;
  if (EMAIL_PATTERN.test(clean)) return false;
  if (SENSITIVE_PATTERN.test(clean)) return false;
  return true;
}

export function isSafeErrorText(text: string): boolean {
  return isSafeUserString(text);
}

/**
 * Converts thrown errors (including serialized JSON thrown by handleFirestoreError)
 * into safe, player-friendly messages. Never exposes emails, user IDs, raw Firebase
 * error objects, JSON diagnostic payloads, stack traces, or project/database IDs.
 */
export function toSafePlayerError(
  err: unknown,
  fallback: string,
  context: SafeErrorContext = 'social'
): string {
  const { code, message, wasSerializedDiag } = extractRawErrorDetails(err);
  const combined = `${code} ${message}`.toLowerCase();

  // Common Firestore & network failure categories
  if (
    combined.includes('permission-denied') ||
    combined.includes('permission_denied') ||
    combined.includes('missing or insufficient permissions')
  ) {
    if (context === 'username') {
      return 'Unable to claim this username right now. Please sign in again or choose a different username.';
    }
    if (context === 'friend_request') {
      return 'Could not send this friend request. It may be blocked or unavailable right now.';
    }
    return 'You do not have permission to perform this action right now.';
  }

  if (
    combined.includes('unavailable') ||
    combined.includes('offline') ||
    combined.includes('network') ||
    combined.includes('failed to fetch') ||
    combined.includes('deadline-exceeded')
  ) {
    return 'Network unavailable. Please check your connection and try again.';
  }

  if (combined.includes('unauthenticated')) {
    return 'Please sign in with Google and try again.';
  }

  if (combined.includes('resource-exhausted') || combined.includes('quota')) {
    return 'Service is temporarily busy. Please try again shortly.';
  }

  if (
    combined.includes('already claimed') ||
    combined.includes('profile_exists') ||
    combined.includes('profile already exists')
  ) {
    return 'Your account has already claimed a permanent username.';
  }

  if (
    combined.includes('already taken') ||
    combined.includes('username_taken') ||
    (context === 'username' && combined.includes('already-exists'))
  ) {
    return 'That username is already taken. Please choose another name.';
  }

  if (
    combined.includes('friend request or friendship already exists') ||
    combined.includes('duplicate_request') ||
    (context === 'friend_request' && combined.includes('already-exists'))
  ) {
    return 'A friend request or friendship already exists with this player.';
  }

  if (
    combined.includes('invalid-argument') ||
    combined.includes('invalid_argument') ||
    combined.includes('invalid request') ||
    combined.includes('invalid username')
  ) {
    return 'Invalid request. Please check your input and try again.';
  }

  // Only pass through explicitly known safe validation messages from app services
  if (!wasSerializedDiag) {
    const trimmed = message.trim();
    if (KNOWN_SAFE_MESSAGES.includes(trimmed) && isSafeUserString(trimmed)) {
      return trimmed;
    }
  }

  return isSafeUserString(fallback) ? fallback : 'Something went wrong. Please try again.';
}
