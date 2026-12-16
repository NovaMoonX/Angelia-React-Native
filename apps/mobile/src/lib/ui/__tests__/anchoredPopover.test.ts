// Run with: npx tsx --test src/lib/ui/__tests__/anchoredPopover.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { placeAnchoredPopover } from '../anchoredPopover';

const screen = { width: 402, height: 874 };
const popover = { width: 330, height: 55 };
const topClearance = 59 + 56;

describe('placeAnchoredPopover', () => {
  it('sits 8pt above the button, centred on it', () => {
    const anchor = { x: 180, y: 500, width: 32, height: 32 };
    const placed = placeAnchoredPopover({ anchor, popover: { width: 100, height: 55 }, screen, topClearance });
    assert.equal(placed.side, 'above');
    assert.equal(placed.top, 500 - 8 - 55);
    assert.equal(placed.left + 50, 196);
  });

  it('keeps 16pt from the left edge', () => {
    const anchor = { x: 56, y: 500, width: 32, height: 32 };
    const placed = placeAnchoredPopover({ anchor, popover, screen, topClearance });
    assert.equal(placed.left, 16);
  });

  it('keeps 16pt from the right edge', () => {
    const anchor = { x: 340, y: 500, width: 32, height: 32 };
    const placed = placeAnchoredPopover({ anchor, popover, screen, topClearance });
    assert.equal(placed.left, 402 - 16 - 330);
  });

  it('a popover as wide as the screen allows sits on both margins', () => {
    const placed = placeAnchoredPopover({
      anchor: { x: 20, y: 500, width: 32, height: 32 },
      popover: { width: 370, height: 55 },
      screen,
      topClearance,
    });
    assert.equal(placed.left, 16);
  });

  it('flips under the button when there is no room above', () => {
    const anchor = { x: 56, y: 140, width: 32, height: 32 };
    const placed = placeAnchoredPopover({ anchor, popover, screen, topClearance });
    assert.equal(placed.side, 'below');
    assert.equal(placed.top, 140 + 32 + 8);
  });

  it('stays above when it just clears the header', () => {
    const anchor = { x: 56, y: topClearance + 8 + 55, width: 32, height: 32 };
    const placed = placeAnchoredPopover({ anchor, popover, screen, topClearance });
    assert.equal(placed.side, 'above');
    assert.equal(placed.top, topClearance);
  });

  it('keeps a flipped popover on screen near the bottom', () => {
    const anchor = { x: 56, y: 100, width: 32, height: 32 };
    const placed = placeAnchoredPopover({
      anchor,
      popover,
      screen: { width: 402, height: 150 },
      topClearance: 120,
    });
    assert.equal(placed.side, 'below');
    assert.equal(placed.top, 120);
  });
});
