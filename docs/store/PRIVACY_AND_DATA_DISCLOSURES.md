# Privacy and data disclosures

The one place that says what personal data Angelia sends where, and the answers to paste into the store privacy forms. Kept in step with the [privacy policy page](../../apps/web/src/screens/PrivacyPolicy.tsx) (live at https://angelia.moondreams.dev/privacy-policy) and [`APP_STORE_LISTING.txt`](../../APP_STORE_LISTING.txt).

**Last reviewed: 2026-12-17** (against `main` plus `origin/feature/gif-reactions`, which adds KLIPY and is not released yet, and `feature/analytics-crash-reporting`, which adds Firebase Analytics and Crashlytics and is not released yet; owner's answers to the open questions recorded under Decisions).

## Changelog

- 2026-12-17: policy effective date bumped to December 17, 2026, the day the analytics and GIF changes merge (the policy text changed on 2026-12-13 but the date stayed on the day it was drafted). No text or store answer changes.
- 2026-12-13: account deletion in the app (`feature/account-deletion-request`). People request deletion in Account > Delete account and we delete within 14 days (the web Data Deletion page and policy section 8 now say so). The Play "request deletion" answer below names the in-app path. No new data type or third party: the request is a document with the uid, platform and app version, kept as our record.
- 2026-12-13: policy page: GIF reactions store KLIPY's ID, slug and size only, no media links (the page said "ID and web addresses"). The table already says "chosen GIF"; no store answer changes.
- 2026-12-13: Firebase Analytics and Crashlytics added (`feature/analytics-crash-reporting`, ships in 1.0.11): services table, Apple Usage Data and Diagnostics, Play App activity and App info and performance, the policy's "Usage data and crash reports" paragraph. The unused iOS location prompt is removed in the same build.
- 2026-12-13: owner answered the open questions (see Decisions). Policy page: the analytics sentence now matches the app (none yet); KLIPY's own data use and deletion route added; KLIPY policy URL confirmed live.
- 2026-12-11: first version. Audited every third party; added KLIPY for GIF reactions (#109, ships with the GIF reactions release), and the Expo update service, Apple push and Google Sign-In to the policy page.

## How to update this (every PR that changes a data flow)

A PR that adds a third-party service, an SDK that contacts a server of its own, or a new kind of personal data (a new field about a person, a new permission, a new thing sent off the phone) updates, **in the same PR**:

1. The table below, the store answers, "Last reviewed" and the changelog line (this file).
2. `apps/web/src/screens/PrivacyPolicy.tsx` (section 6 "Third-Party Services", and 1 or 7 if the kind of data changes) and its `EFFECTIVE_DATE`.
3. `APP_STORE_LISTING.txt` if the listing's wording or the reviewer notes change, and its `Last updated` date.
4. An item in `apps/mobile/RELEASE_TASKS.md` for the owner to re-submit the store privacy answers, if any answer below changed.

The owner re-submits the store forms after the release that ships the change (steps under "Where to submit" below).

## Third-party services

"Direct" means the phone contacts the provider itself; otherwise our Firebase backend does. IP address and device type reach every provider the phone contacts directly, because every internet request carries them.

| Service | Data sent | When | Why | Their privacy policy |
|---|---|---|---|---|
| Firebase Authentication (Google) | Email, password (hashed by Firebase), name; for Google sign-in the Google ID token | Sign-up, sign-in, password reset, verification email | Accounts | https://policies.google.com/privacy , https://firebase.google.com/support/privacy |
| Cloud Firestore (Google) | Profile (name, email, fun fact, avatar choice, status, time zone and notification settings), circles, posts (text), messages, reactions, connections, inbox items, device record (FCM token, device name) | Whenever the app is used | The app's data store | same |
| Firebase Storage (Google) | Photos, videos, voice recordings, profile photo | When you post, message or set a photo | Media hosting | same |
| Firebase Cloud Messaging (Google) | FCM push token, notification text | Notifications on, when the server sends a push | Push delivery (Android directly, iPhone through APNs) | same |
| Firebase Hosting (Google) | Visitor IP and request logs | Opening the website, invite and connect links | The website | same |
| Cloud Functions (Google) | No outbound calls to any other provider (checked: no `fetch` or HTTP client in `functions/src`); sends pushes through FCM only | On Firestore changes and schedules | Notifications | same |
| Google Sign-In | Google ID token (name, email, photo) | Only if you choose "Sign in with Google" | Sign-in | https://policies.google.com/privacy |
| Apple Push Notification service | Push token, notification text (through FCM) | iPhone, notifications on | Push delivery | https://www.apple.com/legal/privacy/ |
| Expo update service (EAS Update), direct | IP address, platform, app version, runtime version, current update id | App launch, when the app checks for an over-the-air update | Code updates between store releases | https://expo.dev/privacy |
| **KLIPY** (GIF reactions), direct. *Not released yet: `feature/gif-reactions`* | Search words typed in the GIF tab; `customer_id` = SHA-256 of `angelia:klipy:<uid>` (never the uid or email); device region (lowercase country code, e.g. `us`); IP address and user agent (implicit); on pick, a "share" call with the GIF slug, `customer_id` and the search words | Only when the GIF tab is opened (trending, recents), searched, or a GIF is picked. GIF images also load from KLIPY's CDN whenever anyone views a GIF reaction, including people who never opened the picker | Find GIFs, keep the person's Recents, KLIPY's ranking | https://klipy.com/support/privacy-policy (live on 2026-12-13; KLIPY's policy, last updated 2026-06-23, allows using search terms and IP for statistics and ad measurement or relevance, states no retention period for API data, and takes deletion requests at legal@klipy.com) |
| **Firebase Analytics and Crashlytics (Google).** *Not released yet: `feature/analytics-crash-reporting`, 1.0.11* | Events from a fixed catalogue (`apps/mobile/src/lib/analytics/events.ts`: types, counts, durations and outcomes, never names, text, captions, messages or other people's ids), screen views by route pattern (`/post/[id]`, never the real id), Firebase uid as the user id (cleared on sign-out), app instance ID, app version, update id, device model, OS version, country (from IP), crash stack traces and the app's custom keys (version, update id, channel, platform). **No advertising ID** (Android `AD_ID` and the Privacy Sandbox `ACCESS_ADSERVICES_AD_ID` / `ACCESS_ADSERVICES_ATTRIBUTION` permissions removed, iOS AdSupport-free pod, ad storage and personalisation off), no cross-app tracking, no ATT prompt | While the app is open, and when it crashes. Off in development and against the emulators. **Optional: Settings > "Share usage and crash reports", on by default, turns both off** | Product decisions (what people use, where they stop), fixing crashes. **Retention:** when an account is deleted we remove its user from Google Analytics (User Explorer, https://support.google.com/analytics/answer/9283607); it stops showing within 24 hours and is gone within 63 days. Crashlytics keeps crash traces for 90 days (https://firebase.google.com/support/privacy) and they expire on their own. Our own "within N days" deletion promise covers our systems only, not these | https://firebase.google.com/support/privacy , https://policies.google.com/privacy |
| Google Forms (opened in the in-app browser) | Whatever you type into the form | Only if you tap the feedback link (`BETA_FEEDBACK_FORM_URL` or the remote-config form) | Beta feedback | https://policies.google.com/privacy |
| Unsplash, MDN, samplelib (demo mode only) | IP address, device type | Demo mode loads sample photos and videos from their servers (`src/lib/demoData.ts`) | Demo content | https://unsplash.com/privacy (MDN and samplelib: see their sites) |

Not used (checked in `apps/mobile/package.json`, `apps/mobile/functions/package.json`, `app.config.js`): no advertising SDK, no attribution SDK, no location library (the unused iOS location prompt is removed), no contacts access. Analytics and crash reporting are Firebase's, described above. Nothing is sold or used for tracking.

## Apple App Store: "App Privacy" answers

App Store Connect > the app > **App Privacy**. Answer "Yes, we collect data from this app", then:

| Data type (Apple's name) | Collected | Linked to the user | Used for tracking | Purpose |
|---|---|---|---|---|
| Contact Info > Name | Yes | Yes | No | App Functionality |
| Contact Info > Email Address | Yes | Yes | No | App Functionality |
| User Content > Photos or Videos (posts, messages, profile photo) | Yes | Yes | No | App Functionality |
| User Content > Audio Data (voice recordings attached to posts) | Yes | Yes | No | App Functionality |
| User Content > Other User Content (post text, messages, reactions, chosen GIF) | Yes | Yes | No | App Functionality |
| Identifiers > User ID (Firebase uid; the hashed KLIPY id) | Yes | Yes | No | App Functionality, Analytics |
| Identifiers > Device ID (FCM push token; Firebase app instance ID) | Yes | Yes | No | App Functionality, Analytics |
| Usage Data > Product Interaction (screens opened, taps that matter, counts and kinds of what people do) | Yes, from 1.0.11 | Yes (tied to the uid) | No | Analytics, App Functionality |
| Diagnostics > Crash Data (crash reports with stack traces) | Yes, from 1.0.11 | Yes (tied to the uid) | No | Analytics, App Functionality |
| Diagnostics > Performance Data (upload times, launch and device details that come with a report) | Yes, from 1.0.11 | Yes (tied to the uid) | No | Analytics, App Functionality |
| Search History (GIF search words sent to KLIPY) | Yes, once GIF reactions ship | Yes (tied to the hashed id) | No | App Functionality |

Everything else (Health and Fitness, Financial Info, Location, Sensitive Info, Contacts, Browsing History, Purchases, Advertising Data and the other Usage Data and Diagnostics types): **Not collected**. **Tracking: No** for every type (no ads, no data brokers; nothing is combined with other companies' data).

Analytics and Crashlytics use no advertising ID (IDFA), so the app shows no tracking permission prompt and "Does this app track you" stays **No**. The data is optional (the Settings switch), which Apple's form has no field for; the policy says so. Deleting an account removes its analytics data from Google within about two months and its crash reports expire after 90 days (see the services table); the policy says so in plain words.

Also in App Store Connect: **Privacy Policy URL** `https://angelia.moondreams.dev/privacy-policy`.

## Google Play: "Data safety" answers

Play Console > the app > **App content** > **Data safety**.

- Does the app collect or share the required data types: **Yes**.
- Is all data encrypted in transit: **Yes** (HTTPS/TLS for Firebase, Expo and KLIPY).
- Can users request that data be deleted: **Yes**. In the app (Account > Delete account; we delete within 14 days, from `feature/account-deletion-request`), and on the web at https://angelia.moondreams.dev/data-deletion (also by email, `angelia-support@moondreams.dev`). Use the web page as the "delete account" URL in Play's "Data deletion" questions, and say the app has an in-app path.
- Privacy policy URL: `https://angelia.moondreams.dev/privacy-policy`.

| Play category > type | Collected | Shared | Required or optional | Purpose |
|---|---|---|---|---|
| Personal info > Name | Yes | No | Required | App functionality, Account management |
| Personal info > Email address | Yes | No | Required | App functionality, Account management |
| Personal info > User IDs | Yes | Yes (hashed id to KLIPY, once GIFs ship) | Required | App functionality, Account management, Analytics |
| Photos and videos > Photos, Videos | Yes | No | Optional | App functionality |
| Audio files > Voice or sound recordings | Yes | No | Optional | App functionality |
| Messages > Other in-app messages | Yes | No | Optional | App functionality |
| App activity > In-app search history (GIF search) | Yes, once GIF reactions ship | Yes (KLIPY) | Optional | App functionality |
| App activity > App interactions | Yes, from 1.0.11 | No | Optional (the "Share usage and crash reports" switch) | Analytics |
| App info and performance > Crash logs | Yes, from 1.0.11 | No | Optional (same switch) | Analytics, App functionality |
| App info and performance > Diagnostics | Yes, from 1.0.11 | No | Optional (same switch) | Analytics, App functionality |
| Device or other IDs (FCM token; Firebase app instance ID) | Yes | No | Optional (not stored if notifications are off; app instance ID follows the switch) | App functionality, Analytics |
| App info and performance > Other app performance data, Location, Financial info, Health, Contacts, Web browsing, Calendar, Files | No | No | | |

"Shared" follows Play's rule: sending to a service provider that only processes on our behalf (Firebase including Analytics and Crashlytics, Expo) is not sharing; KLIPY keeps its own record of GIF activity, so it is declared as shared.

## Where to submit (the owner, after a release changes an answer)

1. **Apple:** App Store Connect > Apps > Angelia > left sidebar **App Privacy** > **Edit** next to "Data Types" (or "Get Started") > tick the types in the table > for each, choose linked, tracking and purposes > **Publish**. The answers apply to the next version submitted for review. Also check **App Information > Privacy Policy URL**.
2. **Google:** Play Console > Angelia > **Policy and programs** > **App content** > **Data safety** > **Manage** > walk the questionnaire with the table above > **Save**, then send it for review with the next release.
3. Tick the item in `apps/mobile/RELEASE_TASKS.md` and bump "Last reviewed" here.

## Decisions (owner, 2026-12-13)

1. **Analytics and crash reporting: add them.** *Built in `feature/analytics-crash-reporting`.* Firebase Analytics and Crashlytics, on both platforms, linked to the signed-in person, no advertising ID, a Settings switch to turn both off. It needs a store build, so it ships in 1.0.11 (`feature/analytics-crash-reporting`). That PR updates this file, both store answers (Usage Data, Diagnostics) and the policy's "Usage data" paragraph. Until then the policy says the app collects none, which is true.
2. **The unused iOS location prompt: remove it.** Same 1.0.11 build (`NSLocationWhenInUseUsageDescription` out of `app.config.js`). Location stays "Not collected".
3. **KLIPY retention and use:** read on 2026-12-13 (https://klipy.com/support/privacy-policy). No retention period is stated for API data. Search words and IP may be used for statistics and ad measurement or relevance. Deletion is by request to KLIPY. Hence: Play keeps "Shared" for search history and the hashed id. Apple keeps **Tracking: No**, because ads are off in our integration and the hashed id is specific to Angelia (`angelia:klipy:<uid>`), so it can't be matched with other companies' data. Revisit if we ever turn KLIPY ads on.
4. **Delete account in the app: add it, as a request. Built in `feature/account-deletion-request` (docs/2026/12/13/ACCOUNT_DELETION.md).** The person requests deletion in Settings, confirms, and sees the request's status. We carry it out with an admin process within a stated number of days (`feature/account-deletion-request`; JS-only plus a rules deploy). That PR updates the Data Deletion page, the policy and the Play "request deletion" answer.
5. **In-app link to the privacy policy: add it** (Settings, and sign-up), in the same PR as 4.
