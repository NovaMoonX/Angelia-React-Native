# Inbox startup prune race (unread activity silently marked read)

**Date:** 2026-12-02 · **Branch:** `fix/inbox-startup-prune-race` (stacked on `claude/fervent-knuth-g6g5wq`)

## Overview

| Item | Detail |
| --- | --- |
| Symptom | Unread inbox activity (private note replies, reactions, new posts, messages) could disappear on app launch without the user opening it |
| Root cause | `useDataListenerRealtimeData` filtered each inbox snapshot against the posts/circles currently in Redux and **wrote `readAt`** for every item whose post/circle was missing. At startup those lists fill incrementally (own posts, then one query per connection's Daily Circle; circles and connection circles separately), and the first inbox snapshot often arrives from cache before any of it. "Not loaded yet" was treated as "deleted", and the write is permanent |
| Secondary issue | The inbox listener was torn down and re-created on every `posts`/`channels` change (every reaction, every post) because the filter lived inside the snapshot callback |
| Fix | Subscribe once per user; keep raw items in local state; derive the visible list in a separate effect. Filtering is **display-only** — the client never writes `readAt` based on in-memory absence |

## Why removing the client write is safe

Deleted content is already cleaned up server-side, and nothing on the server reads `readAt`:

| Server function | Cleans inbox items for |
| --- | --- |
| `onPostMarkedForDeletion` | a post the author deletes (soft delete), immediately |
| `deleteExpiredPosts` → `deletePostWithMedia` | expired posts (Daily 14 days, Custom 90 days) |
| `deleteMarkedChannels` | deleted circles and all their posts |

The only items the old client write still "handled" were ones whose post/circle the user can no longer see (left a circle, removed a connection). Those remain hidden in the UI exactly as before; they simply stay unread in Firestore, which nothing reads, and age out of the 100-item inbox query.

Alternatives considered: explicit "fully loaded" flags across connections → connection circles → per-circle post queries (fragile, many moving parts), or confirming each candidate with a Firestore `getDoc` before writing (post read rules deny reads of missing docs, so "gone" and "no access" look the same — it cannot confirm deletion reliably). Neither is needed given the server cleanup.

## Client file map

- `src/hooks/dataListeners/useDataListenerRealtimeData.ts` — inbox subscription split into subscribe-once + display filter effect; `markUserInboxItemsRead` no longer called here
- `src/lib/userInbox/userInbox.utils.ts` — `partitionUserInboxItems` → `filterVisibleUserInboxItems` (returns only the visible items; documented as display-only)

No Cloud Functions, rules, or index changes — nothing to deploy.

## Manual test

See `apps/mobile/TESTING.md` → Feature 8.
