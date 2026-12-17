import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EVENTS, EVENT_NAMES, type ParamSpec } from '../events';
import { MAX_PARAMS, createTrack, isTrackedScreen, routePatternFromSegments, sanitizeEvent, type LoggedParams } from '../track';
import {
  applyOrder,
  parseShareReports,
  resolveCollectionEnabled,
  shouldDeleteUnsentReports,
  shouldLogScreenNow,
} from '../collection';
import { ERROR_LABELS, scrubbedError, stackFramesOnly } from '../scrub';
import { attachMediaType, authFailureReason, countByKind, postMediaType, pushTypeFor } from '../helpers';

// GA4 reserved event names: logging one is rejected or ignored by Firebase.
const RESERVED_EVENT_NAMES = [
  'ad_activeview', 'ad_click', 'ad_exposure', 'ad_impression', 'ad_query', 'adunit_exposure', 'app_clear_data',
  'app_exception', 'app_remove', 'app_store_refund', 'app_store_subscription_cancel',
  'app_store_subscription_convert', 'app_store_subscription_renew', 'app_update', 'app_upgrade',
  'dynamic_link_app_open', 'dynamic_link_first_open', 'error', 'first_open', 'first_visit', 'in_app_purchase',
  'notification_dismiss', 'notification_foreground', 'notification_open', 'notification_receive', 'os_update',
  'screen_view', 'session_start', 'user_engagement',
];
// Param names that suggest personal data. The catalogue must never grow one.
const PERSONAL_PARAM_NAMES = /(^|_)(name|email|text|caption|message|body|title|note|phone|address|uid|user_id|id|ids)(_|$)/;

function recorder(enabled = true) {
  const sent: Array<{ name: string; params: LoggedParams }> = [];
  const dropped: string[] = [];
  const track = createTrack({
    isEnabled: () => enabled,
    logEvent: (name, params) => sent.push({ name, params }),
    onDropped: (reason) => dropped.push(reason),
  });
  return { track, sent, dropped };
}

describe('the catalogue', () => {
  it('has a product question for every event', () => {
    for (const name of EVENT_NAMES) {
      assert.ok(EVENTS[name].question.trim().length > 10, `${name} needs a question`);
    }
  });

  it('keeps to the GA4 limits and naming', () => {
    assert.ok(EVENT_NAMES.length < 500);
    for (const name of EVENT_NAMES) {
      assert.ok(name.length <= 40, `${name} is over 40 characters`);
      assert.match(name, /^[a-z][a-z0-9_]*$/, `${name} is not snake_case`);
      assert.ok(!RESERVED_EVENT_NAMES.includes(name), `${name} is a reserved GA4 name`);
      assert.ok(!/^(firebase_|google_|ga_)/.test(name), `${name} uses a reserved prefix`);
      const params = Object.keys(EVENTS[name].params);
      assert.ok(params.length <= MAX_PARAMS, `${name} has more than ${MAX_PARAMS} params`);
      for (const param of params) {
        assert.ok(param.length <= 40, `${name}.${param} is over 40 characters`);
        assert.match(param, /^[a-z][a-z0-9_]*$/, `${name}.${param} is not snake_case`);
        assert.ok(!/^(firebase_|google_|ga_)/.test(param), `${name}.${param} uses a reserved prefix`);
        // A yes/no flag like has_text says only whether something exists, so it may carry such a word.
        const spec = EVENTS[name].params[param as keyof (typeof EVENTS)[typeof name]['params']] as ParamSpec;
        if (spec.kind !== 'boolean') {
          assert.ok(!PERSONAL_PARAM_NAMES.test(param), `${name}.${param} looks like personal data`);
        }
      }
    }
  });

  it('only allows fixed values, numbers, booleans and versions: no free text', () => {
    for (const name of EVENT_NAMES) {
      for (const [param, spec] of Object.entries(EVENTS[name].params as Record<string, ParamSpec>)) {
        assert.ok(['enum', 'number', 'boolean', 'version'].includes(spec.kind), `${name}.${param}`);
        if (spec.kind === 'enum') {
          for (const value of spec.values) {
            assert.ok(value.length <= 100 && /^[a-z0-9_-]+$/.test(value), `${name}.${param}=${value}`);
          }
        }
      }
    }
  });
});

