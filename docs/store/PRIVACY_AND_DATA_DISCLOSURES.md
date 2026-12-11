# Privacy and data disclosures

The one place that says what personal data Angelia sends where, and the answers to paste into the store privacy forms. Kept in step with the [privacy policy page](../../apps/web/src/screens/PrivacyPolicy.tsx) (live at https://angelia-020726.web.app/privacy-policy) and [`APP_STORE_LISTING.txt`](../../APP_STORE_LISTING.txt).

**Last reviewed: 2026-12-11** (against `main` at 75954e0 plus `origin/feature/gif-reactions`, which adds KLIPY and is not released yet).

## Changelog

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
| **KLIPY** (GIF reactions), direct. *Not released yet: `feature/gif-reactions`* | Search words typed in the GIF tab; `customer_id` = SHA-256 of `angelia:klipy:<uid>` (never the uid or email); device region (lowercase country code, e.g. `us`); IP address and user agent (implicit); on pick, a "share" call with the GIF slug, `customer_id` and the search words | Only when the GIF tab is opened (trending, recents), searched, or a GIF is picked. GIF images also load from KLIPY's CDN whenever anyone views a GIF reaction, including people who never opened the picker | Find GIFs, keep the person's Recents, KLIPY's ranking | https://klipy.com/support/privacy-policy (**TODO owner: confirm. That URL returned 404 on 2026-12-11; KLIPY's own site links to it**) |
| Google Forms (opened in the in-app browser) | Whatever you type into the form | Only if you tap the feedback link (`BETA_FEEDBACK_FORM_URL` or the remote-config form) | Beta feedback | https://policies.google.com/privacy |
| Unsplash, MDN, samplelib (demo mode only) | IP address, device type | Demo mode loads sample photos and videos from their servers (`src/lib/demoData.ts`) | Demo content | https://unsplash.com/privacy (MDN and samplelib: see their sites) |

Not used (checked in `apps/mobile/package.json`, `apps/mobile/functions/package.json`, `app.config.js`): no analytics SDK, no crash-reporting SDK, no advertising SDK, no attribution SDK, no location library, no contacts access. Nothing is sold or used for tracking.

## Apple App Store: "App Privacy" answers

App Store Connect > the app > **App Privacy**. Answer "Yes, we collect data from this app", then:

| Data type (Apple's name) | Collected | Linked to the user | Used for tracking | Purpose |
|---|---|---|---|---|
| Contact Info > Name | Yes | Yes | No | App Functionality |
| Contact Info > Email Address | Yes | Yes | No | App Functionality |
| User Content > Photos or Videos (posts, messages, profile photo) | Yes | Yes | No | App Functionality |
| User Content > Audio Data (voice recordings attached to posts) | Yes | Yes | No | App Functionality |
| User Content > Other User Content (post text, messages, reactions, chosen GIF) | Yes | Yes | No | App Functionality |
| Identifiers > User ID (Firebase uid; the hashed KLIPY id) | Yes | Yes | No | App Functionality |
| Identifiers > Device ID (FCM push token) | Yes | Yes | No | App Functionality |
| Search History (GIF search words sent to KLIPY) | Yes, once GIF reactions ship | Yes (tied to the hashed id) | No | App Functionality |

Everything else (Health and Fitness, Financial Info, Location, Sensitive Info, Contacts, Browsing History, Purchases, Usage Data, Diagnostics): **Not collected**. **Tracking: No** for every type (no ads, no data brokers; nothing is combined with other companies' data).

Also in App Store Connect: **Privacy Policy URL** `https://angelia-020726.web.app/privacy-policy`.

## Google Play: "Data safety" answers

Play Console > the app > **App content** > **Data safety**.

- Does the app collect or share the required data types: **Yes**.
- Is all data encrypted in transit: **Yes** (HTTPS/TLS for Firebase, Expo and KLIPY).
- Can users request that data be deleted: **Yes**, https://angelia-020726.web.app/data-deletion (also by email, `angelia-support@moondreams.dev`).
- Privacy policy URL: `https://angelia-020726.web.app/privacy-policy`.

| Play category > type | Collected | Shared | Required or optional | Purpose |
|---|---|---|---|---|
| Personal info > Name | Yes | No | Required | App functionality, Account management |
| Personal info > Email address | Yes | No | Required | App functionality, Account management |
| Personal info > User IDs | Yes | Yes (hashed id to KLIPY, once GIFs ship) | Required | App functionality, Account management |
| Photos and videos > Photos, Videos | Yes | No | Optional | App functionality |
| Audio files > Voice or sound recordings | Yes | No | Optional | App functionality |
| Messages > Other in-app messages | Yes | No | Optional | App functionality |
| App activity > In-app search history (GIF search) | Yes, once GIF reactions ship | Yes (KLIPY) | Optional | App functionality |
| Device or other IDs (FCM token) | Yes | No | Optional (not stored if notifications are off) | App functionality |
| App info and performance, Location, Financial info, Health, Contacts, Web browsing, Calendar, Files | No | No | | |

"Shared" follows Play's rule: sending to a service provider that only processes on our behalf (Firebase, Expo) is not sharing; KLIPY keeps its own record of GIF activity, so it is declared as shared.

## Where to submit (the owner, after a release changes an answer)

1. **Apple:** App Store Connect > Apps > Angelia > left sidebar **App Privacy** > **Edit** next to "Data Types" (or "Get Started") > tick the types in the table > for each, choose linked, tracking and purposes > **Publish**. The answers apply to the next version submitted for review. Also check **App Information > Privacy Policy URL**.
2. **Google:** Play Console > Angelia > **Policy and programs** > **App content** > **Data safety** > **Manage** > walk the questionnaire with the table above > **Save**, then send it for review with the next release.
3. Tick the item in `apps/mobile/RELEASE_TASKS.md` and bump "Last reviewed" here.

## Open questions (could not be settled from the code)

1. **Usage data / analytics:** the policy (section 1) and the Data Deletion page say basic analytics and crash reports are collected. No analytics or crash SDK is in the code, so the store answers above say none. Either the sentence is outdated (remove it) or Firebase Analytics/Crashlytics is on in the Firebase console and must be added here and in both stores.
2. **Location:** `app.config.js` sets an iOS location prompt text (`NSLocationWhenInUseUsageDescription`) but no code asks for location. Remove the string (Apple can question an unused permission) or say what it is for.
3. **KLIPY retention and use:** what KLIPY keeps (search words, hashed id, IP) and for how long. This decides whether Search History is linked and whether Play "shared" is the right label. Confirm from KLIPY's policy or partner terms.
4. **Delete account in the app:** Apple (guideline 5.1.1(v)) expects apps with account creation to let people start deletion inside the app; only the web page and an email address were found. Check before the next review.
5. **In-app link to the policy:** no in-app link to the privacy policy was found; Apple expects one in the app as well as in App Store Connect.
