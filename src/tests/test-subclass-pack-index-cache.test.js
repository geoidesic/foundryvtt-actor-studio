/**
 * Cached subclass pack index used for class/subclass dropdowns (#282).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const MODULE_ID = 'foundryvtt-actor-studio';

vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio',
  LOG_PREFIX: 'GAS',
  MODULE_CODE: 'GAS',
  LOG_PREFIX_COLOR: '',
  LOG_STYLES: {},
}));

describe('subclass pack index cache (#282)', () => {
  beforeEach(() => {
    vi.resetModules();
    globalThis.game = {
      modules: { get: vi.fn(() => undefined) },
      settings: {
        settings: { has: vi.fn(() => true) },
        get: vi.fn((moduleId, key, fallback) => {
          if (moduleId === MODULE_ID && key === 'showPackLabelInSelect') return false;
          return fallback;
        }),
      },
    };
    globalThis.window = {
      GAS: { log: { d: vi.fn(), w: vi.fn(), e: vi.fn(), i: vi.fn() } },
    };
    globalThis.ui = { notifications: { error: vi.fn() } };
  });

  function makePack(id, entries) {
    return {
      metadata: { id, name: id, label: id, type: 'Item', path: '', system: 'dnd5e' },
      getIndex: vi.fn(async () => {
        const map = new Map(entries.map((entry) => [entry._id, entry]));
        return {
          entries: () => map.entries(),
        };
      }),
    };
  }

  it('loads pack index once and filters subclasses by class identifier', async () => {
    const {
      getFilteredSubclassesForClassIdentifier,
      getSubclassPackIndexEntries,
      invalidateSubclassPackIndexCache,
    } = await import('../helpers/Utility.js');

    invalidateSubclassPackIndexCache();

    const pack = makePack('test.subclasses', [
      {
        _id: '1',
        name: 'Champion',
        img: 'c.svg',
        type: 'subclass',
        folder: null,
        uuid: 'Compendium.test.subclasses.Item.1',
        system: { classIdentifier: 'fighter' },
      },
      {
        _id: '2',
        name: 'Evocation',
        img: 'e.svg',
        type: 'subclass',
        folder: null,
        uuid: 'Compendium.test.subclasses.Item.2',
        system: { classIdentifier: 'wizard' },
      },
      {
        _id: '3',
        name: 'Fighter',
        img: 'f.svg',
        type: 'class',
        folder: null,
        uuid: 'Compendium.test.subclasses.Item.3',
        system: { classIdentifier: 'fighter' },
      },
    ]);

    const packs = [pack];
    const first = await getFilteredSubclassesForClassIdentifier('fighter', packs);
    const second = await getFilteredSubclassesForClassIdentifier('fighter', packs);
    await getSubclassPackIndexEntries(packs);

    expect(pack.getIndex).toHaveBeenCalledTimes(1);
    expect(first).toHaveLength(1);
    expect(first[0].label).toBe('Champion');
    expect(first[0].value).toBe('Compendium.test.subclasses.Item.1');
    expect(second).toEqual(first);
  });

  it('returns empty when class identifier is missing', async () => {
    const {
      getFilteredSubclassesForClassIdentifier,
      invalidateSubclassPackIndexCache,
    } = await import('../helpers/Utility.js');
    invalidateSubclassPackIndexCache();
    expect(await getFilteredSubclassesForClassIdentifier(null, [])).toEqual([]);
  });

  it('rebuilds index after invalidateSubclassPackIndexCache', async () => {
    const {
      getSubclassPackIndexEntries,
      invalidateSubclassPackIndexCache,
    } = await import('../helpers/Utility.js');

    invalidateSubclassPackIndexCache();
    const pack = makePack('test.subclasses', [
      {
        _id: '1',
        name: 'Champion',
        img: 'c.svg',
        type: 'subclass',
        folder: null,
        uuid: 'Compendium.test.subclasses.Item.1',
        system: { classIdentifier: 'fighter' },
      },
    ]);

    await getSubclassPackIndexEntries([pack]);
    invalidateSubclassPackIndexCache();
    await getSubclassPackIndexEntries([pack]);
    expect(pack.getIndex).toHaveBeenCalledTimes(2);
  });
});
