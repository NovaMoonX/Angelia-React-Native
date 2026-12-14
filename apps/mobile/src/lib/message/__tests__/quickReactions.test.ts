// Run with: npx tsx --test src/lib/message/__tests__/quickReactions.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MESSAGE_QUICK_REACTIONS } from '../../../models/constants';
import { getAddReactionLabel, getMessageSnippet, getQuickReactionLabel } from '../quickReactions';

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

describe('getAddReactionLabel', () => {
  it('names the message by its text', () => {
    assert.equal(getAddReactionLabel({ text: 'Hello there' }), 'Add a reaction to: Hello there');
  });

  it('folds line breaks and shortens a long text', () => {
    const snippet = getMessageSnippet({ text: 'That is more like a postcard\nthan a note, honestly, it is a lot' });
    assert.equal(snippet, 'That is more like a postcard than a…');
    assert.ok(snippet.length <= 40, snippet);
  });

  it('names a photo-only message by its photos', () => {
    assert.equal(getAddReactionLabel({ text: ' ', images: [{}] }), 'Add a reaction to: a photo');
    assert.equal(getAddReactionLabel({ text: '', images: [{}, {}] }), 'Add a reaction to: 2 photos');
  });

  it('falls back when there is nothing to name', () => {
    assert.equal(getAddReactionLabel({ text: '' }), 'Add a reaction to: this message');
  });
});
