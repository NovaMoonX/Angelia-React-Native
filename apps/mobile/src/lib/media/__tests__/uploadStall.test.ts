import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  UPLOAD_STALL_MS,
  isShownAsWaiting,
  isUploadStalled,
  nextProgressAt,
  waitingUploadIdsAt,
} from '../uploadStall';

const T0 = 1_700_000_000_000;

describe('nextProgressAt', () => {
  it('starts the clock on the first progress value', () => {
    assert.equal(nextProgressAt(undefined, 0, T0), T0);
  });

  it('starts the clock again after queued or waiting', () => {
    assert.equal(nextProgressAt({ status: 'waiting', progress: 0.3, progressAt: T0 - 90_000 }, 0.3, T0), T0);
    assert.equal(nextProgressAt({ status: 'queued', progress: 0, progressAt: undefined }, 0, T0), T0);
  });

  it('moves the clock when progress goes up', () => {
    assert.equal(nextProgressAt({ status: 'uploading', progress: 0.2, progressAt: T0 - 5_000 }, 0.3, T0), T0);
  });

  it('keeps the clock when the same or a lower value arrives', () => {
    assert.equal(nextProgressAt({ status: 'uploading', progress: 0.2, progressAt: T0 - 5_000 }, 0.2, T0), T0 - 5_000);
    assert.equal(nextProgressAt({ status: 'uploading', progress: 0.2, progressAt: T0 - 5_000 }, 0.1, T0), T0 - 5_000);
  });
});

describe('isUploadStalled', () => {
  const uploading = { status: 'uploading', progressAt: T0 };

  it('is not stalled before the threshold', () => {
    assert.equal(isUploadStalled(uploading, T0 + UPLOAD_STALL_MS - 1), false);
  });

  it('is stalled once nothing has moved for the threshold', () => {
    assert.equal(isUploadStalled(uploading, T0 + UPLOAD_STALL_MS), true);
  });

  it('is not stalled when the clock has not started, or the upload is not sending', () => {
    assert.equal(isUploadStalled(undefined, T0 + 60_000), false);
    assert.equal(isUploadStalled({ status: 'uploading' }, T0 + 60_000), false);
    assert.equal(isUploadStalled({ status: 'finalizing', progressAt: T0 }, T0 + 60_000), false);
    assert.equal(isUploadStalled({ status: 'error', progressAt: T0 }, T0 + 60_000), false);
  });

  it('reverts as soon as progress moves', () => {
    const stalledAt = T0 + 30_000;
    assert.equal(isUploadStalled(uploading, stalledAt), true);
    const moved = { status: 'uploading', progressAt: nextProgressAt({ ...uploading, progress: 0 }, 0.05, stalledAt) };
    assert.equal(isUploadStalled(moved, stalledAt), false);
  });
});

describe('isShownAsWaiting / waitingUploadIdsAt', () => {
  it('shows an offline-error waiting upload as waiting at any time', () => {
    assert.equal(isShownAsWaiting({ status: 'waiting' }, T0), true);
  });

  it('lists both told-waiting and stalled uploads, and not moving ones', () => {
    const byPostId = {
      told: { status: 'waiting' },
      stalled: { status: 'uploading', progressAt: T0 },
      moving: { status: 'uploading', progressAt: T0 + 25_000 },
    };
    assert.deepEqual(
      waitingUploadIdsAt(['told', 'stalled', 'moving', 'unknown'], byPostId, T0 + 30_000),
      ['told', 'stalled'],
    );
  });
});
