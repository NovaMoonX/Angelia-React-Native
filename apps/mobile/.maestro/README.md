# Maestro flows

Device flows for verifying changes on the iOS simulator and Android emulator against the seeded
emulators (see `../SEEDING.md`). Install Maestro with `brew install mobile-dev-inc/tap/maestro`.

| Flow | What it does |
| --- | --- |
| `sign-in.yaml` | Signs a fixture account in from the welcome screen (`-e EMAIL=alex@angelia.test`) and clears first-run overlays |
| `dismiss-overlays.yaml` | Clears system prompts, the dev-client sheet, the tour and the What's new modal so nothing covers a screenshot |
| `open-latest-notification.yaml` | Pulls down Notification Center and swipes the newest notification open (taps a push the way a person does) |
| `confirm-open-link.yaml` | Accepts iOS's "Open in Angelia?" prompt after `xcrun simctl openurl` |

`push/*.apns` are the payloads `sendAppNotification` builds, pointed at the seeded fixtures, for
`xcrun simctl push <udid> com.angelia.app push/private-note-reply.apns`. `stale-badge.apns` is the
new-post push with a wrong `aps.badge` (7): the app should put the badge back to its unread count
the next time it comes to the foreground.

Reach a screen directly with a deep link: `xcrun simctl openurl <udid> "angelia://conversation?postId=fixture-post-alex-snow"`
(Android: `adb shell am start -a android.intent.action.VIEW -d "<url>" com.angelia.app`).

Before taking screenshots, turn off the dev client's floating **Tools** button (dev menu → Tools button):
it sits over the notification bell.

The wrapper scripts in `.claude/skills/pr-wrap-up/tools/` run these with a re-seed and a cold launch, and publish screenshots.
