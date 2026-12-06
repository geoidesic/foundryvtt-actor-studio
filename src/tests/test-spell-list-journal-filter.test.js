import { describe, it, expect, vi } from 'vitest';
import {
  normalizeSpellListClassIdentifiers,
  collectModuleSpellListPageUuids,
  resolveSpellListMembership,
  isSpellAllowedByListMembership,
  isSpellAvailableToClassIdentifiers,
  spellHasClassAssignment
} from '~/src/helpers/spellListJournalFilter';

describe('spellListJournalFilter', () => {
  describe('normalizeSpellListClassIdentifiers', () => {
    it('normalizes display names and arrays to identifiers', () => {
      expect(normalizeSpellListClassIdentifiers('Wizard')).toEqual(['wizard']);
      expect(normalizeSpellListClassIdentifiers(['Wizard', 'Sorcerer'])).toEqual(['wizard', 'sorcerer']);
      expect(normalizeSpellListClassIdentifiers('wizard')).toEqual(['wizard']);
    });
  });

  describe('collectModuleSpellListPageUuids', () => {
    it('collects spell list page UUIDs from active module flags', () => {
      const modules = [
        {
          active: true,
          flags: {
            dnd5e: {
              spellLists: [
                'Compendium.dnd-players-handbook.content.JournalEntry.phbSpells0000000.JournalEntryPage.wizard',
                'Compendium.dnd-players-handbook.content.JournalEntry.phbSpells0000000.JournalEntryPage.cleric'
              ]
            }
          }
        },
        {
          active: false,
          flags: {
            dnd5e: {
              spellLists: ['Compendium.other.spells.JournalEntryPage.ignore']
            }
          }
        }
      ];

      expect(collectModuleSpellListPageUuids({ modules })).toEqual([
        'Compendium.dnd-players-handbook.content.JournalEntry.phbSpells0000000.JournalEntryPage.wizard',
        'Compendium.dnd-players-handbook.content.JournalEntry.phbSpells0000000.JournalEntryPage.cleric'
      ]);
    });
  });

  describe('resolveSpellListMembership + isSpellAllowedByListMembership', () => {
    const WIZARD_ALARM = 'Compendium.dnd-players-handbook.spells.Item.phbsplAlarm00000';
    const WIZARD_BURNING = 'Compendium.dnd-players-handbook.spells.Item.phbsplBurningHa';
    const CLERIC_BLESS = 'Compendium.dnd-players-handbook.spells.Item.phbsplBless00000';
    const CLERIC_CURE = 'Compendium.dnd-players-handbook.spells.Item.phbsplCureWounds';
    const HOMEBREW = 'Compendium.world.spells.Item.homebrewBolt000';

    const pages = {
      wizardPage: {
        type: 'spells',
        system: {
          type: 'class',
          identifier: 'wizard',
          spells: [WIZARD_ALARM, WIZARD_BURNING],
          unlinkedSpells: []
        }
      },
      clericPage: {
        type: 'spells',
        system: {
          type: 'class',
          identifier: 'cleric',
          spells: [CLERIC_BLESS, CLERIC_CURE],
          unlinkedSpells: []
        }
      }
    };

    const fromUuid = vi.fn(async (uuid) => {
      if (uuid.endsWith('wizard')) return pages.wizardPage;
      if (uuid.endsWith('cleric')) return pages.clericPage;
      return null;
    });

    const fromUuidSync = vi.fn((uuid) => {
      const byUuid = {
        [WIZARD_ALARM]: { name: 'Alarm' },
        [WIZARD_BURNING]: { name: 'Burning Hands' },
        [CLERIC_BLESS]: { name: 'Bless' },
        [CLERIC_CURE]: { name: 'Cure Wounds' }
      };
      return byUuid[uuid] || null;
    });

    it('filters wizard to wizard-list spells and excludes other-class spells', async () => {
      const membership = await resolveSpellListMembership({
        classIdentifiers: 'Wizard',
        pageUuids: [
          'Compendium.pack.content.JournalEntry.x.JournalEntryPage.wizard',
          'Compendium.pack.content.JournalEntry.x.JournalEntryPage.cleric'
        ],
        fromUuid,
        fromUuidSync
      });

      expect(membership.hasLists).toBe(true);
      expect(membership.allowedUuids.has(WIZARD_ALARM)).toBe(true);
      expect(membership.allowedUuids.has(CLERIC_CURE)).toBe(false);

      const alarm = { type: 'spell', name: 'Alarm', uuid: WIZARD_ALARM };
      const cure = { type: 'spell', name: 'Cure Wounds', uuid: CLERIC_CURE };
      const blessByName = { type: 'spell', name: 'Bless', uuid: 'Compendium.dnd5e.spells.Item.srdBless' };
      const homebrew = { type: 'spell', name: "Bob's Bolt", uuid: HOMEBREW };

      expect(isSpellAllowedByListMembership(alarm, membership, true)).toBe(true);
      expect(isSpellAllowedByListMembership(cure, membership, true)).toBe(false);
      // Same-name official spell from another pack should still be excluded
      expect(isSpellAllowedByListMembership(blessByName, membership, true)).toBe(false);
      // Unassigned homebrew remains available when includeUnassigned is true
      expect(isSpellAllowedByListMembership(homebrew, membership, true)).toBe(true);
      expect(isSpellAllowedByListMembership(homebrew, membership, false)).toBe(false);
    });

    it('uses registry.forType when available', async () => {
      const registry = {
        options: [],
        forType: vi.fn((type, identifier) => {
          if (type === 'class' && identifier === 'wizard') {
            return {
              metadata: { identifier: 'wizard', type: 'class' },
              uuids: new Set([WIZARD_ALARM]),
              indexes: [{ name: 'Alarm' }]
            };
          }
          return null;
        })
      };

      const membership = await resolveSpellListMembership({
        classIdentifiers: 'wizard',
        pageUuids: [],
        registry,
        fromUuid,
        fromUuidSync
      });

      expect(registry.forType).toHaveBeenCalledWith('class', 'wizard');
      expect(membership.hasLists).toBe(true);
      expect(
        isSpellAllowedByListMembership(
          { type: 'spell', name: 'Alarm', uuid: WIZARD_ALARM },
          membership,
          false
        )
      ).toBe(true);
    });

    it('does not treat other-class official spells as unassigned homebrew on dnd5e 6', async () => {
      const registry = {
        options: [
          { value: 'class:wizard', type: 'class' },
          { value: 'class:cleric', type: 'class' }
        ],
        forType: vi.fn((typeOrKey, maybeId) => {
          const key = maybeId ? `${typeOrKey}:${maybeId}` : typeOrKey;
          if (key === 'class:wizard') {
            return {
              metadata: { identifier: 'wizard', type: 'class' },
              uuids: new Set([WIZARD_ALARM]),
              indexes: [{ name: 'Alarm' }],
              has: (doc) => doc?.uuid === WIZARD_ALARM
            };
          }
          if (key === 'class:cleric') {
            return {
              metadata: { identifier: 'cleric', type: 'class' },
              uuids: new Set([CLERIC_CURE]),
              indexes: [{ name: 'Cure Wounds' }],
              has: (doc) => doc?.uuid === CLERIC_CURE
            };
          }
          return null;
        }),
        forSpell: vi.fn((uuid) => (
          uuid === CLERIC_CURE
            ? new Set([{ metadata: { type: 'class', identifier: 'cleric' } }])
            : new Set()
        ))
      };

      const membership = await resolveSpellListMembership({
        classIdentifiers: 'wizard',
        pageUuids: [],
        registry,
        fromUuid: async () => null,
        fromUuidSync: () => null
      });

      expect(membership.hasLists).toBe(true);
      expect(membership.allListedUuids.has(CLERIC_CURE)).toBe(true);

      const cure = { type: 'spell', name: 'Cure Wounds', uuid: 'Compendium.dnd5e.spells.Item.srdCure' };
      // Same name as cleric spell, different pack UUID — must stay excluded
      expect(isSpellAvailableToClassIdentifiers(cure, 'wizard', {
        membership,
        registry,
        includeUnassigned: true
      })).toBe(false);

      const alarm = { type: 'spell', name: 'Alarm', uuid: WIZARD_ALARM };
      expect(isSpellAvailableToClassIdentifiers(alarm, 'wizard', {
        membership,
        registry,
        includeUnassigned: true
      })).toBe(true);

      // Empty labels must not mark official-listed spells as classless
      expect(spellHasClassAssignment(
        { type: 'spell', uuid: CLERIC_CURE, labels: { classes: [] }, system: {} },
        registry
      )).toBe(true);
    });
  });
});
