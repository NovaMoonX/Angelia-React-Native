# Emoji Reactions: Skin Tones, Defaults and Scaling

Branch: `feature/emoji-reactions-skin-tones` (stacked on `fix/section-1-core-bug-fixes`, #84). Testing: [apps/mobile/TESTING.md → Feature 11](../../../../apps/mobile/TESTING.md#feature-11-emoji-reactions-skin-tones-and-scaling). Branch notes: [apps/mobile/BETA_UPDATE_NOTES.txt](../../../../apps/mobile/BETA_UPDATE_NOTES.txt).

## Overview

| Area | What changed |
|---|---|
| Defaults | 😂 joins every picker's defaults (`COMMON_EMOJIS`). The message menu's quick row uses `MESSAGE_QUICK_REACTIONS`: ❤️ 😂 👍 👎 ‼️ ❓ 😮 😢 🎉 (up to 8, minus ones you've used) |
| Skin tone setting | One app-wide tone per person, set in Account → Emoji skin tone or from the picker's ✋ button |
| Picker | Toned grid, long-press for a one-off tone, toned search, pasted-emoji tone choice, stays above the keyboard |
| Scaling | Short chip labels ("You, Sam O. +10"), compact chips with counts from 6 kinds of emoji, a Reactions list with everyone's names in the message menu |
| One pill per emoji | Skin tones of one emoji share a pill (👍 + 👍🏾 + 👍🏿), like Slack |
| Long-press | Long-pressing a message, a reaction chip, the add-reaction button or an avatar opens the message menu |

## How the skin tone is respected

The tone is a **preference for choosing emoji, not a filter on how emoji are displayed.**

- **Stored once, privately:** `usersSecret/{uid}.emojiSkinTone`: `'light' | 'medium-light' | 'medium' | 'medium-dark' | 'dark' | null` (`null` = the default yellow). Owner-only, like the rest of `usersSecret`. Existing users have no field; the app reads it as `null`.
- **Applied when you pick:** quick rows, defaults and the picker grid insert your tone's modifier into any emoji that takes one (✋ → ✋🏾). Emoji without skin tones are unchanged.
- **Saved as the exact emoji:** a reaction is stored under the full emoji string (`reactions['👍🏾'] = [uid…]`).
- **Past reactions don't change:** changing your tone affects only reactions you add from then on. Reactions you already left keep the tone you picked at the time, and other people's reactions always show in the tone they chose. Your setting never recolours anyone else's emoji.
- **One pill per emoji, like Slack:** 👍, 👍🏾 and 👍🏿 share a pill that counts each person once. The pill shows your own variant if you reacted; otherwise the most-used one (ties: your tone, then the untoned emoji, then a fixed order, so every device shows the same). The menu's Reactions list combines them the same way.
- **Tapping a pill:** removes your reaction if you're in it (whatever tone you used), otherwise adds the emoji **in your tone**. Picking another tone of an emoji you already used switches your reaction rather than adding a second one.
- **One-off tones:** long-press an emoji in the picker to choose a tone for that reaction only; your default stays the same.
- **Pasted or searched toned emoji:** search ignores tone, so 👍🏿 finds 👍 (shown in your tone). When the pasted tone differs from yours, you choose "As pasted" or "Your tone", and "Make ✋🏿 my default skin tone" saves the pasted tone as your setting.

## Data model

| Path | Field | Type | Notes |
|---|---|---|---|
| `usersSecret/{uid}` | `emojiSkinTone` | `EmojiSkinTone \| null` | New. Written by `updateEmojiSkinTone` (client). No rules change: owners already write their own `usersSecret` doc |
| `posts/{postId}/messages/{id}` | `reactions` | `Record<emoji, uid[]>` | Unchanged; toned emoji are just different keys |

No Cloud Function or index changes.

## Client file map

| File | Role |
|---|---|
| `src/lib/emoji/skinTone.ts` | Tone options, modifier-base ranges, `applySkinTone`, `stripSkinTone`, `getSkinTone`, `supportsSkinTone`, `emojiMatchKey` |
| `src/store/actions/userActions.ts` → `saveEmojiSkinTone` | Optimistic save with rollback and demo-mode handling |
| `src/store/slices/usersSlice.ts` → `selectEmojiSkinTone` | Current user's tone |
| `src/components/EmojiPicker.tsx` | Tone button and row, toned grid, variant strip, toned search, pasted-tone choice, keyboard offset |
| `src/components/account/AccountTab.tsx` | Account → Emoji skin tone card |
| `src/lib/reaction/reaction.utils.ts` → `groupReactionsBySkinTone`, `src/lib/message/messageReaction.utils.ts` → `toggleMessageReactionMap` | One group per emoji across tones; toggle that switches tones; toned defaults and suggestions. `firestore.ts` reuses the same toggle in its transactions |
| `src/components/ReactionDisplay.tsx`, `src/components/conversation/MessageReactionRow.tsx` | Short labels, compact chips, long-press |
| `src/components/conversation/MessageActionSheet.tsx` | Quick row and Reactions list |

## Deploy

App release only. Nothing to deploy on the backend.

## Manual test

See [TESTING.md → Feature 11](../../../../apps/mobile/TESTING.md#feature-11-emoji-reactions-skin-tones-and-scaling). Fixture data: `npm run seed -- --scope reactions-scale` (see `apps/mobile/SEEDING.md`).
