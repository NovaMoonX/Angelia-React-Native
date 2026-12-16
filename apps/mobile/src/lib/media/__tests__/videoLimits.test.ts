import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_VIDEO_MB, MAX_VIDEO_SECONDS } from '../../../models/constants';
import {
  checkVideo,
  formatDuration,
  formatMegabytes,
  formatVideoLimit,
  meaningfulFileName,
  pickerDurationToSeconds,
  videoLimitsHint,
  VIDEO_UNREADABLE_MESSAGE,
  VIDEO_UNREADABLE_PROBLEM,
} from '../videoLimits';

const MB = 1024 * 1024;
// Copy keeps a number and its unit together with a non-breaking space.
const NBSP = '\u00A0';

describe('limits', () => {
  it('one size cap for both platforms: 150 MB and a minute', () => {
    assert.equal(MAX_VIDEO_MB, 150);
    assert.equal(MAX_VIDEO_SECONDS, 60);
  });
});

describe('formatting', () => {
  it('never leaves a plain space between a number and its unit', () => {
    const copy = [
      formatVideoLimit(60),
      formatVideoLimit(120),
      formatVideoLimit(45),
      formatMegabytes(150 * MB),
      checkVideo({ durationSeconds: 134, thumbnailOk: true })?.message ?? '',
      checkVideo({ durationSeconds: 50, sizeBytes: 162 * MB, thumbnailOk: true })?.message ?? '',
    ].join(' | ');
    assert.doesNotMatch(copy, /\d (minutes?|seconds?|MB)/);
  });

  it('formats a duration as m:ss', () => {
    assert.equal(formatDuration(134), '2:14');
    assert.equal(formatDuration(65.2), '1:05');
    assert.equal(formatDuration(59.6), '1:00');
  });

  it('words the limit as a sentence', () => {
    assert.equal(formatVideoLimit(60), `1${NBSP}minute`);
    assert.equal(formatVideoLimit(120), `2${NBSP}minutes`);
    assert.equal(formatVideoLimit(45), `45${NBSP}seconds`);
  });

  it('rounds a size up so it never reads equal to the limit it broke', () => {
    assert.equal(formatMegabytes(150.2 * MB), `151${NBSP}MB`);
    assert.equal(formatMegabytes(162 * MB), `162${NBSP}MB`);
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
      `This video is 2:14. Videos can be up to 1${NBSP}minute. Trim it in Photos, then add it again.`,
    );
  });

  it('names the gallery app on Android, not Photos', () => {
    const message = checkVideo({ durationSeconds: 90, thumbnailOk: true, platform: 'android' })?.message;
    assert.equal(
      message,
      `This video is 1:30. Videos can be up to 1${NBSP}minute. Trim it in your gallery app, then add it again.`,
    );
  });

  it('refuses a video that is too big, naming its size and the limit', () => {
    const problem = checkVideo({ durationSeconds: 50, sizeBytes: 162 * MB, thumbnailOk: true });
    assert.equal(problem?.kind, 'too_large');
    assert.equal(
      problem?.message,
      `This video is too big to share (162${NBSP}MB, limit 150${NBSP}MB). Try a shorter clip.`,
    );
  });

  it('a shared video that is too big on iPhone is told to be picked from the gallery, not shortened', () => {
    const problem = checkVideo({
      durationSeconds: 50,
      sizeBytes: 162 * MB,
      thumbnailOk: true,
      platform: 'ios',
      fromShareSheet: true,
    });
    assert.equal(problem?.kind, 'too_large');
    assert.equal(
      problem?.message,
      `This video is too big to share (162${NBSP}MB, limit 150${NBSP}MB). Open Angelia and pick it from your gallery instead; Angelia makes it smaller there.`,
    );
    assert.doesNotMatch(problem?.message ?? '', /shorter clip/);
  });

  it('a shared video that is too big on Android keeps "Try a shorter clip" (the gallery does not shrink it there)', () => {
    const problem = checkVideo({
      durationSeconds: 50,
      sizeBytes: 162 * MB,
      thumbnailOk: true,
      platform: 'android',
      fromShareSheet: true,
    });
    assert.match(problem?.message ?? '', /Try a shorter clip\.$/);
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

describe('videoLimitsHint', () => {
  it('tells both limits, built from the constants, with non-breaking spaces', () => {
    assert.equal(videoLimitsHint(), `Videos can be up to 1${NBSP}minute and 150${NBSP}MB.`);
  });
});

describe('VIDEO_UNREADABLE_PROBLEM', () => {
  it('is the unreadable problem a failed pick shows', () => {
    assert.equal(VIDEO_UNREADABLE_PROBLEM.kind, 'unreadable');
    assert.equal(VIDEO_UNREADABLE_PROBLEM.message, VIDEO_UNREADABLE_MESSAGE);
    assert.deepEqual(checkVideo({ durationSeconds: null, thumbnailOk: true }), VIDEO_UNREADABLE_PROBLEM);
  });
});

describe('meaningfulFileName', () => {
  it('keeps a real name', () => {
    assert.equal(meaningfulFileName('IMG_0042.MOV'), 'IMG_0042.MOV');
    assert.equal(meaningfulFileName('VID_20240115_123456.mp4'), 'VID_20240115_123456.mp4');
  });

  it('drops Android MediaStore ids and missing names', () => {
    assert.equal(meaningfulFileName('20.mp4'), null);
    assert.equal(meaningfulFileName('1000012345'), null);
    assert.equal(meaningfulFileName(''), null);
    assert.equal(meaningfulFileName(null), null);
    assert.equal(meaningfulFileName(undefined), null);
  });
});
