# What's New, Per App Version

Branch: `feature/whats-new-per-version` (stacked on #93). Testing: [apps/mobile/TESTING.md → Feature 13](../../../../apps/mobile/TESTING.md#feature-13-whats-new-per-version). Process: [apps/mobile/docs/release-process.md → Telling people what changed](../../../../apps/mobile/docs/release-process.md).

## The pattern

| Change | How people hear about it |
|---|---|
| A PR with user-visible changes | Adds bullets to `BETA_UPDATE_NOTES.txt` (no modal) |
| A version bump | Boils the notes down into that version's `WHATS_NEW` release (≤5 entries written as a product release: new things people can do, then one `🔧 Fixes` entry); the modal shows once |
| A new gesture or flow | A contextual tip where it's used (like "Hold a message or tap ⋯…"), not (only) a modal entry |
| An over-the-air update | Ships quietly under the same version; its PR lists its bullets under "Shipped over the air" in the notes, and the next version's What's new leaves them out |
| After public launch | Only x.Y.0 releases set `showModal`; patches are history-only |

## Behaviour

- **Once per version, combined.** On launch the modal shows entries from every release newer than the last one this person saw and not newer than the installed app: the newest 3 such releases dated within 90 days, flattened newest first, deduped by title, max 5 entries.
- **New accounts see nothing** (created with the current version as seen). Seeded fixture accounts are marked up to date too.
- **Seen state is on the account**: `usersSecret/{uid}.lastSeenWhatsNewVersion` (owner-only; existing rules). A device that dismissed the last per-device modal (1.0.9's AsyncStorage key) counts as having seen 1.0.9.
- **History**: Account → What's new lists every release (including `showModal: false`).
- **Release check**: `npm run release:check-whats-new` fails a new version with no entry, a bad or stale date (older than 60 days or in the future), no entries or more than 5. It runs in PR builds, in the release workflow before anything deploys (new versions and every dry run), and in `release:check`.

## Files

| File | Role |
|---|---|
| `src/constants/whatsNew.ts` | `WHATS_NEW`, one release per version, with the rules |
| `src/lib/whatsNew/whatsNew.utils.ts` (+ tests) | `getUnseenWhatsNew`, the legacy migration, date formatting |
| `src/hooks/useFeedModals.ts` | Picks the modal (after onboarding) and saves the seen version |
| `src/components/WhatsNewModal.tsx`, `src/components/account/WhatsNewHistoryModal.tsx` | The modal and the history |
| `scripts/checkWhatsNew.ts` | The release check |
