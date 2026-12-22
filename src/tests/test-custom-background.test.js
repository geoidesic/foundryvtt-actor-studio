import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  buildCustomBackgroundItemData,
  getOriginFeatOptions,
  lockedAbilitiesForSelection,
  slugifyBackgroundIdentifier,
  toolGrantKey,
  validateCustomBackground,
} from '~/src/helpers/customBackground.js';

const packState = {
  packs: [],
  items: [],
};

vi.mock('~/src/helpers/Utility.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    localize: (key) => key,
    getDndRulesVersion: () => '2024',
    safeGetSetting: (_module, _key, defaultValue) => defaultValue,
    getPacksFromSettings: () => packState.packs,
    extractItemsFromPacksAsync: async () => packState.items,
  };
});

const validForm = {
  name: 'Temple Scholar',
  abilities: ['int', 'wis', 'cha'],
  featUuid: 'Compendium.dnd-players-handbook.feats.Item.phbftMagicInitia',
  featName: 'Magic Initiate',
  skills: ['ins', 'rel'],
  tool: 'tool:art:calligrapher',
  toolLabel: "Calligrapher's Supplies",
};

describe('custom background validation', () => {
  it('accepts a complete 2024 custom background form', () => {
    expect(validateCustomBackground(validForm)).toEqual({ valid: true, errors: [] });
  });

  it('requires a name, three abilities, one feat, two skills, and one tool', () => {
    expect(validateCustomBackground({}).errors).toEqual([
      'name',
      'abilities',
      'feat',
      'skills',
      'tool',
    ]);
  });

  it('rejects duplicate skills and unknown abilities', () => {
    expect(validateCustomBackground({
      ...validForm,
      abilities: ['int', 'wis', 'luck'],
    }).errors).toContain('abilities');

    expect(validateCustomBackground({
      ...validForm,
      skills: ['ins', 'ins'],
    }).errors).toContain('skills');
  });
});

describe('custom background item data', () => {
  beforeEach(() => {
    globalThis.foundry = { utils: { randomID: vi.fn(() => 'abcdefghijklmnop') } };
    globalThis.CONFIG = {
      DND5E: {
        abilities: {
          int: { label: 'Intelligence' },
          wis: { label: 'Wisdom' },
          cha: { label: 'Charisma' },
        },
        skills: {
          ins: { label: 'Insight' },
          rel: { label: 'Religion' },
        },
      },
    };
  });

  it('locks the three unchosen abilities and grants 50 GP', () => {
    const data = buildCustomBackgroundItemData(validForm, { userId: 'player1', folderId: 'folder1' });
    const asi = data.system.advancement.find((entry) => entry.type === 'AbilityScoreImprovement');
    const traits = data.system.advancement.filter((entry) => entry.type === 'Trait');
    const feat = data.system.advancement.find((entry) => entry.type === 'ItemGrant');

    expect(data.type).toBe('background');
    expect(data.system.wealth).toBe('50');
    expect(data.system.startingEquipment).toEqual([]);
    expect(data.folder).toBe('folder1');
    expect(data.ownership.player1).toBe(3);
    expect(data.flags['foundryvtt-actor-studio'].customBackground).toBe(true);
    expect(asi.configuration.points).toBe(3);
    expect(asi.configuration.cap).toBe(2);
    expect(asi.configuration.locked).toEqual(['str', 'dex', 'con']);
    expect(traits[0].configuration.grants).toEqual([
      'tool:art:calligrapher',
      'skills:ins',
      'skills:rel',
    ]);
    expect(feat.configuration.items[0].uuid).toBe(validForm.featUuid);
    expect(traits[1].configuration.grants).toEqual(['languages:standard:common']);
    expect(traits[1].configuration.choices[0].count).toBe(2);
    expect(data.system.description.value).toContain('50 GP');
    expect(data.system.identifier).toBe('temple-scholar');
  });

  it('builds artisan and simple tool grant keys', () => {
    expect(toolGrantKey('calligrapher', 'art')).toBe('tool:art:calligrapher');
    expect(toolGrantKey('thief')).toBe('tool:thief');
    expect(toolGrantKey('tool:thief')).toBe('tool:thief');
  });

  it('slugifies names and computes locked abilities', () => {
    expect(slugifyBackgroundIdentifier('  Night Watch!! ')).toBe('night-watch');
    expect(lockedAbilitiesForSelection(['int', 'wis', 'cha'])).toEqual(['str', 'dex', 'con']);
  });
});

describe('origin feat options', () => {
  beforeEach(() => {
    packState.packs = [];
    packState.items = [];
    globalThis.game = { items: { filter: () => [] } };
  });

  it('dedupes origin feats that appear in more than one configured pack', async () => {
    packState.packs = [{ id: 'pack-a' }, { id: 'pack-b' }];
    packState.items = [
      { name: 'Alert', type: 'feat', uuid: 'Compendium.pack-a.Item.alert', img: 'a.webp', system: { type: { subtype: 'origin' } } },
      { name: 'Alert', type: 'feat', uuid: 'Compendium.pack-b.Item.alert', img: 'b.webp', system: { type: { subtype: 'origin' } } },
      { name: 'Lucky', type: 'feat', uuid: 'Compendium.pack-b.Item.lucky', img: 'c.webp', system: { type: { subtype: 'origin' } } },
      { name: 'Grappler', type: 'feat', uuid: 'Compendium.pack-b.Item.grappler', img: 'd.webp', system: { type: { subtype: 'general' } } },
    ];

    await expect(getOriginFeatOptions()).resolves.toEqual([
      { label: 'Alert', value: 'Compendium.pack-a.Item.alert', img: 'a.webp' },
      { label: 'Lucky', value: 'Compendium.pack-b.Item.lucky', img: 'c.webp' },
    ]);
  });
});

describe('custom background setting registration', () => {
  it('registers allowCustomBackgroundCreation as a world boolean defaulting to true', () => {
    const filePath = path.join(process.cwd(), 'src/settings/accessControl/registerAccessControlSettings.js');
    const content = fs.readFileSync(filePath, 'utf8');
    expect(content).toContain("game.settings.register(MODULE_ID, 'allowCustomBackgroundCreation'");
    expect(content).toContain('default: true');
    expect(content).toContain("scope: 'world'");
  });
});
