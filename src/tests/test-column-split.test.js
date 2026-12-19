import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LEFT_RATIO,
  DRAG_FLOOR_PX,
  MIN_LEFT_PX,
  MIN_RIGHT_PX,
  SNAP_DEADZONE_PX,
  SPLITTER_PX,
  clampDragLeftWidth,
  defaultLeftWidth,
  leftWidthFromRatio,
  ratioFromLeftWidth,
  shouldCollapseFromDrag,
  snapLeftWidth,
  twoColumnFits,
} from '~/src/helpers/columnSplit.js';

describe('columnSplit (#132)', () => {
  it('requires room for both minimum columns plus the splitter', () => {
    const minFit = MIN_LEFT_PX + MIN_RIGHT_PX + SPLITTER_PX;
    expect(twoColumnFits(minFit)).toBe(true);
    expect(twoColumnFits(minFit - 1)).toBe(false);
  });

  it('caps the default left width at 30% of the layout', () => {
    expect(defaultLeftWidth(1000)).toBe(Math.round(1000 * DEFAULT_LEFT_RATIO));
    expect(defaultLeftWidth(1000)).toBeLessThan(400);
  });

  it('keeps the two-column minimum when 30% would undershoot it', () => {
    expect(defaultLeftWidth(720)).toBe(MIN_LEFT_PX);
  });

  it('snaps to the default width inside the deadzone', () => {
    const fallback = defaultLeftWidth(1000);
    expect(snapLeftWidth(fallback + SNAP_DEADZONE_PX, 1000)).toBe(fallback);
    expect(snapLeftWidth(fallback + SNAP_DEADZONE_PX + 1, 1000)).toBe(fallback + SNAP_DEADZONE_PX + 1);
  });

  it('clamps drag width between the floor and the remaining right panel', () => {
    expect(clampDragLeftWidth(10, 1000)).toBe(DRAG_FLOOR_PX);
    expect(clampDragLeftWidth(900, 1000)).toBe(1000 - MIN_RIGHT_PX - SPLITTER_PX);
  });

  it('collapses when a drag is released below the two-column minimum', () => {
    expect(shouldCollapseFromDrag(MIN_LEFT_PX - 1)).toBe(true);
    expect(shouldCollapseFromDrag(MIN_LEFT_PX)).toBe(false);
  });

  it('stores a custom ratio and restores the default as null', () => {
    expect(ratioFromLeftWidth(defaultLeftWidth(1000), 1000)).toBeNull();
    expect(ratioFromLeftWidth(250, 1000)).toBe(0.25);
    expect(leftWidthFromRatio(0.25, 1000)).toBe(250);
    expect(leftWidthFromRatio(null, 1000)).toBe(defaultLeftWidth(1000));
  });
});
