import { describe, it, expect, vi, beforeEach } from 'vitest';

const { safeGetSetting, packIndexHasDocumentType, getDndRulesVersion } = vi.hoisted(() => ({
  safeGetSetting: vi.fn((module, key, defaultValue) => {
    if (key === 'filterPackSourcesAppropriatelyByName') return true;
    return defaultValue;
  }),
  packIndexHasDocumentType: vi.fn().mockReturnValue(false),
  getDndRulesVersion: vi.fn().mockReturnValue('2024'),
}));

vi.stubGlobal('FormApplication', class FormApplication {
  static get defaultOptions() {
    return {};
  }
});

vi.stubGlobal('foundry', {
  utils: {
    mergeObject: (a, b) => Object.assign({}, a, b),
    isEmpty: (obj) => !obj || Object.keys(obj).length === 0,
  },
});

vi.stubGlobal('game', {
  packs: { filter: vi.fn().mockReturnValue([]) },
  settings: { get: vi.fn() },
  i18n: { localize: (key) => key },
});

vi.mock('~/src/helpers/Utility.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    safeGetSetting,
    packIndexHasDocumentType,
    getDndRulesVersion,
  };
});

function makePack({ id, name, path, label, collection, packageName = 'test-pkg' }) {
  return {
    collection,
    metadata: { id, name, path, label, packageName },
  };
}

describe('Subclass pack name filter (#297)', () => {
  let submenu;

  beforeEach(async () => {
    vi.clearAllMocks();
    safeGetSetting.mockImplementation((module, key, defaultValue) => {
      if (key === 'filterPackSourcesAppropriatelyByName') return true;
      return defaultValue;
    });
    const { default: CompendiumSourcesSubmenu } = await import('../settings/compendiumSourcesSubmenu.js');
    submenu = new CompendiumSourcesSubmenu();
    submenu.filterPackSourcesAppropriatelyByName = true;
  });

  it('includes Classes packs in Subclass Compendia when filtering by name', () => {
    const packs = [
      makePack({
        id: 'classes',
        name: 'classes',
        path: 'packs/classes',
        label: 'Classes',
        collection: 'dnd-players-handbook.classes',
        packageName: 'dnd-players-handbook',
      }),
      makePack({
        id: 'spells',
        name: 'spells',
        path: 'packs/spells',
        label: 'Spells',
        collection: 'dnd-players-handbook.spells',
        packageName: 'dnd-players-handbook',
      }),
    ];

    const result = submenu.buildCompendiaList(packs, { subclasses: [] }, 'subclasses', ['subclass', 'class']);

    expect(result.map((p) => p.collection)).toEqual(['dnd-players-handbook.classes']);
  });

  it('still includes dedicated Subclasses packs', () => {
    const packs = [
      makePack({
        id: 'subclasses',
        name: 'subclasses',
        path: 'packs/subclasses',
        label: 'Subclasses',
        collection: 'dnd5e.subclasses',
        packageName: 'dnd5e',
      }),
    ];

    const result = submenu.buildCompendiaList(packs, { subclasses: [] }, 'subclasses', ['subclass', 'class']);

    expect(result.map((p) => p.collection)).toEqual(['dnd5e.subclasses']);
  });

  it('excludes Subclasses packs from Class Compendia', () => {
    const packs = [
      makePack({
        id: 'classes',
        name: 'classes',
        path: 'packs/classes',
        label: 'Classes',
        collection: 'dnd-players-handbook.classes',
        packageName: 'dnd-players-handbook',
      }),
      makePack({
        id: 'subclasses',
        name: 'subclasses',
        path: 'packs/subclasses',
        label: 'Subclasses',
        collection: 'dnd5e.subclasses',
        packageName: 'dnd5e',
      }),
    ];

    const result = submenu.buildCompendiaList(packs, { classes: [] }, 'classes', ['class'], ['subclass']);

    expect(result.map((p) => p.collection)).toEqual(['dnd-players-handbook.classes']);
  });
});
