# GIF Reactions

Branch: `feature/gif-reactions` (stacked on `feature/quick-reaction-picker`, #105). Testing: [apps/mobile/TESTING.md → Feature 15](../../../../apps/mobile/TESTING.md#feature-15-gif-reactions). Phase 1 of media reactions (GIFs; stickers and uploads later).

## Overview

| Area | What it does |
|---|---|
| Picking | The emoji picker (post reactions in the feed and post detail, conversation messages) has an **Emoji / GIF** tab bar. The GIF tab has a "Search KLIPY" box, **Trending** and **Recents** chips and a 3-column grid, with "Powered by KLIPY" under it. A message's add-reaction sheet has an **Add a GIF** button that opens the picker on the GIF tab. Private-note threads don't get the tab (not in phase 1) |
| Showing | GIF reactions are their own row of larger thumbnails (36pt thumbnail in a chip about 44pt tall) under the emoji chips, each with a count and an accent outline when you reacted |
| Tap | Adds your reaction with that GIF, or takes it back |
| Long-press | A "GIF reaction" sheet: the GIF at full size, who reacted ("You" first) and one button to add or remove yours |
| Several | A person may react with several GIFs. A post or message holds at most **20 different GIFs** (people can still join or leave those) |
| Reduce Motion | Thumbnails and the preview don't autoplay; the preview has **Play GIF** |
| Notifications | A GIF reaction on someone else's post sends the usual `post_reaction` notification with `emoji: '🖼️'` and `mediaKind: 'gif'`; the push reads "Riley reacted with a GIF" and the activity item "Riley reacted to your post with a GIF". Message reactions send none (emoji ones don't either) |
| Counts as a reaction | A GIF reaction opens the post's conversation like an emoji one (`hasUserReactedToPost`) |

## KLIPY

