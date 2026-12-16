import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { friendlyError, readErrorCode, userFacing, UserFacingError } from '../friendlyError';

/** What React Native Firebase throws: a code, and the code again in brackets at the start of the message. */
function rnfbError(code: string, message: string) {
  return Object.assign(new Error(`[${code}] ${message}`), { code });
}

const RAW_CODE = /\[?[a-z]+\/[a-z-]+\]?/;

describe('readErrorCode', () => {
  it('reads error.code first', () => {
    assert.equal(readErrorCode(rnfbError('firestore/permission-denied', 'nope')), 'firestore/permission-denied');
  });

  it('reads the bracketed prefix when only the message survived (a thunk rejection)', () => {
    assert.equal(
      readErrorCode('[firestore/permission-denied] The caller does not have permission to execute the specified operation.'),
      'firestore/permission-denied',
    );
  });

  it('returns null when there is no code', () => {
    assert.equal(readErrorCode(new Error('boom')), null);
    assert.equal(readErrorCode(undefined), null);
  });
});

describe('friendlyError', () => {
  it('never shows the owner’s GIF reaction failure as a raw code', () => {
    const raw = '[firestore/permission-denied] The caller does not have permission to execute the specified operation.';
    const shown = friendlyError(raw, 'add your reaction');
    assert.equal(shown.title, "Couldn't add your reaction");
    assert.equal(shown.kind, 'permission');
    assert.equal(shown.code, 'firestore/permission-denied');
    assert.doesNotMatch(shown.text, RAW_CODE);
    assert.doesNotMatch(shown.text, /caller does not have permission/i);
  });

  it('gives each code its own reason', () => {
    const cases: [unknown, string][] = [
      [rnfbError('firestore/unavailable', 'offline'), 'offline'],
      [rnfbError('firestore/deadline-exceeded', 'slow'), 'timeout'],
      [rnfbError('firestore/not-found', 'gone'), 'notFound'],
      [rnfbError('firestore/already-exists', 'dupe'), 'alreadyExists'],
      [rnfbError('firestore/resource-exhausted', 'quota'), 'busy'],
      [rnfbError('firestore/aborted', 'contention'), 'conflict'],
      [rnfbError('firestore/unauthenticated', 'who'), 'signedOut'],
      [rnfbError('storage/unauthorized', 'no'), 'permission'],
      [rnfbError('storage/object-not-found', 'gone'), 'notFound'],
      [rnfbError('storage/retry-limit-exceeded', 'gave up'), 'offline'],
      [rnfbError('storage/canceled', 'stopped'), 'cancelled'],
      [rnfbError('functions/permission-denied', 'no'), 'permission'],
      [{ code: 'permission-denied', message: 'web SDK shape' }, 'permission'],
      [rnfbError('auth/network-request-failed', 'net'), 'offline'],
      [rnfbError('auth/too-many-requests', 'slow down'), 'tooManyTries'],
      [new TypeError('Network request failed'), 'offline'],
      ['User not authenticated', 'signedOut'],
      ['Message not found', 'notFound'],
      ['Reaction already in progress', 'inProgress'],
      [rnfbError('firestore/failed-precondition', 'The query requires an index'), 'unknown'],
      [rnfbError('firestore/internal', 'oops'), 'unknown'],
      [new Error('something odd'), 'unknown'],
      [undefined, 'unknown'],
    ];
    for (const [error, kind] of cases) {
      const shown = friendlyError(error, 'save that');
      assert.equal(shown.kind, kind, `kind for ${JSON.stringify(String(error))}`);
      assert.ok(shown.message && shown.message.length > 0);
      assert.doesNotMatch(shown.text, RAW_CODE);
    }
  });

  it('reads Android’s offline Firestore error (code unknown, message UNAVAILABLE) as offline', () => {
    const shapes: unknown[] = [
      { code: 'firestore/unknown', message: 'UNAVAILABLE' },
      Object.assign(new Error('[firestore/unknown] UNAVAILABLE'), { code: 'unknown' }),
      '[firestore/unknown] UNAVAILABLE',
    ];
    for (const shape of shapes) {
      const shown = friendlyError(shape, 'send your message');
      assert.equal(shown.kind, 'offline');
      assert.match(shown.text, /Check your connection/);
      assert.doesNotMatch(shown.text, RAW_CODE);
    }
  });

  it('keeps other firestore/unknown failures neutral', () => {
    assert.equal(friendlyError(rnfbError('firestore/unknown', 'something else'), 'save that').kind, 'unknown');
  });

  it('does not read a word inside an unknown message as a kind', () => {
    // "not found" inside some other sentence is not proof of a deleted thing.
    assert.equal(friendlyError(new Error('Config value not found in bundle'), 'load that').kind, 'unknown');
  });

  it('gives sign-in codes their own sentence', () => {
    const wrong = friendlyError(rnfbError('auth/wrong-password', 'x'), 'sign you in');
    const unknownUser = friendlyError(rnfbError('auth/user-not-found', 'x'), 'sign you in');
    assert.equal(wrong.kind, 'auth');
    assert.equal(wrong.message, 'Incorrect email or password. Please try again.');
    // Never reveals which of the two was wrong.
    assert.equal(unknownUser.message, wrong.message);
  });

  it('keeps purpose-written messages as they are', () => {
    const limit = userFacing('You can react with up to 10 different GIFs on one post or message.');
    assert.deepEqual(
      { title: friendlyError(limit, 'add your reaction').title, message: friendlyError(limit, 'add your reaction').message },
      { title: limit, message: null },
    );
    const thrown = new UserFacingError('Photos and GIFs need to be under 15 MB.', rnfbError('storage/unknown', 'x'));
    const shown = friendlyError(thrown, 'send your message');
    assert.equal(shown.kind, 'userFacing');
    assert.equal(shown.text, 'Photos and GIFs need to be under 15 MB.');
  });

  it('falls back to a plain headline without an action', () => {
    const shown = friendlyError(new Error('?'));
    assert.equal(shown.title, 'Something went wrong');
    assert.equal(shown.text, 'Something went wrong. Try again in a moment.');
  });
});
