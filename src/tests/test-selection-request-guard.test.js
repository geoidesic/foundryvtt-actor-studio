import { describe, it, expect } from 'vitest';
import {
  createSelectionRequestGuard,
  canCommitSelectionWrite,
} from '~/src/helpers/Utility.js';

describe('createSelectionRequestGuard', () => {
  it('keeps the latest begin() current and invalidates older ones', async () => {
    const guard = createSelectionRequestGuard();
    const first = guard.begin();
    const second = guard.begin();

    expect(first()).toBe(false);
    expect(second()).toBe(true);

    await Promise.resolve();
    expect(second()).toBe(true);

    guard.invalidate();
    expect(second()).toBe(false);
  });

  it('ignores stale async completion after a newer selection', async () => {
    const guard = createSelectionRequestGuard();
    const writes = [];
    let releaseFirst;
    const firstGate = new Promise((resolve) => {
      releaseFirst = resolve;
    });

    const firstIsCurrent = guard.begin();
    const firstPending = (async () => {
      await firstGate;
      if (!firstIsCurrent()) return;
      writes.push('A');
    })();

    const secondIsCurrent = guard.begin();
    if (secondIsCurrent()) writes.push('B');

    releaseFirst();
    await firstPending;

    expect(writes).toEqual(['B']);
  });
});

describe('canCommitSelectionWrite', () => {
  it('blocks reactive writes when dropdown pending uuid differs from store uuid (#295)', () => {
    expect(canCommitSelectionWrite('race-2', 'race-1')).toBe(false);
    expect(canCommitSelectionWrite('race-1', 'race-1')).toBe(true);
    expect(canCommitSelectionWrite('race-1', null)).toBe(true);
    expect(canCommitSelectionWrite(null, 'race-1')).toBe(false);
  });
});
