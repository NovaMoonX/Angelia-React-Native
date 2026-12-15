# Message Drafts

Branch: `feature/message-drafts`. Testing: [apps/mobile/TESTING.md → Feature 22](../../../../apps/mobile/TESTING.md#feature-22-message-drafts). Narrative: [apps/mobile/BRANCH_NARRATIVE.md](../../../../apps/mobile/BRANCH_NARRATIVE.md).

## Overview

| Area | What it does |
|---|---|
| Keeping | Unsent text, a reply target and attached photos or GIFs in a conversation, a private note thread or the "new private note" sheet stay on the phone after leaving, closing the app or restarting it for an update |
| Showing | A small "Draft" tag marks every entry that leads to a composer holding a draft (post pills, note cards, "Send another note") |
| Clearing | A draft goes when it is sent, emptied, discarded (giving up an edit confirmation), its owner signs out, or its post or note is confirmed gone |
| Never | Nothing is written to Firestore. Nothing expires by age. Demo mode keeps none. An edit of a sent message is never a draft |

## Storage

AsyncStorage, one key per composer: `@angelia/message_draft_{userId}/{scope}` ([constants.ts](../../../../apps/mobile/src/models/constants.ts): `MESSAGE_DRAFT_KEY`, `MESSAGE_DRAFT_KEY_PREFIX`). The user id is in the key, so one account never sees another's drafts and sign-out removes everything under the user's prefix.

| Scope | Composer |
|---|---|
| `conversation/{postId}` | A post's conversation box |
| `note/{postId}/{noteId}` | One private note thread's reply box |
| `new_note/{postId}` | The "new private note to the Host" sheet |

Value: JSON `{ text, replyToId, images[], updatedAt }`. `updatedAt` is information only. On load, attachments whose files are gone from the phone (the picker's cache was cleaned) are dropped without a message; a draft left with nothing is removed.

## What clears a draft, and why

| Event | Why |
|---|---|
| Send (any composer) | The message is the person's now. The draft goes **at the moment of Send** (see below) |
| Emptying the box (text, then photos) | An empty composer is not a draft; the next save removes the key |
| Giving up an edit confirmation ("Edit this message instead?") | The person chose the edit over the draft |
| Sign-out | The phone may change hands. Every draft of that user is removed and saves for them are ignored until they sign in again (`allowUser`) |
| Post or note confirmed gone | The thread can't be written to any more; see the server-confirmed read |
| Deleting your own post | `deletePost` clears the post's drafts straight away |

Never by time. A draft saved weeks ago is still there.

## Offline send: why the draft clears before the write

Firestore queues a write made offline and **its promise does not settle until the server answers**. A composer that waited for `await dispatch(...).unwrap()` before clearing its draft would, offline, still hold the text; leaving the screen (or backgrounding) then saved that text back as a draft, and the person could send it a second time. So every composer does the same, in this order:

1. `beginSend()` from `useMessageDraft`: removes the stored draft at once.
2. Empty its own text (and attachments, reply target).
3. Dispatch the send. On failure, put the text back (only if the box is still empty), which saves it again.

This applies to the conversation, the private note thread **and the new private note sheet** ([PrivateNoteModal.tsx](../../../../apps/mobile/src/components/PrivateNoteModal.tsx)). Anything typed while a send is pending saves as usual. A rule for every future composer is in `.github/copilot-instructions.md` (Code style conventions, "Stored upload jobs and error copy").

## Server-confirmed "gone"

The store alone can't prove a post is gone: connection posts load after the person's own, and a Circle change reloads them. So [useClearDraftsWhenPostIsGone](../../../../apps/mobile/src/hooks/useMessageDraft.ts) acts only when the posts have loaded, the post isn't in the store, **and a direct read agrees** (`isConfirmedGone` in [draftStore.ts](../../../../apps/mobile/src/lib/drafts/draftStore.ts)):

- The server says it doesn't exist, or it carries `markedForDeletionAt` (deleted, waiting for the Function) → gone.
- `permission-denied` (removed from the Circle, no longer allowed to read) → gone.
- Offline, timeout, any other error → unknown; the draft stays.
- A post that exists keeps its drafts, even past its expiry.

Once gone, the store blocks saves for that user and post (`gonePosts`) so a screen unmounting can't write the draft back. That block is lifted by `allowPost` the next time the hook sees the post in the store (for example after being re-added to a Circle), and by sign-in.

## The "Draft" tag

[DraftTag.tsx](../../../../apps/mobile/src/components/DraftTag.tsx) is a 11pt pill that sits after an entry's label; screens read which scopes hold drafts through [useDraftScopes](../../../../apps/mobile/src/hooks/useDraftScopes.ts), which reloads on focus and when the store notifies. The store notifies only when a draft appears or is removed, not on every rewrite while typing.

- The tag is not an accessibility stop; the entry's label reads ", has a draft" (`withDraftLabel`, always a string so TalkBack drops it after sending).
- Where: post detail (Conversation, Private Note, Private Notes and "Your N notes" pills), the note cards on both Private Notes screens, and the "Send another note" button (inverted on the filled button). Not on the feed card.
- Narrow phones (window under 390pt): a pill that shows the tag gives up 4pt of side padding per side, and the Conversation, Private Note and Private Notes pills drop their leading icon (keeping the unread dot) so the label still fits. Past that the label ends in "…" and never overlaps the tag. Host's Private Notes pill reads "Private Notes" without its count beside the tag.

## Client file map

| File | Role |
|---|---|
| `src/lib/drafts/draftStore.ts` | Storage rules, scopes, gone logic, notifications (no React Native imports; node-tested) |
| `src/lib/drafts/index.ts` | Wires the store to AsyncStorage and expo-file-system |
| `src/hooks/useMessageDraft.ts` | Restore on entry, debounced save, save on leave/background, `beginSend`, `clearDraft`, `discardDraft`; `useClearDraftsWhenPostIsGone` |
| `src/hooks/useDraftScopes.ts` | Scopes with drafts for the tags |
| `src/components/DraftTag.tsx` | The tag and `withDraftLabel` |
| `src/app/(protected)/conversation.tsx`, `private-note-thread/[postId]/[noteId].tsx`, `src/components/PrivateNoteModal.tsx` | The three composers |
| `src/providers/AuthProvider.tsx` | Sign-out clearing, `allowUser` on sign-in |
| `src/store/actions/postActions.ts` | `deletePost` clears the post's drafts |

## Tests and deploy

`cd apps/mobile && npx tsx --test src/lib/drafts/__tests__/*.test.ts`. JavaScript only: ships over the air; no Functions, rules or index changes.
