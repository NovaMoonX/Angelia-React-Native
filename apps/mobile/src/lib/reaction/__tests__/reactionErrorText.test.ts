import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { reactionErrorText, REACTION_FAILED_TEXT } from '../reactionErrorText';

describe('reactionErrorText', () => {
  it('replaces a Firebase-style message with the fallback', () => {
    assert.equal(reactionErrorText('[firestore/unknown] UNAVAILABLE', REACTION_FAILED_TEXT), REACTION_FAILED_TEXT);
    assert.equal(reactionErrorText('firestore/permission-denied', REACTION_FAILED_TEXT), REACTION_FAILED_TEXT);
    assert.equal(reactionErrorText('UNAVAILABLE', REACTION_FAILED_TEXT), REACTION_FAILED_TEXT);
  });
  it('keeps a sentence written for people', () => {
    const limit = 'You can react with up to 10 different GIFs on one post or message.';
    assert.equal(reactionErrorText(limit, REACTION_FAILED_TEXT), limit);
  });
  it('uses the fallback for non-strings and empty text', () => {
    assert.equal(reactionErrorText(new Error('x'), REACTION_FAILED_TEXT), REACTION_FAILED_TEXT);
    assert.equal(reactionErrorText('  ', REACTION_FAILED_TEXT), REACTION_FAILED_TEXT);
  });
});
