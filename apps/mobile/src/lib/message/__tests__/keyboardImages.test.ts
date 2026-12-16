import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { planKeyboardImages, type KeyboardImageFile } from '../keyboardImages';

const file = (over: Partial<KeyboardImageFile> = {}): KeyboardImageFile => ({
  uri: 'file:///cache/keyboard-images/a.gif',
  mimeType: 'image/gif',
  width: 320,
  height: 240,
  size: 200_000,
  ...over,
});

describe('planKeyboardImages', () => {
  it('turns a keyboard GIF into a pending message image, unchanged', () => {
    const plan = planKeyboardImages([file()], { room: 5 });
    assert.deepEqual(plan.accepted, [
      { uri: 'file:///cache/keyboard-images/a.gif', width: 320, height: 240, mimeType: 'image/gif', fileName: null },
    ]);
    assert.equal(plan.skippedForRoom + plan.tooLarge + plan.failed, 0);
  });

  it('passes PNG, WebP and JPEG through unmarked (compressImage decides what to re-encode)', () => {
    const plan = planKeyboardImages(
      [
        file({ mimeType: 'image/png', uri: 'file:///a.png' }),
        file({ mimeType: 'image/webp', uri: 'file:///b.webp' }),
        file({ mimeType: 'image/jpeg', uri: 'file:///c.jpg' }),
      ],
      { room: 5 },
    );
    assert.deepEqual(plan.accepted.map((image) => image.mimeType), ['image/png', 'image/webp', 'image/jpeg']);
    assert.deepEqual(plan.accepted.map((image) => Object.keys(image).sort()), [
      ['fileName', 'height', 'mimeType', 'uri', 'width'],
      ['fileName', 'height', 'mimeType', 'uri', 'width'],
      ['fileName', 'height', 'mimeType', 'uri', 'width'],
    ]);
  });

  it('normalises the mime type case', () => {
    const plan = planKeyboardImages([file({ mimeType: 'IMAGE/GIF' })], { room: 5 });
    assert.equal(plan.accepted[0].mimeType, 'image/gif');
  });

  it('counts types we do not send as failed', () => {
    const plan = planKeyboardImages(
      [file({ mimeType: 'image/svg+xml' }), file({ mimeType: 'text/plain' }), file({ uri: '' })],
      { room: 5 },
    );
    assert.equal(plan.accepted.length, 0);
    assert.equal(plan.failed, 3);
  });

  it('skips images over the size limit and counts the native ones too', () => {
    const plan = planKeyboardImages([file({ size: 16 * 1024 * 1024 })], { room: 5, nativeTooLarge: 2 });
    assert.equal(plan.accepted.length, 0);
    assert.equal(plan.tooLarge, 3);
  });

  it('rejects an image exactly at the size limit (storage rules want it strictly under)', () => {
    const plan = planKeyboardImages([file({ size: 15 * 1024 * 1024 })], { room: 5 });
    assert.equal(plan.accepted.length, 0);
    assert.equal(plan.tooLarge, 1);
  });

  it('accepts an image one byte under the size limit', () => {
    const plan = planKeyboardImages([file({ size: 15 * 1024 * 1024 - 1 })], { room: 5 });
    assert.equal(plan.accepted.length, 1);
    assert.equal(plan.tooLarge, 0);
  });

  it('keeps only what fits under the photo limit, in order', () => {
    const files = [1, 2, 3].map((n) => file({ uri: `file:///${n}.gif` }));
    const plan = planKeyboardImages(files, { room: 2 });
    assert.deepEqual(plan.accepted.map((image) => image.uri), ['file:///1.gif', 'file:///2.gif']);
    assert.equal(plan.skippedForRoom, 1);
  });

  it('takes nothing when the composer is full', () => {
    const plan = planKeyboardImages([file()], { room: 0 });
    assert.equal(plan.accepted.length, 0);
    assert.equal(plan.skippedForRoom, 1);
  });

  it('gives an image with an unreadable size a square shape', () => {
    const plan = planKeyboardImages([file({ width: 0, height: 0 })], { room: 5 });
    assert.equal(plan.accepted[0].width, 512);
    assert.equal(plan.accepted[0].height, 512);
  });

  it('carries native failures through', () => {
    const plan = planKeyboardImages([], { room: 5, nativeFailed: 1 });
    assert.equal(plan.failed, 1);
  });
});
