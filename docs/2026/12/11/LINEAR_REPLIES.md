# Linear replies

**Date:** 2026-12-11 · **Branch:** `feature/linear-replies` (on top of `fix/orphan-replies`) · **Ships:** over the air (1.0.10 update 2) plus a Cloud Functions deploy

## Overview

| Item | Detail |
| --- | --- |
| Before | A conversation was a tree: replies indented under their parent, two levels deep, thread lines connecting avatars. Replying to a third-level message showed "You can't reply to message this deep in the thread." |
| Now | One linear list in time order, like WhatsApp or Google Messages. A reply shows a small quote of the message it answers; there is no depth limit |
| Quote | Author name ("You" for your own), then one line of the message; with no text, what it holds ("Photo", "3 photos", "GIF", "2 photos and a GIF"). A small thumbnail of the first photo or GIF sits on the right edge, with one badge ("+2" for more items, "GIF" for a lone GIF). See "What a quote shows" |
| Tap the quote | Scrolls to the original and tints it for about two seconds. A deleted original reads "Original message was deleted"; tapping it shows a toast, "The original message was deleted". If the original can't be found or scrolled to, a toast says "Couldn't find that message" |
| Bursts | A reply from the same person within 5 minutes of their previous message continues the burst (no repeated avatar or name); its quote stays visible. Every message in a burst has its own add-reaction button under its text (never only the last), labelled with its message for screen readers ("Add a reaction to: That is more like a postcard…"); the burst's one ⋯ (beside the name) is the first message's menu, and long-press opens any message's own menu |
| Reply push / inbox row | `comment_reply` carries the reply's `messageId`; a tap opens the conversation scrolled to that reply |
| Private-note threads | Unchanged: flat, rules force `parentId == null` |

## What a quote shows

A message holds text and `images` (photos and GIFs, each with a `mimeType`). Nothing else: there is no video or voice in messages today, so the quote must gain a case for each when messages gain those types (`describeQuoteMedia`, `getQuoteThumbnailBadge` and the thumbnail in `ReplyQuoteBlock`).

| The original holds | Quote line | Thumbnail (right edge, 32pt) | Screen reader says |
| --- | --- | --- | --- |
| Text only | The text, one line | None | Reply to Sam: Dinner at 7. Show the original message |
| One photo | Photo | The photo | Reply to Sam: Photo. Show the original message |
| Several photos | 3 photos | The first photo, badge "+2" | Reply to Sam: 3 photos. Show the original message |
| One GIF | GIF | First frame of the GIF, badge "GIF" | Reply to Sam: GIF. Show the original message |
| Several GIFs | 3 GIFs | First frame, badge "+2" | Reply to Sam: 3 GIFs. Show the original message |
| Photos and GIFs | 2 photos and a GIF; A photo and 2 GIFs | The first item in send order (a GIF as a still), badge "+N" | Reply to Sam: 2 photos and a GIF. Show the original message |
| Text and media | The text, one line | The first item with its badge | Reply to Sam: Look at this, with a photo. Show the original message |
| Deleted | Original message was deleted | None | Original message was deleted |

