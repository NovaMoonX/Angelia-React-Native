import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkVideo,
  formatDuration,
  formatMegabytes,
  formatVideoLimit,
  maxVideoMegabytes,
  pickerDurationToSeconds,
} from '../videoLimits';

const MB = 1024 * 1024;

describe('limits per platform', () => {
  it('iOS is stricter than Android until on-device compression ships', () => {
    assert.equal(maxVideoMegabytes('ios'), 60);
    assert.equal(maxVideoMegabytes('android'), 150);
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
    assert.equal(checkVideo({ durationSeconds: 42, sizeBytes: 30 * MB, thumbnailOk: true }, 'ios'), null);
    assert.equal(checkVideo({ durationSeconds: 42, sizeBytes: 140 * MB, thumbnailOk: true }, 'android'), null);
  });

  it('allows a clip that stops a hair past the limit', () => {
    assert.equal(checkVideo({ durationSeconds: 60.8, sizeBytes: 40 * MB, thumbnailOk: true }, 'ios'), null);
  });

  it('refuses a video over a minute with the exact copy', () => {
    const problem = checkVideo({ durationSeconds: 134, sizeBytes: 40 * MB, thumbnailOk: true }, 'ios');
    assert.equal(problem?.kind, 'too_long');
    assert.equal(
      problem?.message,
      'This video is 2:14. Videos can be up to 1 minute. Trim it in Photos, then add it again.',
    );
  });

  it('refuses a video that is too big, naming its size and the limit', () => {
    const problem = checkVideo({ durationSeconds: 50, sizeBytes: 162 * MB, thumbnailOk: true }, 'android');
    assert.equal(problem?.kind, 'too_large');
    assert.equal(
      problem?.message,
      'This video is too big to share (162 MB, limit 150 MB). Try a shorter clip.',
    );
  });

  it('applies the iOS size limit on iOS only', () => {
    const facts = { durationSeconds: 50, sizeBytes: 100 * MB, thumbnailOk: true };
    assert.equal(checkVideo(facts, 'ios')?.kind, 'too_large');
    assert.equal(checkVideo(facts, 'android'), null);
  });

  it('says it cannot open a video with no thumbnail or no duration', () => {
    const cannotOpen = "Angelia can't open this video. Try another one.";
    assert.equal(checkVideo({ durationSeconds: 10, thumbnailOk: false }, 'ios')?.message, cannotOpen);
    assert.equal(checkVideo({ durationSeconds: null, thumbnailOk: true }, 'ios')?.kind, 'unreadable');
    assert.equal(checkVideo({ durationSeconds: 0, thumbnailOk: true }, 'android')?.kind, 'unreadable');
    assert.equal(checkVideo({ thumbnailOk: true }, 'android')?.kind, 'unreadable');
  });

  it('puts "cannot open" before "too long" before "too big"', () => {
    assert.equal(checkVideo({ durationSeconds: 300, sizeBytes: 900 * MB, thumbnailOk: false }, 'ios')?.kind, 'unreadable');
    assert.equal(checkVideo({ durationSeconds: 300, sizeBytes: 900 * MB, thumbnailOk: true }, 'ios')?.kind, 'too_long');
  });

  it('does not size-check a video whose size is unknown', () => {
    assert.equal(checkVideo({ durationSeconds: 30, thumbnailOk: true }, 'ios'), null);
  });
});
