import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_VIDEO_MB, MAX_VIDEO_SECONDS } from '../../../models/constants';
import {
  checkVideo,
  formatDuration,
  formatMegabytes,
  formatVideoLimit,
  pickerDurationToSeconds,
} from '../videoLimits';

const MB = 1024 * 1024;

describe('limits', () => {
  it('one size cap for both platforms: 150 MB and a minute', () => {
    assert.equal(MAX_VIDEO_MB, 150);
    assert.equal(MAX_VIDEO_SECONDS, 60);
  });
});

describe('formatting', () => {
  it('formats a duration as m:ss', () => {
    assert.equal(formatDuration(134), '2:14');
    assert.equal(formatDuration(65.2), '1:05');
    assert.equal(formatDuration(59.6), '1:00');
  });

  it('words the limit as a sentence', () => {
    assert.equal(formatVideoLimit(60), '1 minute');
    assert.equal(formatVideoLimit(120), '2 minutes');
    assert.equal(formatVideoLimit(45), '45 seconds');
  });

  it('rounds a size up so it never reads equal to the limit it broke', () => {
    assert.equal(formatMegabytes(150.2 * MB), '151 MB');
    assert.equal(formatMegabytes(162 * MB), '162 MB');
  });

  it('converts picker milliseconds to seconds', () => {
    assert.equal(pickerDurationToSeconds(134000), 134);
    assert.equal(pickerDurationToSeconds(0), null);
    assert.equal(pickerDurationToSeconds(null), null);
    assert.equal(pickerDurationToSeconds(undefined), null);
  });
});

describe('checkVideo', () => {
  it('accepts a short, small, readable video', () => {
    assert.equal(checkVideo({ durationSeconds: 42, sizeBytes: 30 * MB, thumbnailOk: true }), null);
    assert.equal(checkVideo({ durationSeconds: 42, sizeBytes: 140 * MB, thumbnailOk: true }), null);
  });

  it('allows a clip that stops a hair past the limit', () => {
    assert.equal(checkVideo({ durationSeconds: 60.8, sizeBytes: 40 * MB, thumbnailOk: true }), null);
  });

  it('refuses a video over a minute with the exact copy', () => {
    const problem = checkVideo({ durationSeconds: 134, sizeBytes: 40 * MB, thumbnailOk: true });
    assert.equal(problem?.kind, 'too_long');
    assert.equal(
      problem?.message,
      'This video is 2:14. Videos can be up to 1 minute. Trim it in Photos, then add it again.',
    );
  });

  it('refuses a video that is too big, naming its size and the limit', () => {
    const problem = checkVideo({ durationSeconds: 50, sizeBytes: 162 * MB, thumbnailOk: true });
    assert.equal(problem?.kind, 'too_large');
    assert.equal(
      problem?.message,
      'This video is too big to share (162 MB, limit 150 MB). Try a shorter clip.',
    );
  });

  it('applies the same size limit everywhere', () => {
    assert.equal(checkVideo({ durationSeconds: 50, sizeBytes: 100 * MB, thumbnailOk: true }), null);
    assert.equal(checkVideo({ durationSeconds: 50, sizeBytes: 150 * MB, thumbnailOk: true }), null);
    assert.equal(checkVideo({ durationSeconds: 50, sizeBytes: 151 * MB, thumbnailOk: true })?.kind, 'too_large');
  });

  it('the recorder reporting 0 or no duration is "unknown", not unreadable, when the clip can be read', () => {
    assert.equal(checkVideo({ durationSeconds: 0, sizeBytes: 30 * MB, thumbnailOk: true, requireDuration: false }), null);
    assert.equal(checkVideo({ durationSeconds: null, sizeBytes: 30 * MB, requireDuration: false }), null);
    assert.equal(
      checkVideo({ durationSeconds: 0, sizeBytes: 30 * MB, thumbnailOk: false, requireDuration: false })?.kind,
      'unreadable',
    );
    assert.equal(
      checkVideo({ durationSeconds: 0, sizeBytes: 151 * MB, thumbnailOk: true, requireDuration: false })?.kind,
      'too_large',
    );
  });

  it('says it cannot open a video with no thumbnail or no duration', () => {
    const cannotOpen = "Angelia can't open this video. Try another one.";
    assert.equal(checkVideo({ durationSeconds: 10, thumbnailOk: false })?.message, cannotOpen);
    assert.equal(checkVideo({ durationSeconds: null, thumbnailOk: true })?.kind, 'unreadable');
    assert.equal(checkVideo({ durationSeconds: 0, thumbnailOk: true })?.kind, 'unreadable');
    assert.equal(checkVideo({ thumbnailOk: true })?.kind, 'unreadable');
  });

  it('puts "cannot open" before "too long" before "too big"', () => {
    assert.equal(checkVideo({ durationSeconds: 300, sizeBytes: 900 * MB, thumbnailOk: false })?.kind, 'unreadable');
    assert.equal(checkVideo({ durationSeconds: 300, sizeBytes: 900 * MB, thumbnailOk: true })?.kind, 'too_long');
  });

  it('does not size-check a video whose size is unknown', () => {
    assert.equal(checkVideo({ durationSeconds: 30, thumbnailOk: true }), null);
  });
});
