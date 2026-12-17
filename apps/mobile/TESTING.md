# Testing Guide — 1.0.10

**Branches:** feature/gif-recent-searches (over the air) → feature/debug-users-friendly-errors (over the air) → feature/ota-on-resume (over the air) → feature/video-phase-1 (over the air) → fix/keep-image-transparency (over the air) → feature/message-reactions-actions (#87) → … → fix/section-1-core-bug-fixes (#84) → feature/linear-replies → feature/quick-reaction-picker → feature/gif-reactions → feature/message-drafts (over the air) → feature/share-intent → feature/keyboard-gifs → feature/analytics-crash-reporting (store build 1.0.11, not over the air)  
**Last updated:** December 16, 2026

---

## Before You Start Testing

- [ ] Run `npm install`
- [ ] Run `npm run env:pull` if this is a fresh clone or env values changed
- [ ] Rebuild the native app before the first test pass on this branch
- [ ] **Share-to-Angelia (Feature 24) adds a native package and an iOS share extension.** Re-run `npm install`, then `npm run prebuild:clean` and rebuild both dev clients (`npm run ios`, `npm run android`). Don't commit `ios/` or `android/`. The extension needs a signing team: if Xcode complains, set the team on the `AngeliaShare` target. An older dev client still runs but won't show Angelia in the share sheet
- [ ] **Analytics and Crashlytics add native packages** (`@react-native-firebase/analytics`, `/crashlytics`) and a new config plugin: run `npm install`, then a **fresh** `npm run prebuild:clean` and a new dev-client or release build on both platforms (an old build crashes or ignores them). Feature 27 needs the Firebase project to have Google Analytics enabled and both config files re-downloaded (`RELEASE_TASKS.md`)
- [ ] Android rebuild path: `npm run prebuild:android` then `npm run prod:android`
- [ ] **`feature/keyboard-gifs` adds a native module** (`modules/keyboard-image-input`, autolinked): do a fresh native build (`npm run prebuild:clean`, then `npm run android` / `npm run ios`); a JS reload or an older dev build won't show it. Feature 26 needs Gboard on the Android emulator (see its Setup)
- [ ] If you are testing on iPhone too, use a fresh iOS native build before starting that pass
- [ ] Deploy Cloud Functions, `firestore.rules`, and `firestore.indexes.json` before testing inbox writes and queries
- [ ] Deploy Cloud Functions including `syncPublicChannelInvitePreview` (keeps `publicChannelInvites` previews in sync from the server) — see `apps/mobile/functions/README.md`
- [ ] Launch the app and confirm there is no red screen, Metro error, or broken startup route

---

## Device Setup

**Primary:** Android  
**Secondary:** iPhone

Use the iPhone when:
- [ ] You need two logged-in devices at once
- [ ] You are validating keyboard, picker, safe-area, or haptic differences
- [ ] You want parity confirmation before closing out the branch

---

## This branch — 1.0.10 scope

**New in `feature/analytics-crash-reporting`** (test these before merge; ships with store build 1.0.11, not over the air):

| # | Feature | Section |
|---|---|---|
| 1 | Usage and crash reports (Firebase Analytics + Crashlytics), the Account switch, no ad ID | [Feature 27](#feature-27-usage-and-crash-reports) |

**New in `feature/debug-users-friendly-errors`** (test these before merge):

| # | Feature | Section |
|---|---|---|
| 1 | Every error in plain words (no `[firestore/…]` codes); debug users get Details with a copyable report, Account → Error reports, and the website's `/admin` list | [Feature 23](#feature-23-friendly-errors-and-debug-users) |

**New in `feature/share-intent`** (ships in 1.0.11; test these before merge):

| # | Feature | Section |
|---|---|---|
| 1 | Share photos, GIFs and videos to Angelia from the share sheet; the draft you were writing is preserved | [Feature 24](#feature-24-share-photos-and-videos-to-angelia) |

**New in `feature/gif-reactions`** (test these before merge):

| # | Feature | Section |
|---|---|---|
| 1 | React to a post or a conversation message with a GIF from KLIPY: GIF tab (search, trending, recents), a row of GIF reactions (also on feed post cards), tap or long-press a GIF to open it full size with who reacted and the button to add or remove yours | [Feature 20](#feature-20-gif-reactions) |

**From `feature/version-on-error-screens`:**

| # | Feature | Section |
|---|---|---|
| 1 | Root crash screen (instead of a blank screen) and the app version at the bottom of every failure / stuck-loading screen | [Feature 15](#feature-15-version-on-crash-and-failure-screens) |

**From `fix/ios-badge-and-dismissal`:**

| # | Feature | Section |
|---|---|---|
| 1 | The app icon badge matches unread items; pushes leave the tray once read | [Feature 16](#feature-16-app-icon-badge-and-clearing-notifications) |

**From `fix/keep-image-transparency`:**

| # | Feature | Section |
|---|---|---|
| 1 | Transparent PNG/WebP stickers and animated GIFs keep their transparency and animation when uploaded | [Feature 17](#feature-17-transparent-and-animated-images-keep-their-look) |

**From `feature/video-phase-1`:**

| # | Feature | Section |
|---|---|---|
| 1 | Videos: 60 s limit, iOS converts gallery videos to 1080p, size checks, friendly failure messages, camera at 1080p | [Feature 18](#feature-18-video-phase-1-limits-1080p-and-friendly-failures) |

**From `feature/message-images-gifs`:**

| # | Feature | Section |
|---|---|---|
| 1 | Photos and GIFs in conversation and private-note messages; bursts grouped; GIF posts stay animated | [Feature 12](#feature-12-photos-and-gifs-in-messages) |
| 2 | Post attachments (photos, GIFs, videos, audio) open in the swipeable viewer | [Feature 14](#feature-14-post-attachments-in-the-viewer) |

**From `feature/account-deletion-request`:**

| # | Feature | Section |
|---|---|---|
| 1 | Request account deletion from Account, see its status, cancel it; privacy policy link | [Feature 19](#feature-19-account-deletion-request-and-privacy-policy) |

**From `feature/quick-reaction-picker`:**

| # | Feature | Section |
|---|---|---|
| 1 | The add-reaction button opens a quick row of reactions floating over the button (with "more" for the full picker), like iMessage | [Feature 11](#feature-11-emoji-reactions-skin-tones-and-scaling) |

**New in `feature/keyboard-gifs`:**

| # | Feature | Section |
|---|---|---|
| 1 | Keyboard GIFs, stickers and pasted images attach to conversation and private-note messages | [Feature 26](#feature-26-keyboard-gifs-stickers-and-pasted-images) |

**From `feature/emoji-reactions-skin-tones`:**

| # | Feature | Section |
|---|---|---|
| 1 | 😂 default, message quick reactions, scalable reaction chips, long-press to open the menu | [Feature 11](#feature-11-emoji-reactions-skin-tones-and-scaling) |
| 2 | Emoji skin tones (Account, picker, pasted emoji) | [Feature 11](#feature-11-emoji-reactions-skin-tones-and-scaling) |

**From `fix/section-1-core-bug-fixes`:**

| # | Feature | Section |
|---|---|---|
| 1 | Circle join links, public invite preview, QR/code routing, server-side invite validation | [Feature 9](#feature-9-circle-join-links--public-invite-preview) |
| 2 | Linear conversation replies (time order, quoted replies, no depth limit) | [Feature 10](#feature-10-linear-conversation-replies) |

Features 1–5 below are inherited regression coverage from prior branches (inbox, expiring filters, private notes, etc.).

**Durable reference:** [docs/2026/06/11/CIRCLE_JOIN_LINKS.md](../../docs/2026/06/11/CIRCLE_JOIN_LINKS.md)

---

## Feature 1: Private Notes Real-Time Sync

**Devices:** Android + iPhone required (two accounts).

### Setup

- [ ] Account A = post host with an active post open on Post Detail or Private Notes host screen
- [ ] Account B = member who can send private notes on A's post
- [ ] Host is not in demo mode

### Android

- [ ] With Account A already on Post Detail (host view), have Account B send a private note -> note appears on host screens **without** reloading the app
- [ ] With Account A on Private Notes host screen, have Account B send another note -> list updates live
- [ ] Confirm Post Detail **Private Notes** action shows updated count after new note arrives
- [ ] When a note has unread activity, confirm Post Detail highlights the private-notes entry (border/text + chevron)

### iPhone

- [ ] Repeat one live-arrival pass while host stays on Post Detail and one while on Private Notes host screen

---

## Feature 2: Private Note Conversations

**Devices:** Android + iPhone required (two accounts).

### Setup

- [ ] Account A = post host; Account B = note sender on A's post
- [ ] At least one private note already exists between the two accounts

### Android

- [ ] Account B sends a private note on A's post
- [ ] Account A opens Private Notes -> taps the note -> thread screen opens with the original note text
- [ ] Account A sends a reply -> Account B sees it when opening **Your Notes** -> same note -> thread
- [ ] Account B replies back -> both sides see messages in order without reload
- [ ] Tap a `private_note` push as host -> lands on Private Notes host screen and stays there (no bounce to Feed)
- [ ] Tap a `private_note_reply` push as the other participant -> opens the thread directly (`private-note-thread/[postId]/[noteId]`)
- [ ] With unread thread replies, confirm Post Detail highlights private-notes action and chevron until thread is opened

### iPhone

- [ ] Repeat one full back-and-forth thread pass and one `private_note_reply` notification tap-routing check

---

## Feature 3: Reactions Seen Only on Post Detail

**Devices:** Android primary. iPhone parity recommended.

### Setup

- [ ] Account A = post host with at least one active post
- [ ] Account B reacts to A's post while A is on Feed or Post Activity (not post detail)

### Android

- [ ] Scroll the post card fully into view in Post Activity -> reaction unread badge **stays** on the card
- [ ] Leave Post Activity without opening post detail -> badge still shows
- [ ] Open post detail for that post -> reaction unread clears on arrival (no need to leave first)
- [ ] From Feed, scrolling past the post does not clear reaction unread

### iPhone

- [ ] Repeat one full pass: scroll past card -> badge remains -> open post detail -> badge clears on arrival

---

## Feature 4: Expiring-Soon Filters

**Devices:** Android primary. iPhone parity recommended.

### Setup

- [ ] At least one daily post within the 3-day warning window and one custom post within the 7-day window
- [ ] Mix in posts outside the warning window and posts you have / have not reacted to

### Android

- [ ] Open Post Activity -> select **Expiring soon** scope -> only warning-window posts appear, soonest expiry first
- [ ] On Feed, confirm expiring banner appears **only when** there are unreacted expiring posts (hidden when count is 0)
- [ ] When visible, confirm amber banner sits on its own row below status pills with count badge and chevron
- [ ] Tap expiring banner -> label changes to "Showing expiring posts you have not reacted to"; count badge matches unreacted expiring posts only
- [ ] Open feed filter menu -> enable **Expiring soon** -> filter trigger shows **⏳** prefix and highlighted border; all expiring posts in scope appear, including ones you already reacted to
- [ ] Disable expiring filter -> feed returns to normal scope

### iPhone

- [ ] Repeat Post Activity expiring filter and one feed row vs menu filter check

---

## Feature 5: User Inbox and Post-Grouped Notifications

**Devices:** Android + iPhone required (two accounts).

### Setup

- [ ] Account A = post host; Account B = member reacting, messaging, and replying on A's posts
- [ ] Third scenario: B triggers `comment_reply` on **someone else's** post where A is not host

### Android

- [ ] Confirm app opens **one** `userInbox` listener at startup (not per-post message/note listeners for authored posts)
- [ ] When B reacts on A's post while A is on Feed, confirm primary-colored **New activity on your posts** banner appears above the feed list
- [ ] Confirm Post Activity header icon shows a red dot while unread post-activity inbox items exist
- [ ] B reacts to A's post -> A sees Post Activity unread; opening post detail clears it on arrival
- [ ] B sends conversation message -> unread clears when A opens conversation
- [ ] B sends private note -> unread clears when A opens private notes or thread
- [ ] Tap an inbox Activity item -> destination opens; item marks read when that screen gains focus
- [ ] From Notifications or a push tap, open conversation/post/private notes -> back returns to **Notifications** (not Feed or post detail)
- [ ] B triggers `comment_reply` on another host's post -> item appears under **Notifications** Activity (grouped by post), not Post Activity
- [ ] **Activity on your posts** section groups replies on your posts under a single "Your post" header with one snippet
- [ ] **Activity** section shows new posts and other items as flat cards (no duplicate author name or post snippet)
- [ ] Names use first name + last initial (e.g. "Alex T.") — not full name repeated in badges
- [ ] Daily Circle badge says "Daily Circle", not the owner's name again
- [ ] New-post cards show tier badge, circle label, and post snippet once
- [ ] Reply items show message preview under the action line
- [ ] Each section header has **Mark all seen** on the same row; confirm only clears that section
- [ ] Feed bell dot includes unread notification-surface inbox items (not only pending connection requests)
- [ ] Push notifications still arrive when inbox items are written

### iPhone

- [ ] Repeat one reaction, one conversation, and one Notifications Activity grouping check
- [ ] Confirm mark-read on **focus** (landing on screen) matches Android for post detail, conversation, private notes host, and private note thread

---

## Feature 5b: Circle Post Notification Settings

**Devices:** Android (iPhone optional for layout parity).

### Setup

- [ ] Account A is connected to at least 2 other users (B and C)
- [ ] B and C each have active Daily Circles
- [ ] A is subscribed to at least one custom Circle from a connected user

### Android

- [ ] Open **Notification Settings** -> **Circle Post Notifications**
- [ ] Confirm every connected person's **Daily Circle** appears (owner name shown, not the literal word "Daily")
- [ ] Confirm joined custom Circles also appear under the correct owner group
- [ ] Daily and custom Circle cards start **collapsed** with a one-line summary of enabled notification types
- [ ] Tap a collapsed Circle card -> expands to show all toggles
- [ ] Use the search bar with a person's first name -> only matching owner groups/circles remain
- [ ] Clear search -> full list returns
- [ ] Toggle a setting on one Circle -> persists after leaving and re-opening the screen

### iPhone

- [ ] Repeat search + expand/collapse checks once for layout sanity

---

## Regression Checks

- [ ] Circle invite link from Notifications (host accepts/declines join request) still works end-to-end
- [ ] Feed loads and scrolls normally with status pills and expiring row visible
- [ ] Post Detail opens and closes normally; host can open Conversation and Private Notes
- [ ] Post Activity -> Post Detail -> back returns to Post Activity
- [ ] Private Notes host and sender screens open from Post Detail without errors
- [ ] Pending connection / circle request UI on Notifications still works alongside Activity section

---

## Feature 6: Message Reactions, Actions, and Message Deletes

**Devices:** Android primary. iPhone parity recommended.

### Setup

- [ ] Use two connected accounts in the same circle with at least one post conversation and one private note thread
- [ ] Ensure both users can send conversation replies and private note replies

### Android

- [ ] In Conversation, long-press a non-system message -> action sheet opens with Reply/React/Edit/Delete options as appropriate
- [ ] Tap the ⋯ button on a message -> same action sheet opens
- [ ] Choose **React with emoji** and pick an emoji -> chip appears immediately on that message
- [ ] Tap an existing reaction chip -> your reaction toggles on/off and stays synced after snapshot refresh
- [ ] Confirm reaction chip labels include reacting users (for example: You + another member)
- [ ] As message author, choose **Edit** from action sheet -> composer switches to edit mode and save updates the same message
- [ ] As message author, choose **Delete** -> destructive confirmation appears, confirming removes the message
- [ ] As non-author, verify Edit/Delete actions are not shown for someone else's message
- [ ] Tap another participant avatar in Conversation -> profile modal opens
- [ ] Replies to a deleted message stay: as A, send a message; as B, reply to it, then reply to B's reply as A. As A, delete the first message -> B's reply and A's reply to it are still listed (both for A and B), in time order, B's quote reading "Original message was deleted"
- [ ] Delete only B's reply (the middle one) -> A's reply to it stays, its quote reading "Original message was deleted"
- [ ] With the parent deleted on one phone, send a reply to it from the other phone before its list refreshes -> the reply still appears for the sender and the recipient
- [ ] Linear replies: the conversation lists every message in time order with no indentation or thread lines; a reply shows a quote (author name, or "You", plus one line of the message it answers) above its text
- [ ] Reply to a photo-only message -> the quote reads "Photo" with a small thumbnail; reply to a photo with a caption -> the quote shows the caption and a thumbnail; reply to a reply to a reply (three or more levels) -> allowed, no "can't reply this deep" warning anywhere
- [ ] Send two messages in a row, the second a reply, within 5 minutes -> the reply continues the burst (no repeated avatar or name) and its quote is visible
- [ ] Tap a quote -> the list scrolls to the original and it is tinted for about two seconds (also with the keyboard open, and in light and dark mode); a quote of a deleted message shows the toast "The original message was deleted"
- [ ] Reply from phone B to a message of A, then on A tap the reply push (app closed, in the background) and the reply in the Notifications inbox -> the conversation opens scrolled to that reply, which lights up; with a reply deleted before the tap -> the conversation opens at the bottom
- [ ] Seeded post (Alex, `fixture-post-alex-snow`): the deep reply, photo replies, the burst reply and the reply to a deleted message all render as above; the seeded reply notification opens at "Count me in for the cocoa."
- [ ] Private Note Thread is unchanged: flat list, no quotes
- [ ] In Private Note Thread, repeat React/Edit/Delete flow on non-seed thread replies
- [ ] Confirm seed private note message does not expose edit/delete/reaction actions
- [ ] Tap another participant avatar in Private Note Thread -> profile modal opens

### iPhone

- [ ] Repeat one full Conversation flow (react, edit, delete)
- [ ] Repeat one Private Note Thread flow (react, edit, delete) and avatar modal open

---

## Feature 7: Notification Tap Routing & Private Note Blank Screen Fix

**Branch:** claude/fervent-knuth-g6g5wq (start of the next version — see `/docs/2026/10/07/NOTIFICATION_TAP_ROUTING.md`)

**Devices:** Android primary. iPhone required for the iOS `trigger.payload` push shape and for two-account note replies.

### Setup

- [ ] Two accounts: A = post Host, B = Circle member who can send private notes on A's post
- [ ] B has sent A at least one private note, and A has replied once so a thread exists
- [ ] Push notifications are enabled on the device receiving the tap

### Android

- [ ] Force-quit A's app. As B, reply in the private note thread. Tap A's "Private Note Reply" push → spinner, then the thread opens (not blank)
- [ ] Repeat as B: force-quit B, have A reply, tap B's push → thread opens (B is the note author / sender)
- [ ] With the app in the background (not quit), repeat both → thread opens
- [ ] With the app in the foreground, tap the system banner → thread opens
- [ ] Open the Notifications inbox → tap the "replied in a private note" row → thread opens
- [ ] Back arrow from a thread opened via a push/inbox → returns to Notifications
- [ ] Tap a "Private Note" push as A (force-quit) → Private Notes list for that post opens
- [ ] Delete the post (or use a `noteId` that doesn't exist via NOTIFICATION_TESTING.md Scenario F2) and tap the push → "This private note isn't available" with a working back button
- [ ] Tap each other push type from a force-quit state: new post, reaction, conversation message, comment reply, connection request/accepted, join request/accepted, circle invite → each opens its screen
- [ ] Daily reminder tap (midday and wind-down) → post creation opens with the prompt as a hint banner and an **empty** draft

### iPhone

- [ ] Repeat the force-quit private note reply tap (iOS delivers custom keys via `trigger.payload`) → thread opens
- [ ] Repeat the wind-down reminder tap → hint banner, empty draft

### Edge cases

- [ ] Tap the same push twice quickly → navigates once
- [ ] Tap a push while signed out → no crash; after signing in, that tap is routed exactly once (not repeatedly on later launches)
- [ ] Sender opens `/private-notes-sender/<postId>` for a post they host → redirected to post details with no flicker loop

---

## Feature 8: Unread Inbox Activity Survives App Launch

**Branch:** fix/inbox-startup-prune-race (stacked on claude/fervent-knuth-g6g5wq — see `/docs/2026/12/02/INBOX_STARTUP_PRUNE_RACE.md`)

**Devices:** Android + iPhone (two accounts).

### Setup

- [ ] Account A is connected to B, and B has a post in B's **Daily Circle** (connection posts load last, so they are the most at risk)
- [ ] A also has at least one post of their own

### Android

- [ ] As B, react to A's post and reply in a private note on A's post; as A, leave the app without opening anything
- [ ] As A, also have B post something new in B's Daily Circle
- [ ] Force-quit A, then relaunch → the bell / Post Activity dots are still on, and every item is still listed in Notifications
- [ ] Force-quit and relaunch A two more times → items are still unread (nothing silently marked seen)
- [ ] Open each item → it marks seen as before (post detail, conversation, private note thread)
- [ ] Turn on airplane mode, relaunch A, wait 10s, turn it off → items stay unread once data loads

### Edge cases

- [ ] As B, delete the post A had unread activity on → A's item disappears (server cleanup) and does not come back after relaunch
- [ ] Have A leave a circle that had unread activity → those items are hidden for A (they stay unread in Firestore, which is harmless)
- [ ] React several times in a row on a post while A is on the Notifications screen → no flicker of the inbox list

---

## Feature 9: Circle Join Links & Public Invite Preview

**Devices:** Android primary; iPhone for deep-link / universal-link parity.

**Reference:** [docs/2026/06/11/CIRCLE_JOIN_LINKS.md](../../docs/2026/06/11/CIRCLE_JOIN_LINKS.md)

### Setup

- [ ] Account A = host of an active **custom** Circle with a known invite link and QR code
- [ ] Account B = user who is **not** a member of A's circle
- [ ] At least one custom circle that existed **before** this branch (or run the backfill function) so legacy preview docs can be verified
- [ ] `firestore.rules` and Cloud Functions deployed; backfill executed once if testing legacy circles

### Android — pre-auth invite link

- [ ] Sign out (or use a fresh install / secondary device)
- [ ] Open A's share link (`https://…/invite/{channelId}/{inviteCode}`) → lands on public invite screen
- [ ] Confirm circle **name**, **description**, **host name/avatar**, and **member count** appear
- [ ] Tap **Sign Up** → complete onboarding → confirm join request is sent (or pending-invite flow completes)
- [ ] Sign out again; open link with a **wrong** final character in the code → **Circle not found** modal (not a crash)

### Android — signed-in flows

- [ ] As B (not a member), open A's invite link → optional intro + **Request to Join** → success toast → lands on Feed
- [ ] Open the same link again → status shows pending request (no duplicate send)
- [ ] As A (host), open own invite link → "You're the Host" message (no join button)
- [ ] As an existing member, open link → "already a member" message

### Android — server-side invite validation

- [ ] As B, note a valid invite code, then manually tamper with the code in a join request path (e.g. edit URL before opening, or use join-channel with one character changed) → join does **not** succeed; user sees expired/invalid code error (not a silent success)
- [ ] As A, accept B's join request from Notifications → B becomes a circle member

### Server preview sync (Hosts on older versions)

- [ ] With the Functions deployed (or the Functions + Firestore emulators), as a Host on 1.0.9 (or by adding a `channels` doc by hand with no preview) create a custom circle → within a few seconds `publicChannelInvites/{INVITE_CODE}` exists with `channelId`, `inviteCode` (uppercase), `name`, `description`, `subscriberCount`, `ownerId`, `markedForDeletionAt: null`
- [ ] Open that invite link while logged out → shows the circle name, host, and member count (no **Circle not found**)
- [ ] Rename the circle → the preview shows the new name
- [ ] Regenerate the invite code → the old code's preview is gone and the new one exists
- [ ] Delete the circle (mark for deletion) → its preview is gone and the link shows **Circle not found**
- [ ] A Daily circle never gets a preview

### Android — QR and manual code

- [ ] From A's account, open circle QR → scan as B → same public invite screen as the web link
- [ ] Subscribed tab → **Join a Circle** → enter valid 8-char code → confirm card matches link preview → send request
- [ ] Enter invalid code → error modal or inline error

### Android — expired invite code

- [ ] As A, regenerate the circle invite code
- [ ] As B, open the **old** link → Circle not found modal
- [ ] Open the **new** link → preview loads; join request succeeds

### iPhone

- [ ] Repeat one pre-auth link open and one QR scan if universal links differ on iOS

---

## Feature 10: Linear Conversation Replies

**Devices:** Android + iPhone required (two accounts on a post with conversation enabled).

### Setup

- [ ] Account A and Account B are members of the same circle with an active post
- [ ] At least three messages in a chain: top-level message (M1) → reply to M1 (M2) → reply to M2 (M3) → reply to M3 (M4)

### Android

- [ ] Open conversation on the post
- [ ] Post M1 → B replies to M1 with M2 → A replies to M2 with M3 → B replies to M3 with M4
- [ ] Confirm the list is one flat column in time order: no indentation and no thread lines, and each reply sits at the bottom where it was sent (not under the message it answers)
- [ ] Confirm each reply shows a small quote above its text: the author's name ("You" for your own message) and one line of the message it answers
- [ ] Reply to M4 and then to that reply -> allowed at any depth, no "can't reply to a message this deep" warning
- [ ] Reply to a photo-only message -> the quote reads "Photo" with a small thumbnail
- [ ] Tap a quote -> the list scrolls to the original message and tints it for about two seconds; tap the same quote again once the tint has faded -> it lights up again
- [ ] Scroll the list after a highlight, then scroll back -> no row stays tinted
- [ ] Delete the quoted message -> the reply's quote reads "Original message was deleted"; tapping it shows a toast, "The original message was deleted", and the list doesn't move
- [ ] Leave and re-open the conversation -> every reply still shows its quote

#### What the quote shows for each kind of message

Send each of these as A, reply to it as B, and look at B's quote (and at A's, which should match). The thumbnail is always on the quote's right edge, 32pt, with one small badge at most.

- [ ] Text only -> the text on one line, no thumbnail
- [ ] One photo, no text -> "Photo" and the photo as the thumbnail, no badge
- [ ] Three photos, no text -> "3 photos", the first photo as the thumbnail, badge "+2"
- [ ] One GIF, no text -> "GIF", the thumbnail is a still (not moving), badge "GIF"
- [ ] Three GIFs, no text -> "3 GIFs", a still first frame, badge "+2"
- [ ] Two photos and a GIF (photos first) -> "2 photos and a GIF", thumbnail is the first photo, badge "+2"
- [ ] A GIF and then a photo -> "A photo and a GIF", the thumbnail is the GIF as a still, badge "+1"
- [ ] A caption with one photo -> the caption on one line, the photo as the thumbnail, no badge
- [ ] A caption with a GIF -> the caption, a still thumbnail, badge "GIF"
- [ ] A caption with three photos -> the caption, the first photo, badge "+2"
- [ ] A PNG or WebP picked from the library (a sticker with a see-through background) -> reads and crops as a photo; nothing breaks
- [ ] A message that has GIF reactions (and emoji ones) -> reply to it: the quote is the same as without them (nothing from the reactions appears in it)
- [ ] Several quotes with GIFs in view at once -> none of the quote thumbnails move; the GIFs in the messages themselves still play
- [ ] Large text size -> "2 photos and a GIF" wraps without leaving "2" or "a" alone at the end of a line; the thumbnail stays on the right edge
- [ ] Light and dark -> the badge is readable on a light, a dark and a see-through-looking photo
- [ ] TalkBack / VoiceOver on a quote -> "Reply to <name>: 3 photos. Show the original message"; with a caption, "Reply to <name>: <caption>, with 3 photos. Show the original message"; a deleted original reads "Original message was deleted"

#### Tapping a quote

- [ ] Quote of a message far above (scroll to the bottom of a long conversation first) -> the list scrolls to it and tints it
- [ ] Quote of the message just above -> scrolls and tints
- [ ] Quote of a photo, a GIF and a mixed message -> each scrolls to the right message
- [ ] Tap a quote while the keyboard is open -> the keyboard closes and the list scrolls
- [ ] Tap a quote whose original was deleted -> toast "The original message was deleted" (no scroll)

### iPhone

- [ ] Repeat one reply chain and one tap on a quote; confirm the tint and quote layout match Android
- [ ] A GIF quote shows a still frame on iPhone as well as Android (not blank, not moving)

---

## Feature 8b: Feed Opens at the Top, and New-Posts Pills Point the Right Way

**Branch:** fix/feed-open-at-top

**Devices:** Android + iPhone; one extra account (B) to post while A watches.

### Setup

- [ ] Account A is connected to B and has opened the feed at least once (a fresh install shows no pills by design)
- [ ] B can post in a circle A is in

### Android

- [ ] Open the feed, scroll down a few posts, background the app for a few seconds, reopen -> the feed is back at the top
- [ ] Force-quit, have B post twice, relaunch A -> the newest posts show at the top of the feed and **no** pill points at them
- [ ] Scroll down in A's feed, have B post -> a **"1 new post ↑"** pill sits under the header; no pill at the bottom
- [ ] Tap the up pill -> the feed scrolls to B's post (under the header, not hidden) and the pill goes away
- [ ] Scroll to the top yourself -> the up pill goes away once the new post is on screen
- [ ] Scroll to the top and have B post while A is looking at the top -> the new post appears at the top; the up pill does not flash or stay
- [ ] Force-quit, have B post 6+ times, relaunch A (more posts than fit on screen) -> a **"N new posts ↓"** pill floats above the bottom; it clears the + button, help button, Beta Feedback and the home bar
- [ ] Tap the down pill -> the feed scrolls to the first unseen post below (under the header) and the count drops by the posts now on screen
- [ ] Keep scrolling down until every new post has been on screen -> the down pill goes away
- [ ] With posts above and below at once, scroll to the middle -> both pills show, each counting only its own side
- [ ] Open the + menu while the down pill is showing -> the down pill hides while the menu is open and returns when it closes
- [ ] Force-quit and relaunch after seeing everything -> no pills (what you saw stays seen)

### iPhone

- [ ] Repeat the up-pill tap and the down-pill tap; confirm the landed post sits below the header on a device with a home bar and the down pill clears the home bar

### Edge cases

- [ ] Filter the feed to one circle while B posts in another -> no pill for the hidden post; clear the filter -> it is counted on its side
- [ ] Sort **Oldest first**, have B post -> the new post is below, so only the down pill shows
- [ ] A very tall post (more than a screen) that is new -> scrolling to it counts it as seen once about a tenth of the screen shows it
- [ ] Neither pill ever points at a post that is on screen (check right after posts load and right after a tap)

---

## Feature 11: Emoji Reactions, Skin Tones, and Scaling

**Devices:** Android + iPhone. Seed with `npm run seed && npm run seed -- --scope reactions-scale`, sign in as Alex, open `angelia://conversation?postId=fixture-post-alex-party`.

### Defaults and quick reactions

- [ ] Post reaction picker, post detail quick row, and conversation pickers all offer 😂
- [ ] Long-press a message → the menu's quick row is always ❤️ 👍 👎 ‼️ ❓ 😮, in that order, on every message; one you've reacted with stays in its slot, shown selected (tap it to remove your reaction)

### Scaling and states

- [ ] Message with one emoji from 12 people → one chip reading "You, Sam O. +10" (never a list that runs off the screen)
- [ ] Message with 12 different emoji → compact chips with counts that wrap onto lines inside the screen
- [ ] 👍 and 👍🏾 on the same message share one pill counting each person once; it shows your variant if you reacted, and is highlighted
- [ ] Tap a pill you're in → your reaction is removed whatever tone you used; tap one you're not in → added in your tone
- [ ] React 👍🏾, then pick 👍🏿 from the picker → your reaction switches (still one pill, count unchanged)
- [ ] Same on a post's reactions (post detail)
- [ ] Message menu → Reactions list: counts right-aligned and on the same line as the first line of names
- [ ] Long-press the message, a reaction chip, or the add-reaction button → the message menu opens; its Reactions list shows every emoji with everyone's full names
- [ ] Tap a chip → toggles your reaction (doesn't open the menu)

### Quick reactions from the add-reaction button

**Devices:** Android + iPhone (placement, emoji rendering and touch targets differ). Same seed; also open a private-note thread (Jamie → Alex). Check light and dark.

- [ ] Message with reactions → the add-reaction button sits at the end of the chip row, as tall as the chips (32pt) and vertically centred with them
- [ ] Tap the add-reaction button → a small floating row of six emoji and a "more" button appears just above that button (8pt gap, centred on it), with no drawer and no full picker; on a 402pt phone nothing is squeezed, each button is easy to hit
- [ ] Tap a button near the left edge, then one near the right edge → the row stays at least 16pt from the screen edge and still sits over its button
- [ ] Tap the add-reaction button on a message right under the header → the row appears just below the button instead of under the header
- [ ] Tap anywhere outside the row (or press Back on Android) → it closes and nothing changes; tapping a different message's button opens the row over that one
- [ ] The row looks the same in light and dark: raised off the chat with a visible border
- [ ] The quick row uses your skin tone (set 🏾 in Account → 👍 shows as 👍🏾), and is the same six in the same order on every message (👍 never moves)
- [ ] An emoji you already reacted with stays in its slot with the chips' selected look (primary border and tint); tapping it removes your reaction and the row closes
- [ ] Tap a quick emoji → the row closes and your reaction appears as a chip (or joins the existing one)
- [ ] Tap "more" → the full emoji picker opens for the same message; pick one → it reacts and closes
- [ ] Tapping an existing chip still toggles your reaction (no floating row); long-press on a chip or the button still opens the message menu (a drawer, as before)
- [ ] A message with no reactions still shows its lone add-reaction button, and it opens the same floating row over it
- [ ] Burst (Sam's back-to-back messages, or any burst): every message in it has its own add-reaction button under its text, on the text's left edge and the same distance below each message; tapping the first's reacts to the first, the last's to the last; the name and avatar still show once
- [ ] In a burst, every message has its own ⋯: the first beside the name, each later one at the right edge level with its first line, all in one column; tapping a later message's ⋯ opens that message's menu (not the first's), and a long first line wraps before it instead of running under it. Long-press still opens each message's own menu
- [ ] Same in a private-note thread
- [ ] Screen reader: each message's button names it ("Add a reaction to: That is more like a postcard…"), so a burst's buttons are told apart; each message's ⋯ reads "Message options: …" with that message's own words; the floating row's emoji read "React with thumbs up" etc.; "more" reads "More emoji"; with VoiceOver on, focus lands in the row, there is a "Close" button after the emoji, and the two-finger scrub gesture closes it

### Skin tones

- [ ] Account → Emoji skin tone → pick a tone → the radio moves, and it survives a restart (saved to `usersSecret/{uid}.emojiSkinTone`)
- [ ] Emoji picker → tap the ✋ button → "Your skin tone" row → pick a tone → hands and people in the grid use it; quick rows use it too
- [ ] Long-press a hand/person emoji in the picker → "Pick a tone for …" strip → choose a tone for that one reaction without changing your default
- [ ] Search with a toned emoji (paste 👍🏿) → 👍 shows in your tone; "As pasted" and "Your tone" buttons appear when they differ; "Make ✋🏿 my default skin tone" saves the pasted tone as your default
- [ ] Typing a word ("hand") searches categories and shows no "not a valid emoji" warning
- [ ] With the keyboard open, the picker sits above it and results stay visible
- [ ] Changing your tone doesn't change reactions you already left (they keep the tone you picked at the time)

---

## Feature 12: Photos and GIFs in Messages

**Devices:** Android + iPhone. Seed (`npm run seed`), sign in as Alex. On the Android emulator run `adb reverse tcp:9209 tcp:9209` so seeded image URLs load. Add a photo and a GIF to the device library first (`xcrun simctl addmedia <udid> apps/mobile/scripts/seeds/assets/*`, or drag onto the Android emulator).

### Sending

- [ ] Conversation → photo button → pick 2 (one GIF) → thumbnails appear above the input, aligned with it → add text → send → the message shows at once (spinner on each photo) and settles with the uploaded photos
- [ ] Send photos with no text → the message shows only the photos (no empty line)
- [ ] Pick up to 5 → the photo button disables at 5; ✕ removes one
- [ ] A GIF stays animated in the message and full screen
- [ ] Private note thread (Jamie → Alex) → same flow
- [ ] Turn off the network mid-send → the message disappears, your text and photos come back in the composer, and a toast explains

### Showing

- [ ] 1 photo keeps its shape (very tall/wide ones crop to 1:2 / 2:1); 2 = two squares; 3 = one wide over two; 4 = 2×2; 5 = two over three; edges line up with the text
- [ ] Tap → full screen with pinch-zoom; long-press a photo → the message menu
- [ ] Messages you send back to back (within 5 minutes, not replies) show your name once; each has its own add-reaction button

### Deleting

- [ ] Delete a photo message → its files are gone from Storage (`posts/{postId}/messages/{uid}/…` in the Emulator UI)
- [ ] Unsend one photo (full screen → Unsend, your own messages only; conversation and private note) → it disappears for the other account too, the rest of the message stays, and its file is gone from Storage; on a photo-only message with one photo it offers to delete the message instead
- [ ] Delete the post (or let it expire) → everything under `posts/{postId}/` goes with it

### Rules (emulator tokens)

- [ ] Someone outside the circle can't upload to or read a conversation's photos; only the two participants can for a private note; only the uploader can delete; non-images and files over 15 MB are refused; you can only unsend (remove) photos from your own message, never add or replace them

### Posting a GIF

- [ ] New post → gallery → pick a GIF → it previews animated, and the posted card animates

---

## Feature 13: What's New Per Version

**Devices:** iPhone + Android. Seed, sign in as Alex.

- [ ] Set `usersSecret/fixture-alex.lastSeenWhatsNewVersion` to `1.0.9` in the Emulator UI → cold launch → the What's new modal shows the 1.0.10 entries (each emoji centred on its title's line)
- [ ] "Got it, thanks!" → the field becomes `1.0.10`; relaunch → no modal; a second device signed in as Alex → no modal
- [ ] A new account (sign up) → no modal
- [ ] Account → What's new → every release with its version and date
- [ ] Notifications → "New notification controls" notice: plain card, readable text, sliders icon in a solid circle
- [ ] `APP_VERSION=1.0.11 npm run release:check-whats-new` fails with "no release for 1.0.11"

---

## Feature 14: Post Attachments in the Viewer

**Branch:** feature/post-media-gallery (stacked on feature/whats-new-per-version). **Devices:** iPhone + Android. Shares the viewer from Feature 12.

- [ ] A post with 3+ mixed attachments (photo, GIF, video, audio clip) → in the feed, tap any one → the full-screen viewer opens on **that** one; swipe left/right → the rest, in post order, with a position count
- [ ] Video pages show their thumbnail until visible, then play with controls; swiping away stops playback; the audio page shows the clip's title and plays; a GIF animates; photos pinch-zoom
- [ ] Captions show at the bottom of their own page
- [ ] A post with one attachment → opens full screen as before, no swiping
- [ ] Same on post detail (carousel and single attachment)
- [ ] New post → tap a draft attachment → the viewer opens on it and swipes through the whole draft, in the order shown in the strip; reordering then reopening follows the new order; editing a post, existing (already uploaded) attachments open too
- [ ] Long-press on a post's attachment still opens the card menu / reactions as before; swiping the feed carousel does not open the viewer
- [ ] Message photos still open in the viewer with Unsend on your own messages (no regression)

---

## Feature 15: Version on Crash and Failure Screens

**Branch:** feature/version-on-error-screens. **Devices:** iPhone + Android (the version line sits above the home indicator / gesture bar; check both). Light and dark. No native rebuild needed.

**Setup:** run against the emulators (`npm run start:emulators`), signed in as Alex. The version reads "Version 1.0.10" in dev (no update suffix in a development build); a build with an over-the-air update reads "Version 1.0.10 · Update N".

**Force the root crash (dev only, do not commit):** add `throw new Error('Test crash');` as the first line of the `FeedScreen` component in `src/app/(protected)/feed.tsx` and reload. The throw happens while rendering, so the root error boundary catches it. Delete the line and save (fast refresh) before tapping "Try again", or it crashes again.

- [ ] Force the crash → a "Something went wrong" screen, not a blank one: apology line, a "Try again" button, the error message ("Test crash") in small muted text under it, and "Version 1.0.10" centred at the very bottom, clear of the home indicator
- [ ] Remove the throw, tap "Try again" → the app comes back to its normal start (feed if signed in)
- [ ] Long-press the version line on the crash screen → no crash, nothing visible happens; paste somewhere → the version details were copied
- [ ] Light and dark: text readable; the crash screen follows the system theme
- [ ] Account still shows its own version row (unchanged)

**Failure and stuck-loading screens** (each shows "Version ..." centred at the bottom, above the home indicator, without moving the content above it):
- [ ] `error-fallback`: navigate to it (deep link it with `xcrun simctl openurl booted angelia:///error-fallback`, or `router.push` it from a temporary button)
- [ ] Open a post that doesn't exist (`angelia:///post/does-not-exist`) → "This post is not available"
- [ ] Open a conversation for a missing post → "This conversation is not available"
- [ ] Open `circle-invite/nope`, `connection-request/nope`, `join-request/nope` → "Invite unavailable" / "Request unavailable"
- [ ] Open a private note screen for a missing post → "This private note isn't available"; the loading state of the same screens also shows the version
- [ ] Open an unknown route → "404 — Page Not Found" (redirects home after 2 seconds) shows the version
- [ ] Open a Circle invite link with a wrong code → after dismissing the error modal the screen behind it shows the version; same while the preview loads
- [ ] Open `angelia:///connect-request` with no `from` → "Invalid link" screen shows the version
- [ ] Post upload failure (turn network off mid-upload, or emulator offline) → "Something went wrong" on the uploading screen shows the version
- [ ] Cold start while auth resolves (throttle the network) → the spinner screen shows the version at the bottom

**Edge cases**
- [ ] Largest Dynamic Type / font scale: the crash screen's text wraps, the version line and button stay visible
- [ ] A very long error message (several lines) is cut at four lines and doesn't push the button off screen

## Feature 16: App Icon Badge and Clearing Notifications

**Branch:** fix/ios-badge-and-dismissal. **Devices:** iPhone for the badge (Android launchers badge from the tray already); both for clearing. See `/docs/2026/12/11/APP_BADGE_AND_TRAY_DISMISSAL.md`.

### Setup

- Seed and sign in as Alex. Simulator pushes: `xcrun simctl push booted com.angelia.app .maestro/push/<file>.apns` (iOS only; on Android create a `notifications` doc as in `NOTIFICATION_TESTING.md` with the Functions emulator running, or on a real phone).
- The badge is the number of unread items behind the bell plus Post activity.

### iPhone

- [ ] Push `stale-badge.apns` with Angelia in the background → the icon shows 7 → open Angelia → back to the home screen: the badge shows Alex's real unread count (0 when nothing is unread), not 7
- [ ] Open every unread item (or "Mark all seen" on the bell and open Post activity's unread posts) → home screen: no badge
- [ ] Push `new-post.apns` and `conversation-message.apns` (background) → open Angelia from its icon → open the bell → only the new-post push leaves Notification Center (the bell lists it); open Post activity → the message push leaves too
- [ ] Push `conversation-message.apns` → open that conversation from inside the app (not the push) → the push leaves Notification Center
- [ ] Push `new-post.apns` → mark that post's bell item seen on a second device (or in the Emulator UI set its `readAt`) → bring Angelia to the foreground → the push leaves Notification Center
- [ ] Swipe a push away in Notification Center without opening the app → the badge stays (expected: the item is still unread in the bell; iOS doesn't tell the app about swipes) → open the bell → the count matches what's listed
- [ ] Sign out → the badge and Angelia's pushes are gone

### Android

- [ ] With the app in the background, get a new-post push → open the post from the feed (not the push) → the push leaves the tray
- [ ] Get a connection request push → accept it from the bell → the push leaves the tray
- [ ] Get a reaction push → open Post activity → the push leaves the tray

### Edge cases

- [ ] Cold launch with unread pushes in the tray and a slow network → nothing is cleared until the inbox has loaded, and an unread item's push stays
- [ ] A daily reminder in the tray is untouched by opening the bell or Post activity (it still clears when you post)
- [ ] Cold launch (force quit, reopen) with an unread count showing on the icon → the badge never drops to 0 while Angelia loads, then matches the bell plus Post activity
- [ ] Read a reaction item (open Post activity), background the app, have another Circle member react again (the same inbox item resets to unread) → the new push arrives → bring Angelia to the foreground → that push stays in Notification Center
- [ ] A push whose post isn't in the bell (you left that Circle, or it isn't loaded) stays in Notification Center when you open the bell

## Feature 17: Transparent and Animated Images Keep Their Look

**Branch:** fix/keep-image-transparency (JS only, ships over the air; no native build needed). **Devices:** Android and iPhone: the image pickers and the HEIC conversion differ by platform.

### Setup
- Put these on the device (Photos / Files / Downloads): a transparent PNG (a cut-out with a clear background), a transparent WebP, an animated WebP, an animated PNG (APNG), a normal opaque JPEG and an opaque PNG screenshot. On iPhone also make a sticker: long-press a subject in Photos → "Add Sticker" / "Copy", then save it back to Photos.
- A post you can open the conversation on (and a private note thread), plus a light and a dark theme.

### Android
- [ ] Conversation → add photo → the transparent PNG → send → the photo in the message shows the card colour behind the see-through parts, **not black**; tap it → full screen still shows it correctly
- [ ] Same with the transparent WebP
- [ ] The animated WebP and the APNG → send → they keep animating in the message (and in the viewer), not a still first frame
- [ ] The opaque JPEG and the PNG screenshot → send → look as before (compressed, no visible change)
- [ ] New post → Gallery → the transparent PNG → post → the feed card and post detail show the see-through background, not black
- [ ] Switch between light and dark theme → the transparent image shows the theme's colour behind it each time
- [ ] Private note thread → send the transparent PNG → same result as in the conversation

### iPhone
- [ ] The sticker saved in Photos (HEIC with transparency) → send in a message → it arrives with a transparent background, not a black box
- [ ] A normal HEIC photo → still sends as a regular compressed photo
- [ ] Transparent PNG and animated WebP as on Android

### Edge cases
- [ ] A transparent PNG larger than 1920 px on its longest side → it sends (resized) and keeps its transparency
- [ ] A very large transparent image near the limit → either sends, or shows the "under 15 MB" message for messages / the "over 10MB" skip toast for posts (no crash)
- [ ] An image whose file extension doesn't match its content (rename a PNG to `.jpg`) → still sends and shows correctly
- [ ] Open the same conversation on a phone still on 1.0.10 (not updated) → the transparent PNG and the animated WebP render (transparent over the card colour; WebP animates)

---

## Feature 18: Video Phase 1 (Limits, 1080p, and Friendly Failures)

**Branch:** feature/video-phase-1. **Devices:** iPhone **and** Android (they differ on purpose). **Setup:** needs no new native build (existing 1.0.10 build plus this JS). Sample clips on the device: a 90 s video, a 4K/HDR iPhone clip (about 30 s), an original over 150 MB (any phone), a clip between 45 s and 60 s, a corrupt or cloud-only (not downloaded) video if you have one. Deploy `storage.rules` before the rules checks.

Details and the full "When it fails" table: `docs/2026/12/11/VIDEO_PHASE_1.md`.

### iPhone — gallery
- [ ] New post → gallery → pick the 90 s video → nothing is attached; a card says "This video is 1:30. Videos can be up to 1 minute. Trim it in Photos, then add it again." with **Pick another** and **Remove**; Pick another reopens the picker, Remove clears the card
- [ ] Pick the 4K/HDR clip (under a minute) → it attaches after a short "Getting your media ready..." wait; the attached file is H.264 mp4, about 1080p (check the post's video size in Storage console after posting); it plays with normal colours, not washed out
- [ ] Pick a photo, a GIF and two videos at once → all attach in the order picked; the GIF still animates
- [ ] Pick a 55 s clip whose converted size is under 150 MB → attaches and posts
- [ ] Pick a short original over 150 MB (if you have one) → the same "too big to share (N MB, limit 150 MB)" card as on Android (one size cap on both platforms)

### Android — gallery
- [ ] Pick the 90 s video → refused with the same "1:30 ... up to 1 minute" card
- [ ] Pick a short original over 150 MB (if you have one) → card says "This video is too big to share (N MB, limit 150 MB). Try a shorter clip."
- [ ] Pick an original under 150 MB and under a minute → attaches and posts (it may be large; that is expected until on-device compression ships)
- [ ] Pick a video the system can't open (corrupt file) → "Angelia can't open this video. Try another one."

### Camera (both)
- [ ] Video mode → record → the counter reads `s left` for the last 5 seconds and stops itself at 1:00; the clip attaches and plays
- [ ] A 60 s recording is about 45 MB or less (check after posting) and plays in the feed
- [ ] Turn the Camera off for Angelia in Settings → open the camera → "Camera is off for Angelia." with **Open Settings**; tapping it opens Settings; turn it on and come back → the camera works without reopening the screen
- [ ] Turn the Microphone off for Angelia → open the camera → the **Video** toggle is still there; tap it → "Turn on the microphone in Settings to record video." with **Open Settings**; Photo still works; turn the microphone on and come back, tap Video → recording works

### Playback and the composer
- [ ] Open a posted video in the viewer, close it, open it again → the second open starts without a long wait (cached)
- [ ] The composer no longer shows "uploading videos from gallery is flaky"

### Failures after you tap Post
- [ ] Turn on airplane mode right as a video post starts uploading → plain words, no `[storage/...]` text; the feed banner and the upload activity list say "Waiting for a connection. Your post will upload when you're back."; reconnect with the app open → within about 30 s the post finishes by itself; repeat, but background the app while offline and reopen it online → it resumes on foreground (no restart needed)
- [ ] Airplane mode on, then start a video post: within about 20 s the feed banner and the upload activity list stop saying "Uploading... 0%" and say "Waiting for a connection"; turn it off and the progress moves and the wording goes back to "Uploading"
- [ ] Android: pick a damaged or cloud-only video in the gallery screen → a card says "Angelia can't open this video. Try another one." (not silence); after a refusal, tap **Pick another** and choose a good video → the old card is gone; the empty state reads "Videos can be up to 1 minute and 150 MB."
- [ ] Two posts queued offline → both go live after reconnecting, in order; a post that keeps failing for another reason (not offline) gives up after a few tries and does not block the one behind it
- [ ] Make the post fail on the post-creation screen (airplane mode before tapping Post) → "Hmm, that didn't post", "You're offline. Check your connection, then try again.", **Try again** re-runs it in place, **Discard** asks first and then goes to the feed
- [ ] (Emulator or rules only) upload a non-media file or one over 200 MB to `posts/<id>/file` as the author → refused; the app shows "This file is too large or isn't a supported type, so it wasn't posted." and offers no retry
- [ ] Regression: a normal photo post, an audio post and a short video post all still go live

### Edge cases
- [ ] A video of exactly about 60 s (59–61 s) is accepted
- [ ] Camera: record a clip, and (if you can) one that is refused → the refused clip isn't left in the app's cache
- [ ] Android gallery: a video the picker reports as a generic file type still posts (stored as `video/mp4`)
- [ ] Editing an existing post that has a video keeps working (no new checks on already-uploaded media)

## Feature 19: Account Deletion Request and Privacy Policy

**Branch:** feature/account-deletion-request. **Devices:** Android + iPhone (JavaScript only, so any current dev client works). Seed (`npm run seed:reset`), sign in as Jamie (so deleting Alex's account later doesn't cost the main tester). Durable reference: [docs/2026/12/13/ACCOUNT_DELETION.md](../../docs/2026/12/13/ACCOUNT_DELETION.md).

### Request, status and cancel

- [ ] Account tab, bottom: "Privacy policy", "What's new" with the version under it, then a red "Delete account" row; all three centred rows share one left/right edge and are 44pt tall
- [ ] Tap "Delete account" → the screen lists what is deleted (profile, posts, messages, reactions, connections, Circles you host) and how it works (14 days, "We'll email you to confirm before anything is deleted", cancel from Account); the bullets line up; nothing clips at the largest font size
- [ ] Tap "Request account deletion" → a confirm that says "We'll email you to confirm before anything is deleted", with a red "Request deletion" button → Cancel keeps you on the screen with nothing written
- [ ] Confirm → toast, back to Account; the red row is replaced by an "Account deletion requested" card at the very top of Account (above the profile card) with today's date, "within 14 days" and a filled "Cancel request" button
- [ ] In the Emulator UI, `accountDeletionRequests/{uid}` has `status: requested`, `platform`, `appVersion`, `requestedAt`, `cancelledAt: null`
- [ ] The app keeps working while requested (feed, posting, messages)
- [ ] Airplane mode, then request deletion → the card reads "Saved on this phone. We'll send your request when you're back online." (not "requested"); turn the connection back on → it switches to the normal "Deletion requested on <date>..." text
- [ ] Kill and reopen the app → the status card is still there
- [ ] "Cancel request" → toast; the card goes; the "Delete account" row is back; the document says `cancelled`
- [ ] Request again after cancelling → works (`requestedAt` is new)
- [ ] In the Emulator UI set `status` to `processing` → the card reads "Deleting your account" with no cancel button
- [ ] Demo mode (Try Demo Mode) → no "Delete account" row

### Privacy policy

- [ ] Account → "Privacy policy" opens https://angelia.moondreams.dev/privacy-policy in the in-app browser; closing it returns to Account
- [ ] Sign-in screen (signed out) → "Privacy policy" link under "Try Demo Mode" opens the same page; it clears the keyboard and the home bar
- [ ] Airplane mode → tapping the link doesn't crash (the browser shows its own error, or a toast says the link was copied)

### Rules and the deletion script (emulators)

- [ ] `npm run test:rules:account-deletion` → every check passes (includes `requestedAt` 25 hours off or a week back being refused, 11 minutes off being allowed, and over-long `appVersion` being refused)
- [ ] `npm run seed:reset`, then `npm run test:account-deletion` → every check passes (it deletes Alex; reseed after). It covers: a cancel before the script starts (apply refuses, nothing deleted), a cancel after the lock (refused by the rules), a message naming a crafted Storage prefix (other people's files survive) and a note naming Alex as host (it survives)
- [ ] `npm run account-deletion:emulator -- list` shows the request you made in the app; `-- process <uid>` prints a dry run and changes nothing

### Edge cases

- [ ] Someone who hosts a custom Circle requests deletion, and the screen says Circles you host are deleted with what members posted
- [ ] A second device signed in to the same account sees the status card appear without a restart

## Feature 20: GIF Reactions

**Branch:** feature/gif-reactions (stacked on feature/quick-reaction-picker); feature/gif-reactions-feed-and-sheet (JS only, over the air: GIF chips on feed cards, and a tap opens the GIF's sheet instead of adding or removing). **Devices:** Android + iPhone (image playback, sheets and Reduce Motion differ). Two accounts help for the "who reacted" checks (Alex and Jamie on the seed).

### Before you start

- [ ] Deploy `firestore.rules` and the Cloud Functions before testing (GIF reactions write `mediaReactions`; the push text comes from the function)
- [ ] **Emulator without a key:** `npm run seed:reset`, `npm run start:emulators`; the GIF tab lists six colour swatches under "Sample GIFs for testing" (offline). **With a real key:** `EXPO_PUBLIC_KLIPY_API_KEY=<key> npm run start:emulators` (a KLIPY Testing key allows 100 requests an hour) lists real GIFs and shows "Powered by KLIPY"
- [ ] Seed: Alex's post `fixture-post-alex-snow` has two GIF reactions (one from Jamie and Alex, one from Sam) and the message `fixture-msg-jamie-1` has one, all built-in swatches (no internet needed on the emulators). A GIF you pick from real KLIPY is stored as an id and slug only and loaded back from KLIPY when shown

### The GIF tab

- [ ] Post detail → the emoji pill's "add" button → the picker has **Emoji | GIF** tabs; tap GIF → title "Pick a GIF", a search box with the placeholder **Search KLIPY**, **Trending** and **Recents** chips, a 3-column grid, "Powered by KLIPY" under it
- [ ] Type a word → results replace the chips' list about half a second after you stop typing (one letter does nothing); clear it (✕) → Trending again; scroll to the bottom → more load; offline → "Couldn't load GIFs" with "Try again"
- [ ] **KLIPY's limit (the Testing key allows 100 requests an hour for everyone):** hard to hit on purpose, so force it: in a dev build with a key, make KLIPY answer 429 (point `KLIPY_API_ORIGIN` in `src/lib/gif/klipy.ts` at a local server that returns 429, or call `recordKlipyRateLimited(null)` from `klipyLimiter.ts` once on tab open). Expect `[klipy-limit]` in the console and no further KLIPY requests; the GIF tab is one message with a clock icon ("GIFs are taking a break"), with no search box or Trending/Recents chips, and the emoji tab still works; with results already loaded they stay tappable under a note, with the search box and chips dimmed and not tappable; GIF reactions already on screen show a clock placeholder (not a blank box), with one quiet line "GIFs are taking a break." under that row (not under feed cards), still count and a tap still opens their sheet (a GIF KLIPY has dropped keeps its image-icon placeholder and doesn't trigger the line); after the wait the tab and thumbnails load by themselves; no error toast anywhere
- [ ] Recents is empty at first ("GIFs you react with show up here"); after reacting with one it appears there
- [ ] The picker stays above the keyboard while searching, as the emoji search does; switching to Emoji and back keeps the emoji scroll position
- [ ] Build without a key (no `EXPO_PUBLIC_KLIPY_API_KEY`, not the emulators): the GIF tab says "GIFs aren't set up yet" and emoji still work
- [ ] Demo mode: the GIF tab lists the sample swatches
- [ ] Feed: long-press a post → the pill → the add button → the same picker with a GIF tab; pick one → the picker closes and the GIF chip appears on the card beside its emoji bubbles
- [ ] Message: tap a message's add-reaction button → the floating row has a **GIF** button inside the pill, between the quick emoji and the "more" button: a small outlined "GIF" tag the same muted colour as the "more" icon, the same button size and spacing as the emoji (label "Add a GIF reaction" for screen readers); it opens the picker on the GIF tab; "More emoji" still opens the emoji tab; the message menu's "React with emoji" has the GIF tab too
- [ ] Every reaction pill has the same GIF button before its "more" button, and it opens the picker straight on the GIF tab: the feed's long-press pill, the post screen's bottom pill, a message's floating row, and the long-press message menu's pill. On a 402pt phone the feed's compact pill shows the GIF button without dropping a quick emoji off the end or scrolling
- [ ] After opening the picker from a GIF button and closing it, the plain "more" button opens it on the Emoji tab again
- [ ] Private-note thread: no GIF tab, no GIF button in the floating row or the message menu's pill (GIF reactions are for posts and conversation messages)

### Reacting and the GIF row

- [ ] Pick a GIF → the picker closes and a row of thumbnail chips (24pt thumbnail, 32pt tall like the emoji chips) appears **under** the emoji chips with a count; yours has the accent outline and a bold count
- [ ] **A tap never adds or removes.** Tap any GIF chip (feed card, post detail, conversation message) → the "GIF reaction" sheet opens; nothing changes until you press its button. Long-press opens the same sheet
- [ ] Tap your GIF (accent outline) → the sheet's one button is an outlined **Remove my reaction** → press it → the sheet closes and your reaction is gone (the chip disappears if nobody else used it). Close the sheet with ✕ instead → nothing changed
- [ ] Tap someone else's GIF (Sam's on the seed post) → a filled **React with this GIF** → press it → the sheet closes, the count goes up and the chip gets the accent outline. No search needed to add a GIF someone already used
- [ ] Several GIFs on one post or message are fine; picking an 11th different GIF on one post or message shows "You can react with up to 10 different GIFs on one post or message." (other people still have their own 10). With 10 of your own there, tap someone else's GIF → the sheet shows that same sentence instead of "React with this GIF"; tap one of your own → "Remove my reaction" still works
- [ ] Add from two sheets quickly on two different GIFs, with the network off (or a rule denial): both roll back, and a third GIF you had added earlier stays
- [ ] Screen reader (VoiceOver / TalkBack): a chip reads "Open GIF reaction, 2 people, including you" with a hint that it shows the GIF and who reacted; the sheet's button reads "React with this GIF" or "Remove my reaction with this GIF"
- [ ] **Regression (rules, `fix/post-rules-eval-budget`):** as a Daily Circle subscriber who is also connected to the Host (the normal Daily Circle case), add a GIF reaction to the Host's post -> it sticks (no "couldn't react" error, still there after a reload), and an emoji reaction and joining the conversation still work. The automated version is `npm run test:rules`
- [ ] A post with more than 6 GIF reactions: only the first 6 thumbnails animate, the rest are still until you press them
- [ ] A GIF KLIPY no longer returns (or whose file can't load, e.g. airplane mode on a fresh install) shows a neutral image-icon placeholder, still counts, and a tap still opens its sheet (with a placeholder in place of the GIF and the same button)
- [ ] The "GIF reaction" sheet: the GIF at full size, "Reacted with this GIF (n)" and the names ("You" first), and one control: "React with this GIF" (filled), "Remove my reaction" (outlined), or the 10-GIF sentence
- [ ] **Small phone, large text:** iPhone SE (375x667) with Settings → Accessibility → Display & Text Size → Larger Text at the maximum (and Android at the largest font and display size), open a GIF chip with a long list of names → the preview is at most about 40% of the screen height, the names scroll, and the one button (or the limit sentence) stays pinned at the bottom of the sheet, fully on screen, above the home bar
- [ ] With 10 GIFs of your own on a post, open someone else's GIF → the sentence reads "You can react with up to 10 different GIFs on one post or message. Remove one of yours to add another." (pinned at the bottom like the button); the emoji limit message elsewhere is unchanged
- [ ] Large text on cards: at the largest text size the feed's emoji bubbles keep their size with the emoji centred, the "+N" pill is as tall as the count chips, and wrapped chip rows have clear space between them; your own GIF's count (and your own emoji chip's) is dark neutral text on the orange tint in light and dark, with the orange border

### GIF reactions in the feed

- [ ] Feed, **Jamie on the seed** (`jamie@angelia.test`; the feed hides your own posts, so Alex can't see his own card there): the card for `fixture-post-alex-snow` shows its emoji bubbles (❤️ 😍) and, on the same line after them, two GIF chips 28pt tall (the bubbles' height) with counts: the party swatch with 2 and Jamie's accent outline, the hug swatch (Sam's) with 1 and no outline. One 6pt gap between the bubbles and the first chip and between chips; the chips' centres line up with the bubbles'
- [ ] A post whose only reactions are GIFs: its card shows the GIF chips (no "Be the first to react!")
- [ ] A post with more than 3 GIFs: the card shows the 3 most-used and a "+N" pill; the post shows them all
- [ ] Your own GIF is always visible on the card: as Jamie, react with a GIF nobody else used on a post that already has 3 or more other GIFs (it would sort last) → its chip is on the card (in place of the last other chip), never behind "+N"; with 4 or more of your own GIFs on one post, the card shows your 3 most recent
- [ ] Post activity (the Host's list of their posts, as Alex): a post card with GIF reactions shows the same chips; tap one → the same sheet, add or remove works; a post whose only reactions are GIFs never says "Be the first to react!"
- [ ] Tap a feed GIF chip → the same sheet as post detail; add or remove from it, close it → the card's chip updates at once (optimistic) and the feed didn't scroll or open the post. Tap the card's footer beside the chips → opens the post; long-press it → the reaction pill, as before
- [ ] iPhone VoiceOver, as Jamie on the seed: swiping through the `fixture-post-alex-snow` card lands on each GIF chip on its own ("Open GIF reaction, 2 people, including you") and on the emoji bubbles as "Reactions ❤️, 😍" ("Opens the post."); a double-tap on a chip opens its sheet, not the post. The header (name, time, text) still opens the post. A card with emoji bubbles only still reads as one element that opens the post
- [ ] "Quick tip ✨" card still showing: add a GIF reaction from a feed sheet → the list under the card doesn't move while the sheet closes; the card is gone after you leave the feed and come back, and stays gone if you force-quit the app right after adding (before leaving the feed)
- [ ] Throttle the network (or use a slow emulator write), add a GIF from a feed sheet, then reopen the same chip at once (the sheet closes when you press the button) → while the write is still going the button reads **Updating…** and is dimmed and not pressable; then it reads **Remove my reaction** (or **React with this GIF** if the add rolled back). The same on post detail, a conversation message and Post activity; pressing twice never shows "Reaction already in progress"
- [ ] Reduce Motion: the feed's GIF thumbnails hold still. The KLIPY limit: feed thumbnails show the clock placeholder (no "GIFs are taking a break." line under a card)
- [ ] Scroll a long feed fast with GIFs on several posts: no chip shows on the wrong post, and nothing stutters
- [ ] A post you only reacted to with a GIF still counts as reacted: you can open its conversation and the feed's "unreacted" filters treat it as reacted
- [ ] Post detail with only GIF reactions doesn't show "No reactions yet"
- [ ] The Host's post notification: when Jamie reacts with a GIF, Alex gets a push "Jamie reacted with a GIF" and the activity item reads "Jamie reacted to your post with a GIF"; emoji reactions are unchanged

### Reduce Motion, themes, fit

- [ ] Turn on Reduce Motion (iOS Settings → Accessibility → Motion) / "Remove animations" (Android): GIF thumbnails and the preview hold still; the preview sheet shows **Play GIF**
- [ ] Light and dark: the chips' outline and counts are readable; nothing clips at the largest text size; the picker grid has even 6pt gaps
- [ ] Alignment: the GIF chips' left edge lines up with the emoji chips above (same message body edge); counts are centred beside the thumbnail. Feed cards: the first line of bubbles and chips starts on the card text's left edge, and a wrapped "+N" or chip starts on that edge too

### Rules and older versions

- [ ] A GIF reaction only changes your own key `mediaReactions.<your uid>` (check in the Firestore emulator UI: other people's keys, the post/message `reactions` and `text` are untouched, and no `previewUrl`/`fullUrl` is stored)
- [ ] With a key set: the Network inspector (or KLIPY's dashboard) shows `gifs/items?slugs=…` requests going straight from the phone to api.klipy.com for GIF reactions on screen; none to our servers
- [ ] Ads: in the KLIPY Partner Panel, ads are off for the key; the picker grid shows no ads (if one ever shows up, it is an empty cell and a console warning)
- [ ] Version 1.0.10 (if you have a device on it): the post and message still open; GIF reactions simply don't show; its emoji reactions still work and don't remove the GIF reactions; its push reads "reacted with 🖼️"

## Feature 22: Message Drafts

**Branch:** feature/message-drafts. **Devices:** Android + iPhone (keyboard, photo picker and the app-restart behaviour differ). JavaScript only: no native build. Two accounts help for the sign-out checks. Drafts live on the phone only: nothing is written to Firestore.

### Setup

- [ ] `npm run seed:reset`, `npm run start:emulators`; sign in as Alex. Open a post you can reply on (Alex's `fixture-post-alex-snow`, with a conversation and a private note thread from Jamie)

### Conversation

- [ ] Type "half a thought" in the conversation box, tap Back to the post, open the conversation again → the text is back
- [ ] Type text, then swipe the app away and reopen it (and, if you can, restart it for an update) → open the same conversation → the text is back
- [ ] Type a few letters and tap Back right away (within a second) → the last letters are still there on return
- [ ] Reply to a message (the quote strip shows), type text, leave and return → the text and the reply strip are back
- [ ] Reply to a message, type text, leave; have the other account delete that message; return → the text is back, with no reply strip
- [ ] Add a photo and a GIF (no text), leave and return → both thumbnails are back; add three, delete one of the files from the phone's cache if you can (or reinstall a debug build's cache), return → the missing one is gone and a toast says "Some photos from your draft aren't on this phone anymore." (once, on return; a single photo reads "A photo from your draft isn't on this phone anymore."); the others and the text stay
- [ ] Two different posts keep separate drafts
- [ ] Send the message → the box empties; leave and return → no old draft comes back
- [ ] Turn on airplane mode, send a message with text → it shows as pending in the list and the box empties; leave and return → the box is still empty (no draft to send twice); turn airplane mode off → it sends once
- [ ] Type a draft, then delete all the text (and remove the photos) → leave and return → the box is empty
- [ ] Type a draft, long-press your own older message → Edit → "Edit this message instead?" → Cancel: the draft is still in the box. Do it again and confirm, then cancel the edit and leave → return: the box is empty (the draft was given up)
- [ ] While editing an older message, change its text and leave without saving → return: the box is empty (an edit is never kept as a draft)

### Private notes

- [ ] Open a private note thread, type text and a photo, Back, reopen the thread → text and photo are back; a different note's thread has its own draft
- [ ] Send the reply → it clears; offline (airplane mode) it goes out as pending and the box stays empty after leaving and returning
- [ ] Post detail → "Private note" to the Host (as a visitor, e.g. Jamie on Alex's post): type a note, close the sheet with ✕ or by tapping outside, reopen it → the note text is still there; leave the post and come back → still there
- [ ] Send that note → "Note sent!"; reopen the sheet → it is empty
- [ ] Airplane mode, send a note from the new-note sheet → the text clears at once and the sheet shows "Sending…" with a muted line under it, "If you're offline, it'll send when you're back online." (the line goes once the note sends); close it with ✕ and reopen → the box is empty, no "Draft" tag on the post's Private Note pill (nothing to send twice); airplane mode off → the note arrives once
- [ ] "Your Notes" screen → "Send another note" shows the same draft for that post

### Clearing

- [ ] Sign out with drafts in a conversation, a note thread and the note sheet; sign back in as the same account → all three are empty. Sign in as another account → no draft from the first one
- [ ] As Alex, delete your own post that has drafts → its drafts are gone from this phone at once; have another author delete a post you have drafts on → they're gone for everyone who had them (a device removes them when its owner opens that post's screen and the server confirms the post is gone; offline, or on any other error, they stay)
- [ ] Nothing expires by time: a draft saved days ago is still there

### Edge cases

- [ ] A small "Draft" tag marks every entry that leads to a composer holding a draft, and goes when the draft does. Check each: leave a draft, go back to the post, and the tag is there; send the message (or delete all its text) and return, and the tag is gone
  - [ ] Post detail, **Conversation** pill (the "N messages" pill): tag after a conversation draft, with the pill label still fully shown at 375pt width (smaller phone or large text: it may end in "…", never overlap the tag)
  - [ ] Post detail as a visitor (Jamie on Alex's post), **Private Note** pill: tag after leaving text in the new-note sheet
  - [ ] Post detail as a visitor, **"Your N notes"** row: tag after a draft reply in any of your note threads
  - [ ] Post detail as the Host (Alex), **Private Notes** pill: tag after a draft reply in any note thread; on the widest phones (428pt+, e.g. Pro Max/Plus) at normal text size the pill reads "Private Notes (N)" beside the tag; on other phones or at larger text it drops to "Private Notes" beside the tag, and shows "Private Notes (N)" without a tag
  - [ ] Host's Private Notes screen and the visitor's "Your Notes" screen: the tag sits after the name on the note whose thread holds a draft, and only on that note
  - [ ] "Your Notes" screen, **Send another note** button: tag (light on the filled button) after a new-note draft
  - [ ] The feed post card has no tag; demo mode shows none
  - [ ] With a screen reader, each tagged entry reads "…, has a draft" and the tag is not a stop of its own
  - [ ] Light and dark: the tag reads clearly on the pills, the note cards and the filled button
- [ ] Demo mode keeps no drafts
- [ ] A draft for a post you can no longer see (you were removed from the Circle) is removed once you open that post's screen and the server says you can't read it
- [ ] Offline (airplane mode), open a conversation whose post isn't in your feed yet → the draft stays; cold-start from a notification tap into a connection's conversation with a draft → the draft is still there once the feed loads

---

## Feature 21: Updates Download While You Use the App

**Branch:** feature/ota-on-resume (JS only, ships over the air; no native build needed). **Devices:** iPhone first (it keeps apps alive for days, which is the problem this fixes), then Android. **Needs a release build with updates enabled** (a TestFlight / Play internal build, or `eas build --profile production`): in a dev client, Expo Go or a debug build the feature does nothing on purpose (`__DEV__` / updates off).

### Setup
- Install a store build that already contains this code. The first update that carries it reaches phones the old way (two cold starts); only later updates benefit.
- Publish two small, visibly different over-the-air updates to the channel the build uses (`npm run release:ota`, or `eas update`), A then B. Account → Version shows `1.0.10+N` for each.

### Download while using the app
- [ ] Open the build, publish update A, put the app in the background and come back (swipe home and return; don't force-quit) → nothing changes on screen: no restart, no message, no spinner, and Account → Version is still the old one
- [ ] Force-quit and reopen once → Account → Version now shows A (one close and reopen is enough, not two)
- [ ] Publish B, then come back to the app again after 30 minutes or more → still no visible change; after one force-quit and reopen it shows B
- [ ] Coming back several times within 30 minutes does not keep asking for updates (check the EAS update log or just confirm the app stays quiet)
- [ ] Publish a roll back to the build's own code (`eas update:rollback`), come back after the 30-minute wait, force-quit and reopen → Account → Version drops back to the plain `1.0.10`

### Edge cases
- [ ] Airplane mode: the check fails silently (no error or toast); a later return with a connection works within the same session
- [ ] Rapidly switching in and out of the app never restarts it or changes the screen
- [ ] Dev client / Expo Go: nothing happens and nothing is logged as an error

---

## Feature 23: Friendly Errors and Debug Users

**Branch:** feature/debug-users-friendly-errors (JS only, ships over the air; no native build needed; the `debugProfiles` rules and the website deploy on merge). **Devices:** Android first, then iPhone for the sheet and the crash screen. Against the seeded emulators (`apps/mobile/SEEDING.md`), signed in as Alex. A dev client is a debug build, so it always shows Details: to see what a normal person sees, use a release build or temporarily treat the build as non-dev (see Setup).

### Setup
- Start the emulators and seed (`npm run emulators`, `npm run seed:reset`), then `npm run start:emulators`.
- To make a failure on purpose: in `firestore.rules` (emulator only; the emulator reloads it), change the conversation message `isOwnMediaReactionsChange` update rule to `false`, or turn on airplane mode for offline cases. Put it back afterwards.
- To see the non-debug view in a dev client: temporarily change `isDevBuild: __DEV__` to `isDevBuild: false` in `src/hooks/useCanSeeDebugDetails.ts` (never commit it).
- Debug list: run the website with `VITE_USE_FIREBASE_EMULATORS=true npm run dev` in `apps/web`, open `/admin`, and sign in as the admin (create `nova@moondreams.dev` in the Auth emulator UI with a verified email, or give any fixture account the `admin` claim there).

### Friendly words, never codes
- [ ] With the GIF reaction rule forced to fail on purpose (see Setup; GIF reactions work normally otherwise): react to a message with a GIF → the toast reads "Couldn't update your GIF reaction" / "It looks like you don't have access to that right now. If it keeps happening, let us know with Share Beta Feedback in Account." No `[firestore/permission-denied]` anywhere
- [ ] Airplane mode, then delete a Circle you host / update notification settings → "Couldn't … " / "Check your connection and try again."
- [ ] Feed, post detail and Post activity: with the GIF reaction rule forced to fail (or airplane mode), react with a GIF from the feed's GIF sheet or picker → "Couldn't update your reaction" (or "Couldn't add your reaction") with a plain reason, never a code; tapping the same GIF twice quickly shows nothing for the second tap.
- [ ] A purpose-written message still shows as is: react with an 11th different GIF → "You can react with up to 10 different GIFs on one post or message."
- [ ] Invite someone already in your Circle → "This person is already in your Circle."
- [ ] Sign in with a wrong password → "Incorrect email or password. Please try again." (same as before)
- [ ] Join by code while offline → the code screen shows "Couldn't look up that Circle. Check your connection and try again." inline, and the "Circle not found" modal does **not** open. Typing a code that matches no Circle still opens that modal
- [ ] Open a Circle invite link (`angelia://invite/<channelId>/<code>`) while offline → the screen says "Couldn't open that invite. Check your connection and try again." once, in place (no toast too), with **Try again** and a Back / Go to Feed button, and **Details** under the sentence for a debug user; no "Circle not found" modal. An expired or wrong code still opens the modal
- [ ] Mark an invite task done by sharing it, with the task update forced to fail (airplane mode after the share sheet opens) → "Couldn't mark that task done"; cancelling the share sheet still does nothing
- [ ] Record a video and make it fail (stop it at once, or deny the microphone) → "Couldn't record that video"; an audio recording that stops with no file says "Couldn't save that recording"; a profile photo that fails to upload still shows its warning toast, and the failure is in Error reports
- [ ] Forgot password with airplane mode on still says the email was sent (on purpose, it never reveals whether an email is registered), and Error reports has "send the password reset email" for a debug user
- [ ] A Firestore `failed-precondition` (for example a missing index) reads "Try again in a moment.", not "Something else changed at the same moment"
- [ ] Android, airplane mode: send a message in a conversation → the same "Check your connection and try again." line as on iPhone (Android reports offline as `firestore/unknown` with `UNAVAILABLE`; the report's Code line shows it for a debug user)
- [ ] Android, keyboard open: type in the composer, then cause a failure (airplane mode and send, or the forced rule) → the keyboard closes (the typed text stays in the box) and the error toast shows at the top with **Details** reachable (Android pans the window with the keyboard, and the toast can't follow it)
- [ ] With VoiceOver or TalkBack on, an error toast with **Details**: swiping reaches the title, the words and Details as separate stops, and Details can be activated
- [ ] Start a voice recording when the microphone fails (or deny it mid-way) → "Couldn't start recording" with no "Step: …" text

### Details for debug users
- [ ] As a debug user, the error toast has a **Details** link under its words; tapping it closes the toast and opens **Error details** with the report and one **Copy report** button
- [ ] The report shows What, When, Shown, Code, Message, Firestore (operation and document path, e.g. `transaction get posts/…/messages/…; update posts/…/messages/…`), the post and message ids, Version (like `1.0.10+3`), Platform with OS version, User (uid) and Screen (route with params)
- [ ] The Screen line names the screen the error came from, even when that screen crashed on its first render (the crash report of the forced `FeedScreen` crash says `/feed`, not the screen before it), and shows only the route's own identifiers: open a conversation from a push or a link and it reads `/conversation?postId=…` with no `pop=true&initial=true&path=…` and no repeated id
- [ ] The Screen line never holds what someone wrote or a link: fail a post upload on `/post/uploading` and the line reads `/post/uploading?mode=…&channelId=…&text=…&mediaJson=…` (keys with `…`, no values); an invite opens as `/invite/<channelId>/…` and `/circle-invite-link?channelId=…&inviteCode=…`; a sign-in `redirect` shows as `redirect=…`
- [ ] A thunk failure (react, edit or delete a message while the rule is forced to fail) still has the raw error in its report: Type, Native code or Cause and the Stack are present, not just the message
- [ ] **Copy report** shows "Copied!"; pasting into Notes gives the same text
- [ ] Sign-in failure (wrong password, debug user): **Details** sits about 12pt under the red line, closer to it than to the button below
- [ ] The post upload failure screen ("Hmm, that didn't post") shows **Details** under its message; the background upload failure toast has **Details** too
- [ ] Account shows an **Error reports** row (debug users only) above What's new; it lists the errors since the app opened, newest first, each opening its report
- [ ] Crash screen: force a render error (dev only, e.g. throw in a screen) → "Something went wrong" shows **Details** (opens the crash report with the component stack) instead of the raw message

### Not a debug user
- [ ] With the non-debug setup, the same failures show only the friendly words: no Details link, no Error reports row, no raw message on the crash screen
- [ ] Add your email on `/admin` → after reopening the app (or coming back after 5 minutes), Details appear. Remove it → they disappear on the next check
- [ ] Airplane mode after a check that said yes → Details still show (the answer is remembered on the phone)
- [ ] An unverified email on the list sees no Details
- [ ] A debug user signs out, then fails to sign in (wrong password): the sign-in screen shows **Details**. After signing in as someone who is not a debug user, then signing out, a sign-in failure shows no Details. A fresh install shows none
- [ ] Sign out as a debug user, sign in as another account: Error reports is empty (the last account's reports are gone, and so is the Firestore line in a new report)

### Website `/admin`
- [ ] Signed out: the sign-in card (email and password, Continue with Google)
- [ ] Signed in as a non-admin (Alex): "This page is only for the Angelia admin." and Sign out
- [ ] As the admin: add `sam@angelia.test` → it appears in the list with today's date; adding it again says it's already there; `not-an-email` says "Enter a valid email address."
- [ ] Remove asks "Remove this email?" (red Remove); confirming takes it off the list
- [ ] Phone width (375px) and dark mode: nothing overflows; the input and Add stack; a long email wraps instead of cutting off; the last list row clears the floating theme toggle when scrolled to the bottom. On desktop the Add button is the input's height

### Edge cases
- [ ] Two failures in a row: each toast's Details opens its own report
- [ ] Error reports keeps the last 25; closing the app fully empties it
- [ ] Demo mode: errors still read in plain words; no Error reports row (unless dev build)

---

## Feature 24: Share Photos and Videos to Angelia

**Branch:** feature/share-intent. **Devices:** iPhone and Android (the share sheet differs). **Durable reference:** [docs/2026/12/11/SHARE_INTENT.md](../../docs/2026/12/11/SHARE_INTENT.md). Needs a rebuilt dev client (see "Before You Start Testing"). Run on the emulators, signed in as Alex.

### Setup

- Put on the device: 1 photo, 6+ photos, a short video, a GIF, a photo over 10 MB, and a video over 1 minute.
- To start from a known draft: open a new post, type "my draft", leave it with the system back (it auto-saves).

### Share one photo, many photos, a video, a GIF

- [ ] Photos / Gallery → select 1 photo → Share → **Angelia** → the app opens a new post with the photo attached (and the keyboard up)
- [ ] Pick a Circle, add words, Post → it posts like any post, with the photo
- [ ] Select 5 photos → Share → Angelia → all 5 attached (5/5)
- [ ] Select 6 or more photos → Share → Angelia → the first 5 attached, a "Maximum 5 files per post" notice shows
- [ ] Share a video → attached with its thumbnail; Post → plays on the post
- [ ] Share a GIF → attached; the post's GIF stays animated (not a still)
- [ ] Share a photo and a video together → both attached, in order
- [ ] Share a photo over 10 MB → skipped with the "over 10MB" notice; if it was the only file, no post opens
- [ ] Share a video of 20-100 MB that is under a minute → attached (the 10 MB limit is for photos and GIFs only)
- [ ] Share a video over 1 minute (or over 150 MB) → skipped with a notice that says how long it is / how to trim; if it was the only file, no post opens
- [ ] iPhone: share a 4K video under a minute that is over 150 MB → skipped with "This video is too big to share (… MB, limit 150 MB). Open Angelia and pick it from your gallery instead; Angelia makes it smaller there."; then pick the same video from the gallery in Angelia → it is accepted. Android: the notice still says "Try a shorter clip."
- [ ] Android: share an item the source can't hand over (some cloud-only or protected items) → "Couldn't open 1 of the items you shared." (not "can only take photos and videos"). Try both shapes with adb: `adb shell am start -a android.intent.action.SEND -t image/jpeg --eu android.intent.extra.STREAM "content://com.example.bogus.provider/missing/item42" -n com.angelia.app/.MainActivity` and the same with `/missing/1.jpg` → both say "Couldn't open 1 of the items you shared."; no blank tile in a composer
- [ ] A shared post whose file disappears before the upload queue reaches it (delete the cached file, or the copy in the share container) → the post shows as failed at once (no retries, no red error screen in dev), and the shared copy is deleted
- [ ] iPhone: share 5-6 photos → if preparing takes over a second, a "Getting your photos and videos ready…" toast shows and goes away when the post opens (or fails); photos are prepared two at a time
- [ ] The too-big-video toast (three lines) stays about 7 seconds
- [ ] Share 3 long videos at once → they open one after another without the app stalling; all 3 attached in order
- [ ] Share a long video, and straight away (before it finishes opening) share a single photo → the shared post that opens has only the photo (the older share doesn't replace it later)
- [ ] Select 6 photos and share → all 6 reach the app on iPhone (the first 5 attached)
- [ ] Posting fails (airplane mode) from a shared post → "Try again" posts the same photos once back online; Discard leaves the saved draft alone
- [ ] Share from another app (Safari image, Files) → same
- [ ] iPhone: the share sheet shows "Angelia Share" with the app icon; Android: "Angelia" is in the share list

### With a draft in progress (no composer open)

- [ ] With the saved "my draft" from Setup, share a photo → a clean post with only the photo (not "my draft")
- [ ] Cancel the shared post (Discard) → back to the feed; New post → "my draft" is still there
- [ ] Share again, Post it → New post → "my draft" is **still** there (posting the shared one doesn't clear it)

### With the composer open (mid-post)

- [ ] New post, type "half written" and add a photo; leave Angelia (home button), share a photo from Photos → Angelia → the shared post opens **on top**; "half written" isn't in it
- [ ] Cancel (Discard) → you're back on the half-written post, text and photo intact
- [ ] Share again, Post it → after the upload screen you're back on the half-written post, intact
- [ ] On the shared post, swipe back (iPhone) or press the system back (Android) → asks "Discard this post?"; No keeps it, Yes returns to the half-written post
- [ ] On the shared post, tap the camera / gallery icon, add a photo → you return to the **shared** post (not the half-written one), with the files and the photo

### Signed out

- [ ] Sign out, share a photo → Angelia opens on the start screen with no post yet
- [ ] Sign in → the shared post opens with the photo; the start screen doesn't flash back over it
- [ ] Share while the Google sign-in sheet is up (Android) → after sign-in the post opens

- [ ] Covered by the slice tests (hard to time by hand): a share captured while Alex is signed in is dropped when Alex signs out or another account signs in; one captured while signed out opens for whoever signs in
- [ ] Sign out, share two different photos in a row → one shared post opens after sign-in with the second, and a "Replaced the photos and videos you shared earlier" notice showed

### While the earlier post's Post countdown is running

- [ ] On a half-written post tap Post, and during the 3-second countdown share a photo from Photos → the shared post opens on top, the countdown is gone, nothing posts; Cancel on the shared post → the half-written post is intact and doesn't post by itself

### Leaving the shared post by the side doors

- [ ] On the shared post open the camera, gallery or audio recorder, then press back (Android) or swipe back (iPhone) → you return to the **shared** post with its files (not to what was underneath)
- [ ] iPhone: after posting or discarding a shared video, its copy is gone from the app's share container (no new files accumulate under `Containers/Shared/AppGroup/` in the simulator)
- [ ] Shared post, upload fails, error screen up → leave it without its buttons (the screen has no swipe-back, so: press Android back, or open another screen with a deep link such as a notification, then go back) → the video's copy is gone from the share container too; a shared post whose upload fails after it was sent to the background does the same
- [ ] (Not reachable for new posts: a new post is only queued, so a storage refusal never reaches the upload screen. The "Back" label for a refused shared post stays in the code for edits.)
- [ ] iPhone: put an old file (modified more than a day ago) into the share container, force-quit and reopen Angelia → it is deleted at launch; a file under a day old, `Library` and hidden files stay

### Cold start and background

- [ ] Force-quit Angelia, share a photo → the app launches and lands on the shared post (back leaves to the feed)
- [ ] Angelia in the background on the feed, share a photo → the shared post opens on top of the feed
- [ ] Share a photo, then without posting go back to Photos and share another → a second shared post opens on top of the first; Cancel on it returns to the first, with its photo

### Edge cases

- [ ] Share text or a link (Safari URL, Notes text) → Angelia isn't offered on iPhone; on Android it isn't in the list
- [ ] Share when the daily-reminder or another screen is open (Account, a post) → the shared post opens on top and Cancel returns there
- [ ] Share during the upload screen → waits, then the shared post opens after the upload finishes

---

## Feature 25: GIF Recent Searches

**Branch:** feature/gif-recent-searches (JS only, ships over the air; no native build needed). **Devices:** Android + iPhone (the keyboard, the scroll cue on the list and the icon edges differ by platform). Searches live on the phone only (AsyncStorage, per account): nothing is written to Firestore, and KLIPY already receives the search text, so the privacy policy is unchanged. Two accounts help for the sign-out checks.

### Setup

- [ ] `npm run seed:reset`, `npm run start:emulators`; sign in as Alex. The GIF picker is in the post's emoji picker (GIF tab), in a conversation message's reactions, on the feed, on the new post screen and in the media reaction sheet. Use any one for the main checks, then spot-check the others

### Android

- [ ] First time (no searches yet): tap the search box → the picker is exactly as before (Trending / Recents chips, grid), no "Recent searches"
- [ ] Type "party" and tap the keyboard's search key → results show at once, and the search is kept. Close the picker, open it again, tap the search box → **Recent searches** lists "party" with a clock icon at the left and an ✕ at the right
- [ ] Type "hug", pick one of its GIFs → "hug" is kept, at the top; a search you only typed (no search key, no GIF picked) is not kept
- [ ] Search "PARTY" (other case) and press search → the list keeps one "PARTY" at the top, not two
- [ ] Type "a" and press search → nothing is kept (under 2 characters); type "  cat  " → kept as "cat"
- [ ] Tap a row → its text is in the box and its results show; the list is gone. Close the picker and reopen it, tap the box → that search is now at the top
- [ ] Tap a row's ✕ → only that row goes (TalkBack reads "Remove <search>"); the list stays open; remove the last one → the normal picker returns
- [ ] With the box focused and empty, type any letter → the normal picker returns; clear the box (✕ in the box) while focused → the list returns; tap outside the box so the keyboard closes → the normal picker returns
- [ ] With the list showing, press the Android back key (it closes the keyboard) → the normal picker returns, not a stuck list
- [ ] Tap the "Recent searches" heading, or the blank space below the rows → the keyboard stays up and the list stays
- [ ] Tap a row → the keyboard closes, and the results get the whole sheet
- [ ] Recents chip still shows the GIFs you reacted with, as before
- [ ] Make 11 different searches → the list shows the 8 newest, newest first; remove one → the next oldest (up to 10 kept) takes the 8th place

### iPhone

- [ ] The heading and rows start level with the search box's left edge, and each ✕ ends level with the box's right edge (clock and ✕ ink, not their boxes)
- [ ] In a short sheet with the keyboard up (the feed or a conversation, iPhone SE or a small window) with 5 or more searches → the list scrolls, and a part row shows at the bottom (the list does not end on a whole row); the scroll bar flashes when it opens; scroll to the last search
- [ ] Large text (Settings → Accessibility → Display & Text Size → Larger Text): rows grow, nothing is cut off, the ✕ is still tappable
- [ ] Light and dark: the heading, clock and ✕ read clearly

### Sign-out and accounts

- [ ] Sign out, sign back in as the same account → the GIF search box shows no recent searches. Sign in as another account → none from the first one

### Edge cases

- [ ] Demo mode: searches work while the picker is open, and nothing is kept once it closes (demo mode saves nothing on the phone)
- [ ] KLIPY limit on (GIFs "taking a break") → no search box, so no list
- [ ] Offline: the list still shows and runs a search (which then says "Couldn't load GIFs" with "Try again")

---

## Feature 26: Keyboard GIFs, Stickers, and Pasted Images

**Branch:** feature/keyboard-gifs. **Devices:** Android (Gboard) first, then iPhone for paste. Native build required (see "Before You Start Testing"). Durable reference: [docs/2026/12/14/KEYBOARD_GIFS.md](../../docs/2026/12/14/KEYBOARD_GIFS.md).

**Setup:** Android emulator with a Google Play image, Gboard as the keyboard (Settings → System → Keyboard → On-screen keyboard; sign in to Google Play and let Gboard update if its GIF and sticker panels are empty). Seed (`npm run seed`), sign in as Alex, open a conversation. On iPhone, copy a GIF from Safari (long-press → Copy) or a keyboard's GIF button.

### Android (Gboard)

- [ ] Conversation → tap the input → Gboard's emoji panel → **GIF** tab (or the GIF button in the toolbar) is **enabled** (before: greyed, "This app does not support images here") → pick a GIF → it appears as a thumbnail in the strip above the input, aligned with the input, and the text field is unchanged
- [ ] Send it (with and without text) → the message shows the GIF, **animated**, and it opens full screen animated
- [ ] Gboard → emoji panel → **Stickers** → pick a sticker (a transparent one) → it attaches; send → the sticker keeps its **transparent background** in the message (no black or white box)
- [ ] Copy an image elsewhere (Chrome → long-press an image → Copy image) → long-press the input → **Paste** (or tap the clipboard chip above the keyboard) → it attaches as a photo
- [ ] Copy plain text → paste → the text pastes into the field as before and nothing is attached
- [ ] Private note thread (Jamie → Alex, or open one from a post you hosted) → GIF, sticker and pasted image all attach and send the same way
- [ ] Add 5 photos/GIFs, then pick a 6th GIF from the keyboard → toast "A message can have up to 5 photos." and the strip stays at 5
- [ ] Insert 2 GIFs in a row quickly → both land in the strip, no duplicates, no crash
- [ ] Copy an image (Chrome → Copy image) → long-press the input → **Paste** → the image attaches **and** the floating Paste / Select toolbar closes at once (before: it stayed up, even after sending); copy text → Paste → closes as before
- [ ] With the keyboard open, add a 6th photo from the keyboard (or paste a 6th) → the keyboard **closes** and the toast "A message can have up to 5 photos." shows at the top (before: it was hidden under the keyboard); the typed text is still in the field

### Edge cases

- [ ] Long-press a message → Edit → pick a GIF from the keyboard → toast "Photos can't be added while you're editing a message." and nothing attaches; cancel the edit → the GIF button works again (the keyboard closes so the toast is visible; same for the "over 15MB" skipped-photo toast)
- [ ] Insert a GIF, remove it with its ✕, insert it again → it re-attaches
- [ ] Turn off the network, insert a GIF and send → the message disappears, your text and the GIF come back in the composer, and a toast explains (same as a photo)
- [ ] Open the post composer (New post) → Gboard's GIF button is **still disabled** there (known: post captions aren't covered; see Known Limitations)
- [ ] Leave and reopen the conversation, focus the input → the GIF button is enabled again (re-attaches on each mount)
- [ ] With a GIF attached and some text typed, leave the conversation (back) and reopen it → the text is restored from the draft (Feature 22); the keyboard GIF button still works and a new GIF attaches (attachments themselves are not part of the draft)
- [ ] Send a message with a keyboard GIF → the draft is cleared; reopening the conversation shows an empty composer
- [ ] Sign out and back in → no keyboard-images cache is left behind and no old draft shows

### iPhone (paste)

- [ ] Copy a GIF from Safari → conversation input → long-press → **Paste** appears → tap it → the GIF attaches (animated after sending)
- [ ] Copy a photo from Photos (the clipboard holds only the image) → long-press the input → **Paste** appears (before: only AutoFill / Select) → tap it → it attaches as a photo
- [ ] Same with an empty input and with text already typed; copy a screenshot or an image from Files → Paste appears too
- [ ] With only text on the clipboard, Paste still pastes text, and other text inputs (search, sign-in, post caption) show Paste only for text
- [ ] Copy text → paste → pastes as text; nothing attaches
- [ ] Same in a private note thread

---

## Feature 27: Usage and crash reports

**Branch:** feature/analytics-crash-reporting (#114). **Ships with store build 1.0.11, not over the air.** **Devices:** Android + iPhone (DebugView is per device, so do both). Needs a native build with the new packages and the Firebase project's Google Analytics enabled. Standard and steps: `docs/analytics.md`.

**Setup:** the seeded emulators (`npm run emulators`, `npm run seed:reset`), then `npm run start:analytics`: it runs on the emulators and turns collection on for the dev build, so events reach DebugView while the data stays local. Sign in as `alex@angelia.test` / `angelia-fixture` (sign-up steps use a new emulator account). `npm run start:emulators` alone sends nothing. Android: `adb shell setprop debug.firebase.analytics.app com.angelia.app`. iOS simulator: launch with `-FIRAnalyticsDebugEnabled`. Open Firebase console → Analytics → DebugView and pick the device.

- [ ] Account → "Share usage and crash reports" is **on** for a fresh install; its text promises no name, messages or photos
- [ ] Sign in → DebugView shows `login` (`method: email`) and `screen_view` for each screen as you move (`/feed`, `/post/[id]`, `/account`: a pattern, never a real id)
- [ ] iPhone: open a conversation from a push/deep link while the app is in the background, then DebugView shows its screen_view.
- [ ] Sign up a new account → `sign_up`, `onboarding_step_viewed` for each step, `onboarding_completed`, `email_verified` after verifying. A wrong password → `auth_failed` (`reason: wrong_credentials`), and nothing with the email in it
- [ ] Create a post: text only → `post_created` (`media_type: none`); with a photo, a GIF and a video → `post_created` (`mixed`), then `post_upload_completed` with `duration_ms`; turn off Wi-Fi mid-upload → `post_upload_failed` (`will_retry: true`)
- [ ] Attach: camera photo, library GIF, a recorded clip → `media_attached` (source and type); in a conversation, a GIF or sticker from the Android keyboard → `media_attached` (`surface: message`, `source: keyboard`), and an image pasted on iPhone (and Android) → `source: paste`; an image skipped for size or the photo limit sends no `media_attached`; a file over 10 MB, a recording to 3 minutes, a sixth file → `media_refused` (`too_large`, `too_long`, `too_many`)
- [ ] Share a photo into Angelia from the share sheet and post it → `post_created` with `origin: share`; a post from the composer → `origin: composer`
- [ ] Circles: create a custom Circle → `circle_created`; leave one → `circle_left`; send and answer a join request or invite → `circle_join_requested` (`via`), `circle_join_responded`, `circle_invite_sent`, `circle_invite_responded`
- [ ] React from the quick row, the full picker and by tapping someone's reaction, on a post and on a message → `reaction_added` with `target`, `kind` (`emoji`) and `source`; pick a GIF in the GIF tab, and join a GIF from its sheet → `reaction_added` with `kind: gif` (`picker` / `joined`), on a post (feed and post detail) and on a message; removing a reaction sends nothing
- [ ] Reply with text, with a GIF → `reply_sent` (`has_gif`); send a private note → `private_note_sent`
- [ ] Tap a push notification → `push_opened` with its type; open the update prompt (Firestore `appConfig/mobile` min version above the app's) → `update_prompt_shown`, then `update_prompt_accepted` or `update_prompt_dismissed`
- [ ] No event has a name, email, text, caption, message or id in any param
- [ ] Turn the switch **off** → DebugView stops showing events from that device (also after killing and reopening the app), and the device's user id is cleared (the Android log shows no "Analytics is disabled. User property not removed"); turn it **on** → events resume with the user id set again. The switch stays where you left it after a restart
- [ ] Demo mode ("Try demo" from the home screen, the About screen's "Try Demo Mode" and the sign-in screen's demo link) → only `demo_started`; nothing after it until you leave demo mode, and a test crash while in demo mode does **not** reach Crashlytics. Kill and reopen the app in demo mode → still nothing from launch
- [ ] About screen (signed out): the "Share usage and crash reports" row on the last step is on, aligned with the buttons above it, and works the same as the Account switch (turn it off before signing up → no events after sign-up)
- [ ] TalkBack / VoiceOver on the switch (Account and About) reads "Share usage and crash reports, switch, on" (once, not the inner control again), and tapping the text or the card toggles it, as does tapping the switch itself (one toggle per tap)
- [ ] A crash or error report in Crashlytics has a fixed label as its message (`js_fatal`, `error_boundary` …), never the error's own text, and still has readable stack frames
- [ ] Against the emulators without the analytics flag (`npm run start:emulators`) → nothing in DebugView
- [ ] Crashlytics records are dropped in debug builds by design (`firebase.json` is left as is), so a dev client shows no Crashlytics data; non-fatals (`error_boundary`, `js_error`, `unhandled_rejection`) are checked on the first 1.0.11 TestFlight / Play internal build. Events in DebugView are checked with `npm run start:analytics`
- [ ] Crashlytics: a release-like build, collection on, call `crash()` from a throwaway button → after relaunch the crash shows in the Crashlytics dashboard with `app_version`, `update_id`, `channel` and `platform` keys. With the switch off, a second test crash does **not** arrive
- [ ] Root crash screen (Feature 15's throwaway `throw`, dev only): the friendly screen shows with its Try again button, `error_screen_shown` (`kind: error_boundary`) appears in DebugView, and a non-fatal `error_boundary` report is in Crashlytics. With the switch off, neither is sent
- [ ] Android: `adb shell dumpsys package com.angelia.app | grep -i 'AD_ID\|ADSERVICES'` shows no `AD_ID`, `ACCESS_ADSERVICES_AD_ID` or `ACCESS_ADSERVICES_ATTRIBUTION` permission; iOS: no tracking permission prompt ever appears

**Edge cases:** airplane mode (events queue on the device and send later); two quick toggles of the switch; sign out → the next sign-in as someone else shows the new person's user id in DebugView's device details, never the previous one.

---

## Known Limitations / Notes

- **Share-to-Angelia:** a share held while signed out lives in memory only (lost if the app is killed first). Older app versions don't show Angelia in the share sheet. Details in the feature doc.
- **Legacy circle previews:** custom circles created before 1.0.10 need the one-time `backfillPublicChannelInvitePreviews` Cloud Function (or a host edit/code refresh) before invite links show preview data. See `docs/2026/06/11/CIRCLE_JOIN_LINKS.md`.
- **Circle invite previews:** `syncPublicChannelInvitePreview` writes them on any circle write, whichever version the Host uses. A circle that predates it and is never written again keeps whatever preview it already has (the 2026-12-11 backfill covered existing circles). See `docs/2026/06/11/CIRCLE_JOIN_LINKS.md`.

- **Video phase 1:** Android gallery and shared originals can still be large until on-device compression ships in 1.0.11 (iOS converts them now); both platforms share one 150 MB cap because the iOS export preset has no fixed bitrate. The Storage rules cap is loose (200 MB) on purpose so 1.0.10's uploads still pass. A background upload that finally fails shows a message but has no "Try again" or "Discard" card yet; those are on the post-creation screen only. The share extension has not adopted the video checks yet.
- **Inbox migration:** existing AsyncStorage seen state does not backfill. Users may see a one-time badge reset after deploy until new activity arrives.
- Deploy `firestore.rules`, `firestore.indexes.json`, and Cloud Functions before testing inbox or private-note reply writes.
- Usage and crash reports ship with store build 1.0.11, not over the air (new native code). A crash before the JavaScript starts on the very first launch after install isn't reported; later launches are.
- **GIF reactions** (phase 1): posts and conversation messages only (not private-note messages); feed post cards show up to 3 GIF chips and "+N" (post detail shows them all). Needs `EXPO_PUBLIC_KLIPY_API_KEY` in the production EAS environment (`npm run release:set-klipy-key`); without it the GIF tab says GIFs aren't set up.
- **Debug reports** are kept in memory only (the last 25) and never sent anywhere; a full close or a change of signed-in account empties Error reports. System alerts (video checks) can't hold a Details link: their raw error is in Error reports.
- Private note threads are flat lists (no nested reply threading like post conversations).
- Expiring warning windows remain 3 days (daily) and 7 days (custom) — unchanged from prior behavior.
- **Account deletion** is a request: nothing is deleted until the owner runs `scripts/accountDeletion.ts` (docs/2026/12/13/ACCOUNT_DELETION.md). Older app versions don't show the option.
- **Keyboard GIFs (Feature 26):** only the conversation and private-note composers accept them; the post caption field and other inputs still show Gboard's GIF button disabled. Needs the 1.0.11 store build (native module), not an over-the-air update. iPhone keyboards paste instead of inserting, so iPhone needs a copy then Paste.
