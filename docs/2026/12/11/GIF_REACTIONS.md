# GIF Reactions

Branch: `feature/gif-reactions` (stacked on `feature/quick-reaction-picker`, #105); `feature/gif-reactions-feed-and-sheet` (2026-12-15, JS only, over the air: GIF chips on feed cards, and a tap opens the sheet; see [Feed and the sheet](#feed-and-the-sheet-2026-12-15)). Testing: [apps/mobile/TESTING.md → Feature 20](../../../../apps/mobile/TESTING.md#feature-20-gif-reactions). Phase 1 of media reactions (GIFs; stickers and uploads later).

## Overview

| Area | What it does |
|---|---|
| Picking | The emoji picker (post reactions in the feed and post detail, conversation messages) has an **Emoji / GIF** tab bar. The GIF tab has a "Search KLIPY" box, **Trending** and **Recents** chips and a 3-column grid, with "Powered by KLIPY" under it. The floating quick-reaction row over a message's add-reaction button has a **GIF** button that opens the picker on the GIF tab. Private-note threads don't get the tab (not in phase 1) |
| Showing | GIF reactions are their own row of thumbnail chips (24pt thumbnail in a chip 32pt tall, the height and padding of the emoji chips) under the emoji chips, each with a count and an accent outline when you reacted. The first 6 thumbnails in a row animate; the rest show a still frame until pressed. A GIF KLIPY no longer returns, or whose file won't load, shows a neutral placeholder (it still counts and can still be tapped). **Feed post cards** show them too, beside the card's emoji bubbles (see [Feed and the sheet](#feed-and-the-sheet-2026-12-15)) |
| Tap or long-press | Opens the "GIF reaction" sheet: the GIF at full size, who reacted ("You" first) and one control: **React with this GIF** (filled, primary) when you haven't, **Remove my reaction** (outlined) when you have, or the 10-GIF limit sentence instead of adding. A tap never adds or removes by itself (until 2026-12-15 a tap toggled, which made it easy to remove yours by accident) |
| Several | A person may react with several GIFs: at most **10 different GIFs each** on one post or message |
| Reduce Motion | Thumbnails and the preview don't autoplay; the preview has **Play GIF** |
| Notifications | A GIF reaction on someone else's post sends the usual `post_reaction` notification with `emoji: '🖼️'` and `mediaKind: 'gif'`; the push reads "Riley reacted with a GIF" and the activity item "Riley reacted to your post with a GIF". Message reactions send none (emoji ones don't either) |
| Counts as a reaction | A GIF reaction opens the post's conversation like an emoji one (`hasUserReactedToPost`) |

## KLIPY

[docs.klipy.com](https://docs.klipy.com): `GET https://api.klipy.com/api/v1/{app_key}/gifs/trending | search | recent/{customer_id} | items?slugs=a,b`, `POST …/gifs/share/{slug}`. The integration rules are at [docs.klipy.com/integration-requirements](https://docs.klipy.com/integration-requirements).

- **Key:** `EXPO_PUBLIC_KLIPY_API_KEY` (read as the literal `process.env.EXPO_PUBLIC_KLIPY_API_KEY`, which Metro inlines at export time). A public client key by design. Set it in the EAS **production** environment with `npm run release:set-klipy-key` (asks for the key, hidden); PR builds extend the production profile so they get it too. For local runs: `EXPO_PUBLIC_KLIPY_API_KEY=<key> npm run start:emulators`.
- **Without a key:** the GIF tab says "GIFs aren't set up yet" and emoji work as before. In the demo, and on the emulators without a key, the tab lists six built-in colour swatches ("Sample GIFs for testing", `src/lib/gif/klipyFixtures.ts`) so the flow can be tried offline. Demo always uses the swatches; the emulators use KLIPY when a key is set.
- **Safe for family use:** `content_filter=high`. Keyword and search blocks are configured in KLIPY's Partner Panel, not in the app.
- **Ads must stay off.** Ads are opt-in per API key (the Partner Panel, [docs.klipy.com/advertisements](https://docs.klipy.com/advertisements)) and the app shows none: leave them **off for our key**. The app never removes, reorders or filters results (KLIPY rule 4): if an item with `type: "ad"` (or one the app can't show) ever arrives anyway, it keeps its place as a neutral, non-tappable cell, nothing of it is rendered, and `console.warn` logs it so ordering is preserved.
- **No media URLs are stored.** KLIPY's rules say media is loaded from the URLs its API returns, not stored, mirrored or re-hosted, and that partners must not implement their own caching (rules 1 and 2). A reaction therefore keeps only KLIPY's `providerId` and `slug` (plus kind, size and when); the phone asks the **Items API** (`gifs/items?slugs=…`, comma-separated, up to 24 slugs per request, straight from the phone) for the current files of the GIFs on screen and shows them. The answers live in an in-memory map for the session only (`src/lib/gif/gifResolver.ts`: gone when the app closes, never written anywhere, not a media cache; no proxy of ours). expo-image's normal HTTP cache, at its defaults, is the only copy of a file; no extra caching layer was added. The Items API takes slugs, not ids, which is why the slug is stored; it documents only `slugs` as a parameter, so no `customer_id` is sent with it. Slugs from all rows on screen are batched (300ms). A failed request is retried after 30 seconds the next time the GIF is on screen (a request skipped for KLIPY's limit isn't a failure: it is asked for when the limit ends); a slug KLIPY doesn't return is "missing" for the session and shows the placeholder.
- **Customer id:** `customer_id` is a SHA-256 of `angelia:klipy:<uid>` (`getKlipyCustomerId`), stable per person, never the uid or an email. It drives their Recents (`recent/{customer_id}`), which fill from the share trigger the picker sends when a GIF is picked (best effort).
- **KLIPY's integration rules:** requests and media loads go straight from the phone (no proxy of ours); results are shown in KLIPY's order and make-up (nothing reordered, removed or filtered by us); KLIPY content has its own tab; "Search KLIPY" is the search placeholder and "Powered by KLIPY" is shown.
- **Renditions:** `format_filter=webp`. Thumbnails and the picker grid use the small WebP (`file.sm.webp`), the full-size sheet the medium one (`file.md.webp`); expo-image plays animated WebP. Locale is the device region (lowercase country code).
- **Quota and the first release:** **the first release ships on KLIPY's Testing key (owner decision 2026-12-11): 100 API requests an hour, shared by everyone using the app.** Production access is requested separately; the app doesn't wait for it. The app therefore handles the limit being reached (`src/lib/gif/klipyLimiter.ts`, every KLIPY call goes through `klipyFetch` in `klipyClient.ts`):
  - **Detecting it:** KLIPY's docs name no status code or header for the limit, so HTTP 429 is assumed. The wait comes from `Retry-After` (seconds or a date) or `X-RateLimit-Reset` when present, else 15 minutes (clamped to 5 seconds..1 hour). Two 403 or 5xx answers in a row start a soft limit that doubles from 1 minute up to 15 (a success resets it). While limited, **no request is sent at all**; the state lives in memory and a restart forgets it.
  - **Picker:** with nothing loaded the GIF tab says "GIFs are taking a break" (try again in a few minutes; emoji still work) as one message with a clock icon (no search box or Trending/Recents chips); already-loaded results stay tappable under a one-line note, with the search box and chips dimmed and disabled; no error toast. When the limit ends and nothing is showing, it loads again by itself.
  - **Existing GIF reactions:** unresolved thumbnails keep the neutral placeholder; they still count and toggle (a toggle writes only Firestore). They are asked for once the limit ends, not before.
  - **Spending fewer calls:** slugs from every GIF row on screen are collected for 300ms and sent in one Items request (up to 24 per request; more become further requests); a slug answered this session is never asked again; only mounted rows ask (the conversation list is virtualised); trending isn't fetched until the GIF tab is opened; search starts 450ms after typing stops, from 2 characters; pages beyond the first load only when scrolling near the end; the share trigger is skipped while limited. A typical session (feed with GIF reactions on a post, open the picker, one search, pick one) is about 5 calls: 1 Items, 1 trending, 1 search, 1 share, and 1 more if the person scrolls or opens Recents.
  - **How to tell it's being hit:** `console.warn` lines starting `[klipy-limit]` (what was answered and how long calls are skipped), and the "GIFs are taking a break" state.
- **Terms and privacy:** KLIPY's Terms of Service and privacy pages, linked from klipy.com/developers, returned 404 when read on 2026-12-11. The owner will read them when creating the account (before the production key is requested).

## Data model

New field `mediaReactions` on **posts** and on **conversation messages** (`posts/{postId}/messages/{id}`); not on private-note messages. Absent until someone reacts with a GIF (posts and messages made before it don't have it), so types are `mediaReactions?: MediaReactions` like `images?` and `tier?`.

The field is **keyed by user id**, so rules can let each person write only their own key (a map several people write can't be checked entry by entry, because rules can't loop over a map):

```ts
mediaReactions: {
  [uid]: {
    'klipy:<providerId>': {
      kind: 'gif', source: 'klipy',
      providerId: string,
      slug: string,        // what KLIPY's Items API looks the GIF up by
      width: number, height: number,
      reactedAt: number,   // ms
    },
  },
}
```

No media URL is stored (see KLIPY above). The app **groups per GIF for display** (`getMediaReactionGroups`): the count is the people holding that key, "you reacted" is your own submap having it, the order is most people first, then earliest, then key.

**Not stored in the existing `reactions` field:** version 1.0.10 renders any key there as text. A toggle is a field-path update of the caller's own key only, `transaction.update(ref, 'mediaReactions.<uid>', submap)` (or `deleteField()` when they hold none), computed from the server copy by `toggleOwnMediaReactions` (`src/lib/reaction/mediaReaction.ts`: toggle, the 10 cap). Nobody else's reactions are read into the write. The optimistic update and its rollback touch only the toggled key (`setUserMediaReaction`), so two quick toggles on different GIFs can't undo each other when one fails.

**Display trust:** rules can't look inside an entry, so the app checks again on display (`isDisplayableMediaReaction`): the shape, the entry sits under its own `klipy:<providerId>` key, and the slug is plain characters (it goes into a request to KLIPY; no commas or punctuation). The file URLs aren't stored at all; the ones KLIPY returns must still be https on `klipy.com` or a subdomain (`isTrustedMediaUrl`) before they're loaded. Built-in swatches (`fixture-` slugs) are shown only in the demo, on the emulators and in dev builds (`areFixtureGifsAllowed`), never in a production build. One person could still write an entry under a real GIF's key with a different (but valid) slug; the group shows the details of whoever reacted first, which is KLIPY content either way.

Notification types: `PostReactionNotification` and `PostReactionInboxItem` (in `src/models/types.ts` and mirrored in `functions/src/index.ts`) gain `mediaKind: 'gif' | null`. Functions treat a missing `mediaKind` (older apps) as an emoji reaction. The `mediaReactions` types themselves aren't mirrored in Functions (it doesn't read them).

## Firestore rules (`firestore.rules`)

| Rule | Change |
|---|---|
| Post: new dedicated update | A circle member, or a connection on a Daily Circle post (the same people who can react), may change **only** `mediaReactions` (`diff().affectedKeys().hasOnly(['mediaReactions'])`), and within it **only their own key**: `mediaReactions.diff(resource.data.get('mediaReactions', {})).affectedKeys().hasOnly([request.auth.uid])`. The map must hold at most **100 people** and the caller's own submap at most **10 GIFs** and be a map. **Widened** for that one field, per person |
| Post: author update, emoji-reaction rules (member, connection), join-conversation rules (member, connection) | Now also require `mediaReactions` unchanged. **Narrowed**: before, these allowed it to change as an unlisted field (the author rule allowed any field) |
| Message: new dedicated update | A conversation participant (`canReadConversationMessage`) may change only `mediaReactions`, and only their own key, with the same caps. **Widened** for that one field, per person |
| Message: text edit, unsend-photo and emoji-reaction rules | Now require `mediaReactions` unchanged. **Narrowed** |
| Private-note messages: edit, unsend, participant reaction rules | Now require `mediaReactions` unchanged, so no GIF reactions in threads. **Narrowed** (no client writes it) |

Not checked by rules (they can't loop): what is inside a person's own entries (the URL-free shape; the app re-checks on display). One person can no longer add, change or remove another person's GIF reactions, or overwrite the whole map.

Proven against a throwaway firestore-only emulator (43 allow/deny cases for posts and messages: own key 200, another user's key / whole-map replace / field delete 403, 10 GIFs 200, 11 GIFs 403, a 101st person 403, non-member 403, signed-out 403, and the 1.0.10 write paths with `mediaReactions` present: emoji reaction toggle, `conversationEnrollees` arrayUnion, author `updatePost`, message text edit, message images removal, all 200); see the PR body.

## Older versions (1.0.10)

| Case | Result |
|---|---|
| 1.0.10 opens a post or message with `mediaReactions` | Ignores the field (the post listener spreads the document; nothing reads it). Nothing breaks, GIF reactions aren't shown |
| 1.0.10 adds or removes an emoji reaction | Its writes are field-scoped (`reactions` only: `addReactionToPost`, `toggleMessageReaction` transactions), so `mediaReactions` survives. Rules still allow them (the emoji rules only add "`mediaReactions` unchanged", which a field-scoped write satisfies) |
| 1.0.10 edits a post / message / joins the conversation | Same: partial writes, allowed as before |
| 1.0.10 receives the Host push | "Riley reacted with a GIF" is the new text for everyone (it's built on the server); the `emoji` field is `🖼️` so a 1.0.10 inbox reads it as a normal reaction |
| A GIF reaction counts as "reacted" | Only on the new version; on 1.0.10 a person whose only reaction is a GIF isn't let into the conversation from that device (they can pick an emoji) |

Nothing with GIF reactions has shipped, so there is no migration: an earlier shape of the field (keyed by GIF, with URLs) was never released.

## Client

| File | Role |
|---|---|
| `src/lib/reaction/mediaReaction.ts` | Key building, the per-person toggle with the 10 cap, optimistic set/remove of one key, display checks, grouping and ordering, what the sheet offers (`getMediaReactionSheetAction`) and the feed card's chip cap (`takeFeedMediaReactionGroups`) (pure, tested) |
| `src/lib/gif/klipy.ts` | URL builders (list, items, share) and response mapping (pure, tested); ads and unshowable items become placeholders; `klipyFixtures.ts`: the offline swatches |
| `src/lib/gif/klipyClient.ts` | The key, the provider choice (`klipy` / `fixtures` / `unavailable`), `areFixtureGifsAllowed`, hashed customer id, fetch, Items lookup and share trigger |
| `src/lib/gif/gifResolver.ts`, `src/hooks/useResolvedGifs.ts` | The session-only slug → current files map and the hook that fills it for the GIFs on screen |
| `src/components/gif/GifPickerPanel.tsx` | The GIF tab: search, trending, recents, states, attribution, placeholder cells |
| `src/components/gif/MediaReactionRow.tsx`, `MediaReactionSheet.tsx`, `GifImage.tsx` | The thumbnail row (memoised, 6 autoplaying thumbnails, placeholder; `size="compact"`, `maxChips` and `leading` for feed cards; a tap or long-press calls `onOpen(key)`), the sheet with its add / remove / limit control, the Reduce-Motion-aware image |
| `src/components/PostCard.tsx` | The feed card's footer: emoji bubbles, then up to 3 compact GIF chips and "+N", on one wrapping row |
| `src/components/EmojiPicker.tsx` | `onSelectGif` + `initialTab` add the tab bar; opens on the asked-for tab in the first frame; the emoji grid renders only on the emoji tab |
| `src/components/conversation/QuickReactionPopover.tsx`, `MessageReactionRow.tsx`, `ConversationMessage.tsx` | "Add a GIF", the row under a message's chips |
| `src/hooks/useMessageActions.ts` | `handleSelectGif`, `toggleMediaReaction`, the preview state |
| `src/store/actions/postActions.ts` → `togglePostMediaReaction`, `conversationActions.ts` → `toggleConversationMessageMediaReaction` | Optimistic toggle of one key, write, revert of that key only, notification |
| `src/services/firebase/firestore.ts` → `togglePostMediaReaction`, `toggleMessageMediaReaction` | The transactions (field-path update of `mediaReactions.<uid>`) |
| `src/app/(protected)/post/[id].tsx`, `feed.tsx`, `conversation.tsx` | Wiring; each screen hosts one `MediaReactionSheet` (the feed's since 2026-12-15) |
| `functions/src/index.ts` | `mediaKind` on the reaction notification, push text |
| `scripts/setKlipyKey.sh` (`npm run release:set-klipy-key`) | Saves the key as the EAS production variable |

## Deploy

1. `firestore.rules` and Cloud Functions (the release workflow deploys both when they changed). Deploy before the app reaches people: the GIF write needs the new rule's per-person key check and caps, and the push text needs the function.
2. The key: `npm run release:set-klipy-key` (see `apps/mobile/RELEASE_TASKS.md`). The key must exist before the release that ships GIFs, with **ads off** in the Partner Panel. **The Testing key is accepted for the first release** (owner decision 2026-12-11, production access requested): 100 requests an hour shared by all users, handled as described under Quota above.

## Feed and the sheet (2026-12-15)

Owner, 2026-12-15: GIF reactions didn't show in the feed, and a tap on a chip removed yours at once (easy to do by accident; if you were the only one, getting it back meant searching for the GIF again). Branch `feature/gif-reactions-feed-and-sheet`, JavaScript only, so it can ship over the air.

| Area | What it does |
|---|---|
| Feed card | The footer is one wrapping row: the card's emoji bubbles (top 5, overlapping, 28pt), then up to **3** GIF chips in the most-used order, then a "+N" pill when there are more (the post shows them all). Feed chips are `compact`: a 20pt thumbnail in a chip **28pt tall**, the height of the emoji bubbles, 8pt from the chip's edge to the thumbnail; one 6pt gap between the bubbles and the first chip, between chips, and between lines if it wraps (a wrapped chip starts on the card's left edge). With five bubbles and two-digit counts, 3 chips and "+N" fit one line of a 402pt phone. A post whose only reactions are GIFs shows its chips instead of "Be the first to react!". The KLIPY-limit line ("GIFs are taking a break.") isn't drawn under feed cards; the clock placeholder still shows |
| Taps on a card | A chip (tap or long-press) opens the GIF's sheet; the rest of the footer still opens the post on tap and the reaction pill on long-press |
| The sheet | Hosted once by each screen (feed, post detail, conversation), read from the live post or message, so it closes if the GIF's last reaction goes away. Its control comes from `getMediaReactionSheetAction(group, ownReactions, uid)`: `add` → **React with this GIF** (primary), `remove` → **Remove my reaction** (outline: quieter, not red, since it's undone from the same sheet), `limit` → `MEDIA_REACTION_LIMIT_MESSAGE` in place of a button. The button runs the same toggle thunks as before (`togglePostMediaReaction`, `toggleConversationMessageMediaReaction`: optimistic, one key rolled back on failure) and closes the sheet |
| Accessibility | A chip reads "Open GIF reaction, 2 people, including you" with a hint ("Shows the GIF and who reacted, with a button to remove yours" / "...to react with it too"); the sheet's buttons are labelled "React with this GIF" / "Remove my reaction with this GIF"; "+N" reads "N more GIF reactions" |
| Data | Nothing new: the feed's posts listener already spreads each post document, so `mediaReactions` is in the store the feed renders from. No rules, functions or native changes |
| KLIPY calls | Feed cards with GIF reactions now ask the Items API for their thumbnails as they mount (batched with every other row on screen, each slug once per session), so a feed with GIF reactions costs one Items request per screenful of new GIFs |

Not changed: picking a GIF you already used from the picker still keeps it (no toggle); private-note threads still have no GIF reactions; recent GIFs and recent searches are a later PR.

## Not built (phase 1)

GIF reactions on private-note messages; stickers, clips, memes; sending GIFs as messages (messages already take GIFs as photos); a "report this GIF" action (KLIPY has a report endpoint); the KLIPY logo asset (text attribution only); a total cap on different GIFs per post (the per-person cap and the 100-person bound limit it indirectly).
