import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('svelte/store');

/**
 * #332: After leveling a character, creating a Warlock 1 without reloading
 * uses leftover spell state from the previous session.
 *
 * Reported symptoms:
 * - After an Eldritch Knight: 2 cantrips and 0 spells
 * - After leveling a Warlock to 3: 2nd-level spells are offered
 *
 * Expected for Warlock 1: 2 cantrips, 2 spells, only 1st-level spells.
 */

const ekSpellsKnownScale = {
  3: { value: 3 },
  4: { value: 4 },
  7: { value: 5 },
};

const ekCantripsKnownScale = {
  3: { value: 2 },
  10: { value: 3 },
};

function scaleAdvancement(title, identifier, scale) {
  return {
    type: 'ScaleValue',
    title,
    levels: Object.keys(scale).map(Number),
    configuration: {
      identifier,
      type: 'number',
      scale,
    },
  };
}

function eldritchKnightSubclass() {
  const cantrips = scaleAdvancement('Cantrips Known', 'cantrips-known', ekCantripsKnownScale);
  const spells = scaleAdvancement('Spells Known', 'spells-known', ekSpellsKnownScale);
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

function warlockClass({ levels = 1 } = {}) {
  return {
    type: 'class',
    name: 'Warlock',
    system: {
      identifier: 'warlock',
      levels,
      spellcasting: { progression: 'pact', ability: 'cha' },
      advancement: [
        scaleAdvancement('Cantrips Known', 'cantrips-known', {
          1: { value: 2 },
          4: { value: 3 },
          10: { value: 4 },
        }),
        scaleAdvancement('Spells Known', 'spells-known', {
          1: { value: 2 },
          2: { value: 3 },
          3: { value: 4 },
        }),
      ],
    },
  };
}

function fighterClass({ levels = 3 } = {}) {
  return {
    type: 'class',
    name: 'Fighter',
    system: {
      identifier: 'fighter',
      levels,
      spellcasting: { progression: 'none' },
    },
  };
}

function actorItems(items) {
  const list = [...items];
  list.find = Array.prototype.find.bind(list);
  list.filter = Array.prototype.filter.bind(list);
  return list;
}

describe('#332 new character spell choices after a previous level-up', () => {
  let spellModule;
  let stores;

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
    stores = {
      characterClass: writable(null),
      characterSubClass: writable(null),
      isLevelUp: writable(false),
      newLevelValueForExistingClass: writable(false),
      levelUpClassObject: writable(null),
      classUuidForLevelUp: writable(null),
    };

    vi.doMock('~/src/stores/index', () => ({
      activeTab: writable('spells'),
      tabs: writable([]),
      readOnlyTabs: writable([]),
      preAdvancementSelections: writable({}),
      dropItemRegistry: { advanceQueue: vi.fn() },
      characterClass: stores.characterClass,
      characterSubClass: stores.characterSubClass,
      level: writable(1),
      isLevelUp: stores.isLevelUp,
      newLevelValueForExistingClass: stores.newLevelValueForExistingClass,
      levelUpClassObject: stores.levelUpClassObject,
      classUuidForLevelUp: stores.classUuidForLevelUp,
    }));

    vi.doMock('~/src/stores/storeDefinitions', () => ({
      actorInGame: writable(null),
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
  });

  async function readSpellState() {
    const { get } = await vi.importActual('svelte/store');
    return {
      limits: get(spellModule.spellLimits),
      maxSpellLevel: get(spellModule.maxSpellLevel),
      currentCharacter: get(spellModule.currentCharacter),
    };
  }

  function startWarlockCreation() {
    stores.isLevelUp.set(false);
    stores.newLevelValueForExistingClass.set(false);
    stores.levelUpClassObject.set(null);
    stores.characterClass.set(warlockClass({ levels: 1 }));
    stores.characterSubClass.set(null);
  }

  it('asks a new Warlock 1 for 2 cantrips and 2 first-level spells after an Eldritch Knight level-up', async () => {
    const fighter = fighterClass({ levels: 4 });
    const subclass = eldritchKnightSubclass();
    spellModule.initializeSpellSelection({
      name: 'Previous Eldritch Knight',
      items: actorItems([fighter, subclass]),
      classes: { fighter },
      system: {
        details: { level: 4 },
        spells: { spell1: { value: 3, max: 3 } },
      },
      getFlag: vi.fn(() => undefined),
    });
    stores.isLevelUp.set(true);
    stores.newLevelValueForExistingClass.set(4);
    stores.levelUpClassObject.set(fighter);
    stores.characterClass.set(fighter);
    stores.characterSubClass.set(subclass);

    startWarlockCreation();

    const state = await readSpellState();
    expect(state.limits.cantrips).toBe(2);
    expect(state.limits.spells).toBe(2);
    expect(state.maxSpellLevel).toBe(1);
  });

  it('offers only 1st-level spells to a new Warlock 1 after a previous Warlock was leveled to 3', async () => {
    const previousWarlock = warlockClass({ levels: 3 });
    spellModule.initializeSpellSelection({
      name: 'Previous Warlock',
      items: actorItems([previousWarlock]),
      classes: { warlock: previousWarlock },
      system: {
        details: { level: 3 },
        spells: {
          pact: { value: 2, max: 2 },
          spell1: { value: 0, max: 0 },
          spell2: { value: 2, max: 2 },
        },
      },
      getFlag: vi.fn(() => undefined),
    });
    stores.isLevelUp.set(true);
    stores.newLevelValueForExistingClass.set(3);
    stores.levelUpClassObject.set(previousWarlock);
    stores.characterClass.set(previousWarlock);

    startWarlockCreation();

    const leftover = await readSpellState();
    expect(leftover.currentCharacter?.name).toBe('Previous Warlock');

    const state = leftover;
    expect(state.limits.cantrips).toBe(2);
    expect(state.limits.spells).toBe(2);
    expect(state.maxSpellLevel).toBe(1);
  });

  it('clears the previous actor when a new Actor Studio session starts', async () => {
    const previousWarlock = warlockClass({ levels: 3 });
    spellModule.initializeSpellSelection({
      name: 'Previous Warlock',
      items: actorItems([previousWarlock]),
      classes: { warlock: previousWarlock },
      system: {
        details: { level: 3 },
        spells: { spell2: { value: 2, max: 2 }, pact: { value: 2, max: 2 } },
      },
      getFlag: vi.fn(() => undefined),
    });

    spellModule.resetSpellSelectionState();
    startWarlockCreation();
    const state = await readSpellState();
    expect(state.currentCharacter).toBeNull();
    expect(state.maxSpellLevel).toBe(1);
    expect(state.limits.cantrips).toBe(2);
    expect(state.limits.spells).toBe(2);
  });
});