- **One badge.** "+N" counts the items beyond the thumbnail; a lone GIF gets "GIF". A GIF that is first in a group shows "+N", and the line names the GIFs ("2 photos and a GIF").
- **GIFs don't animate in a quote.** The thumbnail uses `autoplay={false}`, so it is the first frame; the full GIF plays in the message itself. A quote in every reply would otherwise run several animations at once.
- **Stickers.** A transparent PNG or WebP sticker can't be told from a photo: stills are re-encoded as JPEG on upload (a PNG or WebP only stays if that fails), the type says nothing about transparency, and nothing else on the message does. So a sticker reads as a photo and is cropped like one.
- **GIF reactions are not content.** A KLIPY GIF reaction (`mediaReactions`, #109) is a reaction on the message, not something the message holds: it isn't in `images`, only KLIPY's id and slug are stored (never a file URL), and a quote doesn't show it. Reacting to a message with a GIF changes nothing in the quotes of its replies.
- **A number and its noun stay together.** "3 photos", "a GIF" and "2 GIFs" use non-breaking spaces, so a wrapped quote never leaves "3" alone on a line.
- **Words.** Text always wins the line; media is named only when there is no text. Counts and nouns come from `describeQuoteMedia`, the badge from `getQuoteThumbnailBadge`, the spoken label from `getReplyQuoteAccessibilityLabel` (all in `linearConversation.ts`, with a test per row above).

## Tapping a quote

Every message of a post is in the list (`subscribeToMessages` has no page limit and orders by time), so an original is either a row or gone. A tap never does nothing:

| State | Result |
| --- | --- |
| Original is a row | Scroll to it (`scrollToIndex`, which FlashList can do for rows that aren't drawn yet) and tint it |
| Original was deleted | Toast: "The original message was deleted" |
| Quote says the original exists but the row isn't there, or the list can't scroll to it after a retry | Toast: "Couldn't find that message" |

If messages are ever paginated, `scrollToMessage` is where to load older pages until the original is found before falling back to the toast.

## Data model

No migration. A reply still stores `parentId` (the message it answers), `rootId` and `grandparentId` (written by `resolveMessageLineage`, unchanged), so existing replies render linear with their quote and 1.0.10 phones keep showing replies nested.

The quote is **read live from the parent** and never copied into the reply, so a deleted message leaves nothing behind in the replies to it. A `parentId` that matches no message is a deleted original.

`comment_reply` notification (`CommentReplyNotification`, `CommentReplyInboxItem`) gains `messageId: string | null`, the reply's own id. `null` on notifications written by older app versions. The FCM data payload includes `messageId` only when set.

## Access for the follow-up "N replies" view

`getRepliesToMessage(messages, parentId)` in `src/lib/conversation/linearConversation.ts` returns the direct replies to a message in time order. The count and list need nothing beyond `parentId`.

## Client file map (`apps/mobile`)

| File | Role |
| --- | --- |
| `src/lib/conversation/linearConversation.ts` | Pure logic: time order, `resolveReplyQuote`, the quote's label, media phrase, thumbnail badge and spoken label, `buildConversationRows` (quote + burst flags per row), `getRepliesToMessage` |
| `src/lib/conversation/messageGrouping.ts` | `isMessageContinuation` no longer excludes replies |
| `src/components/conversation/ReplyQuoteBlock.tsx` | The quote UI: line, thumbnail (still frame for a GIF) and badge |
| `src/components/conversation/ConversationMessage.tsx` | `quote`, `onPressQuote`, `isHighlighted` props (the highlight fades out) |
| `src/app/(protected)/conversation.tsx` | Linear list, scroll-to-message (toasts when the original is deleted or can't be found), `messageId` route param, no depth warning |
| `src/hooks/useMessageActions.ts` | `canReplyToMessage` removed: Reply is always offered in a conversation |
| `src/lib/notification/notificationRouting.ts`, `src/lib/userInbox/userInbox.utils.ts` | Pass `messageId` to the conversation route |
| `src/store/actions/conversationActions.ts` | Writes `messageId` on the reply notification |
| `src/models/types.ts`, `functions/src/index.ts` | `messageId` on the notification, inbox item and push payload (kept in sync) |
| `scripts/seeds/activity.ts` | Seeded replies: three levels deep, to a photo, to a GIF-only message, carrying a photo, in a burst, to a deleted message; a reply notification |

`buildConversationThread` (from `fix/orphan-replies`) is removed: a flat sorted list needs no re-parenting, and a reply to a deleted message simply stays in place.

## Older versions (1.0.10)

| Case | What 1.0.10 shows |
| --- | --- |
| A reply written by the new version | Nested under its parent, as before: `parentId`, `rootId` and `grandparentId` are written the same way |
| A reply to a message that is already a reply to a reply (new only) | Drawn at the deepest indent with thread lines; it can't be replied to from 1.0.10 (the depth wall stays there) |
| A reply whose parent was deleted | Visible with the OTA from `fix/orphan-replies`, else missing, as today |
| `comment_reply` push (extra `messageId`) | Ignored; opens the conversation at the bottom, as before |
| Old push or inbox row (no `messageId`) opened on the new version | Opens the conversation at the bottom, as before |
| Rules | Unchanged |

## Deploy

1. Deploy Cloud Functions (`messageId` in the push payload and inbox item). Old clients and old docs keep working: the payload only adds a key, and `messageId` falls back to `null`.
2. Ship the app over the air.

## Manual tests

See `apps/mobile/TESTING.md` (Conversation, linear replies) and `apps/mobile/NOTIFICATION_TESTING.md` Scenario H.
