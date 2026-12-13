import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('Multiclass spell finalize sets sourceClass', () => {
  let spellModule;
  let stores;

  beforeEach(async () => {
    vi.resetModules();

    global.window = global;
    global.ui = { notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
    global.foundry = { utils: { deepClone: (o) => JSON.parse(JSON.stringify(o)) } };
    global.game = {
      settings: { get: vi.fn(() => true) },
      actors: { get: vi.fn(), contents: [] }
    };
    global.window.GAS = {
      log: { d: vi.fn(), w: vi.fn(), e: vi.fn(), g: vi.fn(), p: vi.fn() },
      dnd5eRules: '2014'
    };

    vi.doMock('svelte/store', async () => {
      const actual = await vi.importActual('svelte/store');
      return {
        ...actual,
        get: (store) => {
          let value;
          const unsub = store.subscribe((v) => { value = v; });
          unsub();
          return value;
        }
      };
    });

    const { writable } = await vi.importActual('svelte/store');
    stores = {
      readOnlyTabs: writable([]),
      characterClass: writable({
        name: 'Warlock',
        system: { identifier: 'warlock', spellcasting: { progression: 'pact' } }
      }),
      characterSubClass: writable(null),
      isLevelUp: writable(true),
      newLevelValueForExistingClass: writable(false),
      levelUpClassObject: writable({
        name: 'Cleric',
        system: { identifier: 'cleric', spellcasting: { progression: 'full' } }
      }),
      classUuidForLevelUp: writable(null),
      currentCharacter: writable(null)
    };

    vi.doMock('~/src/stores/index', () => ({
      activeTab: writable('spells'),
      tabs: writable([]),
      readOnlyTabs: stores.readOnlyTabs,
      preAdvancementSelections: writable({}),
      dropItemRegistry: { advanceQueue: vi.fn() },
      characterClass: stores.characterClass,
      characterSubClass: stores.characterSubClass,
      level: writable(2),
      isLevelUp: stores.isLevelUp,
      newLevelValueForExistingClass: stores.newLevelValueForExistingClass,
      levelUpClassObject: stores.levelUpClassObject,
      classUuidForLevelUp: stores.classUuidForLevelUp,
      currentCharacter: stores.currentCharacter
    }));

    vi.doMock('~/src/stores/storeDefinitions', () => ({
      actorInGame: writable({})
    }));

    vi.doMock('~/src/lib/workflow.js', () => ({
      handleAdvancementCompletion: vi.fn(),
      handleFinalizeSpells: vi.fn(),
      handleSpellsCompleteLevelUp: vi.fn(async () => {})
    }));

    vi.doMock('~/src/helpers/AdvancementManager', () => ({
      AdvancementManager: class AdvancementManager {},
      destroyAdvancementManagers: vi.fn(),
      createTestAdvancementManager: vi.fn(),
      default: { destroyAdvancementManagers: vi.fn() }
    }));

    vi.doMock('~/src/helpers/Utility', () => ({
      getPacksFromSettings: vi.fn(() => []),
      extractItemsFromPacksAsync: vi.fn(() => Promise.resolve([])),
      advancementEntriesToArray: vi.fn((v) => (Array.isArray(v) ? v : []))
    }));

    spellModule = await import('~/src/stores/spellSelection.js');
  });

  it('tags finalized spells with the multiclass sourceClass (cleric)', async () => {
    const actor = {
      name: 'Warlock Cleric',
      id: 'actor-mc',
      items: [
        { name: 'Eldritch Blast', type: 'spell', system: { sourceClass: 'warlock', level: 0 } }
      ],
      createEmbeddedDocuments: vi.fn(async (_type, items) => items)
    };
    global.game.actors.get.mockImplementation((id) => (id === 'actor-mc' ? actor : null));
    global.game.actors.contents = [actor];

    spellModule.selectedSpells.set(new Map([
      ['s1', { itemData: { _id: 's1', name: 'Sacred Flame', type: 'spell', system: { level: 0 } } }],
      ['s2', { itemData: { _id: 's2', name: 'Cure Wounds', type: 'spell', system: { level: 1 } } }]
    ]));

    const ok = await spellModule.finalizeSpellSelection(actor);
    expect(ok).toBe(true);

    const payload = actor.createEmbeddedDocuments.mock.calls[0][1];
    expect(payload).toHaveLength(2);
    expect(payload.every((s) => s.system.sourceClass === 'cleric')).toBe(true);
    expect(payload.find((s) => s.name === 'Cure Wounds').system.preparation?.mode).not.toBe('pact');
  });

  it('allows the same spell name under a different sourceClass', async () => {
    const actor = {
      name: 'Paladin Cleric',
      id: 'actor-mc',
      items: [
        { name: 'Cure Wounds', type: 'spell', system: { sourceClass: 'paladin', level: 1 } }
      ],
      createEmbeddedDocuments: vi.fn(async (_type, items) => items)
    };
    global.game.actors.get.mockImplementation((id) => (id === 'actor-mc' ? actor : null));
    global.game.actors.contents = [actor];

    spellModule.selectedSpells.set(new Map([
      ['s1', { itemData: { _id: 's1', name: 'Cure Wounds', type: 'spell', system: { level: 1 } } }]
    ]));

    const ok = await spellModule.finalizeSpellSelection(actor);
    expect(ok).toBe(true);

    const payload = actor.createEmbeddedDocuments.mock.calls[0][1];
    expect(payload).toHaveLength(1);
    expect(payload[0].name).toBe('Cure Wounds');
    expect(payload[0].system.sourceClass).toBe('cleric');
  });

  it('skips duplicate when same name and same sourceClass already exist', async () => {
    const actor = {
      name: 'Cleric',
      id: 'actor-mc',
      items: [
        { name: 'Cure Wounds', type: 'spell', system: { sourceClass: 'cleric', level: 1 } }
      ],
      createEmbeddedDocuments: vi.fn(async (_type, items) => items)
    };
    global.game.actors.get.mockImplementation((id) => (id === 'actor-mc' ? actor : null));
    global.game.actors.contents = [actor];

    spellModule.selectedSpells.set(new Map([
      ['s1', { itemData: { _id: 's1', name: 'Cure Wounds', type: 'spell', system: { level: 1 } } }]
    ]));

    const ok = await spellModule.finalizeSpellSelection(actor);
    expect(ok).toBe(true);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('sets preparation.mode to pact for warlock sourceClass leveled spells', async () => {
    stores.isLevelUp.set(false);
    stores.levelUpClassObject.set(null);
    stores.characterClass.set({
      name: 'Warlock',
      system: { identifier: 'warlock', spellcasting: { progression: 'pact' } }
    });

    const actor = {
      name: 'Warlock',
      id: 'actor-mc',
      items: [],
      createEmbeddedDocuments: vi.fn(async (_type, items) => items)
    };
    global.game.actors.get.mockImplementation((id) => (id === 'actor-mc' ? actor : null));
    global.game.actors.contents = [actor];

    spellModule.selectedSpells.set(new Map([
      ['s1', { itemData: { _id: 's1', name: 'Hex', type: 'spell', system: { level: 1 } } }],
      ['s0', { itemData: { _id: 's0', name: 'Eldritch Blast', type: 'spell', system: { level: 0 } } }]
    ]));

    const ok = await spellModule.finalizeSpellSelection(actor);
    expect(ok).toBe(true);

    const payload = actor.createEmbeddedDocuments.mock.calls[0][1];
    const hex = payload.find((s) => s.name === 'Hex');
    const blast = payload.find((s) => s.name === 'Eldritch Blast');
    expect(hex.system.sourceClass).toBe('warlock');
    expect(hex.system.preparation.mode).toBe('pact');
    expect(blast.system.sourceClass).toBe('warlock');
    expect(blast.system.preparation?.mode).not.toBe('pact');
  });
});
