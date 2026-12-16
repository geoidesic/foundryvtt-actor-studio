import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  determineSpellListClass,
  parseSpellcastingFromDescription,
  resolveSpellListClassForSelection,
  resolveSpellSourceClassIdentifier
} from '~/src/helpers/LevelUpStateMachine';

describe('determineSpellListClass', () => {
  beforeEach(() => {
    // Mock window.GAS.log for testing
    global.window = {
      GAS: {
        log: {
          d: vi.fn(),
          w: vi.fn(),
          e: vi.fn()
        }
      }
    };
  });

  it('should return Wizard for Eldritch Knight subclass via droppedItems', () => {
    const mockActor = {
      name: 'Test Fighter',
      getFlag: vi.fn().mockReturnValue({
        subclass: [
          {
            type: 'subclass',
            uuid: 'Compendium.dnd5e.classfeatures.eldritch-knight'
          }
        ]
      }),
      items: [],
      system: {
        classes: {}
      }
    };

    // Mock fromUuidSync to return a mock Eldritch Knight subclass item
    const mockEldritchKnightItem = {
      name: 'Eldritch Knight',
      system: {
        description: {
          value: 'You learn spells from the Wizard spell list.'
        }
      }
    };

    // Mock foundry.utils.fromUuidSync
    global.foundry = {
      utils: {
        fromUuidSync: vi.fn().mockReturnValue(mockEldritchKnightItem)
      }
    };

    const result = determineSpellListClass(mockActor);
    expect(result).toBe('Wizard');
  });

  it('should return Wizard for Eldritch Knight subclass via actor items', () => {
    const mockActor = {
      name: 'Test Fighter',
      getFlag: vi.fn().mockReturnValue(null),
      items: [
        {
          type: 'subclass',
          name: 'Eldritch Knight',
          system: {
            identifier: 'eldritch-knight',
            description: {
              value: 'You learn spells from the Wizard spell list.'
            }
          }
        }
      ],
      system: {
        classes: {}
      }
    };

    // Mock foundry.utils.fromUuidSync
    global.foundry = {
      utils: {
        fromUuidSync: vi.fn().mockReturnValue(null)
      }
    };

    const result = determineSpellListClass(mockActor);
    expect(result).toBe('Wizard');
  });

  it('should return Wizard for Eldritch Knight subclass via class data', () => {
    const mockActor = {
      name: 'Test Fighter',
      getFlag: vi.fn().mockReturnValue(null),
      items: [],
      system: {
        classes: {
          fighter: {
            system: {
              subclass: 'eldritchknight'
            }
          }
        }
      }
    };

    // Mock foundry.utils.fromUuidSync
    global.foundry = {
      utils: {
        fromUuidSync: vi.fn().mockReturnValue(null)
      }
    };

    const result = determineSpellListClass(mockActor);
    expect(result).toBe('Wizard');
  });

  it('should return Sorcerer for Aberrant Mind subclass', () => {
    const mockActor = {
      name: 'Test Sorcerer',
      getFlag: vi.fn().mockReturnValue(null),
      items: [
        {
          type: 'subclass',
          name: 'Aberrant Mind',
          system: {
            identifier: 'aberrant-mind',
            description: {
              value: 'You learn spells from the Sorcerer spell list.'
            }
          }
        }
      ],
      system: {
        classes: {}
      }
    };

    // Mock foundry.utils.fromUuidSync
    global.foundry = {
      utils: {
        fromUuidSync: vi.fn().mockReturnValue(null)
      }
    };

    const result = determineSpellListClass(mockActor);
    expect(result).toBe('Sorcerer');
  });

  it('should return base class when no subclass is found', () => {
    const mockActor = {
      name: 'Test Wizard',
      getFlag: vi.fn().mockReturnValue(null),
      items: [],
      system: {
        classes: {
          wizard: {
            system: {
              subclass: null
            }
          }
        }
      }
    };

    // Mock foundry.utils.fromUuidSync
    global.foundry = {
      utils: {
        fromUuidSync: vi.fn().mockReturnValue(null)
      }
    };

    const result = determineSpellListClass(mockActor);
    expect(result).toBe('wizard');
  });

  it('should return null when no actor is provided', () => {
    const result = determineSpellListClass(null);
    expect(result).toBe(null);
  });

  it('should return null when actor has no system data', () => {
    const mockActor = {
      name: 'Test Actor',
      getFlag: vi.fn().mockReturnValue(null),
      items: []
    };

    const result = determineSpellListClass(mockActor);
    expect(result).toBe(null);
  });
});

