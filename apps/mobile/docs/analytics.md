# Analytics and crash reporting

How Angelia measures what people do and what breaks, and the standard every feature follows so it decides what to track. Firebase Analytics (GA4) and Crashlytics, on iOS and Android.

## The rule of thumb

**Track what lets us see how people use Angelia and make product decisions.** Not everything we could count: what answers a question we'd act on.

Every feature asks, while it is being built (not afterwards):

1. What do we want to learn about it? Do people find it, use it, finish it, come back to it? Where do they stop?
2. Which few events answer that? Usually the start of a journey, its outcome (done, refused, failed) and the choice that matters (which kind, which route).
3. Can we say the question in one sentence? That sentence is the event's `question` in the catalogue. If there's no question, there's no event.

A feature with nothing to learn says so in its PR ("Tracking: none, because …"); that is a valid answer, never skipped silently.

Crashes need no decision: Crashlytics records them for every feature.

## What is tracked today

The catalogue is the list: `src/lib/analytics/events.ts`. Each event there carries the product question it answers. Outside the catalogue:

- **Screen views**, one per route change (not in demo mode), by route pattern (`/post/[id]`, never the real id). `ScreenTracker` in `src/app/_layout.tsx`. Moving between two posts has the same pattern (`/post/[id]`), so it logs once, not per post. The index route (`/`) counts only once auth has settled with nobody signed in, as the welcome screen; for a signed-in person it is a splash that redirects to the feed, so it is skipped (`isTrackedScreen` in `src/lib/analytics/track.ts`) and a cold start's first view is the real first screen.
- **Crashes and errors**, native and JS: a native crash, a fatal JS error, an unhandled promise rejection, and JS errors caught by the route error boundary (`ErrorBoundary` in `src/app/_layout.tsx`) and the app's `ErrorBoundary` component (`src/components/ui/ErrorBoundary.tsx`, the root crash screen). That component reports to Crashlytics (`error_boundary`) and sends `error_screen_shown` first, then calls its `onError`, which makes the in-app debug report (`reportError` in `src/lib/errors`); the two are separate records and neither replaces the other. The only global JS error handler is the one `installErrorScrubbing` wraps. See "What a crash report contains" below.
- **The signed-in person**: the Firebase uid is set as the user id on sign-in and cleared on sign-out (Analytics and Crashlytics), so one person's sessions, devices and crashes line up. Never a name or email.

Firebase also collects its automatic events (`first_open`, `session_start`, `app_remove` …) and device info (model, OS, app version, country).

## What a crash report contains

A crash or error report is data too. Crashlytics records, for each report:

- **The message: a fixed label, never the error's own message.** One of `error_boundary`, `error_fallback`, `js_fatal`, `js_error`, `unhandled_rejection`, `thrown_non_error` (`src/lib/analytics/scrub.ts`). An error's message can carry ids, file paths or rendered text, so it is replaced before it leaves the JavaScript. Firebase's own handlers for fatal JS errors and unhandled rejections are wrapped for this (`installErrorScrubbing` in `analytics.ts`); the error that reaches React Native's default handler, and so the native crash, carries the label too. Release builds only: in development the real error passes through for the red box, and nothing is collected in development unless `EXPO_PUBLIC_ANALYTICS_IN_DEV=true`.
- **The stack frames**: function names and positions in the app bundle. These say where it broke, not what the data was.
- **Custom keys**: `app_version`, `update_id` (the over-the-air update, or `embedded`), `channel`, `runtime_version`, `platform`.
- **The user id** (the Firebase uid), cleared on sign-out.
- **What Crashlytics adds on its own**: device model, OS version, orientation, free memory and disk, whether the app was in the foreground, the time. A native crash (not JavaScript) is reported by Crashlytics with its native stack trace and thread names.

Not in a report: any message, name, email, typed text, caption, id of a post or Circle, file name, photo or recording. If you call `reportError`, pass a label from `ERROR_LABELS`, never `err.message`; don't call Crashlytics' `log`, `setAttribute` or `recordError` directly.

