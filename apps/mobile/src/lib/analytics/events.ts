/**
 * The analytics event catalogue: the only list of events the app may send, and the only place to add one.
 * The standard (naming, limits, what is forbidden, how to add an event) is in docs/analytics.md.
 *
 * Every event carries `question`: the product question its data answers. If you can't write one, don't
 * add the event. `track()` (./track.ts) and everything else take their types from this file, so an
 * unlisted event, a missing param or a value outside its list fails `npm run ts:check`; at runtime
 * `track()` also drops anything the catalogue doesn't allow.
 *
 * This file is pure (no React Native imports) so the unit tests can load it.
 */

// ── Param specs ────────────────────────────────────────────────────────────

/** One of a fixed list of strings. The only way to send a string, so free text can't get in. */
export interface EnumParam<V extends string = string> {
  readonly kind: 'enum';
  readonly values: readonly V[];
  readonly optional?: true;
}
/** A count, duration or index. Never an id or a timestamp. */
export interface NumberParam {
  readonly kind: 'number';
  readonly optional?: true;
}
export interface BooleanParam {
  readonly kind: 'boolean';
  readonly optional?: true;
}
/** An app version such as "1.0.10". Matched against a strict pattern, so nothing else passes. */
export interface VersionParam {
  readonly kind: 'version';
  readonly optional?: true;
}
export type ParamSpec = EnumParam | NumberParam | BooleanParam | VersionParam;

const oneOf = <const V extends readonly string[]>(...values: V): EnumParam<V[number]> => ({
  kind: 'enum',
  values,
});
const count: NumberParam = { kind: 'number' };
const flag: BooleanParam = { kind: 'boolean' };
const version: VersionParam = { kind: 'version' };
const optional = <S extends ParamSpec>(spec: S): S & { readonly optional: true } => ({
  ...spec,
  optional: true,
});

export interface EventDef {
  /** The product question this event's data answers. Required: no question, no event. */
  readonly question: string;
  readonly params: Readonly<Record<string, ParamSpec>>;
}

// ── Shared value lists ─────────────────────────────────────────────────────

const AUTH_METHOD = oneOf('email', 'google');
const MEDIA_TYPE = oneOf('none', 'photo', 'gif', 'video', 'audio', 'mixed');
const ATTACH_MEDIA_TYPE = oneOf('photo', 'gif', 'video', 'audio', 'unknown');
const OUTCOME = oneOf('accepted', 'declined');

/** Notification types a push can carry (see notificationRouting.ts); anything else is 'other'. */
export const PUSH_TYPES = [
  'daily_prompt',
  'wind_down',
  'join_channel_request',
  'join_channel_accepted',
  'custom_circle_invite',
  'connection_request',
  'connection_accepted',
  'new_post',
  'post_reaction',
  'conversation_message',
  'comment_reply',
  'private_note',
  'private_note_reply',
  'other',
] as const;

// ── The catalogue ──────────────────────────────────────────────────────────

