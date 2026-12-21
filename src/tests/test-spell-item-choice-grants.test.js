/**
 * #176 — pending spell ItemChoice grants from actor items
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('svelte/store');

vi.mock('~/src/helpers/Utility', () => ({
  safeGetSetting: vi.fn((moduleId, key, fallback) => {
    if (key === 'enableSpellSelection') return true;
    return fallback;
  })
}));

import {
  classUuidForLevelUp,
  isLevelUp,
  newLevelValueForExistingClass
} from '~/src/stores/storeDefinitions';

import {
  collectPendingSpellItemChoiceGrants,
  getItemAdvancementEntries,
  hasPendingSpellItemChoiceGrants,
  spellLevelRangeFromRestriction,
  spellListIdentifiersFromRestriction,
  advancementArrayFromSource,
  writeSpellItemChoiceAdvancementValue
} from '~/src/helpers/spellItemChoiceGrants';

describe('spellItemChoiceGrants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isLevelUp.set(false);
    newLevelValueForExistingClass.set(false);
    classUuidForLevelUp.set(null);
  });

  function wizardWithLevelChoice(classLevel, choiceLevel = 3) {
    return {
      name: 'Wizard',
      system: { details: { level: classLevel } },
      items: [{
        id: 'wizard',
        name: 'Wizard',
        type: 'class',
        system: {
          levels: classLevel,
          identifier: 'wizard',
          advancement: [{
            _id: 'phMPazWUa6V23E8z',
            type: 'ItemChoice',
            title: '',
            configuration: {
              type: 'spell',
              choices: { [choiceLevel]: { count: 2, replacement: true } },
              spell: { ability: ['int'] }
            },
            value: { added: {} }
          }]
        }
      }]
    };
  }

  it('does not offer a class spell choice that belongs to a later class level', () => {
    expect(collectPendingSpellItemChoiceGrants(wizardWithLevelChoice(1))).toEqual([]);
  });

  it('offers a class spell choice once the class has reached that level', () => {
    const grants = collectPendingSpellItemChoiceGrants(wizardWithLevelChoice(3));
    expect(grants).toHaveLength(1);
    expect(grants[0].remaining).toBe(2);
    expect(grants[0].levelKey).toBe('3');
  });

  it('offers a later class spell choice while leveling up to that level', () => {
    isLevelUp.set(true);
    newLevelValueForExistingClass.set(3);
    const grants = collectPendingSpellItemChoiceGrants(wizardWithLevelChoice(2));
    expect(grants).toHaveLength(1);
    expect(grants[0].levelKey).toBe('3');
  });

  it('keeps level 0 feature spell choices during character creation', () => {
    const actor = {
      system: { details: { level: 0 } },
      items: [{
        id: 'race',
        name: 'Dragonborn - Chromatic',
        type: 'race',
        system: {
          advancement: [{
            _id: 'ancestral',
            type: 'ItemChoice',
            title: 'Ancestral Spells',
            configuration: {
              type: 'spell',
              choices: { 0: { count: 1 } },
              spell: { ability: ['cha'] }
            },
            value: { added: {} }
          }]
        }
      }]
    };
    expect(collectPendingSpellItemChoiceGrants(actor)).toHaveLength(1);
  });

  it('reads advancement from array, object map, and byId', () => {
    expect(getItemAdvancementEntries({
      system: { advancement: [{ type: 'ItemChoice', _id: 'a' }] }
    })).toHaveLength(1);

    expect(getItemAdvancementEntries({
      system: {
        advancement: {
          a: { type: 'ItemChoice', _id: 'a' }
        }
      }
    })).toHaveLength(1);

    expect(getItemAdvancementEntries({
      advancement: {
        byId: {
          a: { type: 'ItemChoice', id: 'a' }
        }
      }
    })).toHaveLength(1);
  });

  it('parses restriction spell lists and levels', () => {
    expect(spellListIdentifiersFromRestriction({
      list: ['class:cleric', 'class:druid', 'wizard']
    })).toEqual(['cleric', 'druid', 'wizard']);

    expect(spellLevelRangeFromRestriction({ level: '0' })).toEqual({ min: 0, max: 0 });
    expect(spellLevelRangeFromRestriction({ level: '1' })).toEqual({ min: 1, max: 1 });
    expect(spellLevelRangeFromRestriction({ level: 'available' })).toBeNull();
  });

  it('parses SetField-shaped and object-shaped restriction lists', () => {
    expect(spellListIdentifiersFromRestriction({
      list: new Set(['class:cleric', 'class:wizard'])
    })).toEqual(['cleric', 'wizard']);
    expect(spellListIdentifiersFromRestriction({
      list: { 0: 'class:druid', 1: 'wizard' }
    })).toEqual(['druid', 'wizard']);
  });

  it('falls back to cleric/druid/wizard lists for Magic Initiate without restriction.list', () => {
    const actor = {
      items: [{
        id: 'feat1',
        name: 'Magic Initiate',
        type: 'feat',
        system: {
          advancement: {
            cantrips: {
              _id: 'cantrips',
              type: 'ItemChoice',
              title: 'Learn Two Cantrips',
              configuration: {
                type: 'spell',
                choices: { 0: { count: 2, replacement: false } },
                restriction: { level: '0' },
                spell: { ability: ['int', 'wis', 'cha'] }
              },
              value: { ability: 'wis' }
            }
          }
        }
      }]
    };
    const grants = collectPendingSpellItemChoiceGrants(actor);
    expect(grants).toHaveLength(1);
    expect(grants[0].spellLists).toEqual(['cleric', 'druid', 'wizard']);
  });

  it('collects unfilled Magic Initiate-style ItemChoice grants', () => {
    const actor = {
      items: [{
        id: 'feat1',
        name: 'Magic Initiate',
        type: 'feat',
        system: {
          advancement: {
            cantrips: {
              _id: 'cantrips',
              type: 'ItemChoice',
              title: 'Learn Two Cantrips',
              configuration: {
                type: 'spell',
                choices: { 0: { count: 2, replacement: false } },
                restriction: {
                  list: ['class:cleric', 'class:druid', 'class:wizard'],
                  level: '0'
                },
                spell: { ability: ['int', 'wis', 'cha'] }
              },
              value: { added: {}, ability: 'wis' }
            },
            lvl1: {
              _id: 'lvl1',
              type: 'ItemChoice',
              title: 'Level 1 Spell',
              configuration: {
                type: 'spell',
                choices: { 0: { count: 1, replacement: false } },
                restriction: {
                  list: ['class:cleric', 'class:druid', 'class:wizard'],
                  level: '1'
                },
                spell: {}
              },
              value: {}
            }
          }
        }
      }]
    };

    const grants = collectPendingSpellItemChoiceGrants(actor);
    expect(grants).toHaveLength(2);
    expect(grants[0].remaining).toBe(2);
    expect(grants[0].spellLists).toEqual(['cleric', 'druid', 'wizard']);
    expect(grants[0].levelRange).toEqual({ min: 0, max: 0 });
    expect(grants[1].remaining).toBe(1);
    expect(hasPendingSpellItemChoiceGrants(actor)).toBe(true);
  });

  it('ignores filled grants and non-spell ItemChoices', () => {
    const actor = {
      items: [{
        id: 'feat1',
        name: 'Some Feat',
        system: {
          advancement: [{
            _id: 'filled',
            type: 'ItemChoice',
            title: 'Cantrips',
            configuration: {
              type: 'spell',
              choices: { 0: { count: 2 } },
              restriction: { level: '0' }
            },
            value: {
              added: {
                0: { a: 'Compendium.x.Spell.a', b: 'Compendium.x.Spell.b' }
              }
            }
          }, {
            _id: 'featPick',
            type: 'ItemChoice',
            configuration: {
              type: 'feat',
              choices: { 0: { count: 1 } }
            },
            value: {}
          }]
        }
      }]
    };

    expect(collectPendingSpellItemChoiceGrants(actor)).toHaveLength(0);
  });

  it('reads choices from configuration.toObject (MappingField-safe)', () => {
    const actor = {
      name: 'Fighter',
      items: [{
        id: 'feat1',
        name: 'Magic Initiate',
        type: 'feat',
        advancement: {
          byId: {
            cantrips: {
              id: 'cantrips',
              type: 'ItemChoice',
              title: 'Learn Two Cantrips',
              configuration: {
                type: 'spell',
                // Simulate MappingField: Object.keys(choices) empty, toObject works
                choices: {
                  toObject: () => ({ 0: { count: 2, replacement: false } })
                },
                toObject: () => ({
                  type: 'spell',
                  choices: { 0: { count: 2, replacement: false } },
                  restriction: {
                    list: ['class:cleric', 'class:druid', 'class:wizard'],
                    level: '0'
                  },
                  spell: { ability: ['wis'] }
                }),
                restriction: {
                  list: new Set(['class:cleric', 'class:druid', 'class:wizard']),
                  level: '0'
                },
                spell: {}
              },
              value: { added: {}, ability: 'wis' },
              getCounts: (level) => ({ current: 0, max: 2, full: false })
            }
          }
        }
      }]
    };

    // Make Object.keys(choices) look empty like some MappingField wrappers
    Object.defineProperty(actor.items[0].advancement.byId.cantrips.configuration, 'choices', {
      value: {
        toObject: () => ({ 0: { count: 2, replacement: false } })
      },
      enumerable: true
    });

    const grants = collectPendingSpellItemChoiceGrants(actor);
    expect(grants.length).toBeGreaterThanOrEqual(1);
    expect(grants[0].remaining).toBe(2);
  });

  it('writes spell grant choices into array advancements without converting them to objects', async () => {
    const item = {
      name: 'Sorcerer',
      type: 'class',
      _source: {
        system: {
          advancement: [
            { _id: 'trait', type: 'Trait', value: {} },
            { _id: 'grant1', type: 'ItemChoice', value: { added: {} } }
          ]
        }
      },
      update: vi.fn(async (changes) => {
        item.updated = changes;
      })
    };

    await writeSpellItemChoiceAdvancementValue(item, 'grant1', 0, { spellA: 'Compendium.dnd5e.spells.Item.a' }, 'cha');

    const written = item.update.mock.calls[0][0]['system.advancement'];
    expect(Array.isArray(written)).toBe(true);
    expect(written.find((entry) => entry._id === 'grant1').value.added[0]).toEqual({
      spellA: 'Compendium.dnd5e.spells.Item.a'
    });
    expect(written.find((entry) => entry._id === 'grant1').value.ability).toBe('cha');
    expect(Object.keys(item.update.mock.calls[0][0])).toEqual(['system.advancement']);
  });

  it('repairs an array advancement that a dotted update turned into an object', async () => {
    const damaged = {
      0: { _id: 'trait', type: 'Trait', value: {} },
      1: { _id: 'grant1', type: 'ItemChoice', value: { added: {} } },
      grant1: { _id: 'grant1', type: 'ItemChoice', value: { added: { 0: { old: 'Compendium.old' } } } }
    };
    expect(Array.isArray(advancementArrayFromSource(damaged))).toBe(true);

    const item = {
      name: 'Sorcerer',
      _source: { system: { advancement: damaged } },
      update: vi.fn(async () => {})
    };
    await writeSpellItemChoiceAdvancementValue(item, 'grant1', 0, { spellB: 'Compendium.dnd5e.spells.Item.b' });

    const written = item.update.mock.calls[0][0]['system.advancement'];
    expect(Array.isArray(written)).toBe(true);
    expect(written).toHaveLength(2);
    expect(written[1].value.added[0]).toEqual({ spellB: 'Compendium.dnd5e.spells.Item.b' });
  });

  it('keeps dotted updates for advancement data keyed by id', async () => {
    const item = {
      _source: {
        system: {
          advancement: {
            grant1: { _id: 'grant1', type: 'ItemChoice', value: {} }
          }
        }
      },
      update: vi.fn(async () => {})
    };

    await writeSpellItemChoiceAdvancementValue(item, 'grant1', 1, { spellC: 'Compendium.dnd5e.spells.Item.c' });
    expect(item.update).toHaveBeenCalledWith({
      'system.advancement.grant1.value.added.1': { spellC: 'Compendium.dnd5e.spells.Item.c' }
    });
  });

  it('returns empty when enableSpellSelection is off', async () => {
    const { safeGetSetting } = await import('~/src/helpers/Utility');
    safeGetSetting.mockImplementation((moduleId, key, fallback) => {
      if (key === 'enableSpellSelection') return false;
      return fallback;
    });

    const actor = {
      items: [{
        id: 'feat1',
        name: 'Magic Initiate',
        system: {
          advancement: [{
            _id: 'x',
            type: 'ItemChoice',
            configuration: {
              type: 'spell',
              choices: { 0: { count: 2 } },
              restriction: { level: '0' }
            },
            value: {}
          }]
        }
      }]
    };

    expect(collectPendingSpellItemChoiceGrants(actor)).toEqual([]);
  });
});
