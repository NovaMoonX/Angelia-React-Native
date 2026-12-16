import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapWithConcurrency } from '../mapWithConcurrency';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('mapWithConcurrency', () => {
  it('never runs more than the limit at once, and keeps the order of the results', async () => {
    let running = 0;
    let peak = 0;
    const result = await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (n) => {
      running += 1;
      peak = Math.max(peak, running);
      await wait(n % 2 === 0 ? 1 : 5);
      running -= 1;
      return n * 10;
    });
    assert.deepEqual(result, [10, 20, 30, 40, 50, 60]);
    assert.equal(peak, 2);
  });

  it('handles fewer items than the limit, and none', async () => {
    assert.deepEqual(await mapWithConcurrency(['a'], 2, async (s) => s.toUpperCase()), ['A']);
    assert.deepEqual(await mapWithConcurrency([], 2, async (s) => s), []);
  });

  it('rejects when a call throws and starts no more after that', async () => {
    const started: number[] = [];
    await assert.rejects(
      mapWithConcurrency([1, 2, 3, 4, 5], 1, async (n) => {
        started.push(n);
        if (n === 2) throw new Error('boom');
        return n;
      }),
      /boom/,
    );
    assert.deepEqual(started, [1, 2]);
  });
});
