import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  detectImageTraits,
  mimeTypeForFormat,
  planImageAction,
  withExtensionForMimeType,
} from '../imageFormat';

const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n: number) => be32(n).reverse();
const text = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const bytes = (...parts: number[][]) => new Uint8Array(parts.flat());

const PNG_SIGNATURE = [0x89, ...text('PNG\r\n\x1a\n')];
/** A PNG chunk with a zeroed CRC (the detector doesn't check it). */
const pngChunk = (type: string, data: number[]) => [...be32(data.length), ...text(type), ...data, 0, 0, 0, 0];
const ihdr = (colourType: number) => pngChunk('IHDR', [...be32(2), ...be32(2), 8, colourType, 0, 0, 0]);

const webp = (fourcc: string, payload: number[]) =>
  bytes(text('RIFF'), le32(4 + 8 + payload.length), text('WEBP'), text(fourcc), le32(payload.length), payload);

describe('detectImageTraits: PNG', () => {
  it('RGBA has alpha', () => {
    const png = bytes(PNG_SIGNATURE, ihdr(6), pngChunk('IDAT', [1, 2, 3]), pngChunk('IEND', []));
    assert.deepEqual(detectImageTraits(png), { format: 'png', hasAlpha: true, animated: false });
  });

  it('grey + alpha has alpha', () => {
    const png = bytes(PNG_SIGNATURE, ihdr(4), pngChunk('IDAT', [1]));
    assert.equal(detectImageTraits(png).hasAlpha, true);
  });

  it('RGB without tRNS is opaque', () => {
    const png = bytes(PNG_SIGNATURE, ihdr(2), pngChunk('gAMA', [0, 0, 0, 1]), pngChunk('IDAT', [1, 2, 3]));
    assert.deepEqual(detectImageTraits(png), { format: 'png', hasAlpha: false, animated: false });
  });

  it('RGB with a tRNS chunk has alpha', () => {
    const png = bytes(PNG_SIGNATURE, ihdr(2), pngChunk('tRNS', [0, 0, 0, 0, 0, 0]), pngChunk('IDAT', [1]));
    assert.equal(detectImageTraits(png).hasAlpha, true);
  });

  it('a palette PNG with tRNS has alpha, without it does not', () => {
    const plte = pngChunk('PLTE', [0, 0, 0, 255, 255, 255]);
    const withTrns = bytes(PNG_SIGNATURE, ihdr(3), plte, pngChunk('tRNS', [0]), pngChunk('IDAT', [1]));
    const without = bytes(PNG_SIGNATURE, ihdr(3), plte, pngChunk('IDAT', [1]));
    assert.equal(detectImageTraits(withTrns).hasAlpha, true);
    assert.equal(detectImageTraits(without).hasAlpha, false);
  });

  it('APNG (acTL before the image data) is animated', () => {
    const png = bytes(PNG_SIGNATURE, ihdr(6), pngChunk('acTL', [...be32(2), ...be32(0)]), pngChunk('IDAT', [1]));
    assert.deepEqual(detectImageTraits(png), { format: 'png', hasAlpha: true, animated: true });
  });

  it('opaque APNG is animated without alpha', () => {
    const png = bytes(PNG_SIGNATURE, ihdr(2), pngChunk('acTL', [...be32(2), ...be32(0)]), pngChunk('IDAT', [1]));
    assert.deepEqual(detectImageTraits(png), { format: 'png', hasAlpha: false, animated: true });
  });

  it('assumes alpha when the header ends before the image data (a tRNS could follow)', () => {
    const truncated = bytes(PNG_SIGNATURE, ihdr(2), pngChunk('iTXt', new Array(100).fill(0))).slice(0, 80);
    assert.equal(detectImageTraits(truncated).hasAlpha, true);
  });
});

describe('detectImageTraits: WebP', () => {
  it('VP8X with the alpha flag has alpha', () => {
    const traits = detectImageTraits(webp('VP8X', [0x10, 0, 0, 0, 1, 0, 0, 1, 0, 0]));
    assert.deepEqual(traits, { format: 'webp', hasAlpha: true, animated: false });
  });

  it('VP8X with the animation flag is animated', () => {
    const traits = detectImageTraits(webp('VP8X', [0x12, 0, 0, 0, 1, 0, 0, 1, 0, 0]));
    assert.deepEqual(traits, { format: 'webp', hasAlpha: true, animated: true });
  });

  it('VP8X without alpha or animation is a plain still', () => {
    const traits = detectImageTraits(webp('VP8X', [0x20, 0, 0, 0, 1, 0, 0, 1, 0, 0]));
    assert.deepEqual(traits, { format: 'webp', hasAlpha: false, animated: false });
  });

  it('VP8L with the alpha bit has alpha', () => {
    // 1x1: width-1 = 0, height-1 = 0, alpha bit (bit 28) set, version 0.
    const traits = detectImageTraits(webp('VP8L', [0x2f, ...le32(1 << 28)]));
    assert.deepEqual(traits, { format: 'webp', hasAlpha: true, animated: false });
  });

  it('VP8L without the alpha bit is opaque', () => {
    const traits = detectImageTraits(webp('VP8L', [0x2f, ...le32(0), 0, 0]));
    assert.equal(traits.hasAlpha, false);
  });

  it('VP8L reads the alpha bit, not the width and height bits next to it', () => {
    const traits = detectImageTraits(webp('VP8L', [0x2f, ...le32(0x0fffffff), 0, 0]));
    assert.equal(traits.hasAlpha, false);
  });

  it('lossy VP8 has no alpha', () => {
    const traits = detectImageTraits(webp('VP8 ', [0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 1, 0, 1, 0]));
    assert.deepEqual(traits, { format: 'webp', hasAlpha: false, animated: false });
  });
});

