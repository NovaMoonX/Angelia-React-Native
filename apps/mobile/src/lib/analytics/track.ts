/**
 * The checked path from a `track()` call to the analytics SDK. Pure (no React Native imports) so the
 * unit tests can load it; ./analytics.ts wires it to Firebase.
 *
 * What it guarantees, whatever the caller passes:
 * - an event not in the catalogue is not sent;
 * - a param the event doesn't list, or a value outside what the param allows, is dropped;
 * - a missing required param drops the event (half an event misleads more than none);
 * - at most MAX_PARAMS params, and event/param names within the GA4 limits (the catalogue test checks those);
 * - it never throws and does nothing while collection is off.
 */
import { EVENTS, VERSION_PATTERN, type EventName, type ParamSpec, type TrackArgs } from './events';

/** GA4: at most 25 params per event. */
export const MAX_PARAMS = 25;
/** GA4: a param value is at most 100 characters (ours are short fixed strings, so this is a backstop). */
export const MAX_VALUE_LENGTH = 100;

export type LoggedParams = Record<string, string | number>;

export interface TrackSink {
  /** Whether collection is on right now (build, emulator and the person's choice). */
  isEnabled: () => boolean;
  logEvent: (name: string, params: LoggedParams) => void;
  /** Called with a reason when an event or param is dropped; the app logs it in development. */
  onDropped?: (reason: string) => void;
}

function acceptValue(spec: ParamSpec, value: unknown): string | number | null {
  switch (spec.kind) {
    case 'enum':
      return typeof value === 'string' && (spec.values as readonly string[]).includes(value) ? value : null;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null;
    case 'boolean':
      return typeof value === 'boolean' ? String(value) : null;
    case 'version':
      return typeof value === 'string' && VERSION_PATTERN.test(value) ? value : null;
    default:
      return null;
  }
}

/**
 * Checks `params` against the catalogue entry for `name`. Returns the params to send, or null when the
 * event shouldn't be sent at all.
 */
export function sanitizeEvent(
  name: string,
  params: Record<string, unknown> | undefined,
  onDropped?: (reason: string) => void,
): LoggedParams | null {
  if (!Object.prototype.hasOwnProperty.call(EVENTS, name)) {
    onDropped?.(`unknown event "${name}"`);
    return null;
  }
  const specs = EVENTS[name as EventName].params as Readonly<Record<string, ParamSpec>>;
  const input = params ?? {};
  const out: LoggedParams = {};

  for (const key of Object.keys(input)) {
    const spec = Object.prototype.hasOwnProperty.call(specs, key) ? specs[key] : undefined;
    if (!spec) {
      onDropped?.(`${name}: param "${key}" is not in the catalogue`);
      continue;
    }
    if (input[key] === undefined) continue;
    const accepted = acceptValue(spec, input[key]);
    if (accepted === null || String(accepted).length > MAX_VALUE_LENGTH) {
      onDropped?.(`${name}: value for "${key}" is not allowed`);
      continue;
    }
    if (Object.keys(out).length >= MAX_PARAMS) {
      onDropped?.(`${name}: more than ${MAX_PARAMS} params`);
      break;
    }
    out[key] = accepted;
  }

  for (const [key, spec] of Object.entries(specs)) {
    if (!spec.optional && out[key] === undefined) {
      onDropped?.(`${name}: required param "${key}" is missing`);
      return null;
    }
  }
  return out;
}

/** Builds `track()` for a sink. The app has one (./analytics.ts); the tests build their own. */
export function createTrack(sink: TrackSink) {
  return function track<N extends EventName>(name: N, ...args: TrackArgs<N>): void {
    try {
      if (!sink.isEnabled()) return;
      const params = sanitizeEvent(name, args[0] as Record<string, unknown> | undefined, sink.onDropped);
      if (!params) return;
      sink.logEvent(name, params);
    } catch {
      // Analytics must never break the app.
    }
  };
}

/**
 * The route pattern for a screen from expo-router's `useSegments()`: groups like "(protected)" are
 * dropped and dynamic parts stay as patterns, so "/post/[id]" is reported, never "/post/abc123".
 */
export function routePatternFromSegments(segments: readonly string[]): string {
  const parts = segments.filter((segment) => !/^\(.*\)$/.test(segment));
  return `/${parts.join('/')}`;
}

/** Route patterns that are never reported: "/" is the index route, a splash that redirects on to the real first screen. */
/**
 * Whether a route pattern is a screen worth a `screen_view`. The index route ("/") is the signed-out
 * welcome screen, but for a signed-in person it's only a splash that redirects to the feed: count it
 * only once auth has settled with nobody signed in.
 */
export function isTrackedScreen(routePattern: string, signedOut: boolean): boolean {
  return routePattern !== '/' || signedOut;
}
