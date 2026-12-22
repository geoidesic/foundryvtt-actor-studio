import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('svelte/store');

/**
 * #325: Warlock spells added during creation are listed under 1st Level
 * instead of Pact Magic. dnd5e 4.x/5.x stores the spellcasting method on
 * system.method.
 */
describe('#325 Warlock spells are added as Pact Magic', () => {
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
    stores = {
      characterClass: writable({
        name: 'Warlock',
        system: { identifier: 'warlock', spellcasting: { progression: 'pact' } },
      }),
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

  it('stores a leveled Warlock spell with the Pact Magic method used by the sheet', async () => {
    const actor = {
      name: 'Warlock',
      id: 'warlock-1',
      items: [],
      createEmbeddedDocuments: vi.fn(async (_type, items) => items),
    };
    global.game.actors.get.mockImplementation((id) => (id === actor.id ? actor : null));
    global.game.actors.contents = [actor];

    const hex = {
      _id: 'hex',
      name: 'Hex',
      type: 'spell',
      system: {
        level: 1,
        method: 'spell',
        prepared: 0,
      },
      toObject() {
        return JSON.parse(JSON.stringify({
          _id: this._id,
          name: this.name,
          type: this.type,
          system: this.system,
        }));
      },
    };

    spellModule.selectedSpells.set(new Map([
      ['hex', { itemData: hex }],
    ]));

    const ok = await spellModule.finalizeSpellSelection(actor);
    expect(ok).toBe(true);

    const payload = actor.createEmbeddedDocuments.mock.calls[0][1];
    const created = payload.find((spell) => spell.name === 'Hex');
    expect(created.system.sourceClass).toBe('warlock');
    expect(created.system.method).toBe('pact');
  });
});
