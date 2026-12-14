// Run with: npx tsx --test src/lib/message/__tests__/quickReactionOptions.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MESSAGE_QUICK_REACTIONS } from '../../../models/constants';
import { getQuickReactionOptions } from '../messageReaction.utils';

const emojis = (options: ReturnType<typeof getQuickReactionOptions>) => options.map((option) => option.emoji);

describe('getQuickReactionOptions', () => {
  it('is the fixed row, in a fixed order', () => {
    assert.deepEqual(MESSAGE_QUICK_REACTIONS, ['❤️', '👍', '👎', '‼️', '❓', '😮']);
    assert.deepEqual(emojis(getQuickReactionOptions({ reactions: {}, currentUserId: 'me' })), MESSAGE_QUICK_REACTIONS);
  });

  it('does not reorder for what is already on the message', () => {
    const reactions = { '😮': ['a', 'b', 'c'], '🎉': ['a'], '👎': ['b'] };
    const options = getQuickReactionOptions({ reactions, currentUserId: 'me' });
    assert.deepEqual(emojis(options), MESSAGE_QUICK_REACTIONS);
    assert.ok(options.every((option) => !option.selected));
  });

  it('keeps an emoji you reacted with in its slot, selected', () => {
    const options = getQuickReactionOptions({ reactions: { '👍': ['a', 'me'], '❤️': ['a'] }, currentUserId: 'me' });
    assert.deepEqual(emojis(options), MESSAGE_QUICK_REACTIONS);
    assert.deepEqual(options.map((option) => option.selected), [false, true, false, false, false, false]);
  });

  it('applies the skin tone, except to your own variant, which is what tapping removes', () => {
    const toned = getQuickReactionOptions({ reactions: {}, currentUserId: 'me', skinTone: 'medium-dark' });
    assert.notEqual(toned[1].emoji, '👍');
    assert.equal(toned[0].emoji, '❤️');

    const mine = getQuickReactionOptions({ reactions: { '👍': ['me'] }, currentUserId: 'me', skinTone: 'medium-dark' });
    assert.equal(mine[1].emoji, '👍');
    assert.ok(mine[1].selected);
  });

  it('treats another skin tone of the emoji as yours too', () => {
    const options = getQuickReactionOptions({ reactions: { '👍🏾': ['me'] }, currentUserId: 'me' });
    assert.equal(options[1].emoji, '👍🏾');
    assert.ok(options[1].selected);
  });

  it('selects nothing when signed out', () => {
    const options = getQuickReactionOptions({ reactions: { '👍': ['me'] }, currentUserId: null });
    assert.ok(options.every((option) => !option.selected));
  });
});
