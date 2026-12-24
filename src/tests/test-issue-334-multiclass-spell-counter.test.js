import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile } from 'svelte/compiler';

vi.unmock('svelte/store');

/**
 * #334: Wizard 1 → Cleric 1 multiclass showed Spells 15/27.
 * 15 is the Cleric 1st-level list that was auto-added; 27 was the leftover
 * Wizard 1st-level list from character creation. The all-spells counter
 * computed its total from availableSpells inside a helper, so Svelte never
 * recomputed the denominator after the Cleric list loaded.
 */

function makeSpell(id, level) {
  return {
    id,
    _id: id,
    uuid: `Compendium.dnd5e.spells.${id}`,
    name: id,
    system: { level }
  };
}

describe('#334 multiclass all-spells counter', () => {
  it('recomputes the all-spells total when availableSpells changes', () => {
    const filename = resolve(process.cwd(), 'src/components/organisms/dnd5e/Tabs/Spells.svelte');
    const source = readFileSync(filename, 'utf8');
    const script = source.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    expect(script).toBeTruthy();
    const compiled = compile(`<script>${script}</script>`, { generate: 'dom', filename }).js.code;

    const lines = compiled.split('\n');
    const autoGrantIndex = lines.findIndex((line) => line.includes('autoGrantedSpells = getAutoSelectedSpells'));
    expect(autoGrantIndex).toBeGreaterThan(-1);
    expect(lines[autoGrantIndex]).toContain('$availableSpells');

    const autoGrantDirty = [...lines.slice(0, autoGrantIndex)].reverse()
      .find((line) => line.includes('$$self.$$.dirty'));
    expect(autoGrantDirty).toContain('$availableSpells');

    const countIndex = lines.findIndex((line) => line.includes('autoPopulateEligibleSpellCount = hasAllSpellsAccess'));
    expect(countIndex).toBeGreaterThan(-1);
    const countDirty = [...lines.slice(0, countIndex)].reverse()
      .find((line) => line.includes('$$self.$$.dirty'));
    expect(countDirty).toContain('autoGrantedSpells');
  });

  it('clears leftover availableSpells when a new spell-selection session starts', async () => {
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

    const { writable, get } = await vi.importActual('svelte/store');
    vi.doMock('~/src/stores/index', () => ({
      activeTab: writable('spells'),
      tabs: writable([]),
      readOnlyTabs: writable([]),
      preAdvancementSelections: writable({}),
      dropItemRegistry: { advanceQueue: vi.fn() },
      characterClass: writable({
        name: 'Wizard',
        system: { identifier: 'wizard', spellcasting: { progression: 'full' } }
      }),
      characterSubClass: writable(null),
      level: writable(1),
      isLevelUp: writable(false),
      newLevelValueForExistingClass: writable(false),
      levelUpClassObject: writable(null),
      classUuidForLevelUp: writable(null)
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

    const spellModule = await import('~/src/stores/spellSelection.js');
    const wizardLevel1 = Array.from({ length: 27 }, (_, index) => makeSpell(`wizard-${index}`, 1));
    spellModule.availableSpells.set(wizardLevel1);
    expect(get(spellModule.availableSpells)).toHaveLength(27);

    spellModule.initializeSpellSelection({
      name: 'Wizard Cleric',
      system: { details: { level: 2 }, classes: { wizard: { levels: 1 } } }
    });

    expect(get(spellModule.availableSpells)).toEqual([]);
  });

  it('clears availableSpells in resetStores', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/stores/index.js'), 'utf8');
    expect(source).toContain('availableSpells.set([])');
  });
});