[docs.klipy.com](https://docs.klipy.com): `GET https://api.klipy.com/api/v1/{app_key}/gifs/trending | search | recent/{customer_id}`, `POST …/gifs/share/{slug}`.

- **Key:** `EXPO_PUBLIC_KLIPY_API_KEY` (read as the literal `process.env.EXPO_PUBLIC_KLIPY_API_KEY`, which Metro inlines at export time). A public client key by design. Set it in the EAS **production** environment with `npm run release:set-klipy-key` (asks for the key, hidden); PR builds extend the production profile so they get it too. For local runs: `EXPO_PUBLIC_KLIPY_API_KEY=<key> npm run start:emulators`.
- **Without a key:** the GIF tab says "GIFs aren't set up yet" and emoji work as before. In the demo, and on the emulators without a key, the tab lists six built-in colour swatches ("Sample GIFs for testing", `src/lib/gif/klipyFixtures.ts`) so the flow can be tried offline. Demo always uses the swatches; the emulators use KLIPY when a key is set.
- **Safe for family use:** `content_filter=high`. Keyword and search blocks are configured in KLIPY's Partner Panel, not in the app.
- **Customer id:** `customer_id` is a SHA-256 of `angelia:klipy:<uid>` (`getKlipyCustomerId`), stable per person, never the uid or an email. It drives their Recents (`recent/{customer_id}`), which fill from the share trigger the picker sends when a GIF is picked (best effort).
- **KLIPY's integration rules:** requests and media loads go straight from the phone (no proxy of ours); results are shown in KLIPY's order (items that aren't GIFs or lack a WebP are skipped, nothing is reordered or filtered by us); the files are never stored or re-hosted (a reaction keeps only ids and URLs; expo-image's normal HTTP cache is the only copy on a phone); KLIPY content has its own tab; "Search KLIPY" is the search placeholder and "Powered by KLIPY" is shown.
- **Renditions:** `format_filter=webp`. Thumbnails and the picker grid use the small WebP (`file.sm.webp`), the full-size sheet the medium one (`file.md.webp`); expo-image plays animated WebP. Locale is the device region (lowercase country code).
- **Quota:** a Testing key allows 100 requests an hour; request Production access in the Partner Panel before release.

## Data model

New field `mediaReactions` on **posts** and on **conversation messages** (`posts/{postId}/messages/{id}`); not on private-note messages. Absent until someone reacts with a GIF (posts and messages made before it don't have it), so types are `mediaReactions?: MediaReactions` like `images?` and `tier?`.

```ts
mediaReactions: {
  'klipy:<providerId>': {
    kind: 'gif', source: 'klipy', providerId: string,
    previewUrl: string,   // small WebP
    fullUrl: string,      // larger WebP
    width: number, height: number,
    userIds: string[],
    reactedAt: Record<uid, number>,
  },
}
```

**Not stored in the existing `reactions` field:** version 1.0.10 renders any key there as text. Writes are `transaction.update(ref, { mediaReactions })` only (never the whole document), computed from the server copy by `toggleMediaReactionMap` (`src/lib/reaction/mediaReaction.ts`: toggle, the 20 cap, an entry nobody uses is dropped).

**Display trust:** rules can't loop over a map, so they don't check an entry's URLs. The app shows only entries whose `previewUrl`/`fullUrl` are `https` on `klipy.com` or a subdomain (or a built-in fixture swatch), so a hand-written reaction can't make other phones fetch an address of its choosing (`isDisplayableMediaReaction`).

Notification types: `PostReactionNotification` and `PostReactionInboxItem` (in `src/models/types.ts` and mirrored in `functions/src/index.ts`) gain `mediaKind: 'gif' | null`. Functions treat a missing `mediaKind` (older apps) as an emoji reaction.

## Firestore rules (`firestore.rules`)

| Rule | Change |
|---|---|
| Post: new dedicated update | A circle member, or a connection on a Daily Circle post (the same people who can react), may change **only** `mediaReactions` (`diff().affectedKeys().hasOnly(['mediaReactions'])`), which must be a map of at most 20 entries. **Widened** for that one field |
| Post: author update, emoji-reaction rules (member, connection), join-conversation rules (member, connection) | Now also require `mediaReactions` unchanged. **Narrowed**: before, these allowed it to change as an unlisted field (the author rule allowed any field) |
| Message: new dedicated update | A conversation participant (`canReadConversationMessage`) may change only `mediaReactions` (map, at most 20). **Widened** for that one field |
| Message: text edit, unsend-photo and emoji-reaction rules | Now require `mediaReactions` unchanged. **Narrowed** |
| Private-note messages: edit, unsend, participant reaction rules | Now require `mediaReactions` unchanged, so no GIF reactions in threads. **Narrowed** (no client writes it) |

Not checked by rules (they can't loop): that an entry only adds or removes the writer's own id, and the URLs. Same trust level as the existing `reactions` field.

Proven against the Firestore emulator under throwaway project ids (33 allow/deny cases, base rules vs these): only the intended rows differ; see the PR body.

## Older versions (1.0.10)

| Case | Result |
|---|---|
| 1.0.10 opens a post or message with `mediaReactions` | Ignores the field (the post listener spreads the document; nothing reads it). Nothing breaks, GIF reactions aren't shown |
| 1.0.10 adds or removes an emoji reaction | Its writes are field-scoped (`reactions` only: `addReactionToPost`, `toggleMessageReaction` transactions), so `mediaReactions` survives. Rules still allow them (the emoji rules only add "`mediaReactions` unchanged", which a field-scoped write satisfies) |
| 1.0.10 edits a post / message / joins the conversation | Same: partial writes, allowed as before |
| 1.0.10 receives the Host push | "Riley reacted with a GIF" is the new text for everyone (it's built on the server); the `emoji` field is `🖼️` so a 1.0.10 inbox reads it as a normal reaction |
| A GIF reaction counts as "reacted" | Only on the new version; on 1.0.10 a person whose only reaction is a GIF isn't let into the conversation from that device (they can pick an emoji) |

## Client

| File | Role |
|---|---|
| `src/lib/reaction/mediaReaction.ts` | Key building, toggle with the 20 cap, display trust, ordering (pure, tested) |
| `src/lib/gif/klipy.ts` | URL builders and response mapping (pure, tested); `klipyFixtures.ts`: the offline swatches |
| `src/lib/gif/klipyClient.ts` | The key, the provider choice (`klipy` / `fixtures` / `unavailable`), hashed customer id, fetch and share trigger |
| `src/components/gif/GifPickerPanel.tsx` | The GIF tab: search, trending, recents, states, attribution |
| `src/components/gif/MediaReactionRow.tsx`, `MediaReactionSheet.tsx`, `GifImage.tsx` | The thumbnail row, the long-press sheet, the Reduce-Motion-aware image |
| `src/components/EmojiPicker.tsx` | `onSelectGif` + `initialTab` add the tab bar |
| `src/components/conversation/QuickReactionSheet.tsx`, `MessageReactionRow.tsx`, `ConversationMessage.tsx` | "Add a GIF", the row under a message's chips |
| `src/hooks/useMessageActions.ts` | `handleSelectGif`, `toggleMediaReaction`, the preview state |
| `src/store/actions/postActions.ts` → `togglePostMediaReaction`, `conversationActions.ts` → `toggleConversationMessageMediaReaction` | Optimistic toggle, write, revert, notification |
| `src/services/firebase/firestore.ts` → `togglePostMediaReaction`, `toggleMessageMediaReaction` | The transactions |
| `src/app/(protected)/post/[id].tsx`, `feed.tsx`, `conversation.tsx` | Wiring |
| `functions/src/index.ts` | `mediaKind` on the reaction notification, push text |
| `scripts/setKlipyKey.sh` (`npm run release:set-klipy-key`) | Saves the key as the EAS production variable |

## Deploy

1. `firestore.rules` and Cloud Functions (the release workflow deploys both when they changed). Deploy before the app reaches people: the GIF write needs the new rule's cap and the push text needs the function.
2. The key: `npm run release:set-klipy-key` (see `apps/mobile/RELEASE_TASKS.md`).

## Not built (phase 1)

GIF reactions on private-note messages; GIFs in the feed's post-card reaction stack (post detail and messages only); stickers, clips, memes; sending GIFs as messages (messages already take GIFs as photos); a "report this GIF" action (KLIPY has a report endpoint); the KLIPY logo asset (text attribution only).