## What is never sent

No personal data, in an event, a param, a user property, a crash key or an error message:

- names, emails, phone numbers, bios, fun facts, status text
- anything typed or written by a person: post text, captions, message and note bodies, Circle names and descriptions, search text
- other people's ids (a post's author, a Circle's Host, who reacted), and ids of posts, Circles, messages or notes
- photos, videos, audio, links, file names or file paths
- location

What goes instead: **types, counts, durations, outcomes and route patterns** ("a photo post with 2 files", "a reply with a GIF", "an upload failed on its 2nd try"). The catalogue enforces this: a param is a fixed list of values (`oneOf`), a number, a yes/no, or a version string, and there is no free-text param. `track()` drops anything else.

No advertising ID and no cross-app tracking: Android's `AD_ID`, `ACCESS_ADSERVICES_AD_ID` and `ACCESS_ADSERVICES_ATTRIBUTION` permissions are removed (`blockedPermissions` in `app.config.js`; Firebase's measurement library adds all three), iOS links the AdSupport-free Firebase pod, ad storage and personalisation are off, so Angelia shows no tracking prompt. Don't add anything that needs one (an ad network, an attribution SDK) without a decision recorded here.

## Naming and limits

GA4 limits (a name or value over them is silently dropped by Google):

| Thing | Limit |
|---|---|
| Event name | 40 characters, letters, numbers and `_`, starts with a letter |
| Params per event | 25 |
| Param name | 40 characters |
| Param value | 100 characters |
| Distinct events per app | 500 |
| User properties | 25 |

Our rules, tested by `src/lib/analytics/__tests__/analytics.test.ts`:

- **`snake_case`, `object_action`, past tense for things that happened:** `post_created`, `circle_left`, `media_refused`, `update_prompt_accepted`. One name per thing; reuse an event with a param before adding a new event (`reaction_added` with `source`, not `quick_reaction_added`).
- Two names come from GA4's recommended list so Google's built-in reports work: `sign_up` and `login` (each with `method`).
- Don't use a name GA4 reserves (`error`, `screen_view`, `notification_open`, `app_update`, `first_open`, `session_start`, `user_engagement`, anything starting `firebase_`, `google_` or `ga_`). The test lists them. That is why a tapped push is `push_opened` and an update prompt is `update_prompt_shown`.
- Booleans are sent as `"true"` / `"false"`; numbers are whole numbers.
- Few params, each one a question you would slice by. A param nobody will filter on is noise.
- First-time-ness (first post, first reaction) is derived in GA4 (the first time a person has the event), not computed on the device.

## How to add an event

1. Write the question. Check the catalogue for an event that already answers it, perhaps with one more param.
2. Add it to `EVENTS` in `src/lib/analytics/events.ts`, with `question` and `params` (`oneOf(...)`, `count`, `flag`, `version`, `optional(...)`). The types derive from it.
3. Call `track('event_name', { ... })` (from `@/lib/analytics/analytics`) where the thing **has happened**: after the write succeeded (`.unwrap()` returned, the upload finished), not on the tap. A refusal or failure is its own event or a param (`media_refused`, `post_upload_failed`), not a missing success.
4. Demo mode is a sandbox with made-up data: collection is off while it's on, so you don't guard for it. Put `track` after the real work anyway.
5. Add a value to a `oneOf` list rather than widening a param to a string. If a value isn't in the list, `track()` drops it (and logs `[analytics] dropped: …` in development), and `npm run ts:check` fails first.
6. Run `npx tsx --test src/lib/analytics/__tests__/analytics.test.ts` (it checks names, limits, reserved names and that no param looks like personal data) and verify the event in DebugView (below).
7. Fill in the PR's "Tracking" section (below).

A param tied to where an action came from (such as `source` on `reaction_added`) is a required argument of the function that tracks it, never a default: a default silently reports the wrong place when a new call site forgets it, and a required one fails `npm run ts:check`.

