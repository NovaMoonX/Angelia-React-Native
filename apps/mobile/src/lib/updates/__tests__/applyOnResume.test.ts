import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RESUME_ROUTE_MAX_AGE_MS,
  UPDATE_APPLY_AFTER_BACKGROUND_MS,
  UPDATE_CHECK_INTERVAL_MS,
  buildResumeStack,
  getFocusedScreen,
  getProtectedStack,
  hasUploadInProgress,
  isNoReloadRoute,
  isRestorableRoute,
  parseResumeStack,
  serializeResumeStack,
  shouldApply,
  shouldCheck,
} from '../applyOnResume';
import type { NavRoute, NavState } from '../applyOnResume';
import type { Message } from '../../../models/types';

const NOW = 1_000_000_000_000;
const MIN = 60 * 1000;

const msg = (id: string, storagePath?: string): Message => ({
  id, authorId: 'a', text: '', timestamp: 1, parentId: null, reactions: {},
  ...(storagePath !== undefined ? { images: [{ url: 'file:///x.jpg', storagePath, width: 1, height: 1, mimeType: 'image/jpeg' }] } : {}),
});

describe('shouldCheck', () => {
  it('checks when it never has', () => {
    assert.equal(shouldCheck(null, NOW), true);
  });
  it('waits out the 30 minute interval', () => {
    assert.equal(shouldCheck(NOW - 29 * MIN, NOW), false);
    assert.equal(shouldCheck(NOW - UPDATE_CHECK_INTERVAL_MS, NOW), true);
    assert.equal(shouldCheck(NOW - 31 * MIN, NOW), true);
  });
  it('checks again when the clock went backwards', () => {
    assert.equal(shouldCheck(NOW + 5 * MIN, NOW), true);
  });
});

describe('shouldApply', () => {
  const base = { pending: true, backgroundedAt: NOW - 11 * MIN, now: NOW, busy: false };
  it('applies a pending update after 10 minutes away', () => {
    assert.equal(shouldApply(base), true);
    assert.equal(shouldApply({ ...base, backgroundedAt: NOW - UPDATE_APPLY_AFTER_BACKGROUND_MS }), true);
  });
  it('does not apply after a short trip away', () => {
    assert.equal(shouldApply({ ...base, backgroundedAt: NOW - 9 * MIN }), false);
  });
  it('does not apply when nothing is pending', () => {
    assert.equal(shouldApply({ ...base, pending: false }), false);
  });
  it('does not apply when the app was never backgrounded (launch, or inactive blips)', () => {
    assert.equal(shouldApply({ ...base, backgroundedAt: null }), false);
  });
  it('does not apply while busy', () => {
    assert.equal(shouldApply({ ...base, busy: true }), false);
  });
});

describe('isNoReloadRoute', () => {
  it('blocks screens with unsaved input, captured media or an upload', () => {
    ['/post/uploading', '/account', '/camera', '/gallery', '/audio-record', '/auth', '/complete-profile', '/invite/c1/code']
      .forEach((path) => {
        assert.equal(isNoReloadRoute(path), true, path);
      });
  });
  it('blocks the composer only in edit mode (a new post has a saved draft)', () => {
    assert.equal(isNoReloadRoute('/post/new', { editPostId: 'p1' }), true);
    assert.equal(isNoReloadRoute('/post/new', {}), false);
    assert.equal(isNoReloadRoute('/post/new'), false);
  });
  it('allows reading screens and screens whose drafts persist', () => {
    ['/', '/feed', '/post/abc123', '/notifications', '/my-people', '/conversation', '/private-note-thread/p1/n1', '/private-notes-sender/p1', '/private-notes-host/p1', '/tasks']
      .forEach((path) => {
        assert.equal(isNoReloadRoute(path), false, path);
      });
  });
  it('ignores a trailing slash or query string', () => {
    assert.equal(isNoReloadRoute('/account/'), true);
    assert.equal(isNoReloadRoute('/camera?x=1'), true);
  });
  it('does not match a longer name that merely starts the same', () => {
    assert.equal(isNoReloadRoute('/account-settings'), false);
    assert.equal(isNoReloadRoute('/camera-roll'), false);
  });
});

