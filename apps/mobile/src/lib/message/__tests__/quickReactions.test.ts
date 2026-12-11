// Run with: npx tsx --test src/lib/message/__tests__/quickReactions.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MESSAGE_QUICK_REACTIONS } from '../../../models/constants';
import { getQuickReactionLabel } from '../quickReactions';

describe('getQuickReactionLabel', () => {
  it('names every quick reaction', () => {
    MESSAGE_QUICK_REACTIONS.forEach((emoji) => {
      const label = getQuickReactionLabel(emoji);
      assert.ok(label.startsWith('React with '), label);
      assert.ok(!label.includes(emoji), `${emoji} is spoken by name, not as itself: ${label}`);
    });
  });

  it('ignores skin tone and the emoji presentation selector', () => {
    assert.equal(getQuickReactionLabel('👍🏾'), 'React with thumbs up');
    assert.equal(getQuickReactionLabel('❤'), getQuickReactionLabel('❤️'));
  });

  it('reads an emoji without a name as itself', () => {
    assert.equal(getQuickReactionLabel('🔥'), 'React with 🔥');
  });
});