describe('parseSpellcastingFromDescription', () => {
  it('should parse Wizard spell list from description', () => {
    const mockItem = {
      system: {
        description: {
          value: 'You learn spells from the Wizard spell list.'
        }
      }
    };

    const result = parseSpellcastingFromDescription(mockItem);
    expect(result).toBe('Wizard');
  });

  it('should parse Sorcerer spell list from description', () => {
    const mockItem = {
      system: {
        description: {
          value: 'You learn spells from the Sorcerer spell list.'
        }
      }
    };

    const result = parseSpellcastingFromDescription(mockItem);
    expect(result).toBe('Sorcerer');
  });

  it('should parse Bard spell list from description', () => {
    const mockItem = {
      system: {
        description: {
          value: 'You learn spells from the Bard spell list.'
        }
      }
    };

    const result = parseSpellcastingFromDescription(mockItem);
    expect(result).toBe('Bard');
  });

  it('should return null when no description is found', () => {
    const mockItem = {
      system: {}
    };

    const result = parseSpellcastingFromDescription(mockItem);
    expect(result).toBe(null);
  });

  it('should return null when no spell list is mentioned', () => {
    const mockItem = {
      system: {
        description: {
          value: 'This is just a regular feature with no spellcasting.'
        }
      }
    };

    const result = parseSpellcastingFromDescription(mockItem);
    expect(result).toBe(null);
  });

  it('should handle case-insensitive matching', () => {
    const mockItem = {
      system: {
        description: {
          value: 'You learn spells from the WIZARD SPELL LIST.'
        }
      }
    };

    const result = parseSpellcastingFromDescription(mockItem);
    expect(result).toBe('Wizard');
  });
});

describe('resolveSpellListClassForSelection (multiclass)', () => {
  beforeEach(() => {
    global.window = {
      GAS: {
        log: {
          d: vi.fn(),
          w: vi.fn(),
          e: vi.fn()
        }
      }
    };
    global.foundry = {
      utils: {
        fromUuidSync: vi.fn().mockReturnValue(null)
      }
    };
  });

  it('prefers the level-up class over existing actor spellcasting (warlock -> cleric)', () => {
    const warlockActor = {
      name: 'Warlock Multiclass',
      getFlag: vi.fn().mockReturnValue(null),
      items: [
        {
          type: 'subclass',
          name: 'The Fiend',
          system: {
            identifier: 'the-fiend',
            spellcasting: { ability: 'cha' },
            description: { value: 'You learn spells from the warlock spell list.' }
          }
        }
      ],
      system: {
        classes: {
          warlock: { system: { subclass: 'thefiend' } }
        }
      }
    };

    const clericClass = {
      name: 'Cleric',
      system: {
        identifier: 'cleric',
        spellcasting: { progression: 'full', ability: 'wis' }
      }
    };

    // Actor alone would resolve to Warlock
    expect(determineSpellListClass(warlockActor)).toBe('Warlock');

    const result = resolveSpellListClassForSelection({
      actor: warlockActor,
      isLevelUp: true,
      levelUpClassObject: clericClass
    });

    expect(result).toBe('cleric');
  });

  it('falls back to subclass spell list when leveling a non-caster (fighter EK)', () => {
    const fighterActor = {
      name: 'EK Fighter',
      getFlag: vi.fn().mockReturnValue(null),
      items: [
        {
          type: 'subclass',
          name: 'Eldritch Knight',
          system: {
            identifier: 'eldritch-knight',
            description: { value: 'You learn spells from the Wizard spell list.' }
          }
        }
      ],
      system: { classes: { fighter: { system: { subclass: 'eldritchknight' } } } }
    };

    const fighterClass = {
      name: 'Fighter',
      system: {
        identifier: 'fighter',
        spellcasting: { progression: 'none' }
      }
    };

    const result = resolveSpellListClassForSelection({
      actor: fighterActor,
      isLevelUp: true,
      levelUpClassObject: fighterClass
    });

    expect(result).toBe('Wizard');
  });

  it('uses the leveled spellcasting class when continuing an existing caster', () => {
    const result = resolveSpellListClassForSelection({
      actor: {
        name: 'Wizard',
        getFlag: vi.fn().mockReturnValue(null),
        items: [],
        system: { classes: { wizard: { system: { subclass: null } } } }
      },
      isLevelUp: true,
      levelUpClassObject: {
        name: 'Wizard',
        system: { identifier: 'wizard', spellcasting: { progression: 'full' } }
      }
    });

    expect(result).toBe('wizard');
  });
});

describe('resolveSpellSourceClassIdentifier', () => {
  it('returns the level-up class identifier during level-up', () => {
    expect(resolveSpellSourceClassIdentifier({
      isLevelUp: true,
      levelUpClassObject: { system: { identifier: 'Cleric' } },
      characterClass: { system: { identifier: 'warlock' } }
    })).toBe('cleric');
  });

  it('falls back to character class during creation', () => {
    expect(resolveSpellSourceClassIdentifier({
      isLevelUp: false,
      levelUpClassObject: null,
      characterClass: { system: { identifier: 'Warlock' } }
    })).toBe('warlock');
  });
});
