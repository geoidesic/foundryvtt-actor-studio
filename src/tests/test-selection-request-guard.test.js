import { describe, it, expect } from 'vitest';
import { createSelectionRequestGuard } from '~/src/helpers/Utility.js';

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
