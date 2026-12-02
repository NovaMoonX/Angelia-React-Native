import type { WhatsNewRelease } from '../models/types';

// ─── WHAT'S NEW, PER APP VERSION ─────────────────────────────────────────────
//
// One release per app version, newest first. Add the entry in the same PR that bumps
// `version` in app.config.js and `APP_VERSION` in src/models/constants.ts: the release
// workflow stops a new version that has no entry here (`npm run release:check-whats-new`).
//
// Rules:
// - At most 5 entries per release; draw them from BETA_UPDATE_NOTES.txt.
// - Bug fixes never get their own entry: at most one "Fixes and polish" line.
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
        emoji: '💬',
        title: 'One message menu for everything',
        description: 'Long-press a message or tap ⋯ to reply, react, edit, or delete without hunting for separate gestures.',
      },
      {
        emoji: '😍',
        title: 'Reactions on replies',
        description: 'You can now react directly to conversation replies and private-note thread replies with instant feedback.',
      },
      {
        emoji: '👀',
        title: 'See who reacted',
        description: 'Reaction chips now show the people behind each emoji, so thread energy is easier to read at a glance.',
      },
      {
        emoji: '🧑‍🚀',
        title: 'Tap avatars for profiles',
        description: 'Tapping another participant avatar in message threads now opens their profile modal.',
      },
    ],
  },
];
