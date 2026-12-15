import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildErrorReport,
  formatErrorReport,
  formatRoute,
  matchFirestoreFailure,
  readRawErrorDetails,
  type FirestoreFailure,
  type ReportEnvironment,
} from '../errorReport';
import { UserFacingError } from '../friendlyError';
import { addErrorReport, getErrorReport, getErrorReports, MAX_ERROR_REPORTS } from '../errorReportStore';

const ENV: ReportEnvironment = {
  appVersion: '1.0.10+3',
  versionDetail: '1.0.10+3 · 1a2b3c4d · 2026-12-03 · abc1234',
  platform: 'ios',
  osVersion: '18.2',
  userId: 'alex-uid',
  route: '/conversation?postId=post-1',
};

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const PERMISSION_MESSAGE =
  '[firestore/permission-denied] The caller does not have permission to execute the specified operation.';

function failure(overrides: Partial<FirestoreFailure> = {}): FirestoreFailure {
  return {
    operation: 'transaction',
    path: 'get posts/post-1/messages/msg-1; update posts/post-1/messages/msg-1',
    code: 'firestore/permission-denied',
    message: PERMISSION_MESSAGE,
    at: NOW - 500,
    ...overrides,
  };
}

describe('buildErrorReport', () => {
  it('holds everything the owner asked for, from a thunk rejection that kept only the message', () => {
    const report = buildErrorReport({
      id: 'r1',
      now: NOW,
      action: 'update your GIF reaction',
      error: PERMISSION_MESSAGE,
      context: { postId: 'post-1', messageId: 'msg-1', noteId: null },
      env: ENV,
      firestoreFailures: [failure()],
    });
    assert.equal(report.shown.title, "Couldn't update your GIF reaction");
    assert.equal(report.error.code, 'firestore/permission-denied');
    assert.equal(report.error.message, PERMISSION_MESSAGE);
    assert.deepEqual(report.firestore, {
      operation: 'transaction',
      path: 'get posts/post-1/messages/msg-1; update posts/post-1/messages/msg-1',
    });
    assert.deepEqual(report.context, { postId: 'post-1', messageId: 'msg-1' });

    const text = formatErrorReport(report);
    for (const expected of [
      'What: update your GIF reaction',
      'When: 2026-12-15T10:00:00.000Z',
      "Shown: Couldn't update your GIF reaction. It looks like you don't have access",
      'Code: firestore/permission-denied',
      `Message: ${PERMISSION_MESSAGE}`,
      'Firestore: transaction get posts/post-1/messages/msg-1; update posts/post-1/messages/msg-1',
      'postId: post-1',
      'messageId: msg-1',
      'Version: 1.0.10+3',
      'Build: 1.0.10+3 · 1a2b3c4d · 2026-12-03 · abc1234',
      'Platform: ios 18.2',
      'User: alex-uid',
      'Screen: /conversation?postId=post-1',
    ]) {
      assert.ok(text.includes(expected), `report should include "${expected}":\n${text}`);
    }
    assert.ok(!text.includes('noteId'), 'empty ids are left out');
  });

  it('keeps the stack, native details and the cause behind a purpose-written error', () => {
    const cause = Object.assign(new Error('[storage/unknown] An unknown error occurred'), { code: 'storage/unknown' });
    const error = new UserFacingError("We couldn't upload your photo. Check your connection and try again.", cause);
    const report = buildErrorReport({ id: 'r2', now: NOW, action: 'send your message', error, env: ENV });
    assert.equal(report.shown.kind, 'userFacing');
    assert.equal(report.error.cause, '[storage/unknown] An unknown error occurred');
    const text = formatErrorReport(report);
    assert.ok(text.includes('Cause: [storage/unknown] An unknown error occurred'));
    assert.ok(text.includes('\nStack\n'), 'an Error keeps its stack');
  });

  it('uses the purpose-written copy when one was shown instead of the mapping', () => {
    const report = buildErrorReport({
      id: 'r3',
      now: NOW,
      action: 'upload your post',
      error: '[storage/unauthorized] User is not authorized to perform the desired action.',
      env: ENV,
      shown: "This file is too large or isn't a supported type, so it wasn't posted.",
    });
    assert.equal(report.shown.text, "This file is too large or isn't a supported type, so it wasn't posted.");
    assert.equal(report.error.code, 'storage/unauthorized');
  });

  it('carries a crash’s component stack', () => {
    const report = buildErrorReport({
      id: 'r4',
      now: NOW,
      action: 'show this screen',
      error: new Error('Cannot read property x of undefined'),
      env: { ...ENV, userId: null, route: null },
      componentStack: '\n    in PostCard\n    in FeedScreen',
    });
    const text = formatErrorReport(report);
    assert.ok(text.includes('Component stack\n  in PostCard'));
    assert.ok(text.includes('User: signed out'));
    assert.ok(text.includes('Screen: unknown'));
  });
});

describe('matchFirestoreFailure', () => {
  const raw = readRawErrorDetails(PERMISSION_MESSAGE);

  it('prefers the newest failure with the same message', () => {
    const older = failure({ path: 'older', at: NOW - 5000 });
    const newer = failure({ path: 'newer', at: NOW - 100 });
    assert.equal(matchFirestoreFailure(raw, [older, newer], NOW)?.path, 'newer');
  });

  it('falls back to the same Firestore code', () => {
    const sameCode = failure({ message: 'different wording', path: 'by-code' });
    assert.equal(matchFirestoreFailure(raw, [sameCode], NOW)?.path, 'by-code');
  });

  it('ignores stale failures and other services', () => {
    assert.equal(matchFirestoreFailure(raw, [failure({ at: NOW - 120_000 })], NOW), null);
    const storageRaw = readRawErrorDetails('[storage/unauthorized] no');
    assert.equal(matchFirestoreFailure(storageRaw, [failure({ message: 'other' })], NOW), null);
  });
});

describe('error report store', () => {
  it('keeps the newest reports first, up to the cap', () => {
    for (let i = 0; i < MAX_ERROR_REPORTS + 5; i += 1) {
      addErrorReport(buildErrorReport({ id: `s${i}`, now: NOW + i, action: 'test', error: 'x', env: ENV }));
    }
    const reports = getErrorReports();
    assert.equal(reports.length, MAX_ERROR_REPORTS);
    assert.equal(reports[0].id, `s${MAX_ERROR_REPORTS + 4}`);
    assert.equal(getErrorReport('s0'), null);
    assert.equal(getErrorReport(`s${MAX_ERROR_REPORTS + 4}`)?.action, 'test');
  });
});

describe('formatRoute', () => {
  it('shows the pathname alone when there are no params', () => {
    assert.equal(formatRoute('/account', {}), '/account');
  });

  it("keeps the route's own params", () => {
    assert.equal(formatRoute('/conversation', { postId: 'p1', from: 'feed' }), '/conversation?postId=p1&from=feed');
  });

  it('drops expo-router internals from a deep-link or push open, and lists a repeated value once', () => {
    assert.equal(
      formatRoute('/conversation', {
        postId: ['p1', 'p1'],
        messageId: 'm1',
        pop: 'true',
        initial: 'true',
        path: '/conversation?postId=p1',
        screen: 'conversation',
        params: 'x',
        __internal__expo_router_is_preview_navigation: 'true',
      }),
      '/conversation?postId=p1&messageId=m1',
    );
  });

  it('skips undefined values', () => {
    assert.equal(formatRoute('/post/abc', { id: 'abc', from: undefined }), '/post/abc?id=abc');
  });
});
