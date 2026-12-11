# Linear replies

**Date:** 2026-12-11 · **Branch:** `feature/linear-replies` (on top of `fix/orphan-replies`) · **Ships:** over the air (1.0.10 update 2) plus a Cloud Functions deploy

## Overview

| Item | Detail |
| --- | --- |
| Before | A conversation was a tree: replies indented under their parent, two levels deep, thread lines connecting avatars. Replying to a third-level message showed "You can't reply to message this deep in the thread." |
| Now | One linear list in time order, like WhatsApp or Google Messages. A reply shows a small quote of the message it answers; there is no depth limit |
| Quote | Author name ("You" for your own), then one line of the message; "Photo" / "2 photos" when it has no text, with a small thumbnail of the first photo |
| Tap the quote | Scrolls to the original and tints it for about two seconds. A deleted original reads "Original message was deleted" and the quote does nothing when tapped |
| Bursts | A reply from the same person within 5 minutes of their previous message continues the burst (no repeated avatar or name); its quote stays visible |
| Reply push / inbox row | `comment_reply` carries the reply's `messageId`; a tap opens the conversation scrolled to that reply |
| Private-note threads | Unchanged: flat, rules force `parentId == null` |

## Data model

No migration. A reply still stores `parentId` (the message it answers), `rootId` and `grandparentId` (written by `resolveMessageLineage`, unchanged), so existing replies render linear with their quote and 1.0.10 phones keep showing replies nested.

The quote is **read live from the parent** and never copied into the reply, so a deleted message leaves nothing behind in the replies to it. A `parentId` that matches no message is a deleted original.

`comment_reply` notification (`CommentReplyNotification`, `CommentReplyInboxItem`) gains `messageId: string | null`, the reply's own id. `null` on notifications written by older app versions. The FCM data payload includes `messageId` only when set.

## Access for the follow-up "N replies" view

`getRepliesToMessage(messages, parentId)` in `src/lib/conversation/linearConversation.ts` returns the direct replies to a message in time order. The count and list need nothing beyond `parentId`.

## Client file map (`apps/mobile`)

| File | Role |
| --- | --- |
| `src/lib/conversation/linearConversation.ts` | Pure logic: time order, `resolveReplyQuote`, `getReplyQuoteLabel`, `buildConversationRows` (quote + burst flags per row), `getRepliesToMessage` |
| `src/lib/conversation/messageGrouping.ts` | `isMessageContinuation` no longer excludes replies |
| `src/components/conversation/ReplyQuoteBlock.tsx` | The quote UI |
| `src/components/conversation/ConversationMessage.tsx` | `quote`, `onPressQuote`, `isHighlighted` props (the highlight fades out) |
| `src/app/(protected)/conversation.tsx` | Linear list, scroll-to-message, `messageId` route param, no depth warning |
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
