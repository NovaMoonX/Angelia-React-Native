# Design & UX (mobile)

The design rules for Angelia's screens. Read the titles before building any visible change and check your own screens against them before review: `design-reviewer` measures every one of these, so a miss here comes back as a finding. Product, copy and code rules stay in `.github/copilot-instructions.md`; this file is only how screens look and sit. Each rule is a bold title and a line or two, so a reviewer can list the titles (`grep -n '^- \*\*' apps/mobile/docs/design-ux.md`) and read the ones that apply.

## Alignment

Misalignment is what people notice first, so it is measured, never eyeballed. "Lines up" means within 1pt; 2pt or more is a finding.

- **Picture guide lines down and across the screen; every edge sits on one.** Text in a list starts on one left edge, trailing controls (counts, chevrons, switches, ⋯) end on one right edge, and a row's detail line starts under its title, not under its avatar.
- **Text side by side shares a baseline.** Two `Text`s in one row (a bold count beside names, a name beside a timestamp) sit on the same baseline as the *first line* of the wrapping one. Give them one shared `lineHeight` and no per-`Text` `paddingTop`, or lay them out with `alignItems: 'baseline'`. Miss: the message menu's Reactions list drew the bold "12" a few points off the first line of names because each `Text` had its own `paddingTop` and `lineHeight`.
- **Numbers in a column line up on the right and use tabular figures.** Counts, times and amounts stacked down a list are right-aligned in a column sized for the widest value, with `fontVariant: ['tabular-nums']`, so the "2" of "2" sits under the "2" of "12". Miss: the same Reactions list left-aligned its counts.
- **Centre what the eye sees, not the box.** Emoji and icon glyphs don't fill their boxes: an emoji has side bearings, a filled circle has none. A row of mixed items is centred on its *ink* (equal space from the container's edge to the first and last drawn pixel), and a glyph in a round button is centred on its visible mass. Miss: the quick-reaction pill had about 33pt left of the first emoji and 26pt right of the add button, because the emoji sat in wider tap targets than the add button's circle. Miss: ✋ in the round skin-tone buttons looked off-centre because the glyph's palm sits left in its box; nudge it with a small `translateX` measured per platform.
- **A connector reaches what it connects.** A thread line, a timeline rail or a reply stub ends on the avatar, dot or card it points to (its edge or centre, whichever the design uses everywhere), never in the air. Derive its length from the same layout constants as the rows it joins, not a magic number. Miss: thread connector lines that stopped short of the reply's avatar.
- **A centred column centres every child.** In a column laid out centred (a preview card, an empty state, a sheet header), each child sits on the same centre line. Components with their own `alignSelf` (`Badge` defaults to `'flex-start'` for rows) override the parent: set `alignSelf: 'center'` there. Miss: the circle name badge sat left in the centred invite preview card.
- **Equal things get equal gaps.** Chips in a row, items in a pill, rows in a list and sections on a screen use one spacing each; a gap that differs from its siblings by 2pt or more reads as a mistake. Inner padding of a pill or card is the same on both sides.
- **A leading icon or emoji sits on its text's first line**, centred on that line's cap height, in a fixed-width slot so the text after it starts on one column in every row, whether the slot holds an emoji, an icon or nothing.
- **Glyph nudges are per platform.** Apple and Noto (Android) draw the same emoji with different side bearings, so measure an optical nudge on each and set it with `Platform.select`; never share one value. Miss: the iOS ✋ nudge put Android's hand 2–3dp right of centre.

## Fit

