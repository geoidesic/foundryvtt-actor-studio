import { beforeEach, describe, expect, it, vi } from 'vitest';

const packs = [];

vi.mock('~/src/helpers/Utility', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getPacksFromSettings: vi.fn(() => packs)
  };
});

import {
  invalidateSpellLoadCache,
  loadAvailableSpells
} from '~/src/stores/spellSelection';

function spell(id, name) {
  return {
    id,
    _id: id,
    name,
    type: 'spell',
    uuid: `Compendium.dnd5e.spells.Item.${id}`,
    system: { level: 0, school: 'evo' },
    flags: {}
  };
}

describe('spell load cache', () => {
  beforeEach(() => {
    invalidateSpellLoadCache();
    packs.length = 0;
    window.GAS = window.GAS || {};
    window.GAS.dnd5eVersion = 3;
    window.GAS.log = window.GAS.log || { d() {}, w() {}, e() {}, g() {}, p() {} };
  });

  it('reuses compendium documents across class and grant list loads', async () => {
    const getDocuments = vi.fn(async () => [spell('fb', 'Fire Bolt'), spell('cw', 'Cure Wounds')]);
    packs.push({
      collection: 'dnd5e.spells',
      getDocuments,
      getIndex: vi.fn(async () => new Map()),
      folders: new Map()
    });

    const wizard = await loadAvailableSpells('wizard', { commit: false });
    const grants = await loadAvailableSpells(['cleric', 'druid', 'wizard'], { commit: false });
    const wizardAgain = await loadAvailableSpells('wizard', { commit: false });

    expect(getDocuments).toHaveBeenCalledTimes(1);
    expect(wizard.map((entry) => entry.name)).toEqual(wizardAgain.map((entry) => entry.name));
    expect(grants.length).toBeGreaterThan(0);
  });

  it('loads configured spell packs in parallel', async () => {
    let active = 0;
    let peak = 0;
    const makePack = (collection, name) => ({
      collection,
      folders: new Map(),
      getIndex: vi.fn(async () => new Map()),
      getDocuments: vi.fn(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await Promise.resolve();
        active -= 1;
        return [spell(collection, name)];
      })
    });
    packs.push(makePack('pack.a', 'Fire Bolt'), makePack('pack.b', 'Cure Wounds'));

    await loadAvailableSpells('wizard', { commit: false });
    expect(peak).toBe(2);
  });

  it('reads packs again after the cache is invalidated', async () => {
    const getDocuments = vi.fn(async () => [spell('fb', 'Fire Bolt')]);
    packs.push({
      collection: 'dnd5e.spells',
      getDocuments,
      getIndex: vi.fn(async () => new Map()),
      folders: new Map()
    });

    await loadAvailableSpells('wizard', { commit: false });
    invalidateSpellLoadCache();
    await loadAvailableSpells('wizard', { commit: false });
    expect(getDocuments).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed spell load', async () => {
    let unavailable = true;
    const getDocuments = vi.fn(async () => {
      if (unavailable) throw new Error('pack unavailable');
      return [spell('fb', 'Fire Bolt')];
    });
    packs.push({
      collection: 'dnd5e.spells',
      getDocuments,
      getIndex: vi.fn(async () => new Map()),
      folders: new Map()
    });

    const failed = await loadAvailableSpells('wizard', { commit: false });
    unavailable = false;
    const retried = await loadAvailableSpells('wizard', { commit: false });

    expect(failed).toEqual([]);
    expect(getDocuments.mock.calls.length).toBeGreaterThan(1);
    expect(retried.map((entry) => entry.name)).toContain('Fire Bolt');
  });
});