describe('isRestorableRoute', () => {
  it('puts people back on regular screens', () => {
    ['/post/abc123', '/notifications', '/private-note-thread/p1/n1', '/my-people'].forEach((path) => {
      assert.equal(isRestorableRoute(path), true, path);
    });
  });
  it('never restores onto auth, onboarding or landing screens', () => {
    ['/', '/feed', '/auth', '/complete-profile', '/verify-email', '/join-channel', '/invite/c1/code', '/+not-found']
      .forEach((path) => {
        assert.equal(isRestorableRoute(path), false, path);
      });
  });
});

describe('hasUploadInProgress', () => {
  it('is false with nothing going on', () => {
    assert.equal(hasUploadInProgress({ postUploads: [], messageLists: [] }), false);
    assert.equal(hasUploadInProgress({ postUploads: [], messageLists: [undefined, [msg('m1')]] }), false);
  });
  it('is true for a post that is queued, uploading or finalizing', () => {
    ['queued', 'uploading', 'finalizing'].forEach((status) => {
      assert.equal(hasUploadInProgress({ postUploads: [{ status }], messageLists: [] }), true, status);
    });
  });
  it('does not count a post that is waiting for a connection or failed (the job resumes on launch)', () => {
    assert.equal(hasUploadInProgress({ postUploads: [{ status: 'waiting' }, { status: 'error' }], messageLists: [] }), false);
  });
  it('is true for a message whose photos are still uploading', () => {
    assert.equal(hasUploadInProgress({ postUploads: [], messageLists: [[msg('m1'), msg('m2', '')]] }), true);
  });
  it('is false once the message photos have a storage path', () => {
    assert.equal(hasUploadInProgress({ postUploads: [], messageLists: [[msg('m1', 'posts/p/x.jpg')]] }), false);
  });
});

