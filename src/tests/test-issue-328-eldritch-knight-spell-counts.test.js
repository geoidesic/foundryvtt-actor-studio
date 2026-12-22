import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('svelte/store');

/**
 * #328: A custom 2014 Eldritch Knight with Cantrips Known and Spells Known
 * advancements asks for the wrong number of spells at levels 7 and 10.
 *
 * dnd5e ScaleValue.levels is the list of class levels in configuration.scale,
 * not the spell counts. Change-only scales reproduce the reported counts:
 * level 7 asks for 10, level 10 asks for 0 cantrips and 14 spells.
 */

const spellsKnownScale = {
  3: { value: 3 },
  4: { value: 4 },
  7: { value: 5 },
  8: { value: 6 },
  10: { value: 7 },
  11: { value: 8 },
  13: { value: 9 },
  14: { value: 10 },
  16: { value: 11 },
  19: { value: 12 },
  20: { value: 13 },
};

const cantripsKnownScale = {
  3: { value: 2 },
  10: { value: 3 },
};

function scaleAdvancement(title, identifier, scale) {
  return {
    type: 'ScaleValue',
    title,
    // Live dnd5e ScaleValue.levels returns the class levels present in the scale.
    levels: Object.keys(scale).map(Number),
    configuration: {
      identifier,
      type: 'number',
      scale,
    },
  };
}

function eldritchKnightSubclass() {
  const cantrips = scaleAdvancement('Cantrips Known', 'cantrips-known', cantripsKnownScale);
  const spells = scaleAdvancement('Spells Known', 'spells-known', spellsKnownScale);
  // dnd5e subclass advancement.byLevel includes every class level, even when empty.
  const byLevel = {};
  for (let level = 1; level <= 20; level += 1) {
    byLevel[level] = [
      ...(cantrips.levels.includes(level) ? [cantrips] : []),
      ...(spells.levels.includes(level) ? [spells] : []),
    ];
  }

  return {
    type: 'subclass',
    name: 'Eldritch Knight',
    system: {
      identifier: 'eldritch-knight',
      spellcasting: { progression: 'third', ability: 'int' },
      advancement: [cantrips, spells],
    },
    advancement: { byLevel },
  };
}

describe('#328 Eldritch Knight spell selection counts', () => {
  let spellModule;
  let levelStore;

  beforeEach(async () => {
    vi.resetModules();

    global.window = global;
    global.ui = { notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
    global.foundry = {
      utils: {
        deepClone: (o) => JSON.parse(JSON.stringify(o)),
        fromUuidSync: vi.fn(() => null),
      },
    };
    global.game = {
      settings: { get: vi.fn(() => true) },
      actors: { get: vi.fn(), contents: [] },
    };
    global.window.GAS = {
      log: { d: vi.fn(), w: vi.fn(), e: vi.fn(), g: vi.fn(), p: vi.fn() },
      dnd5eRules: '2014',
    };

    const { writable } = await vi.importActual('svelte/store');
    const fighter = {
      type: 'class',
      name: 'Fighter',
      system: { identifier: 'fighter', levels: 7, spellcasting: { progression: 'none' } },
    };
    levelStore = writable(7);

    vi.doMock('~/src/stores/index', () => ({
      activeTab: writable('spells'),
      tabs: writable([]),
      readOnlyTabs: writable([]),
      preAdvancementSelections: writable({}),
      dropItemRegistry: { advanceQueue: vi.fn() },
      characterClass: writable(fighter),
      characterSubClass: writable(eldritchKnightSubclass()),
      level: levelStore,
      isLevelUp: writable(true),
      newLevelValueForExistingClass: levelStore,
      levelUpClassObject: writable(fighter),
      classUuidForLevelUp: writable(null),
    }));

    vi.doMock('~/src/stores/storeDefinitions', () => ({
      actorInGame: writable({}),
    }));

    vi.doMock('~/src/lib/workflow.js', () => ({
      handleAdvancementCompletion: vi.fn(),
      handleFinalizeSpells: vi.fn(),
      handleSpellsCompleteLevelUp: vi.fn(async () => {}),
    }));

    vi.doMock('~/src/helpers/AdvancementManager', () => ({
      AdvancementManager: class AdvancementManager {},
      destroyAdvancementManagers: vi.fn(),
      createTestAdvancementManager: vi.fn(),
      default: { destroyAdvancementManagers: vi.fn() },
    }));

    vi.doMock('~/src/helpers/Utility', () => ({
      getPacksFromSettings: vi.fn(() => []),
      extractItemsFromPacksAsync: vi.fn(() => Promise.resolve([])),
      advancementEntriesToArray: vi.fn((value) => {
        if (Array.isArray(value)) return value;
        if (value && typeof value === 'object') return Object.values(value);
        return [];
      }),
    }));

    spellModule = await import('~/src/stores/spellSelection.js');

    const subclass = eldritchKnightSubclass();
    spellModule.currentCharacter.set({
      name: 'Eldritch Knight',
      items: [fighter, subclass],
      getFlag: vi.fn(() => undefined),
      system: { details: { level: 6 } },
    });
  });

  async function limitsAt(level) {
    const { get } = await vi.importActual('svelte/store');
    levelStore.set(level);
    return get(spellModule.spellLimits);
  }

  it('asks for the spells gained from level 2 to 3', async () => {
    const limits = await limitsAt(3);
    expect(limits.cantrips).toBe(2);
    expect(limits.spells).toBe(3);
  });

  it('asks for 1 spell at level 7, matching Spells Known 4 → 5', async () => {
    const limits = await limitsAt(7);
    expect(limits.spells).toBe(1);
    expect(limits.cantrips).toBe(0);
  });

  it('asks for 1 cantrip and 1 spell at level 10', async () => {
    const limits = await limitsAt(10);
    expect(limits.cantrips).toBe(1);
    expect(limits.spells).toBe(1);
  });
});
