import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { toSafePlayerError } from './safeError.ts';

const SECRET_EMAIL = 'private.player@example.com';
const SECRET_UID = 'uid_sensitive_987654321';
const SECRET_PROJECT = 'disco-xenolalia-wq7xb';
const SECRET_DB = 'ai-studio-48190256-3248-4fe6-8728-a536194581c4';

function makeSerializedError(innerError: string): Error {
  return new Error(
    JSON.stringify({
      error: innerError,
      operationType: 'create',
      path: `players/${SECRET_UID}`,
      authInfo: {
        userId: SECRET_UID,
        email: SECRET_EMAIL,
        emailVerified: true,
        providerInfo: [{ providerId: 'google.com', email: SECRET_EMAIL }],
      },
    })
  );
}

function assertNoSensitiveLeak(output: string, label: string): void {
  assert.ok(output.length > 0, `${label}: message must not be empty`);
  assert.ok(!output.includes(SECRET_EMAIL), `${label}: leaked email`);
  assert.ok(!output.includes(SECRET_UID), `${label}: leaked user ID`);
  assert.ok(!output.includes(SECRET_PROJECT), `${label}: leaked project ID`);
  assert.ok(!output.includes(SECRET_DB), `${label}: leaked database ID`);
  assert.ok(!output.includes('authInfo'), `${label}: leaked authInfo`);
  assert.ok(!output.includes('operationType'), `${label}: leaked operationType`);
  assert.ok(!output.includes('{') && !output.includes('}'), `${label}: leaked JSON braces`);
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log('PASS:', name);
}

test('Serialized permission-denied error strips email & UID (username & friend_request)', () => {
  const err = makeSerializedError('Missing or insufficient permissions.');
  const uMsg = toSafePlayerError(err, 'Fallback', 'username');
  const fMsg = toSafePlayerError(err, 'Fallback', 'friend_request');
  assertNoSensitiveLeak(uMsg, 'username permission-denied');
  assertNoSensitiveLeak(fMsg, 'friend_request permission-denied');
  assert.match(uMsg, /unable to claim/i);
  assert.match(fMsg, /could not send this friend request/i);
});

test('Serialized network error shows friendly network message with zero leaks', () => {
  const err = makeSerializedError('Failed to get document because the client is offline.');
  const msg = toSafePlayerError(err, 'Fallback', 'social');
  assertNoSensitiveLeak(msg, 'network offline');
  assert.match(msg, /network unavailable/i);
});

test('Duplicate username and already-claimed messages are friendly and clear', () => {
  const dup = toSafePlayerError(new Error('"Elena_V" is already taken. Try another username.'), 'Fallback', 'username');
  assert.equal(dup, 'That username is already taken. Please choose another name.');

  const claimed = toSafePlayerError({ code: 'PROFILE_EXISTS', message: 'You already claimed a permanent username.' }, 'Fallback', 'username');
  assert.equal(claimed, 'Your account has already claimed a permanent username.');
});

test('Duplicate friend request and invalid request messages are friendly and clear', () => {
  const dup = toSafePlayerError(
    new Error('A friend request or friendship already exists with this player.'),
    'Fallback',
    'friend_request'
  );
  assert.equal(dup, 'A friend request or friendship already exists with this player.');

  const invalid = toSafePlayerError({ code: 'invalid-argument', message: 'Bad field' }, 'Fallback', 'social');
  assert.equal(invalid, 'Invalid request. Please check your input and try again.');
});

test('Unexpected error, malformed JSON, email, UID, and stack trace never leak', () => {
  const rawLeak = new Error(
    `Error for ${SECRET_EMAIL} (${SECRET_UID}) on projects/${SECRET_PROJECT}/databases/${SECRET_DB}\n    at foo (file.ts:1:2)`
  );
  const msg = toSafePlayerError(rawLeak, 'Unable to claim username right now.', 'username');
  assertNoSensitiveLeak(msg, 'raw leak');
  assert.equal(msg, 'Unable to claim username right now.');

  const badJson = new Error('{not valid json ' + SECRET_EMAIL);
  const msg2 = toSafePlayerError(badJson, 'Could not send friend request right now.', 'friend_request');
  assertNoSensitiveLeak(msg2, 'malformed json');
  assert.equal(msg2, 'Could not send friend request right now.');
});

test('Known safe service validation errors remain preserved', () => {
  assert.equal(
    toSafePlayerError(new Error('You cannot add yourself as a friend.'), 'Fallback', 'friend_request'),
    'You cannot add yourself as a friend.'
  );
  assert.equal(
    toSafePlayerError(new Error('Please wait a few seconds before sending another request.'), 'Fallback', 'friend_request'),
    'Please wait a few seconds before sending another request.'
  );
});

test('UsernameModal and SocialView do not render raw err.message directly', () => {
  const usernameModalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/UsernameModal.tsx'),
    'utf8'
  );
  const socialViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/SocialView.tsx'),
    'utf8'
  );
  assert.ok(usernameModalSrc.includes('toSafePlayerError'), 'UsernameModal must use toSafePlayerError');
  assert.ok(!usernameModalSrc.includes('err.message'), 'UsernameModal must not render raw err.message');
  assert.ok(socialViewSrc.includes('toSafePlayerError'), 'SocialView must use toSafePlayerError');
  assert.ok(!socialViewSrc.includes('err.message'), 'SocialView must not render raw err.message');
});

console.log(`ALL_SAFE_ERROR_TESTS_PASSED: ${passed}`);
