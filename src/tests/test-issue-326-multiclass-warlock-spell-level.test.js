import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('svelte/store');

/**
 * #326: Leveling Warlock 2 / Cleric 1 to Warlock 3 offers only 1st-level
 * Warlock spells. A Warlock 3 can learn 2nd-level spells.
 */
describe('#326 multiclass Warlock spell level', () => {
  let spellModule;
  let stores;

  beforeEach(async () => {
    vi.resetModules();

    global.window = global;
    global.ui = { notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
    global.foundry = { utils: { deepClone: (o) => JSON.parse(JSON.stringify(o)) } };
    global.game = {
      settings: { get: vi.fn(() => true) },
      actors: { get: vi.fn(), contents: [] },
    };
    global.window.GAS = {
      log: { d: vi.fn(), w: vi.fn(), e: vi.fn(), g: vi.fn(), p: vi.fn() },
      dnd5eRules: '2014',
    };

    const { writable } = await vi.importActual('svelte/store');
    const warlock = {
      name: 'Warlock',
      system: { identifier: 'warlock', levels: 3, spellcasting: { progression: 'pact' } },
    };
    const cleric = {
      name: 'Cleric',
      system: { identifier: 'cleric', levels: 1, spellcasting: { progression: 'full' } },
    };

    stores = {
      characterClass: writable(warlock),
      isLevelUp: writable(true),
      newLevelValueForExistingClass: writable(3),
      levelUpClassObject: writable(warlock),
      classUuidForLevelUp: writable(null),
      currentCharacter: writable({
        name: 'Warlock Cleric',
        items: [warlock, cleric, { type: 'subclass', name: 'The Fiend' }],
        classes: { warlock, cleric },
        system: {
          details: { level: 4 },
          spells: {
            spell1: { value: 2, max: 2 },
            pact: { value: 2, max: 2, level: 2 },
          },
        },
      }),
    };

    vi.doMock('~/src/stores/index', () => ({
      activeTab: writable('spells'),
      tabs: writable([]),
      readOnlyTabs: writable([]),
      preAdvancementSelections: writable({}),
      dropItemRegistry: { advanceQueue: vi.fn() },
      characterClass: stores.characterClass,
      characterSubClass: writable(null),
      level: writable(4),
      isLevelUp: stores.isLevelUp,
      newLevelValueForExistingClass: stores.newLevelValueForExistingClass,
      levelUpClassObject: stores.levelUpClassObject,
      classUuidForLevelUp: stores.classUuidForLevelUp,
      characterClass: stores.characterClass,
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
      advancementEntriesToArray: vi.fn((v) => (Array.isArray(v) ? v : [])),
    }));

    spellModule = await import('~/src/stores/spellSelection.js');
    spellModule.currentCharacter.set(stores.currentCharacterValue ?? null);
  });

  it('allows 2nd-level Warlock spells when Warlock 2 / Cleric 1 levels Warlock to 3', async () => {
    const { get } = await vi.importActual('svelte/store');
    const actor = {
      name: 'Warlock Cleric',
      items: [
        {
          type: 'class',
          name: 'Warlock',
          system: { identifier: 'warlock', levels: 3, spellcasting: { progression: 'pact' } },
        },
        {
          type: 'class',
          name: 'Cleric',
          system: { identifier: 'cleric', levels: 1, spellcasting: { progression: 'full' } },
        },
      ],
      system: {
        details: { level: 4 },
        spells: {
          spell1: { value: 2, max: 2 },
          pact: { value: 2, max: 2, level: 2 },
        },
      },
    };
    spellModule.currentCharacter.set(actor);

    expect(get(spellModule.maxSpellLevel)).toBe(2);
  });
});
