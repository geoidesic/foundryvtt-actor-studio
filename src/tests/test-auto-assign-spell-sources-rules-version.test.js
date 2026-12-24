import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const MODULE_ID = 'foundryvtt-actor-studio';

function makePack({
  id,
  collection = `dnd5e.${id}`,
  label = id,
  rulesVersion,
  documentName = 'Item',
  hasSpells = false,
} = {}) {
  const index = {
    size: hasSpells ? 1 : 0,
    values: () => (hasSpells ? [{ type: 'spell' }] : [])[Symbol.iterator](),
  };
  return {
    documentName,
    collection,
    metadata: {
      id,
      name: id,
      path: `packs/${id}`,
      label,
      flags: rulesVersion ? { dnd5e: { rulesVersion } } : {},
    },
    index,
  };
}

function stubWorld({
  packs,
  rulesVersion = 'modern',
  packSourceConfiguration = {},
  filterByName = false,
} = {}) {
  const packList = packs;
  packList.filter = (predicate) => Array.prototype.filter.call(packList, predicate);

  globalThis.game = {
    packs: packList,
    settings: {
      settings: {
        has: (fullKey) => fullKey === `${MODULE_ID}.filterPackSourcesAppropriatelyByName`,
      },
      get: (moduleId, key) => {
        if (moduleId === MODULE_ID && key === 'filterPackSourcesAppropriatelyByName') return filterByName;
        if (moduleId === 'dnd5e' && key === 'rulesVersion') return rulesVersion;
        if (moduleId === 'dnd5e' && key === 'packSourceConfiguration') return packSourceConfiguration;
        return undefined;
      },
    },
  };
  globalThis.window = {
    GAS: { log: { d: vi.fn(), i: vi.fn(), w: vi.fn() } },
  };
  globalThis.dnd5e = {
    settings: {
      rulesVersion,
      packSourceConfiguration,
    },
  };
}

describe('auto-assign spell sources follow dnd5e 6.1 rules version (#335)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete globalThis.dnd5e;
  });

  it('ticks only spells24 in a 2024 world', async () => {
    stubWorld({
      rulesVersion: 'modern',
      packs: [
        makePack({ id: 'spells', rulesVersion: 'legacy' }),
        makePack({ id: 'spells24', rulesVersion: 'modern' }),
      ],
    });

    const { autoAssignSources } = await import('../helpers/Utility.js');
    expect(autoAssignSources().spells).toEqual(['dnd5e.spells24']);
  });

  it('ticks only spells in a 2014 world', async () => {
    stubWorld({
      rulesVersion: 'legacy',
      packs: [
        makePack({ id: 'spells', rulesVersion: 'legacy' }),
        makePack({ id: 'spells24', rulesVersion: 'modern' }),
      ],
    });

    const { autoAssignSources } = await import('../helpers/Utility.js');
    expect(autoAssignSources().spells).toEqual(['dnd5e.spells']);
  });

  it('still ticks unflagged homebrew spell packs', async () => {
    stubWorld({
      rulesVersion: 'modern',
      packs: [
        makePack({ id: 'spells24', rulesVersion: 'modern' }),
        makePack({
          id: 'homebrew-spells',
          collection: 'world.homebrew-spells',
          label: 'Homebrew Spells',
        }),
      ],
    });

    const { autoAssignSources } = await import('../helpers/Utility.js');
    expect(autoAssignSources().spells).toEqual(['dnd5e.spells24', 'world.homebrew-spells']);
  });

  it('honors an explicit dnd5e pack source override for the other edition', async () => {
    stubWorld({
      rulesVersion: 'modern',
      packSourceConfiguration: { 'dnd5e.spells': true },
      packs: [
        makePack({ id: 'spells', rulesVersion: 'legacy' }),
        makePack({ id: 'spells24', rulesVersion: 'modern' }),
      ],
    });

    const { autoAssignSources } = await import('../helpers/Utility.js');
    expect(autoAssignSources().spells).toEqual(['dnd5e.spells', 'dnd5e.spells24']);
  });

  it('skips a matching SRD pack the GM disabled in dnd5e pack sources', async () => {
    stubWorld({
      rulesVersion: 'modern',
      packSourceConfiguration: { 'dnd5e.spells24': false },
      packs: [
        makePack({ id: 'spells24', rulesVersion: 'modern' }),
      ],
    });

    const { autoAssignSources } = await import('../helpers/Utility.js');
    expect(autoAssignSources().spells).toEqual([]);
  });

  it('keeps both SRD packs when neither pack has a rulesVersion flag', async () => {
    stubWorld({
      rulesVersion: 'modern',
      packs: [
        makePack({ id: 'spells' }),
        makePack({ id: 'spells24' }),
      ],
    });

    const { autoAssignSources } = await import('../helpers/Utility.js');
    expect(autoAssignSources().spells).toEqual(['dnd5e.spells', 'dnd5e.spells24']);
  });

  it('applies the same rules-version gate when Filter Pack Sources Appropriately by Name is on', async () => {
    stubWorld({
      rulesVersion: 'modern',
      filterByName: true,
      packs: [
        makePack({ id: 'spells', rulesVersion: 'legacy' }),
        makePack({ id: 'spells24', rulesVersion: 'modern' }),
      ],
    });

    const { autoAssignSources } = await import('../helpers/Utility.js');
    expect(autoAssignSources().spells).toEqual(['dnd5e.spells24']);
  });
});
