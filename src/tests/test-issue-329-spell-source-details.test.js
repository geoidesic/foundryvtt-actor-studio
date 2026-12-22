import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('svelte/store');

import { mapSpellDocToAvailableSpell } from '~/src/helpers/spellLoading.js';

/**
 * #329: Bless added by Actor Studio has no source book and no Cleric/Paladin
 * tags. Bless dragged from the compendium has both.
 */
describe('#329 spells added by Actor Studio keep source details', () => {
  let spellModule;

  const bless = () => ({
    _id: 'bless',
    id: 'bless',
    name: 'Bless',
    type: 'spell',
    uuid: 'Compendium.dnd5e.spells.Item.bless',
    _stats: {
      compendiumSource: 'Compendium.dnd5e.spells.Item.bless',
    },
    flags: {
      core: { sourceId: 'Compendium.dnd5e.spells.Item.bless' },
    },
    system: {
      level: 1,
      school: 'enc',
      method: 'spell',
      source: {
        book: 'SRD 5.1',
        custom: '',
        rules: '2014',
      },
      properties: ['vocal', 'somatic', 'material'],
    },
    labels: {
      classes: 'Cleric, Paladin',
    },
    toObject() {
      return JSON.parse(JSON.stringify({
        _id: this._id,
        name: this.name,
        type: this.type,
        _stats: this._stats,
        flags: this.flags,
        system: this.system,
        labels: this.labels,
      }));
    },
  });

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

    vi.doMock('~/src/stores/index', () => ({
      activeTab: writable('spells'),
      tabs: writable([]),
      readOnlyTabs: writable([]),
      preAdvancementSelections: writable({}),
      dropItemRegistry: { advanceQueue: vi.fn() },
      characterClass: writable({
        name: 'Cleric',
        system: { identifier: 'cleric', spellcasting: { progression: 'full' } },
      }),
      characterSubClass: writable(null),
      level: writable(1),
      isLevelUp: writable(false),
      newLevelValueForExistingClass: writable(false),
      levelUpClassObject: writable(null),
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
      advancementEntriesToArray: vi.fn((v) => (Array.isArray(v) ? v : [])),
    }));

    spellModule = await import('~/src/stores/spellSelection.js');
  });

  it('keeps the source book and compendium source when Bless is added to the character', async () => {
    const actor = {
      name: 'Cleric',
      id: 'cleric-1',
      items: [],
      createEmbeddedDocuments: vi.fn(async (_type, items) => items),
    };
    global.game.actors.get.mockImplementation((id) => (id === actor.id ? actor : null));

    spellModule.selectedSpells.set(new Map([
      ['bless', { itemData: bless() }],
    ]));

    await spellModule.finalizeSpellSelection(actor);
    const created = actor.createEmbeddedDocuments.mock.calls[0][1][0];

    expect(created.system.source?.book).toBe('SRD 5.1');
    expect(created._stats?.compendiumSource).toBe('Compendium.dnd5e.spells.Item.bless');
  });

  it('keeps Cleric and Paladin class tags in the available spell data used for selection', () => {
    const mapped = mapSpellDocToAvailableSpell(bless());
    expect(mapped.labels?.classes).toBe('Cleric, Paladin');
    expect(mapped.system.source?.book).toBe('SRD 5.1');
    expect(mapped._stats?.compendiumSource).toBe('Compendium.dnd5e.spells.Item.bless');
  });
});
