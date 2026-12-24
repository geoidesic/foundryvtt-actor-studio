import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSpellLimitsForClassLevel,
  maxSpellLevelForProgression,
  resolveMaxSpellLevelForClassSelection
} from '~/src/helpers/spellProgression';

vi.unmock('svelte/store');

/**
 * #331: dnd5e Artificer uses spellcasting.progression "artificer".
 * That value was unhandled, so level-up treated max spell level as 0
 * and skipped the Spells tab except when a new cantrip was gained.
 */
describe('#331 Artificer spell progression', () => {
  const artificerClass = {
    name: 'Artificer',
    type: 'class',
    system: {
      identifier: 'artificer',
      levels: 4,
      spellcasting: { progression: 'artificer', ability: 'int' },
      advancement: [
        { type: 'ScaleValue', title: 'Cantrips Known', level: 1, value: 2 }
      ]
    }
  };

  it('treats progression "artificer" as a round-up half caster in 2014', () => {
    expect(maxSpellLevelForProgression('artificer', 1, { rulesVersion: '2014' })).toBe(1);
    expect(maxSpellLevelForProgression('artificer', 4, { rulesVersion: '2014' })).toBe(1);
    expect(maxSpellLevelForProgression('artificer', 5, { rulesVersion: '2014' })).toBe(2);
    expect(maxSpellLevelForProgression('half', 1, { rulesVersion: '2014', classIdentifier: 'paladin' })).toBe(0);
  });

  it('resolves Artificer class items with progression "artificer"', () => {
    const atFour = resolveMaxSpellLevelForClassSelection({
      classDoc: artificerClass,
      classIdentifier: 'artificer',
      classLevel: 4,
      rulesVersion: '2014'
    });
    const atFive = resolveMaxSpellLevelForClassSelection({
      classDoc: { ...artificerClass, system: { ...artificerClass.system, levels: 5 } },
      classIdentifier: 'Artificer',
      classLevel: 5,
      rulesVersion: '2014'
    });

    expect(atFour).toEqual({ progression: 'artificer', maxSpellLevel: 1 });
    expect(atFive).toEqual({ progression: 'artificer', maxSpellLevel: 2 });
  });

  it('uses Artificer identifier fallback when the class item omits progression', () => {
    const result = resolveMaxSpellLevelForClassSelection({
      classDoc: { name: 'Artificer', system: { identifier: 'artificer', levels: 1 } },
      classIdentifier: 'Artificer',
      classLevel: 1,
      rulesVersion: '2014'
    });

    expect(result).toEqual({ progression: 'artificer', maxSpellLevel: 1 });
  });

  it('treats Artificer as an all-spells prepared caster in the fallback table', () => {
    expect(getSpellLimitsForClassLevel({
      classIdentifier: 'artificer',
      classItem: { system: { advancement: [] } },
      level: 1,
      rulesVersion: '2014'
    })).toEqual({
      cantrips: 0,
      spells: 0,
      hasAllSpells: true
    });
  });

  describe('level-up spell step', () => {
    let spellModule;
    let get;

    beforeEach(async () => {
      vi.resetModules();

      global.ui = { notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
      global.window = globalThis;
      window.GAS = {
        log: { d: vi.fn(), p: vi.fn(), e: vi.fn(), w: vi.fn(), g: vi.fn() },
        dnd5eRules: '2014'
      };
      global.game = {
        settings: { get: vi.fn(() => false) },
        user: { isGM: true },
        modules: { get: vi.fn(() => ({ active: false })) }
      };

      vi.doMock('svelte/store', async () => {
        const actual = await vi.importActual('svelte/store');
        return {
          ...actual,
          get: vi.fn((store) => {
            let value;
            const unsubscribe = store.subscribe((v) => {
              value = v;
            });
            unsubscribe();
            return value;
          })
        };
      });

      vi.doMock('~/src/stores/index', async () => {
        const { writable } = await vi.importActual('svelte/store');
        return {
          readOnlyTabs: writable([]),
          characterClass: writable(artificerClass),
          characterSubClass: writable(null),
          isLevelUp: writable(true),
          newLevelValueForExistingClass: writable(5),
          levelUpClassObject: writable(artificerClass),
          classUuidForLevelUp: writable(null)
        };
      });

      spellModule = await import('~/src/stores/spellSelection.js');
      ({ get } = await import('svelte/store'));

      spellModule.currentCharacter.set({
        name: 'Level 4 Artificer',
        getFlag: vi.fn(() => null),
        classes: { artificer: artificerClass },
        items: [artificerClass],
        system: {
          details: { level: 4 },
          spells: {
            spell1: { value: 3, max: 3 }
          }
        }
      });
      spellModule.selectedSpells.set(new Map());
    });

    it('requires spell updates when Artificer 4 levels to 5', () => {
      const progress = get(spellModule.spellProgress);

      expect(progress.hasAllSpells).toBe(true);
      expect(progress.noUpdatesNeeded).toBe(false);
    });
  });

  it('reports a new Artificer spell tier at level 5 for the level-up FSM', async () => {
    global.window = globalThis;
    window.GAS = {
      log: { d: vi.fn(), p: vi.fn(), e: vi.fn(), w: vi.fn(), g: vi.fn() },
      dnd5eRules: '2014'
    };

    const { levelUpFSMContext } = await import('~/src/helpers/LevelUpStateMachine.js');
    expect(levelUpFSMContext._getMaxSpellLevelForProgression(4, 'artificer', 'artificer')).toBe(1);
    expect(levelUpFSMContext._getMaxSpellLevelForProgression(5, 'artificer', 'artificer')).toBe(2);
  });
});
