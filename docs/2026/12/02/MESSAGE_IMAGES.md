# Photos and GIFs in Messages

Branch: `feature/message-images-gifs` (stacked on #92). Testing: [apps/mobile/TESTING.md → Feature 12](../../../../apps/mobile/TESTING.md#feature-12-photos-and-gifs-in-messages).

## Overview

| Area | What it does |
|---|---|
| Sending | Up to 5 photos or GIFs per conversation message or private-note reply, with or without text |
| Showing | 1 photo at its shape (max 260pt tall, cropped past 1:2 / 2:1); 2–5 in a grid; tap for full screen, long-press for the message menu |
| Bursts | Top-level messages one person sends within 5 minutes draw as one burst (name and avatar once) |
| Unsending | The author can remove any one photo from their own message (full screen → Unsend) without deleting the message; the file is deleted too. If it is the only content (no text, one photo) the app offers to delete the message instead |
| Deleting | Deleting a message deletes its files. Deleting a post deletes everything under `posts/{postId}/` right away (`onPostMarkedForDeletion`); expiry and circle deletion do it in the nightly jobs, which keep the documents and retry if the files fail to delete |
| GIF posts | GIFs skip JPEG compression so they stay animated |

## Data model

`Message.images?: MessageImage[]` (absent for text-only), each `{ url, storagePath, width, height, mimeType }`. `text` may be `''` when there are images.

Storage paths (inside the post's folder, so `deletePostWithMedia` removes them on author delete, expiry and circle delete):
- conversation: `posts/{postId}/messages/{uploaderId}/{id}.{ext}`
- private-note thread: `posts/{postId}/privateNotes/{noteId}/{uploaderId}/{id}.{ext}`

## Access rules

| Who | Conversation photos | Private-note photos |
|---|---|---|
| Upload | Your own folder, if you can read the conversation (circle members, the author's connections, the author) | Your own folder, if you're one of the note's two participants |
| Read | The same readers | The two participants |
| Delete | The uploader | The uploader |
| Limits | `image/*`, under 15 MB | `image/*`, under 15 MB |
| Unsend one photo | The message author (Firestore update only; Storage delete is the uploader) | The message author |

Firestore: on create `images` is a list of at most 5, each a Firebase Storage URL and path inside this post's folder with an `image/*` type (so readers' devices never load other hosts, and every file is deleted with the post); the only update that can change `images` is the message author shrinking it to a strict subset (fewer entries, every remaining entry already stored, every other field unchanged: nothing added or replaced; a photo-only message keeps at least one photo, so emptying it means deleting the message). Text edits and reaction toggles keep it as is. If the Storage delete after an unsend fails (offline, app closed), the file stays reachable by its URL until the post is deleted.

**Where access is really enforced.** A download URL carries a token that bypasses the Storage read rules: anyone holding the URL can load the file. The Storage read rules only gate `getDownloadURL`. The real boundary is the Firestore read of the message that holds the URL (circle members and connections for conversations, the two participants for private notes). Removing someone from a circle stops them reading new messages, but a URL they already had keeps working until the file is deleted.

## Client

| File | Role |
|---|---|
| `src/lib/message/messageImageUpload.ts` | Validate, compress (not GIFs), upload, clean up on failure |
| `src/services/firebase/storage.ts` → `uploadMessageImage`, `deleteMessageImages` | Storage calls (`putFile`, works with the emulator) |
| `src/store/actions/conversationActions.ts`, `privateNoteThreadActions.ts` | Optimistic message with local files → upload → write → swap in URLs; delete removes files |
| `removeConversationMessageImage`, `removePrivateNoteThreadMessageImage` (the actions files) and `useMessageActions().removeImage` | Unsend one photo: optimistic, transaction by `storagePath`, then best-effort Storage delete; rejects `LAST_CONTENT` (no text, only photo) so the hook offers to delete the message |
| `src/hooks/useMessageImagePicker.ts`, `src/components/conversation/PendingImageStrip.tsx` | Picking and the composer strip |
| `src/components/conversation/MessageImages.tsx` | Layout, full screen, upload spinner |
| `src/lib/conversation/messageGrouping.ts` | The burst rule |
| `src/lib/media/gif.ts` | GIF type and URL helpers |
| `src/components/media/MediaGalleryViewer.tsx` | The shared full-screen, swipeable viewer (photos, GIFs, video, audio). Messages use it with Unsend; post cards, post detail and the composer preview use it through `toGalleryItems` (`src/lib/media/galleryItems.ts`) so a post's attachments swipe the same way |

Image-only notification previews read "📷 Photo" / "📷 N photos" (`buildMessagePreview`).

## Deploy

`firestore.rules` and `storage.rules` deploy with the release workflow (backend changes since the last deploy). No new Functions.
