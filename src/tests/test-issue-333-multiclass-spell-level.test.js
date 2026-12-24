import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('svelte/store');

/**
 * #333: Wizard 1 / Cleric 1 leveling Wizard to 2 is offered 2nd-level Wizard
 * spells because combined caster slots include 2nd-level slots. Spell learning
 * is based on the class being leveled, so Wizard 2 still learns only 1st-level
 * Wizard spells.
 */
describe('#333 multiclass caster spell level uses class level', () => {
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
    const wizard = {
      type: 'class',
      name: 'Wizard',
      system: { identifier: 'wizard', levels: 2, spellcasting: { progression: 'full' } },
    };
    const cleric = {
      type: 'class',
      name: 'Cleric',
      system: { identifier: 'cleric', levels: 1, spellcasting: { progression: 'full' } },
    };

    stores = {
      characterClass: writable(wizard),
      isLevelUp: writable(true),
      newLevelValueForExistingClass: writable(2),
      levelUpClassObject: writable(wizard),
      classUuidForLevelUp: writable(null),
      currentCharacter: writable({
        name: 'Wizard Cleric',
        items: [wizard, cleric],
        classes: { wizard, cleric },
        system: {
          details: { level: 3 },
          spells: {
            spell1: { value: 4, max: 4 },
            spell2: { value: 2, max: 2 },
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
      level: writable(3),
      isLevelUp: stores.isLevelUp,
      newLevelValueForExistingClass: stores.newLevelValueForExistingClass,
      levelUpClassObject: stores.levelUpClassObject,
      classUuidForLevelUp: stores.classUuidForLevelUp,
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
  });

  function multiclassActor({ wizardLevel }) {
    const wizard = {
      type: 'class',
      name: 'Wizard',
      system: { identifier: 'wizard', levels: wizardLevel, spellcasting: { progression: 'full' } },
    };
    const cleric = {
      type: 'class',
      name: 'Cleric',
      system: { identifier: 'cleric', levels: 1, spellcasting: { progression: 'full' } },
    };
    return {
      name: 'Wizard Cleric',
      items: [wizard, cleric],
      classes: { wizard, cleric },
      system: {
        details: { level: wizardLevel + 1 },
        spells: {
          spell1: { value: 4, max: 4 },
          spell2: { value: 2, max: 2 },
        },
      },
    };
  }

  it('offers only 1st-level Wizard spells when Wizard 1 / Cleric 1 levels Wizard to 2', async () => {
    const { get } = await vi.importActual('svelte/store');
    const wizard = {
      type: 'class',
      name: 'Wizard',
      system: { identifier: 'wizard', levels: 2, spellcasting: { progression: 'full' } },
    };
    stores.levelUpClassObject.set(wizard);
    stores.characterClass.set(wizard);
    stores.newLevelValueForExistingClass.set(2);
    spellModule.currentCharacter.set(multiclassActor({ wizardLevel: 2 }));

    expect(get(spellModule.maxSpellLevel)).toBe(1);
  });

  it('offers 2nd-level Wizard spells when Wizard 2 / Cleric 1 levels Wizard to 3', async () => {
    const { get } = await vi.importActual('svelte/store');
    const wizard = {
      type: 'class',
      name: 'Wizard',
      system: { identifier: 'wizard', levels: 3, spellcasting: { progression: 'full' } },
    };
    stores.levelUpClassObject.set(wizard);
    stores.characterClass.set(wizard);
    stores.newLevelValueForExistingClass.set(3);
    spellModule.currentCharacter.set(multiclassActor({ wizardLevel: 3 }));

    expect(get(spellModule.maxSpellLevel)).toBe(2);
  });

  it('offers only 1st-level Cleric spells when Wizard 2 / Cleric 1 levels Cleric to 2', async () => {
    const { get } = await vi.importActual('svelte/store');
    const wizard = {
      type: 'class',
      name: 'Wizard',
      system: { identifier: 'wizard', levels: 2, spellcasting: { progression: 'full' } },
    };
    const cleric = {
      type: 'class',
      name: 'Cleric',
      system: { identifier: 'cleric', levels: 2, spellcasting: { progression: 'full' } },
    };
    stores.levelUpClassObject.set(cleric);
    stores.characterClass.set(cleric);
    stores.newLevelValueForExistingClass.set(2);
    spellModule.currentCharacter.set({
      name: 'Wizard Cleric',
      items: [wizard, cleric],
      classes: { wizard, cleric },
      system: {
        details: { level: 4 },
        spells: {
          spell1: { value: 4, max: 4 },
          spell2: { value: 3, max: 3 },
        },
      },
    });

    expect(get(spellModule.maxSpellLevel)).toBe(1);
  });
});
