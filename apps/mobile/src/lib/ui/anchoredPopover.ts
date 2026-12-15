/** A view's rectangle in window coordinates, as `measureInWindow` reports it. */
export interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PopoverPlacement {
  left: number;
  top: number;
  /** Where the popover sits against the anchor: over it, or (when there's no room above) under it. */
  side: 'above' | 'below';
}

/** Gap between the popover and the button it points at. */
export const POPOVER_ANCHOR_GAP = 8;
/** Smallest distance between the popover and either side of the screen. */
export const POPOVER_EDGE_MARGIN = 16;

interface PlacePopoverInput {
  anchor: AnchorRect;
  popover: { width: number; height: number };
  screen: { width: number; height: number };
  /** The space above the popover that belongs to the system and the screen's header (safe area + header). */
  topClearance: number;
  /** The space at the bottom that belongs to the system (home bar). */
  bottomClearance?: number;
}

/**
 * Where a popover goes so it floats over its button: its bottom edge 8pt above the button's top,
 * centred on the button, then kept 16pt from both screen edges. With no room above (it would reach
 * into `topClearance`), it flips to 8pt under the button's bottom edge.
 */
export function placeAnchoredPopover({
  anchor,
  popover,
  screen,
  topClearance,
  bottomClearance = 0,
}: PlacePopoverInput): PopoverPlacement {
  const anchorCentre = anchor.x + anchor.width / 2;
  const maxLeft = Math.max(POPOVER_EDGE_MARGIN, screen.width - POPOVER_EDGE_MARGIN - popover.width);
  const left = Math.min(Math.max(anchorCentre - popover.width / 2, POPOVER_EDGE_MARGIN), maxLeft);

  const aboveTop = anchor.y - POPOVER_ANCHOR_GAP - popover.height;
  const side = aboveTop >= topClearance ? 'above' : 'below';
  const wantedTop = side === 'above' ? aboveTop : anchor.y + anchor.height + POPOVER_ANCHOR_GAP;
  // Under the button it can still run past the bottom edge (a button near the bottom of a short
  // screen): keep it on screen rather than clipped.
  const maxTop = Math.max(topClearance, screen.height - bottomClearance - popover.height);
  const top = Math.min(wantedTop, maxTop);

  return { left, top, side };
}
