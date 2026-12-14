# Testing Guide — 1.0.10

**Branches:** feature/message-reactions-actions (#87) → … → fix/section-1-core-bug-fixes (#84) → feature/quick-reaction-picker → feature/gif-reactions  
**Last updated:** December 11, 2026

---

## Before You Start Testing

- [ ] Run `npm install`
- [ ] Run `npm run env:pull` if this is a fresh clone or env values changed
- [ ] Rebuild the native app before the first test pass on this branch
- [ ] Android rebuild path: `npm run prebuild:android` then `npm run prod:android`
- [ ] If you are testing on iPhone too, use a fresh iOS native build before starting that pass
- [ ] Deploy Cloud Functions, `firestore.rules`, and `firestore.indexes.json` before testing inbox writes and queries
- [ ] Deploy functions including `backfillPublicChannelInvitePreviews`, then run the one-time backfill (or dry run) so **pre-existing** custom circles have `publicChannelInvites` docs — see `apps/mobile/functions/README.md`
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

**New in `feature/gif-reactions`** (test these before merge):

| # | Feature | Section |
|---|---|---|
| 1 | React to a post or a conversation message with a GIF from KLIPY: GIF tab (search, trending, recents), a row of GIF reactions, tap to add or remove, long-press for the full-size preview and who reacted | [Feature 15](#feature-15-gif-reactions) |

**Also in this stack — `feature/message-images-gifs`:**

| # | Feature | Section |
|---|---|---|
| 1 | Photos and GIFs in conversation and private-note messages; bursts grouped; GIF posts stay animated | [Feature 12](#feature-12-photos-and-gifs-in-messages) |
| 2 | Post attachments (photos, GIFs, videos, audio) open in the swipeable viewer | [Feature 14](#feature-14-post-attachments-in-the-viewer) |

**From `feature/quick-reaction-picker`:**

| # | Feature | Section |
|---|---|---|
| 1 | The add-reaction button opens a quick row of reactions floating over the button (with "more" for the full picker), like iMessage | [Feature 11](#feature-11-emoji-reactions-skin-tones-and-scaling) |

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

### Android — backfill function (legacy circles)

- [ ] Pick a custom circle that existed **before** 1.0.10 and has **not** been edited since deploy
- [ ] Before backfill: open its invite link while logged out → **Circle not found** modal (or missing preview)
- [ ] Run `backfillPublicChannelInvitePreviews?dryRun=true` → response shows `previewCount` ≥ 1
- [ ] Run backfill (no `dryRun`) → same link now shows circle name, host, and member count
- [ ] Confirm Firestore has `publicChannelInvites/{INVITE_CODE}` with expected fields (`channelId`, `name`, `description`, `subscriberCount`, `ownerId`)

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

## Feature 15: GIF Reactions

**Branch:** feature/gif-reactions (stacked on feature/quick-reaction-picker). **Devices:** Android + iPhone (image playback, sheets and Reduce Motion differ). Two accounts help for the "who reacted" checks (Alex and Jamie on the seed).

### Before you start

- [ ] Deploy `firestore.rules` and the Cloud Functions before testing (GIF reactions write `mediaReactions`; the push text comes from the function)
- [ ] **Emulator without a key:** `npm run seed:reset`, `npm run start:emulators`; the GIF tab lists six colour swatches under "Sample GIFs for testing" (offline). **With a real key:** `EXPO_PUBLIC_KLIPY_API_KEY=<key> npm run start:emulators` (a KLIPY Testing key allows 100 requests an hour) lists real GIFs and shows "Powered by KLIPY"
- [ ] Seed: Alex's post `fixture-post-alex-snow` has two GIF reactions (one from Jamie and Alex, one from Sam) and the message `fixture-msg-jamie-1` has one, all built-in swatches (no internet needed on the emulators). A GIF you pick from real KLIPY is stored as an id and slug only and loaded back from KLIPY when shown

### The GIF tab

- [ ] Post detail → the emoji pill's "add" button → the picker has **Emoji | GIF** tabs; tap GIF → title "Pick a GIF", a search box with the placeholder **Search KLIPY**, **Trending** and **Recents** chips, a 3-column grid, "Powered by KLIPY" under it
- [ ] Type a word → results replace the chips' list about half a second after you stop typing (one letter does nothing); clear it (✕) → Trending again; scroll to the bottom → more load; offline → "Couldn't load GIFs" with "Try again"
- [ ] **KLIPY's limit (the Testing key allows 100 requests an hour for everyone):** hard to hit on purpose, so force it: in a dev build with a key, make KLIPY answer 429 (point `KLIPY_API_ORIGIN` in `src/lib/gif/klipy.ts` at a local server that returns 429, or call `recordKlipyRateLimited(null)` from `klipyLimiter.ts` once on tab open). Expect `[klipy-limit]` in the console and no further KLIPY requests; the GIF tab is one message with a clock icon ("GIFs are taking a break"), with no search box or Trending/Recents chips, and the emoji tab still works; with results already loaded they stay tappable under a note, with the search box and chips dimmed and not tappable; GIF reactions already on screen show a clock placeholder (not a blank box), with one quiet line "GIFs are taking a break." under that row, still count and still toggle (a GIF KLIPY has dropped keeps its image-icon placeholder and doesn't trigger the line); after the wait the tab and thumbnails load by themselves; no error toast anywhere
- [ ] Recents is empty at first ("GIFs you react with show up here"); after reacting with one it appears there
- [ ] The picker stays above the keyboard while searching, as the emoji search does; switching to Emoji and back keeps the emoji scroll position
- [ ] Build without a key (no `EXPO_PUBLIC_KLIPY_API_KEY`, not the emulators): the GIF tab says "GIFs aren't set up yet" and emoji still work
- [ ] Demo mode: the GIF tab lists the sample swatches
- [ ] Feed: long-press a post → the pill → the add button → the same picker with a GIF tab; pick one → the picker closes (open the post to see it)
- [ ] Message: tap a message's add-reaction button → the floating row has a **GIF** button inside the pill, between the quick emoji and the "more" button: a small outlined "GIF" tag the same muted colour as the "more" icon, the same button size and spacing as the emoji (label "Add a GIF reaction" for screen readers); it opens the picker on the GIF tab; "More emoji" still opens the emoji tab; the message menu's "React with emoji" has the GIF tab too
- [ ] Every reaction pill has the same GIF button before its "more" button, and it opens the picker straight on the GIF tab: the feed's long-press pill, the post screen's bottom pill, a message's floating row, and the long-press message menu's pill. On a 402pt phone the feed's compact pill shows the GIF button without dropping a quick emoji off the end or scrolling
- [ ] After opening the picker from a GIF button and closing it, the plain "more" button opens it on the Emoji tab again
- [ ] Private-note thread: no GIF tab, no GIF button in the floating row or the message menu's pill (GIF reactions are for posts and conversation messages)

### Reacting and the GIF row

- [ ] Pick a GIF → the picker closes and a row of thumbnail chips (24pt thumbnail, 32pt tall like the emoji chips) appears **under** the emoji chips with a count; yours has the accent outline and a bold count
- [ ] Tap your GIF → it's removed (the row disappears if nobody else used it); tap again after re-picking → adds; tap someone else's GIF → yours joins it (count goes up, outline appears)
- [ ] Several GIFs on one post or message are fine; the 11th different GIF you add on one post or message shows "You can react with up to 10 different GIFs on one post or message." (other people still have their own 10)
- [ ] Two quick taps on two different GIFs, with the network off (or a rule denial): both roll back, and a third GIF you had added earlier stays
- [ ] A post with more than 6 GIF reactions: only the first 6 thumbnails animate, the rest are still until you press them
- [ ] A GIF KLIPY no longer returns (or whose file can't load, e.g. airplane mode on a fresh install) shows a neutral image-icon placeholder, still counts and still toggles on tap
- [ ] Long-press a GIF chip → a "GIF reaction" sheet: the GIF at full size, "Reacted with this GIF (n)" and the names ("You" first), and one button: "React with this GIF" or "Remove my reaction"
- [ ] A post you only reacted to with a GIF still counts as reacted: you can open its conversation and the feed's "unreacted" filters treat it as reacted
- [ ] Post detail with only GIF reactions doesn't show "No reactions yet"
- [ ] The Host's post notification: when Jamie reacts with a GIF, Alex gets a push "Jamie reacted with a GIF" and the activity item reads "Jamie reacted to your post with a GIF"; emoji reactions are unchanged

### Reduce Motion, themes, fit

- [ ] Turn on Reduce Motion (iOS Settings → Accessibility → Motion) / "Remove animations" (Android): GIF thumbnails and the preview hold still; the preview sheet shows **Play GIF**
- [ ] Light and dark: the chips' outline and counts are readable; nothing clips at the largest text size; the picker grid has even 6pt gaps
- [ ] Alignment: the GIF chips' left edge lines up with the emoji chips above (same message body edge); counts are centred beside the thumbnail

### Rules and older versions

- [ ] A GIF reaction only changes your own key `mediaReactions.<your uid>` (check in the Firestore emulator UI: other people's keys, the post/message `reactions` and `text` are untouched, and no `previewUrl`/`fullUrl` is stored)
- [ ] With a key set: the Network inspector (or KLIPY's dashboard) shows `gifs/items?slugs=…` requests going straight from the phone to api.klipy.com for GIF reactions on screen; none to our servers
- [ ] Ads: in the KLIPY Partner Panel, ads are off for the key; the picker grid shows no ads (if one ever shows up, it is an empty cell and a console warning)
- [ ] Version 1.0.10 (if you have a device on it): the post and message still open; GIF reactions simply don't show; its emoji reactions still work and don't remove the GIF reactions; its push reads "reacted with 🖼️"

---

## Known Limitations / Notes

- **Legacy circle previews:** custom circles created before 1.0.10 need the one-time `backfillPublicChannelInvitePreviews` Cloud Function (or a host edit/code refresh) before invite links show preview data. See `docs/2026/06/11/CIRCLE_JOIN_LINKS.md`.
- **Inbox migration:** existing AsyncStorage seen state does not backfill. Users may see a one-time badge reset after deploy until new activity arrives.
- Deploy `firestore.rules`, `firestore.indexes.json`, and Cloud Functions before testing inbox or private-note reply writes.
- **GIF reactions** (phase 1): posts and conversation messages only (not private-note messages); the feed's post cards don't show them yet (only post detail and conversation messages do). Needs `EXPO_PUBLIC_KLIPY_API_KEY` in the production EAS environment (`npm run release:set-klipy-key`); without it the GIF tab says GIFs aren't set up.
- Private note threads are flat lists (no nested reply threading like post conversations).
- Expiring warning windows remain 3 days (daily) and 7 days (custom) — unchanged from prior behavior.