describe('track()', () => {
  it('sends a listed event with its params', () => {
    const { track, sent } = recorder();
    track('reaction_added', { target: 'post', kind: 'emoji', source: 'quick' });
    assert.deepEqual(sent, [{ name: 'reaction_added', params: { target: 'post', kind: 'emoji', source: 'quick' } }]);
  });

  it('sends an event with no params', () => {
    const { track, sent } = recorder();
    track('demo_started');
    assert.deepEqual(sent, [{ name: 'demo_started', params: {} }]);
  });

  it('turns booleans into "true" / "false" and rounds numbers', () => {
    const { track, sent } = recorder();
    track('onboarding_completed', { invited: true, custom_circles: 2.6 });
    assert.deepEqual(sent[0].params, { invited: 'true', custom_circles: 3 });
  });

  it('drops params the event does not list', () => {
    const { track, sent, dropped } = recorder();
    const params = { target: 'post', kind: 'emoji', source: 'quick', email: 'a@b.co', post_id: 'abc123' };
    // @ts-expect-error: extra params are a type error too
    track('reaction_added', params);
    assert.deepEqual(sent[0].params, { target: 'post', kind: 'emoji', source: 'quick' });
    assert.equal(dropped.length, 2);
  });

  it('drops values outside the allowed list (free text cannot pass)', () => {
    const { track, sent } = recorder();
    // @ts-expect-error: not a listed value
    track('reaction_added', { target: 'post', kind: 'emoji', source: 'Jamie liked this' });
    assert.deepEqual(sent, []); // the required param was dropped, so the event is dropped
  });

  it('drops the event when a required param is missing', () => {
    const { track, sent, dropped } = recorder();
    // @ts-expect-error: params are required for this event
    track('reaction_added', { target: 'post', kind: 'emoji' });
    assert.deepEqual(sent, []);
    assert.match(dropped.join(), /required param "source"/);
  });

  it('accepts only real version strings', () => {
    const { track, sent } = recorder();
    track('update_prompt_shown', { current_version: '1.0.10', target_version: 'latest please' });
    assert.deepEqual(sent[0].params, { current_version: '1.0.10' });
  });

  it('drops NaN and Infinity', () => {
    const { track, sent } = recorder();
    track('post_upload_completed', { media_type: 'photo', media_count: 1, duration_ms: NaN, retries: 0 });
    assert.deepEqual(sent, []);
  });

  it('does not send an event that is not in the catalogue', () => {
    const { sent, dropped } = recorder();
    assert.equal(sanitizeEvent('post_opened', { post_id: 'abc' }, (r) => dropped.push(r)), null);
    assert.deepEqual(sent, []);
    assert.match(dropped[0], /unknown event/);
    // names that exist on every object are not events either
    assert.equal(sanitizeEvent('constructor', {}), null);
    assert.equal(sanitizeEvent('__proto__', {}), null);
  });

  it('does nothing while collection is off', () => {
    const { track, sent } = recorder(false);
    track('demo_started');
    assert.deepEqual(sent, []);
  });

  it('never throws, even if the sink does', () => {
    const track = createTrack({
      isEnabled: () => true,
      logEvent: () => {
        throw new Error('native module missing');
      },
    });
    assert.doesNotThrow(() => track('demo_started'));
  });
});

describe('routePatternFromSegments', () => {
  it('drops groups and keeps dynamic parts as patterns', () => {
    assert.equal(routePatternFromSegments(['(protected)', 'post', '[id]']), '/post/[id]');
    assert.equal(routePatternFromSegments(['invite', '[channelId]', '[inviteCode]']), '/invite/[channelId]/[inviteCode]');
    assert.equal(routePatternFromSegments(['(protected)', 'feed']), '/feed');
    assert.equal(routePatternFromSegments([]), '/');
  });
});

describe('isTrackedScreen', () => {
  it('counts the index route only as the signed-out welcome screen, and every real screen always', () => {
    assert.equal(isTrackedScreen(routePatternFromSegments([]), false), false);
    assert.equal(isTrackedScreen(routePatternFromSegments([]), true), true);
    assert.equal(isTrackedScreen('/feed', false), true);
    assert.equal(isTrackedScreen('/post/[id]', true), true);
  });
});