describe('detectImageTraits: other formats', () => {
  it('JPEG is opaque', () => {
    assert.deepEqual(detectImageTraits(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 16], text('JFIF'))), {
      format: 'jpeg',
      hasAlpha: false,
      animated: false,
    });
  });

  it('GIF is treated as animated', () => {
    assert.deepEqual(detectImageTraits(bytes(text('GIF89a'), [1, 0, 1, 0])), {
      format: 'gif',
      hasAlpha: true,
      animated: true,
    });
  });

  it('HEIC with an alpha auxiliary image has alpha', () => {
    const ftyp = [...be32(16), ...text('ftyp'), ...text('heic'), 0, 0, 0, 0];
    const auxC = text('urn:mpeg:hevc:2015:auxid:1');
    const meta = [...be32(12 + auxC.length), ...text('meta'), 0, 0, 0, 0, ...auxC];
    assert.deepEqual(detectImageTraits(bytes(ftyp, meta, [0, 0, 0, 8], text('mdat'))), {
      format: 'heic',
      hasAlpha: true,
      animated: false,
    });
  });

  it('HEIC with only a gain-map auxiliary image is opaque', () => {
    const ftyp = [...be32(16), ...text('ftyp'), ...text('heic'), 0, 0, 0, 0];
    const auxC = text('urn:com:apple:photo:2020:aux:hdrgainmap');
    const meta = [...be32(12 + auxC.length), ...text('meta'), 0, 0, 0, 0, ...auxC];
    assert.equal(detectImageTraits(bytes(ftyp, meta)).hasAlpha, false);
  });

  it('ignores an alpha marker outside the meta box', () => {
    const ftyp = [...be32(16), ...text('ftyp'), ...text('heic'), 0, 0, 0, 0];
    const meta = [...be32(12), ...text('meta'), 0, 0, 0, 0];
    const mdat = [...be32(8 + 26), ...text('mdat'), ...text('urn:mpeg:hevc:2015:auxid:1')];
    assert.equal(detectImageTraits(bytes(ftyp, meta, mdat)).hasAlpha, false);
  });

  it('unrecognised or empty data is unknown', () => {
    assert.equal(detectImageTraits(new Uint8Array()).format, 'unknown');
    assert.equal(detectImageTraits(bytes(text('%PDF-1.4'))).format, 'unknown');
  });
});

describe('planImageAction', () => {
  const MAX = 1920;
  const png = (hasAlpha: boolean, animated = false) => ({ format: 'png' as const, hasAlpha, animated });

  it('keeps animated images whatever their size', () => {
    assert.deepEqual(planImageAction(png(true, true), 4000, MAX), { kind: 'keep' });
    assert.deepEqual(planImageAction({ format: 'webp', hasAlpha: true, animated: true }, 100, MAX), { kind: 'keep' });
    assert.deepEqual(planImageAction({ format: 'gif', hasAlpha: true, animated: true }, 100, MAX), { kind: 'keep' });
  });

  it('keeps a transparent PNG or WebP that fits and resizes a larger one to PNG', () => {
    assert.deepEqual(planImageAction(png(true), MAX, MAX), { kind: 'keep' });
    assert.deepEqual(planImageAction({ format: 'webp', hasAlpha: true, animated: false }, 1000, MAX), { kind: 'keep' });
    assert.deepEqual(planImageAction(png(true), MAX + 1, MAX), { kind: 'reencode', format: 'png' });
  });

  it('converts a transparent HEIC to PNG', () => {
    assert.deepEqual(planImageAction({ format: 'heic', hasAlpha: true, animated: false }, 800, MAX), {
      kind: 'reencode',
      format: 'png',
    });
  });

  it('re-encodes opaque and unknown images as JPEG', () => {
    const jpeg = { kind: 'reencode', format: 'jpeg' };
    assert.deepEqual(planImageAction(png(false), 3000, MAX), jpeg);
    assert.deepEqual(planImageAction({ format: 'jpeg', hasAlpha: false, animated: false }, 100, MAX), jpeg);
    assert.deepEqual(planImageAction({ format: 'heic', hasAlpha: false, animated: false }, 100, MAX), jpeg);
    assert.deepEqual(planImageAction({ format: 'unknown', hasAlpha: false, animated: false }, 100, MAX), jpeg);
  });
});

describe('mime type and extension helpers', () => {
  it('maps formats to mime types', () => {
    assert.equal(mimeTypeForFormat('png'), 'image/png');
    assert.equal(mimeTypeForFormat('webp'), 'image/webp');
    assert.equal(mimeTypeForFormat('unknown'), null);
  });

  it('swaps the extension to match the type', () => {
    assert.equal(withExtensionForMimeType('IMG_0001.HEIC', 'image/jpeg'), 'IMG_0001.jpg');
    assert.equal(withExtensionForMimeType('sticker.jpg', 'image/png'), 'sticker.png');
    assert.equal(withExtensionForMimeType('media-123', 'image/png'), 'media-123.png');
    assert.equal(withExtensionForMimeType('a.b.webp', 'image/png'), 'a.b.png');
    assert.equal(withExtensionForMimeType('x.bin', 'application/octet-stream'), 'x.bin');
  });
});