To use a param value in more than one place, give the app value a mapper in `src/lib/analytics/helpers.ts` (a pure function with a test), as for media types and auth errors.

## The PR's "Tracking" section

Every PR that adds or changes a feature has a **Tracking** section in its body:

```
## Tracking
| Event | Params | Question it answers |
|---|---|---|
| `circle_left` | none | How often do people leave a Circle? |
```

or one line: `Tracking: none. <why: no behaviour change, or nothing here we'd act on>`. The product reviewer checks that the events answer the feature's product question; the technical reviewer checks nothing personal is sent and that events go through the catalogue.

## How to verify in DebugView

Collection is off in development, so turn it on for the check:

1. Build a dev client with the Analytics and Crashlytics packages (they are native: a store or dev build, not an over-the-air update).
2. Start the seeded emulators (`npm run emulators`, `npm run seed:reset`, `SEEDING.md`), then Metro with `npm run start:analytics`. It sets `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=true` and `EXPO_PUBLIC_ANALYTICS_IN_DEV=true` together: the app reads and writes only the emulators' made-up data, and its debug events go to the project's Analytics (DebugView). Crashlytics records are dropped in debug builds by design (`firebase.json` does not set `crashlytics_debug_enabled`), so non-fatals and crashes are not checked here. Sign in as `alex@angelia.test` / `angelia-fixture`. Never set `EXPO_PUBLIC_ANALYTICS_IN_DEV=true` without the emulators: the app would sign in to production.
3. Put the device in debug mode:
   - **Android:** `adb shell setprop debug.firebase.analytics.app com.angelia.app` (turn it off again with `adb shell setprop debug.firebase.analytics.app .none.`).
   - **iOS simulator:** `xcrun simctl launch booted com.angelia.app -FIRAnalyticsDebugEnabled` (or add `-FIRAnalyticsDebugEnabled` to the scheme's launch arguments in Xcode).
4. Firebase console, Analytics, **DebugView**: pick the device and walk the journey. Each event shows with its params. Check the names, the values (a value the catalogue allows, nothing personal) and that nothing fires twice.
5. A test crash for Crashlytics: Crashlytics drops records in debug builds by design, so a dev client shows nothing. Non-fatals (`error_boundary`, `js_error`, `unhandled_rejection`) and crashes are checked on the first 1.0.11 TestFlight and Play internal build. In a release-like build (`__DEV__` false) with collection on, call `getCrashlytics().crash()` once from a throwaway button, relaunch, and look in the Crashlytics dashboard (a crash is sent on the next launch, and can take a few minutes to appear). Don't commit the button.

The dev client has to be started on a **device or simulator you drive yourself**: DebugView is per device.

## How the opt-out works

**Share usage and crash reports** is in Settings (Account) and on the About screen (so it can be turned off before there is an account). It is on by default and stored on the device only (`SHARE_REPORTS_KEY` in `src/models/constants.ts`, never sent to us). It turns off Analytics and Crashlytics together:

- Off: the app calls `setAnalyticsCollectionEnabled(false)` and `setCrashlyticsCollectionEnabled(false)`, clears the user id (first, while collection is still on: a disabled SDK ignores the clear, see `applyOrder` in `collection.ts`), deletes any crash reports waiting on the device, and `track()` and screen views do nothing. Nothing more is sent from then on, including after a restart. If the choice can't be stored, the switch goes back and says so.
- On: collection resumes and the signed-in user id is set again. Crash reports written while it was off are deleted first, so they never upload. The screen the person is on, entered while it was off, is logged once (not again if it was already logged).

Collection is also off, whatever the switch says:

- in development (`__DEV__`), unless `EXPO_PUBLIC_ANALYTICS_IN_DEV=true`;
- against the Firebase emulators (`EXPO_PUBLIC_USE_FIREBASE_EMULATORS=true`), unless `EXPO_PUBLIC_ANALYTICS_IN_DEV=true` is set too (`npm run start:analytics`, for the DebugView check above). `npm run start:emulators` alone sends nothing;
- in **demo mode**, crashes included. Demo is read from the Redux store (`demo.isActive`, however a screen enters demo mode) and from the persisted demo flag (set before the store is ready on a cold start); either one turns the SDKs off.

**One source of truth, applied to the SDKs.** `computeEnabled()` (`analytics.ts`, rules in `collection.ts`) is the only place that decides. Anything that changes an input (the switch, demo mode) re-runs `apply()`, which turns the SDKs on or off. Making `track()` quiet is not enough, because Crashlytics and the native SDKs collect on their own. A new reason to turn collection off goes into `resolveCollectionEnabled`, with a test.

**Consent.** There is no first-run consent prompt: for the beta (mostly US) collection is on by default with the switch to turn it off. **Before any launch to people in the EU or UK, collection must be off until they say yes** (a consent step, and a default of off for them); the GDPR and ePrivacy rules need it. The decision point is `resolveCollectionEnabled`: add a "consented" input.

Both SDKs start disabled in the native config (`firebase.json` `react-native` block, and `Info.plist` keys in `app.config.js`), and the app turns them on at launch once it has read the person's choice and the demo flag (`initAnalytics`). So nothing leaves the phone before the choice has been read; events and screen views in that first moment wait in a short queue and send, or are dropped, once it has. The first launch after installing can't report a crash that happens before the JavaScript starts; later launches can.

The decision logic is `src/lib/analytics/collection.ts` (tested).

## When an account is deleted

Our own deletion (the account-deletion process) covers our systems only. Analytics and crash data sit with Google:

- **Google Analytics:** delete the person's user in Analytics → Explore → User Explorer, searching by their Firebase uid (the user id we set; https://support.google.com/analytics/answer/9283607). It stops showing within 24 hours and is gone within 63 days.
- **Crashlytics:** keeps crash traces for 90 days (https://firebase.google.com/support/privacy) and they expire on their own; nothing to delete by hand.

The privacy policy says it plainly: analytics data is deleted from Google Analytics within about two months, crash reports expire after 90 days. The account-deletion process lists the User Explorer step.

## Where things live

| What | Where |
|---|---|
| The event catalogue and its types | `src/lib/analytics/events.ts` |
| `track()` rules (drops unlisted events, params and values) | `src/lib/analytics/track.ts` |
| Firebase wiring, user id, screens, crash reports | `src/lib/analytics/analytics.ts` |
| Whether collection is on | `src/lib/analytics/collection.ts` |
| Crash-report scrubbing (fixed labels, stack kept) | `src/lib/analytics/scrub.ts` |
| Value mappers (media type, auth error, push type) | `src/lib/analytics/helpers.ts`, `media.ts` |
| Native: ad ID off, dSYM upload, collection off at start | `app.config.js`, `firebase.json`, `plugins/withFirebaseAnalytics.js` |
| The switch (Account and About) | `src/components/ShareReportsSwitch.tsx` |
| Store disclosures and the privacy policy | `docs/store/PRIVACY_AND_DATA_DISCLOSURES.md`, `apps/web/src/screens/PrivacyPolicy.tsx` |

## Reading the data

- Parameters appear in DebugView and BigQuery as soon as they are sent, but to slice by one in Analytics reports it must be registered as a custom dimension (Analytics, Admin, Custom definitions, event-scoped), up to 50 free. The ones worth registering are listed in `RELEASE_TASKS.md`.
- Funnels (sign-up to first post, onboarding steps) are built in Analytics, Explore, with `sign_up`, `onboarding_step_viewed`, `onboarding_completed`, `post_created`.
- Changing what an event means changes every chart that used it. Rename or repurpose nothing; add a new event and stop sending the old one.
- Analytics keeps event-level data for 2 months by default; set it to 14 months (Admin, Data settings, Data retention).