describe('resolveCollectionEnabled', () => {
  const base = { isDev: false, usingEmulators: false, devOverride: false, demo: false, userOptIn: null };
  it('is on in a release build by default', () => {
    assert.equal(resolveCollectionEnabled(base), true);
    assert.equal(resolveCollectionEnabled({ ...base, userOptIn: true }), true);
  });
  it('is off when the person opted out', () => {
    assert.equal(resolveCollectionEnabled({ ...base, userOptIn: false }), false);
  });
  it('is off in development unless the override is set', () => {
    assert.equal(resolveCollectionEnabled({ ...base, isDev: true }), false);
    assert.equal(resolveCollectionEnabled({ ...base, isDev: true, devOverride: true }), true);
    assert.equal(resolveCollectionEnabled({ ...base, isDev: true, devOverride: true, userOptIn: false }), false);
  });
  it('is off against the emulators unless the override is set (DebugView checks on seeded data)', () => {
    assert.equal(resolveCollectionEnabled({ ...base, usingEmulators: true }), false);
    assert.equal(resolveCollectionEnabled({ ...base, isDev: true, usingEmulators: true }), false);
    assert.equal(resolveCollectionEnabled({ ...base, isDev: true, usingEmulators: true, devOverride: true }), true);
    assert.equal(
      resolveCollectionEnabled({ ...base, isDev: true, usingEmulators: true, devOverride: true, userOptIn: false }),
      false,
    );
  });
  it('is off in demo mode, whatever else says, so the SDKs themselves are turned off', () => {
    assert.equal(resolveCollectionEnabled({ ...base, demo: true }), false);
    assert.equal(resolveCollectionEnabled({ ...base, demo: true, userOptIn: true }), false);
    assert.equal(resolveCollectionEnabled({ ...base, isDev: true, devOverride: true, demo: true }), false);
  });
  it('reads the stored choice: only an explicit "false" opts out', () => {
    assert.equal(parseShareReports(null), true);
    assert.equal(parseShareReports('true'), true);
    assert.equal(parseShareReports('false'), false);
  });
});

describe('helpers', () => {
  it('classifies attachments', () => {
    assert.equal(attachMediaType('image/gif'), 'gif');
    assert.equal(attachMediaType('image/jpeg'), 'photo');
    assert.equal(attachMediaType('video/mp4'), 'video');
    assert.equal(attachMediaType('audio/m4a'), 'audio');
    assert.equal(attachMediaType(undefined), 'unknown');
  });
  it('counts attachments by kind', () => {
    assert.deepEqual(countByKind(['image/jpeg', 'image/gif', 'image/png']), [['photo', 2], ['gif', 1]]);
    assert.deepEqual(countByKind([]), []);
  });
  it('classifies a whole post', () => {
    assert.equal(postMediaType([]), 'none');
    assert.equal(postMediaType(['image/jpeg', 'image/png']), 'photo');
    assert.equal(postMediaType(['image/gif']), 'gif');
    assert.equal(postMediaType(['image/jpeg', 'video/mp4']), 'mixed');
  });
  it('maps auth errors by code only', () => {
    assert.equal(authFailureReason({ code: 'auth/email-already-in-use', message: 'x@y.com is taken' }), 'email_in_use');
    assert.equal(authFailureReason({ code: 'auth/invalid-credential' }), 'wrong_credentials');
    assert.equal(authFailureReason(new Error('who knows')), 'other');
    assert.equal(authFailureReason(null), 'other');
  });
  it('maps a tapped notification to a listed type', () => {
    assert.equal(pushTypeFor('daily-prompt', undefined, 'daily-prompt', 'wind-down-prompt'), 'daily_prompt');
    assert.equal(pushTypeFor('abc', { type: 'new_post' }, 'daily-prompt', 'wind-down-prompt'), 'new_post');
    assert.equal(pushTypeFor('abc', { type: 'something_new' }, 'daily-prompt', 'wind-down-prompt'), 'other');
    assert.equal(pushTypeFor('abc', undefined, 'daily-prompt', 'wind-down-prompt'), 'other');
  });
});

