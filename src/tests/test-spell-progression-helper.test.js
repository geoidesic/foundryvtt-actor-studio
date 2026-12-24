import { describe, it, expect } from 'vitest';
import {
  getSpellLimitsForClassLevel,
  getSpellDeltaForClassLevel,
  maxSpellLevelForProgression,
  resolveMaxSpellLevelForClassSelection
} from '~/src/helpers/spellProgression';

describe('spellProgression helper', () => {
  it('ignores Max Prepared Spells for Actor Studio limits', () => {
    const classItem = {
      system: {
        advancement: [
          { type: 'ScaleValue', title: 'Cantrips Known', level: 1, value: 3 },
          { type: 'ScaleValue', title: 'Max Prepared Spells', level: 1, value: 6 }
        ]
      }
    };

    const limits = getSpellLimitsForClassLevel({
      classIdentifier: 'wizard',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });

    expect(limits).toEqual({
      cantrips: 3,
      spells: 6,
      hasAllSpells: false
    });
  });

  it('uses ScaleValue advancements for non-core classes', () => {
    const classItem = {
      system: {
        advancement: [
          { type: 'ScaleValue', title: 'Cantrips Known', level: 1, levels: [2, 2, 3] },
          { type: 'ScaleValue', title: 'Spells Known', level: 1, levels: [4, 5, 6] }
        ]
      }
    };

    const level1 = getSpellLimitsForClassLevel({
      classIdentifier: 'my-homebrew-mage',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });
    const level3 = getSpellLimitsForClassLevel({
      classIdentifier: 'my-homebrew-mage',
      classItem,
      level: 3,
      rulesVersion: '2014'
    });

    expect(level1).toEqual({
      cantrips: 2,
      spells: 4,
      hasAllSpells: false
    });
    expect(level3).toEqual({
      cantrips: 3,
      spells: 6,
      hasAllSpells: false
    });
  });

  it('treats ScaleValue Spells Known "All" as hasAllSpells (issue #296)', () => {
    const classItem = {
      system: {
        advancement: [
          { type: 'ScaleValue', title: 'Cantrips Known', level: 1, value: 2 },
          {
            type: 'ScaleValue',
            title: 'Spells Known',
            level: 1,
            configuration: {
              scale: {
                '1': { value: 'all' },
                '2': { value: 'All' },
                '3': { value: 'ALL' }
              }
            }
          }
        ]
      }
    };

    const level1 = getSpellLimitsForClassLevel({
      classIdentifier: 'artificer',
      classItem,
      level: 1,
      rulesVersion: '2024'
    });

    // Advancement "All" must win even if the table fallback is consulted.
    expect(level1).toEqual({
      cantrips: 2,
      spells: 0,
      hasAllSpells: true
    });
  });

  it('treats levels-array Spells Known "All" as hasAllSpells', () => {
    const classItem = {
      system: {
        advancement: [
          { type: 'ScaleValue', title: 'Cantrips Known', level: 1, levels: [3, 3] },
          { type: 'ScaleValue', title: 'Spells Known', level: 1, levels: ['All', 'All'] }
        ]
      }
    };

    const limits = getSpellLimitsForClassLevel({
      classIdentifier: 'my-cleric-like',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });
    const delta = getSpellDeltaForClassLevel({
      classIdentifier: 'my-cleric-like',
      classItem,
      oldLevel: 1,
      newLevel: 2,
      rulesVersion: '2014'
    });

    expect(limits).toEqual({
      cantrips: 3,
      spells: 0,
      hasAllSpells: true
    });
    expect(delta).toEqual({
      cantrips: 0,
      spells: 0,
      hasAllSpells: true
    });
  });

  it('keeps numeric Spells Known ScaleValues working when All is not used', () => {
    const classItem = {
      system: {
        advancement: [
          {
            type: 'ScaleValue',
            title: 'Spells Known',
            configuration: {
              scale: {
                '1': { value: 4 },
                '2': { value: 5 }
              }
            }
          }
        ]
      }
    };

    expect(getSpellLimitsForClassLevel({
      classIdentifier: 'custom-bard',
      classItem,
      level: 1,
      rulesVersion: '2014'
    })).toEqual({
      cantrips: 0,
      spells: 4,
      hasAllSpells: false
    });
  });

  it('calculates level-up deltas from ScaleValue progression', () => {
    const classItem = {
      system: {
        advancement: [
          { type: 'ScaleValue', title: 'Cantrips Known', level: 1, levels: [2, 3] },
          { type: 'ScaleValue', title: 'Spells Known', level: 1, levels: [3, 4] }
        ]
      }
    };

    const delta = getSpellDeltaForClassLevel({
      classIdentifier: 'my-homebrew-mage',
      classItem,
      oldLevel: 1,
      newLevel: 2,
      rulesVersion: '2014'
    });

    expect(delta).toEqual({
      cantrips: 1,
      spells: 1,
      hasAllSpells: false
    });
  });

  it('returns null when no recognized spell limit advancements exist', () => {
    const classItem = {
      system: {
        advancement: [
          { type: 'ScaleValue', title: 'Fighting Style Choices', level: 1, value: 1 }
        ]
      }
    };

    const limits = getSpellLimitsForClassLevel({
      classIdentifier: 'fighter',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });

    expect(limits).toBeNull();
  });

  it('treats Artificer as an All-spells prepared caster from the table', () => {
    const classItem = {
      system: {
        advancement: [
          { type: 'ScaleValue', title: 'Cantrips Known', level: 1, value: 2 }
        ]
      }
    };

    expect(getSpellLimitsForClassLevel({
      classIdentifier: 'artificer',
      classItem,
      level: 1,
      rulesVersion: '2014'
    })).toEqual({
      cantrips: 2,
      spells: 0,
      hasAllSpells: true
    });
  });

  it('falls back to spellsKnown.json for spells when Spells Known advancement is absent', () => {
    const classItem = {
      system: {
        advancement: [
          { type: 'ScaleValue', title: 'Cantrips Known', level: 1, value: 3 }
        ]
      }
    };

    const limits = getSpellLimitsForClassLevel({
      classIdentifier: 'wizard',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });

    // Cantrips come from advancements, spells fall back to table (wizard L1 = 6)
    expect(limits).toEqual({
      cantrips: 3,
      spells: 6,
      hasAllSpells: false
    });
  });

  it('prefers ScaleValue levels array over direct value', () => {
    const classItem = {
      system: {
        advancement: [
          // direct value intentionally lower than level 1 array value
          { type: 'ScaleValue', title: 'Cantrips Known', level: 1, value: 1, levels: [3, 3, 3] }
        ]
      }
    };

    const limits = getSpellLimitsForClassLevel({
      classIdentifier: 'wizard',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });

    expect(limits?.cantrips).toBe(3);
  });

  it('reads level-mapped ScaleValue objects before scalar value', () => {
    const classItem = {
      system: {
        advancement: [
          {
            type: 'ScaleValue',
            title: 'Cantrips Known',
            level: 1,
            value: { '1': 3, '4': 4 }
          }
        ]
      }
    };

    const limits = getSpellLimitsForClassLevel({
      classIdentifier: 'wizard',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });

    expect(limits?.cantrips).toBe(3);
  });

  it('reads dnd5e configuration.scale level entries shaped as { value }', () => {
    const classItem = {
      system: {
        advancement: [
          {
            type: 'ScaleValue',
            title: 'Cantrips Known',
            configuration: {
              scale: {
                '1': { value: 3 },
                '4': { value: 4 },
                '10': { value: 5 }
              }
            }
          }
        ]
      }
    };

    const level1 = getSpellLimitsForClassLevel({
      classIdentifier: 'wizard',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });
    const level4 = getSpellLimitsForClassLevel({
      classIdentifier: 'wizard',
      classItem,
      level: 4,
      rulesVersion: '2014'
    });

    expect(level1?.cantrips).toBe(3);
    expect(level4?.cantrips).toBe(4);
  });

  it('reads dnd5e 5.3+ embedded advancements from Collection-like system.advancement (not an array)', () => {
    const embedded = [
      { type: 'ScaleValue', title: 'Cantrips Known', level: 1, value: 3 },
      { type: 'ScaleValue', title: 'Max Prepared Spells', level: 1, value: 6 }
    ];
    const classItem = {
      system: {
        advancement: {
          size: embedded.length,
          values: () => embedded.values()
        }
      }
    };

    const limits = getSpellLimitsForClassLevel({
      classIdentifier: 'wizard',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });

    expect(limits).toEqual({
      cantrips: 3,
      spells: 6,
      hasAllSpells: false
    });
  });

  it('reads configuration.scale when stored as a Map (dnd5e 5.3+)', () => {
    const scale = new Map([
      [1, { value: 3 }],
      [4, { value: 4 }]
    ]);
    const classItem = {
      system: {
        advancement: [
          {
            type: 'ScaleValue',
            title: 'Cantrips Known',
            level: 1,
            configuration: { scale }
          }
        ]
      }
    };

    const level1 = getSpellLimitsForClassLevel({
      classIdentifier: 'wizard',
      classItem,
      level: 1,
      rulesVersion: '2014'
    });
    const level4 = getSpellLimitsForClassLevel({
      classIdentifier: 'wizard',
      classItem,
      level: 4,
      rulesVersion: '2014'
    });

    expect(level1?.cantrips).toBe(3);
    expect(level4?.cantrips).toBe(4);
  });

  it('reads Map-based Spells Known "all" strings (dnd5e Anything scale type)', () => {
    const scale = new Map([
      [1, 'all'],
      [2, 'all']
    ]);
    const classItem = {
      system: {
        advancement: [
          { type: 'ScaleValue', title: 'Cantrips Known', level: 1, value: 2 },
          {
            type: 'ScaleValue',
            title: 'Spells Known',
            level: 1,
            configuration: { scale }
          }
        ]
      }
    };

    expect(getSpellLimitsForClassLevel({
      classIdentifier: 'artificer',
      classItem,
      level: 1,
      rulesVersion: '2024'
    })).toEqual({
      cantrips: 2,
      spells: 0,
      hasAllSpells: true
    });
  });

  it('uses prepared-spell advancement for 2024 sorcerer when spells-known advancement is absent', () => {
    const classItem = {
      system: {
        advancement: [
          {
            type: 'ScaleValue',
            title: 'Prepared Spells',
            level: 1,
            levels: [2, 4, 6]
          }
        ]
      }
    };

    const level2 = getSpellLimitsForClassLevel({
      classIdentifier: 'sorcerer',
      classItem,
      level: 2,
      rulesVersion: '2024'
    });
    const delta = getSpellDeltaForClassLevel({
      classIdentifier: 'sorcerer',
      classItem,
      oldLevel: 1,
      newLevel: 2,
      rulesVersion: '2024'
    });

    expect(level2?.spells).toBe(4);
    expect(delta?.spells).toBe(2);
  });

  it('does not use prepared-spell advancement for 2014 sorcerer fallback logic', () => {
    const classItem = {
      system: {
        advancement: [
          {
            type: 'ScaleValue',
            title: 'Prepared Spells',
            level: 1,
            levels: [2, 4, 6]
          }
        ]
      }
    };

    const level2 = getSpellLimitsForClassLevel({
      classIdentifier: 'sorcerer',
      classItem,
      level: 2,
      rulesVersion: '2014'
    });

    // Falls back to spellsKnown.json for 2014 sorcerer (L2 = 3)
    expect(level2?.spells).toBe(3);
  });

  it('uses class level, not combined slots, for max learnable spell level', () => {
    expect(maxSpellLevelForProgression('full', 2, { rulesVersion: '2014' })).toBe(1);
    expect(maxSpellLevelForProgression('full', 3, { rulesVersion: '2014' })).toBe(2);
    expect(maxSpellLevelForProgression('half', 1, { rulesVersion: '2014', classIdentifier: 'paladin' })).toBe(0);
    expect(maxSpellLevelForProgression('half', 5, { rulesVersion: '2014', classIdentifier: 'paladin' })).toBe(2);
    expect(maxSpellLevelForProgression('half', 1, { rulesVersion: '2024', classIdentifier: 'paladin' })).toBe(1);
    expect(maxSpellLevelForProgression('artificer', 1, { rulesVersion: '2014' })).toBe(1);
    expect(maxSpellLevelForProgression('artificer', 4, { rulesVersion: '2014' })).toBe(1);
    expect(maxSpellLevelForProgression('artificer', 5, { rulesVersion: '2014' })).toBe(2);
    expect(maxSpellLevelForProgression('third', 7, { rulesVersion: '2014' })).toBe(2);
    expect(maxSpellLevelForProgression('pact', 3, { rulesVersion: '2014' })).toBe(2);
  });

  it('keeps Wizard 2 max spell level at 1 even when the actor has 2nd-level slots', () => {
    const wizard = {
      name: 'Wizard',
      system: { identifier: 'wizard', levels: 2, spellcasting: { progression: 'full' } }
    };
    const result = resolveMaxSpellLevelForClassSelection({
      classDoc: wizard,
      classIdentifier: 'wizard',
      classLevel: 2,
      rulesVersion: '2014',
      actor: {
        items: [
          wizard,
          { type: 'class', name: 'Cleric', system: { identifier: 'cleric', levels: 1, spellcasting: { progression: 'full' } } }
        ],
        system: {
          spells: {
            spell1: { max: 4 },
            spell2: { max: 2 }
          }
        }
      }
    });

    expect(result).toEqual({ progression: 'full', maxSpellLevel: 1 });
  });
});
