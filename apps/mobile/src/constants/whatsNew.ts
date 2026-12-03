import type { WhatsNewRelease } from '../models/types';

// ─── WHAT'S NEW, PER APP VERSION ─────────────────────────────────────────────
//
// One release per app version, newest first. Add the entry in the same PR that bumps
// `version` in app.config.js and `APP_VERSION` in src/models/constants.ts: the release
// workflow stops a new version that has no entry here (`npm run release:check-whats-new`).
//
// Rules:
// - Write it as a product release, for the person using the app: an entry is something new
//   they can now do. Something that existed and now works properly is a fix, not an entry.
// - At most 5 entries per release; draw them from BETA_UPDATE_NOTES.txt. Describe what's new
//   about it, not how to use the basics (skip "tap to see it full screen").
// - Only what reaches people with this version: anything already shipped over the air (the
//   "Shipped over the air" list in BETA_UPDATE_NOTES.txt) is not new to them, so it's left out.
// - Fixes go in one last entry, emoji 🔧 (or 🐛), titled "Fixes". Polish only gets its own
//   entry (✨) when it's big enough to stand on its own.
// - `showModal` decides whether the "What's new" modal fires for the release. The history
//   in Account lists every release. After public launch, only x.Y.0 releases set it
//   (patches are `showModal: false`).
// - Someone who skipped versions sees the unseen ones combined (newest 3 releases, dated
//   within 90 days, 5 entries), and new accounts see nothing: see
//   src/lib/whatsNew/whatsNew.utils.ts and apps/mobile/docs/release-process.md.
//
// Keep this file free of React Native imports: the release check runs it with tsx.
// ─────────────────────────────────────────────────────────────────────────────

export const WHATS_NEW: WhatsNewRelease[] = [
  {
    version: '1.0.10',
    date: '2026-12-02',
    showModal: true,
    entries: [
      {
        emoji: '📷',
        title: 'Photos and GIFs in messages',
        description: 'Share up to 5 at once in conversations and private notes, swipe through them full screen, and unsend any one you change your mind about.',
      },
      {
        emoji: '💬',
        title: 'One menu for every message',
        description: 'Long-press a message (or tap ⋯) to reply, react, edit or delete, and see everyone who reacted.',
      },
      {
        emoji: '😂',
        title: 'More ways to react',
        description: 'Set your skin tone in Account or the emoji picker, see everyone\'s tones in one bubble, and try new quick picks like 😂 and ❓.',
      },
      {
        emoji: '🔧',
        title: 'Fixes',
        description: 'Circle invite links open properly with a preview of the Circle, notifications take you to the right place, unread activity stays unread, your feed opens at the top, and GIFs stay animated.',
      },
    ],
  },
];
