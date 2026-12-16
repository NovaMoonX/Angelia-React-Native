import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import reducer, {
  sessionsOwnedByOtherUsers,
  shareOpened,
  shareReceived,
  shareSessionEnded,
  signedInUserChanged,
} from '../shareIntentSlice';
import type { SharedPostSession } from '@/lib/share/sharedFiles';

const session = (id: string, ownerUid: string | null): SharedPostSession => ({
  id,
  ownerUid,
  heldUris: [],
  media: [],
  overLimitCount: 0,
  tooLargeCount: 0,
  skippedVideos: [],
  unsupportedCount: 0,
  unreadableCount: 0,
});

const empty = reducer(undefined, { type: 'init' });

describe('shareIntentSlice', () => {
  it('holds a received share as the pending one', () => {
    const state = reducer(empty, shareReceived(session('a', 'u1')));
    assert.equal(state.pendingId, 'a');
    assert.ok(state.sessions.a);
  });

  it('a newer share replaces one that never opened', () => {
    let state = reducer(empty, shareReceived(session('a', null)));
    state = reducer(state, shareReceived(session('b', null)));
    assert.equal(state.pendingId, 'b');
    assert.deepEqual(Object.keys(state.sessions), ['b']);
  });

  it('keeps the session after it opens and removes it when it ends', () => {
    let state = reducer(empty, shareReceived(session('a', 'u1')));
    state = reducer(state, shareOpened('a'));
    assert.equal(state.pendingId, null);
    assert.ok(state.sessions.a);
    state = reducer(state, shareSessionEnded('a'));
    assert.deepEqual(state.sessions, {});
  });
});

describe('signedInUserChanged', () => {
  it('drops a pending share when a different account signs in', () => {
    let state = reducer(empty, shareReceived(session('a', 'u1')));
    state = reducer(state, signedInUserChanged('u2'));
    assert.deepEqual(state.sessions, {});
    assert.equal(state.pendingId, null);
  });

  it("drops the account's shares when it signs out", () => {
    let state = reducer(empty, shareReceived(session('a', 'u1')));
    state = reducer(state, signedInUserChanged(null));
    assert.deepEqual(state.sessions, {});
    assert.equal(state.pendingId, null);
  });

  it('keeps the share of the account that is still signed in', () => {
    let state = reducer(empty, shareReceived(session('a', 'u1')));
    state = reducer(state, signedInUserChanged('u1'));
    assert.equal(state.pendingId, 'a');
    assert.ok(state.sessions.a);
  });

  it('keeps a share captured while signed out, for whoever signs in', () => {
    let state = reducer(empty, shareReceived(session('a', null)));
    state = reducer(state, signedInUserChanged(null));
    state = reducer(state, signedInUserChanged('u2'));
    assert.equal(state.pendingId, 'a');
    assert.ok(state.sessions.a);
  });

  it("drops only the other accounts' sessions and keeps a pending one without an owner", () => {
    let state = reducer(empty, shareReceived(session('old', 'u1')));
    state = reducer(state, shareOpened('old'));
    state = reducer(state, shareReceived(session('new', null)));
    state = reducer(state, signedInUserChanged('u2'));
    assert.deepEqual(Object.keys(state.sessions), ['new']);
    assert.equal(state.pendingId, 'new');
  });
});

describe('sessionsOwnedByOtherUsers', () => {
  it('lists sessions owned by someone other than the signed-in account', () => {
    const sessions = { a: session('a', 'u1'), b: session('b', 'u2'), c: session('c', null) };
    assert.deepEqual(
      sessionsOwnedByOtherUsers(sessions, 'u1').map((item) => { return item.id; }),
      ['b'],
    );
    assert.deepEqual(
      sessionsOwnedByOtherUsers(sessions, null).map((item) => { return item.id; }),
      ['a', 'b'],
    );
  });
});