export const EVENTS = {
  // Sign-up and sign-in funnel
  sign_up: {
    question: 'How many new accounts are made, and with which method?',
    params: { method: AUTH_METHOD },
  },
  login: {
    question: 'How often do returning people sign in, and with which method?',
    params: { method: AUTH_METHOD },
  },
  auth_failed: {
    question: 'Where does the sign-up / sign-in funnel lose people: weak password, email already used, network?',
    params: {
      action: oneOf('sign_up', 'login'),
      method: AUTH_METHOD,
      reason: oneOf(
        'invalid_email',
        'wrong_credentials',
        'email_in_use',
        'weak_password',
        'too_many_attempts',
        'network',
        'other',
      ),
    },
  },
  demo_started: {
    question: 'How many people try the demo, and do they go on to sign up?',
    params: {},
  },
  onboarding_step_viewed: {
    question: 'At which profile-setup step do new people stop?',
    params: { step: count },
  },
  onboarding_completed: {
    question: 'How many new people finish setup, and how many arrive from an invite?',
    params: { invited: flag, custom_circles: count },
  },
  email_verified: {
    question: 'How many people verify their email, and how many are left stuck on that screen?',
    params: {},
  },

  // Posting
  post_created: {
    question: 'What do people post (media type, tier, circle kind), where from (composer, onboarding, the share sheet), and how many make a post at all?',
    params: {
      media_type: MEDIA_TYPE,
      media_count: count,
      tier: oneOf('everyday', 'worth-knowing', 'big-news'),
      circle_kind: oneOf('daily', 'custom', 'connection'),
      origin: oneOf('composer', 'onboarding', 'share'),
      has_text: flag,
    },
  },
  post_upload_completed: {
    question: 'How reliable and how slow are media uploads?',
    params: { media_type: MEDIA_TYPE, media_count: count, duration_ms: count, retries: count },
  },
  post_upload_failed: {
    question: 'How often do uploads fail, and does retrying rescue them?',
    params: { media_type: MEDIA_TYPE, attempt: count, will_retry: flag },
  },
  media_attached: {
    question: 'Which capture routes (camera, library, recorder, keyboard GIF and sticker buttons, paste) and media types do people use when they add something to a post or message?',
    params: {
      surface: oneOf('post', 'message'),
      source: oneOf('camera', 'library', 'audio_recorder', 'keyboard', 'paste'),
      media_type: ATTACH_MEDIA_TYPE,
      count,
    },
  },
  media_refused: {
    question: 'Which limits (size, length, count) turn people away, and should we raise them?',
    params: {
      surface: oneOf('post', 'message'),
      reason: oneOf('too_large', 'too_long', 'too_many', 'permission_denied'),
      media_type: ATTACH_MEDIA_TYPE,
      count,
    },
  },

  // Circles and invites
  circle_created: {
    question: 'Do people create their own Circles, and are they private?',
    params: { is_private: flag },
  },
  circle_left: {
    question: 'How often do people leave a Circle?',
    params: {},
  },
  circle_join_requested: {
    question: 'Which invite route (code, link, a post) actually brings people into Circles?',
    params: { via: oneOf('code', 'link', 'post_suggestion') },
  },
  circle_join_responded: {
    question: 'Do Hosts accept the people who ask to join their Circle?',
    params: { outcome: OUTCOME },
  },
  circle_invite_sent: {
    question: 'Do Hosts invite their connections into a Circle?',
    params: {},
  },
  circle_invite_responded: {
    question: 'Do people accept a Host\'s invite into a Circle?',
    params: { outcome: OUTCOME },
  },
  connection_request_sent: {
    question: 'How fast does the network of connections grow?',
    params: {},
  },
  connection_request_responded: {
    question: 'Do people accept connection requests?',
    params: { outcome: OUTCOME },
  },

  // Engagement
  reaction_added: {
    question: 'Do people react with an emoji or a GIF, from the quick row, the full picker or by joining a reaction, on posts and on messages?',
    params: {
      target: oneOf('post', 'message'),
      kind: oneOf('emoji', 'gif'),
      source: oneOf('quick', 'picker', 'joined'),
    },
  },
  reply_sent: {
    question: 'Do posts start conversations, and how much of it is replies, photos or GIFs?',
    params: {
      surface: oneOf('conversation', 'private_note_thread'),
      is_reply: flag,
      starts_conversation: flag,
      image_count: count,
      has_gif: flag,
    },
  },
  private_note_sent: {
    question: 'Do visitors use private notes to reach a Host?',
    params: {},
  },
  push_opened: {
    question: 'Which notifications bring people back into the app?',
    params: { notification_type: oneOf(...PUSH_TYPES) },
  },

  // App health and updates
  update_prompt_shown: {
    question: 'How many people are on an old version when we ask them to update?',
    params: { current_version: version, target_version: optional(version) },
  },
  update_prompt_accepted: {
    question: 'Does the update prompt get people to update?',
    params: { current_version: version, target_version: optional(version) },
  },
  update_prompt_dismissed: {
    question: 'How many people put an update off?',
    params: { current_version: version, target_version: optional(version) },
  },
  error_screen_shown: {
    question: 'How often do people hit an error screen, and which one?',
    params: { kind: oneOf('error_boundary', 'error_fallback', 'not_found') },
  },
} as const satisfies Record<string, EventDef>;

// ── Types derived from the catalogue ───────────────────────────────────────

export type EventName = keyof typeof EVENTS;

type ParamValue<S> = S extends EnumParam<infer V>
  ? V
  : S extends NumberParam
    ? number
    : S extends BooleanParam
      ? boolean
      : S extends VersionParam
        ? string
        : never;

type ParamsOf<P extends Readonly<Record<string, ParamSpec>>> = {
  [K in keyof P as P[K] extends { readonly optional: true } ? never : K]: ParamValue<P[K]>;
} & {
  [K in keyof P as P[K] extends { readonly optional: true } ? K : never]?: ParamValue<P[K]>;
};

/** The params an event takes, as an object type. */
export type EventParams<N extends EventName> = ParamsOf<(typeof EVENTS)[N]['params']>;

/** The argument list of `track(name, ...args)`: params are required when the event has required params. */
export type TrackArgs<N extends EventName> = {} extends EventParams<N>
  ? [params?: EventParams<N>]
  : [params: EventParams<N>];

export const EVENT_NAMES = Object.keys(EVENTS) as EventName[];

/** Matches the versions in app.config.js ("1.0.10"). */
export const VERSION_PATTERN = /^\d{1,3}(\.\d{1,3}){1,3}$/;
