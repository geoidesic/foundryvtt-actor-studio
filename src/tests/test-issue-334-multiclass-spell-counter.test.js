/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tick } from 'svelte';
import { writable } from 'svelte/store';
import { JSDOM } from 'jsdom';

vi.unmock('svelte/store');

/**
 * #334: Wizard 1 → Cleric 1 multiclass showed Spells 15/27.
 * 15 is the Cleric 1st-level list that was auto-added; 27 was the leftover
 * Wizard 1st-level list from character creation.
 */

function makeSpell(id, level) {
  return {
    id,
    _id: id,
    uuid: `Compendium.dnd5e.spells.${id}`,
    name: id,
    type: 'spell',
    system: { level },
    toObject() {
      return { ...this };
    }
  };
}

function makeSpellPool(prefix, count) {
  return Array.from({ length: count }, (_, index) => makeSpell(`${prefix}-${index}`, 1));
}

function readSpellCounter(root) {
  const values = [...root.querySelectorAll('.panel-header-grid .grid-item.value')]
    .map((node) => node.textContent.trim());
  return values[1] || '';
}

async function waitFor(predicate, label) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    await tick();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    if (predicate()) return;
  }
  throw new Error(`Timed out waiting for ${label}`);
}

describe('#334 multiclass all-spells counter', () => {
  let spellModule;
  let stores;
  let actor;
  let wizardSpells;
  let clericSpells;
  let SpellsTab;

  beforeEach(async () => {
    vi.resetModules();

    wizardSpells = makeSpellPool('wizard', 27);
    clericSpells = makeSpellPool('cleric', 15);

    const wizard = {
      type: 'class',
      name: 'Wizard',
      system: { identifier: 'wizard', levels: 1, spellcasting: { progression: 'full' } }
    };
    const cleric = {
      type: 'class',
      name: 'Cleric',
      system: { identifier: 'cleric', levels: 1, spellcasting: { progression: 'full' } }
    };

    const items = [wizard];
    items.filter = Array.prototype.filter.bind(items);
    actor = {
      id: 'wizard-cleric',
      name: 'Wizard Cleric',
      items,
      classes: { wizard },
      system: {
        details: { level: 1 },
        spells: { spell1: { value: 2, max: 2 } }
      },
      getFlag: vi.fn(() => null),
      toObject() {
        return { name: this.name, items: this.items, system: this.system };
      }
    };

    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    global.Node = dom.window.Node;

    global.ui = { notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
    global.foundry = {
      utils: {
        deepClone: (o) => JSON.parse(JSON.stringify(o)),
        fromUuid: vi.fn(async () => null),
        fromUuidSync: vi.fn(() => null)
      }
    };
    global.fromUuid = global.foundry.utils.fromUuid;
    global.game = {
      settings: { get: vi.fn(() => true) },
      actors: { get: vi.fn(), contents: [] },
      i18n: { localize: vi.fn((key) => key) },
      modules: { get: vi.fn(() => ({ active: false })) },
      user: { isGM: true }
    };
    global.window.GAS = {
      log: { d: vi.fn(), w: vi.fn(), e: vi.fn(), g: vi.fn(), p: vi.fn() },
      dnd5eRules: '2014'
    };

    stores = {
      readOnlyTabs: writable([]),
      characterClass: writable(wizard),
      characterSubClass: writable(null),
      isLevelUp: writable(true),
      newLevelValueForExistingClass: writable(false),
      levelUpClassObject: writable(cleric),
      classUuidForLevelUp: writable('cleric-uuid'),
      actorInGame: writable(actor)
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
      classUuidForLevelUp: stores.classUuidForLevelUp
    }));

    vi.doMock('~/src/stores/storeDefinitions', () => ({
      actorInGame: stores.actorInGame,
      characterClass: stores.characterClass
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

    spellModule = await import('~/src/stores/spellSelection');
    vi.spyOn(spellModule, 'loadAvailableSpells').mockImplementation(async () => {
      // Yield so leftover/initialize store flushes settle before the Cleric list lands,
      // matching the real async compendium load that produced 15/27.
      await Promise.resolve();
      spellModule.availableSpells.set(clericSpells);
      return clericSpells;
    });

    SpellsTab = (await import('~/src/components/organisms/dnd5e/Tabs/Spells.svelte')).default;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows 15/15 after leftover Wizard spells are replaced by the Cleric list', async () => {
    spellModule.availableSpells.set(wizardSpells);
    spellModule.selectedSpells.set(new Map());

    const doc = global.document;
    const target = doc.createElement('div');
    doc.body.appendChild(target);
    const component = new SpellsTab({
      target,
      context: new Map([['#doc', writable(actor)]])
    });

    try {
      await waitFor(
        () => readSpellCounter(target) === '15/15',
        `Cleric counter, got "${readSpellCounter(target)}"`
      );
    } catch (error) {
      const { get } = await vi.importActual('svelte/store');
      const ctxAvailable = component.$$?.ctx?.[24];
      const ctxGranted = component.$$?.ctx?.[15];
      throw new Error([
        error.message,
        `storeAvailable=${get(spellModule.availableSpells).length}:${get(spellModule.availableSpells)[0]?.id || ''}`,
        `ctxAvailable=${ctxAvailable?.length}:${ctxAvailable?.[0]?.id || ''}`,
        `ctxGranted=${ctxGranted?.length}:${ctxGranted?.[0]?.id || ''}`,
        `selected=${get(spellModule.selectedSpells).size}:${[...get(spellModule.selectedSpells).keys()][0] || ''}`
      ].join('; '));
    }

    const { get } = await vi.importActual('svelte/store');
    const selectedIds = [...get(spellModule.selectedSpells).keys()];
    expect(readSpellCounter(target)).toBe('15/15');
    expect(readSpellCounter(target)).not.toBe('15/27');
    expect(selectedIds).toHaveLength(15);
    expect(selectedIds.every((id) => String(id).startsWith('cleric-'))).toBe(true);
    component.$destroy();
    target.remove();
  });

  it('clears leftover availableSpells when a new spell-selection session starts', async () => {
    const { get } = await vi.importActual('svelte/store');
    spellModule.availableSpells.set(wizardSpells);
    expect(get(spellModule.availableSpells)).toHaveLength(27);

    spellModule.initializeSpellSelection(actor);

    expect(get(spellModule.availableSpells)).toEqual([]);
  });

  it('clears availableSpells in resetStores', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/stores/index.js'), 'utf8');
    expect(source).toContain('availableSpells.set([])');
  });
});
