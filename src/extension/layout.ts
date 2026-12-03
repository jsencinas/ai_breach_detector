// Pure placement math for the live typing indicator (no DOM access, so it is
// unit-tested in Node).

export interface Rect {
  readonly top: number;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/**
 * Where to put the indicator (viewport coordinates, for `position: fixed`):
 * just above the composer's right edge; below it if there's no room above;
 * inside its top-right corner if there's no room either way. Always kept
 * inside the viewport horizontally.
 */
export function placeIndicator(anchor: Rect, size: Size, viewport: Size, gap = 8): { top: number; left: number } {
  let top = anchor.top - size.height - gap;
  if (top < gap) {
    top = anchor.bottom + gap;
    if (top + size.height > viewport.height - gap) top = Math.max(gap, anchor.top + gap);
  }
  const maxLeft = Math.max(gap, viewport.width - size.width - gap);
  const left = Math.min(Math.max(anchor.right - size.width, gap), maxLeft);
  return { top: Math.round(top), left: Math.round(left) };
}
