import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  detectImageDimensions,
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

const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const le16 = (n: number) => [n & 255, (n >>> 8) & 255];
const be16 = (n: number) => [(n >>> 8) & 255, n & 255];

const pngWithSize = (width: number, height: number) =>
  bytes(PNG_SIGNATURE, pngChunk('IHDR', [...be32(width), ...be32(height), 8, 6, 0, 0, 0]), pngChunk('IDAT', [1]));

/** A JPEG segment: marker, 2-byte length (counting itself), payload. */
const jpegSegment = (marker: number, payload: number[]) => [0xff, marker, ...be16(payload.length + 2), ...payload];
const sof = (marker: number, width: number, height: number) =>
  jpegSegment(marker, [8, ...be16(height), ...be16(width), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
/** An APP1 Exif segment holding one IFD0 entry: the orientation. */
const exifOrientationSegment = (orientation: number, littleEndian: boolean) => {
  const u16 = littleEndian ? le16 : be16;
  const u32 = littleEndian ? le32 : be32;
  const tiff = [
    ...text(littleEndian ? 'II' : 'MM'),
    ...u16(42),
    ...u32(8),
    ...u16(1),
    ...u16(0x0112),
    ...u16(3),
    ...u32(1),
    ...u16(orientation),
    0,
    0,
    ...u32(0),
  ];
  return jpegSegment(0xe1, [...text('Exif'), 0, 0, ...tiff]);
};
const SOI = [0xff, 0xd8];
const JFIF = jpegSegment(0xe0, [...text('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);

describe('detectImageDimensions', () => {
  it('reads a PNG size from IHDR (large images, not downsampled)', () => {
    assert.deepEqual(detectImageDimensions(pngWithSize(2400, 2400)), { width: 2400, height: 2400 });
    assert.deepEqual(detectImageDimensions(pngWithSize(300, 4000)), { width: 300, height: 4000 });
  });

  it('reads a WebP VP8X canvas size', () => {
    const payload = [0x10, 0, 0, 0, ...le24(2399), ...le24(1199)];
    assert.deepEqual(detectImageDimensions(webp('VP8X', payload)), { width: 2400, height: 1200 });
  });

  it('reads a lossless WebP (VP8L) size', () => {
    const packed = ((1199 << 14) | 2399) >>> 0;
    const payload = [0x2f, ...le32(packed)];
    assert.deepEqual(detectImageDimensions(webp('VP8L', payload)), { width: 2400, height: 1200 });
  });

  it('reads a lossy WebP (VP8) size', () => {
    const payload = [0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, ...le16(2400), ...le16(1200)];
    assert.deepEqual(detectImageDimensions(webp('VP8 ', payload)), { width: 2400, height: 1200 });
  });

  it('a WebP chunk of an unsupported type has no size', () => {
    assert.equal(detectImageDimensions(webp('ABCD', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
  });

  it('reads a baseline JPEG size from SOF0, skipping earlier segments', () => {
    const jpeg = bytes(SOI, JFIF, jpegSegment(0xdb, new Array(65).fill(1)), sof(0xc0, 4000, 3000), [0xff, 0xda]);
    assert.deepEqual(detectImageDimensions(jpeg), { width: 4000, height: 3000 });
  });

  it('reads a progressive JPEG size from SOF2', () => {
    const jpeg = bytes(SOI, JFIF, jpegSegment(0xc4, new Array(20).fill(0)), sof(0xc2, 3000, 4000), [0xff, 0xda]);
    assert.deepEqual(detectImageDimensions(jpeg), { width: 3000, height: 4000 });
  });

  it('swaps width and height for EXIF orientations 5-8, in either byte order', () => {
    for (const orientation of [5, 6, 7, 8]) {
      for (const littleEndian of [true, false]) {
        const jpeg = bytes(SOI, exifOrientationSegment(orientation, littleEndian), sof(0xc0, 4000, 3000));
        assert.deepEqual(detectImageDimensions(jpeg), { width: 3000, height: 4000 }, `orientation ${orientation}`);
      }
    }
  });

  it('keeps width and height for EXIF orientations 1-4', () => {
    for (const orientation of [1, 2, 3, 4]) {
      const jpeg = bytes(SOI, exifOrientationSegment(orientation, true), sof(0xc0, 4000, 3000));
      assert.deepEqual(detectImageDimensions(jpeg), { width: 4000, height: 3000 }, `orientation ${orientation}`);
    }
  });

  it('a JPEG whose header ends before the frame header has no size', () => {
    const jpeg = bytes(SOI, JFIF, jpegSegment(0xe1, new Array(200).fill(0))).slice(0, 100);
    assert.equal(detectImageDimensions(jpeg), null);
    assert.equal(detectImageDimensions(bytes(SOI, JFIF, [0xff, 0xda, 0, 2])), null);
  });

  it('reads the largest HEIC image size, turned for a quarter-turn rotation', () => {
    const ftyp = [...be32(16), ...text('ftyp'), ...text('heic'), 0, 0, 0, 0];
    const ispe = (width: number, height: number) => [
      ...be32(20),
      ...text('ispe'),
      0,
      0,
      0,
      0,
      ...be32(width),
      ...be32(height),
    ];
    const irot = (angle: number) => [...be32(9), ...text('irot'), angle];
    const meta = (...children: number[][]) => {
      const body = children.flat();
      return [...be32(12 + body.length), ...text('meta'), 0, 0, 0, 0, ...body];
    };
    assert.deepEqual(detectImageDimensions(bytes(ftyp, meta(ispe(160, 120), ispe(4032, 3024)))), {
      width: 4032,
      height: 3024,
    });
    assert.deepEqual(detectImageDimensions(bytes(ftyp, meta(ispe(4032, 3024), irot(1)))), {
      width: 3024,
      height: 4032,
    });
    assert.equal(detectImageDimensions(bytes(ftyp, meta())), null);
  });

  it('reads a GIF logical screen size', () => {
    assert.deepEqual(detectImageDimensions(bytes(text('GIF89a'), le16(640), le16(480))), { width: 640, height: 480 });
  });

  it('an unparseable or truncated file has no size (the caller falls back to the platform lookup)', () => {
    assert.equal(detectImageDimensions(new Uint8Array()), null);
    assert.equal(detectImageDimensions(bytes(text('%PDF-1.4'))), null);
    assert.equal(detectImageDimensions(bytes(PNG_SIGNATURE, [0, 0, 0, 13])), null);
    assert.equal(detectImageDimensions(pngWithSize(0, 0)), null);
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