- **Phone width first, longest real content.** Every changed screen is checked on the iPhone 16 Pro simulator (402pt) with the longest names and texts the seed has (Alex's 12-name reaction). Nothing clips, overlaps or scrolls sideways; long names truncate with an ellipsis only where the full name is one tap away.
- **Wrapping keeps lines whole.** A wrapped line never leaves one short word alone under a long line where a shorter label would fit; an icon that belongs to text stays on its last word's line; a date or "+10" never splits.
- **A row of choices fits its container.** A single-line row (quick reactions, chips, tabs) is sized to the container's measured width: shrink items to a floor, then show fewer rather than scroll with the last item half hidden. Check it with the most items it can hold, on the narrowest phone. Miss: adding ❓ made 8 quick reactions + add about 9pt wider than the pill, so the row ran off to the right.
- **Grouping keeps every item's controls.** When items are grouped (a burst of messages under one name, stacked notifications), each item keeps every visible control it has alone: its add-reaction button, its ⋯ menu, its reply. Grouping may drop repeated identity (avatar, name, time), never an action. Long-press is a shortcut, never the only way to an action. A repeated control sits in one column across the group (a burst's ⋯ buttons share the first message's right-edge column, level with each message's first line).
- **A stand-in for other content covers every kind of that content.** A reply quote, a notification or inbox preview, a share card: each is designed for everything the original can hold, alone and mixed: text, one photo, several photos, a GIF, a sticker, a video, a voice note, a deleted original, text with media. Each case also says what a tap does (the quote's tap goes to the original, and a deleted one says so). Miss: #107's quote read "Photo" for a GIF and had no wording for several attachments.
- **Large text doesn't break the layout.** At the largest standard Dynamic Type / font scale, text wraps and rows grow instead of clipping, and tap targets stay reachable.
- **Emoji text gets an explicit `lineHeight`.** Without one, iOS sizes the line for the text font and clips the taller emoji glyph at large Dynamic Type sizes (reaction chips showed half an emoji). Emoji inside a fixed-size circle (avatars, badges) use `allowFontScaling={false}`.
- **A scrolling list in a sheet shows that it scrolls.** Its max height is not a whole number of rows, so a part row peeks out, and the scroll indicator shows (`persistentScrollbar` on Android, `flashScrollIndicators()` on open for iOS). Miss: the message menu's Reactions list cut exactly after six rows and hid the rest.
- **Bottom content clears the home bar and keyboard.** `useSafeAreaInsets()` for bottom padding and `ModalKeyboardView` for sheets with inputs (`.github/copilot-instructions.md` "Safe area insets" and "bottom-sheet modal keyboard handling").

## Both platforms, both themes

- **iOS and Android are both checked, and emoji are judged on each.** Android draws emoji with Noto Color Emoji, whose size and side bearings differ from Apple's, so an emoji row centred on iOS can be off on Android; fonts, line heights, shadows and ripple differ too.
- **Light and dark.** The theme follows the system (`ThemeProvider`); every new colour comes from `constants/theme.ts`, and text keeps at least 4.5:1 contrast on its own background in both themes (borders and hairlines must still show in dark).
- **Tinted surfaces keep text neutral.** A notice, banner or badge on a light tint uses theme text colours (foreground, muted), not the tint's own hue: sky-blue text on a pale sky-blue card is about 2.5:1 and tiring to read. Carry the accent in one small element instead (an icon in a tinted circle, a left rule), and never put an emoji that shares the tint's colours on it (a yellow ✨ on pale blue). Miss: the Notifications screen's "New notification controls" card.

## Weight and calm

- **One primary per screen or sheet.** The main action is the one filled button; everything else is quieter. Destructive actions are red and confirmed (`.github/copilot-instructions.md` "Confirming destructive actions").
- **An icon or an emoji, not both** (`.github/copilot-instructions.md` "Icon + emoji: no duplicates").
- **Tap targets are at least 44pt (iOS) / 48dp (Android)**, even when the drawn mark is smaller (`hitSlop` or padding), and neighbouring targets don't overlap.
- **Every state is designed:** loading (skeletons the shape of the content), empty (warm, with the next step), error (says what happened and what to do), pressed and disabled.
- **Indicators point where the content is.** A "new" pill, unread badge or arrow says which way the thing is (above ↑, below ↓, one indicator per direction when both apply) and goes away once the thing is on screen; it never points at something already visible. Miss: the feed's "1 new post ↑" showed while the feed was at the top with that post in view.

## How to measure

- Screenshots: `.claude/skills/pr-wrap-up/tools/qa-run.sh`. iOS screenshots are 3 px per point on the iPhone 16 Pro simulator; Android's are pixels (`adb shell wm density` ÷ 160 = px per dp).
- Insets, gaps, baselines and connector ends: `python3 .claude/skills/pr-wrap-up/tools/ink.py <png> <x> <y> <w> <h>` prints where ink starts and stops in a region, in points, with the gaps between drawn things. For a pill, crop a thin band through its middle (rounded ends curve away above and below) and compare the first and last gaps. For baselines, crop a capital or digit from each `Text` and compare tops: same font size and same top means same baseline.
- Zoom to look: `sips -c <h> <w> --cropOffset <y> <x> in.png --out crop.png` then `sips -Z 1200 crop.png`.
- Element boxes: `maestro --device <id> hierarchy` gives each element's bounds. Android reports every view; iOS merges a `Pressable` row into one accessibility element, so measure inside it from pixels.