describe('route save and restore', () => {
  const route = (name: string, params?: Record<string, unknown>): NavRoute => ({ name, params });

  it('reads the signed-in stack up to the focused screen', () => {
    const root: NavState = {
      index: 1,
      routes: [
        { name: 'index' },
        { name: '(protected)', state: { index: 1, routes: [route('feed'), route('post/[id]', { id: 'p1' }), route('conversation', { postId: 'p1' })] } },
      ],
    };
    assert.deepEqual(getProtectedStack(root)?.map((r) => r.name), ['feed', 'post/[id]']);
  });
  it('has no stack when a sign-in screen is focused or the stack has no state yet', () => {
    const signedIn: NavRoute = { name: '(protected)', state: { index: 0, routes: [route('feed')] } };
    assert.equal(getProtectedStack({ index: 1, routes: [signedIn, { name: 'auth' }] }), null);
    assert.equal(getProtectedStack({ index: 0, routes: [{ name: '(protected)' }] }), null);
    assert.equal(getProtectedStack(undefined), null);
  });

  it('finds the focused screen through nested navigators', () => {
    const root: NavState = {
      index: 1,
      routes: [
        { name: 'index' },
        { name: '(protected)', state: { index: 1, routes: [route('feed'), route('post/new', { editPostId: 'p1' })] } },
      ],
    };
    assert.deepEqual(getFocusedScreen(root), { name: 'post/new', pathname: '/post/new', params: { editPostId: 'p1' } });
    assert.deepEqual(getFocusedScreen({ index: 0, routes: [{ name: 'index' }] })?.pathname, '/');
    assert.equal(getFocusedScreen({ index: 0, routes: [{ name: 'auth' }] })?.pathname, '/auth');
    assert.equal(getFocusedScreen({ index: 0, routes: [{ name: '(protected)' }] }), null);
    assert.equal(getFocusedScreen(undefined), null);
  });
  it('saves feed > post > conversation as the two screens above the feed, in order', () => {
    const saved = buildResumeStack(
      [route('feed'), route('post/[id]', { id: 'p1', from: 'notifications' }), route('conversation', { postId: 'p1', messageId: 'm1' })],
      NOW,
    );
    assert.deepEqual(saved, {
      savedAt: NOW,
      screens: [
        { pathname: '/post/p1', params: { from: 'notifications' }, postId: 'p1' },
        { pathname: '/conversation', params: { postId: 'p1', messageId: 'm1' }, postId: 'p1' },
      ],
    });
  });
  it('fills nested dynamic segments and encodes their values', () => {
    const saved = buildResumeStack(
      [route('feed'), route('private-note-thread/[postId]/[noteId]', { postId: 'p 1', noteId: 'n1' })],
      NOW,
    );
    assert.deepEqual(saved?.screens, [{ pathname: '/private-note-thread/p%201/n1', params: {}, postId: 'p 1' }]);
  });
  it('keeps array params and drops values that are not strings', () => {
    const saved = buildResumeStack([route('feed'), route('notifications', { tags: ['a', 'b'], bad: undefined, worse: 3 })], NOW);
    assert.deepEqual(saved?.screens[0].params, { tags: ['a', 'b'] });
  });
  it('saves nothing when only the feed is open', () => {
    assert.equal(buildResumeStack([route('feed')], NOW), null);
    assert.equal(buildResumeStack([], NOW), null);
  });
  it('stops at a screen that is missing a path value', () => {
    const saved = buildResumeStack([route('feed'), route('my-people'), route('post/[id]', {})], NOW);
    assert.deepEqual(saved?.screens.map((s) => s.pathname), ['/my-people']);
  });
  it('stops before capture screens and drops the rest above them', () => {
    const saved = buildResumeStack([route('feed'), route('post/new'), route('camera'), route('post/[id]', { id: 'p1' })], NOW);
    assert.deepEqual(saved?.screens.map((s) => s.pathname), ['/post/new']);
  });
  it('restores the composer without params so its saved draft loads, and never an edit', () => {
    const saved = buildResumeStack([route('feed'), route('post/new', { capturedMedia: '[{}]', existingText: 'hi' })], NOW);
    assert.deepEqual(saved?.screens, [{ pathname: '/post/new', params: {}, postId: null }]);
    assert.equal(buildResumeStack([route('feed'), route('post/new', { editPostId: 'p1' })], NOW), null);
  });
  it('saves nothing for a stack that is a sign-in screen', () => {
    assert.equal(buildResumeStack([route('auth')], NOW), null);
  });

  it('round-trips through storage while fresh', () => {
    const saved = buildResumeStack([route('feed'), route('my-people')], NOW);
    assert.ok(saved);
    assert.deepEqual(parseResumeStack(serializeResumeStack(saved), NOW + 90 * 1000), saved);
  });
  it('ignores a stack two minutes old or more', () => {
    const raw = JSON.stringify({ screens: [{ pathname: '/my-people', params: {}, postId: null }], savedAt: NOW });
    assert.ok(parseResumeStack(raw, NOW + RESUME_ROUTE_MAX_AGE_MS - 1));
    assert.equal(parseResumeStack(raw, NOW + RESUME_ROUTE_MAX_AGE_MS), null);
  });
  it('ignores a stack saved in the future (clock change)', () => {
    const raw = JSON.stringify({ screens: [{ pathname: '/my-people', params: {}, postId: null }], savedAt: NOW + 1000 });
    assert.equal(parseResumeStack(raw, NOW), null);
  });
  it('ignores missing, corrupt or malformed values', () => {
    assert.equal(parseResumeStack(null, NOW), null);
    assert.equal(parseResumeStack('', NOW), null);
    assert.equal(parseResumeStack('not json', NOW), null);
    assert.equal(parseResumeStack('null', NOW), null);
    assert.equal(parseResumeStack(JSON.stringify({ screens: 'x', savedAt: NOW }), NOW), null);
    assert.equal(parseResumeStack(JSON.stringify({ screens: [{ pathname: 'feed', params: {}, postId: null }], savedAt: NOW }), NOW), null);
    assert.equal(parseResumeStack(JSON.stringify({ screens: [{ pathname: '/my-people', postId: null }], savedAt: NOW }), NOW), null);
    assert.equal(parseResumeStack(JSON.stringify({ screens: [{ pathname: '/my-people', params: { a: 1 }, postId: null }], savedAt: NOW }), NOW), null);
  });
  it('keeps only the screens before a stored auth or onboarding screen', () => {
    const raw = JSON.stringify({
      screens: [
        { pathname: '/my-people', params: {}, postId: null },
        { pathname: '/complete-profile', params: {}, postId: null },
        { pathname: '/tasks', params: {}, postId: null },
      ],
      savedAt: NOW,
    });
    assert.deepEqual(parseResumeStack(raw, NOW)?.screens.map((s) => s.pathname), ['/my-people']);
    const onlyAuth = JSON.stringify({ screens: [{ pathname: '/complete-profile', params: {}, postId: null }], savedAt: NOW });
    assert.equal(parseResumeStack(onlyAuth, NOW), null);
  });
});
