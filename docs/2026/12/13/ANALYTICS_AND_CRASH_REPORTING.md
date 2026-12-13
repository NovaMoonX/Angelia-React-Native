# Analytics and crash reporting

**Branch:** `feature/analytics-crash-reporting` (ships in the 1.0.11 store build: new native code, not over the air).

Firebase Analytics and Crashlytics on iOS and Android, so we can see how people use Angelia and fix crashes. The standard (what we track and why, what is never sent, naming and GA4 limits, how to add an event, DebugView, the opt-out, what a crash report contains) is [`apps/mobile/docs/analytics.md`](../../../../apps/mobile/docs/analytics.md). Read that first; this page is the map.

| What | Where |
|---|---|
| Event catalogue (every event, its params and the question it answers) | `apps/mobile/src/lib/analytics/events.ts` |
| `track()` and its rules | `apps/mobile/src/lib/analytics/track.ts` |
| Whether collection is on (one source of truth) | `apps/mobile/src/lib/analytics/collection.ts`, applied to the SDKs by `apply()` in `analytics.ts` |
| Crash-report scrubbing (fixed labels, stack kept) | `apps/mobile/src/lib/analytics/scrub.ts` |
| The "Share usage and crash reports" switch (Account and About) | `apps/mobile/src/components/ShareReportsSwitch.tsx` |
| Native setup (no ad ID, crash symbols, collection off at start) | `apps/mobile/app.config.js`, `apps/mobile/firebase.json`, `apps/mobile/plugins/withFirebaseAnalytics.js` |
| Store answers and the privacy policy | `docs/store/PRIVACY_AND_DATA_DISCLOSURES.md`, `apps/web/src/screens/PrivacyPolicy.tsx` |
| Manual test steps | `apps/mobile/TESTING.md`, Feature 15 |
| Owner steps (Google Analytics on, store answers, console settings) | `apps/mobile/RELEASE_TASKS.md` |

Decisions: no advertising ID and no cross-app tracking (no ATT prompt); the signed-in person's Firebase uid is the user id; no personal data in any event or report; collection is off in development, against the emulators and in demo mode; on by default with a switch; no first-run consent prompt for the beta (needed before an EU launch).
