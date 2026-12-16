import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createCaptureSequence } from '../captureSequence';

describe('createCaptureSequence', () => {
  it('a lone share is the latest', () => {
    const sequence = createCaptureSequence();
    const first = sequence.next();
    assert.equal(sequence.isLatest(first), true);
  });

  it('numbers shares in the order they arrive', () => {
    const sequence = createCaptureSequence();
    const first = sequence.next();
    const second = sequence.next();
    assert.ok(second > first);
  });

  it('an older share is no longer the latest once a newer one has arrived', () => {
    const sequence = createCaptureSequence();
    const first = sequence.next();
    const second = sequence.next();
    assert.equal(sequence.isLatest(first), false);
    assert.equal(sequence.isLatest(second), true);
  });

  it('keeps the newer share when the older one finishes preparing last', async () => {
    const sequence = createCaptureSequence();
    const kept: string[] = [];
    const finishLater = (label: string, ms: number) => {
      const capture = sequence.next();
      return new Promise<void>((resolve) => {
        setTimeout(() => {
          if (sequence.isLatest(capture)) kept.push(label);
          resolve();
        }, ms);
      });
    };
    // The long one arrives first and is slow; the short one arrives second and finishes first.
    await Promise.all([finishLater('long video', 30), finishLater('short photo', 1)]);
    assert.deepEqual(kept, ['short photo']);
  });
});
