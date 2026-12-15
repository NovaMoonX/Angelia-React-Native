import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { UPDATE_CHECK_INTERVAL_MS, shouldCheck } from '../updateCheck';

const NOW = 1_000_000_000_000;
const MIN = 60 * 1000;

describe('shouldCheck', () => {
  it('checks when it never has', () => {
    assert.equal(shouldCheck(null, NOW), true);
  });
  it('waits out the 30 minute interval', () => {
    assert.equal(shouldCheck(NOW - 29 * MIN, NOW), false);
    assert.equal(shouldCheck(NOW - UPDATE_CHECK_INTERVAL_MS, NOW), true);
    assert.equal(shouldCheck(NOW - 31 * MIN, NOW), true);
  });
  it('checks again when the clock went backwards', () => {
    assert.equal(shouldCheck(NOW + 5 * MIN, NOW), true);
  });
});