describe('shouldDeleteUnsentReports', () => {
  it('deletes whenever collection is off, so nothing written while off uploads later', () => {
    assert.equal(shouldDeleteUnsentReports(false, true), true);
    assert.equal(shouldDeleteUnsentReports(false, false), true);
    assert.equal(shouldDeleteUnsentReports(false, null), true);
  });
  it('deletes when turning on after being off or unknown (reports from the off period)', () => {
    assert.equal(shouldDeleteUnsentReports(true, false), true);
    assert.equal(shouldDeleteUnsentReports(true, null), true);
  });
  it('keeps reports while collection stays on (a crash from an opted-in session is sent)', () => {
    assert.equal(shouldDeleteUnsentReports(true, true), false);
  });
});

describe('applyOrder', () => {
  it('clears the user id before turning collection off (a disabled SDK ignores the clear)', () => {
    assert.deepEqual(applyOrder(false), ['user', 'collection']);
  });
  it('turns collection on before setting the user id', () => {
    assert.deepEqual(applyOrder(true), ['collection', 'user']);
  });
});

describe('scrubbedError', () => {
  const hermesStack = [
    'Error: Could not load post abc123 for jamie@example.com',
    '    at loadPost (address at index.android.bundle:1:2345)',
    '    at anonymous (address at index.android.bundle:1:6789)',
  ].join('\n');
  const make = (message: string, stack: string) => {
    const error = new Error(message);
    error.stack = stack;
    return error;
  };

  it('replaces the message with the fixed label and keeps the frames', () => {
    const scrubbed = scrubbedError(make('Could not load post abc123 for jamie@example.com', hermesStack), 'js_fatal');
    assert.equal(scrubbed.message, 'js_fatal');
    assert.match(scrubbed.stack ?? '', /at loadPost \(address at index\.android\.bundle:1:2345\)/);
    assert.match(scrubbed.stack ?? '', /at anonymous/);
  });

  it('leaves nothing of the original message anywhere in the report', () => {
    const scrubbed = scrubbedError(make('Could not load post abc123 for jamie@example.com', hermesStack), 'js_error');
    for (const text of [scrubbed.message, scrubbed.stack ?? '', scrubbed.name, JSON.stringify(scrubbed)]) {
      assert.ok(!/abc123|jamie|example\.com|Could not load/.test(text), text);
    }
    assert.equal((scrubbed as Error & { cause?: unknown }).cause, undefined);
  });

  it('drops a message that runs over several lines', () => {
    const stack = ['Error: line one', 'line two with /Users/jamie/notes.txt', '    at run (a.js:1:2)'].join('\n');
    assert.equal(stackFramesOnly(stack), '    at run (a.js:1:2)');
  });

  it('understands JavaScriptCore-style frames', () => {
    const stack = 'Error: secret\nloadPost@index.bundle:10:20\nglobal code@index.bundle:1:1';
    assert.equal(stackFramesOnly(stack), 'loadPost@index.bundle:10:20\nglobal code@index.bundle:1:1');
  });

  it('handles a thrown value that is not an Error, and a stack with no frames', () => {
    const fromString = scrubbedError('jamie@example.com', 'thrown_non_error');
    assert.equal(fromString.message, 'thrown_non_error');
    assert.ok(!/jamie/.test(fromString.stack ?? ''));
    assert.equal(scrubbedError(make('x', 'Error: x'), 'js_error').stack, 'Error: js_error');
    assert.equal(stackFramesOnly(undefined), '');
  });

  it('has only fixed labels, none of them carrying data', () => {
    for (const label of ERROR_LABELS) assert.match(label, /^[a-z_]+$/);
  });
});

describe('shouldLogScreenNow', () => {
  it('logs a new screen while the app is active', () => {
    assert.equal(shouldLogScreenNow('active', '/feed', null), true);
    assert.equal(shouldLogScreenNow('active', '/post/[id]', '/feed'), true);
  });
  it('waits while the app is in the background or inactive (iOS refuses the view)', () => {
    assert.equal(shouldLogScreenNow('background', '/conversation/[id]', '/feed'), false);
    assert.equal(shouldLogScreenNow('inactive', '/conversation/[id]', '/feed'), false);
  });
  it('logs the waiting screen once the app is active and it differs from the last one logged', () => {
    assert.equal(shouldLogScreenNow('active', '/conversation/[id]', '/feed'), true);
  });
  it('does not log a screen already logged (coming back to the same screen)', () => {
    assert.equal(shouldLogScreenNow('active', '/feed', '/feed'), false);
  });
  it('does nothing without a current screen', () => {
    assert.equal(shouldLogScreenNow('active', null, null), false);
  });
});
