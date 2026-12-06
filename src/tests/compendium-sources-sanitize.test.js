import { describe, it, expect, vi, beforeEach } from 'vitest';

const MODULE_ID = 'foundryvtt-actor-studio';

function stubGame({ isGM = true, settings = {} } = {}) {
  globalThis.game = {
    packs: {
      get: vi.fn((id) => {
        const valid = new Set([
          'dnd-players-handbook.origins',
          'dnd-players-handbook.classes',
        ]);
        return valid.has(id) ? { collection: id } : undefined;
      }),
    },
    user: { isGM },
    settings: {
      settings: {
        has: vi.fn((fullKey) => fullKey === `${MODULE_ID}.compendiumSources`),
      },
      get: vi.fn((moduleId, key) => {
        if (moduleId === MODULE_ID && key === 'compendiumSources') return settings;
        return undefined;
      }),
      set: vi.fn().mockResolvedValue(undefined),
    },
  };
  globalThis.Hooks = { call: vi.fn() };
  globalThis.window = {
    GAS: { log: { i: vi.fn(), w: vi.fn(), d: vi.fn(), p: vi.fn() } },
  };
}

describe('sanitizeCompendiumSourcesSettings (#299)', () => {
  beforeEach(() => {
    vi.resetModules();
    stubGame();
  });

  it('removes pack IDs that are not in game.packs', async () => {
    const { sanitizeCompendiumSourcesSettings } = await import('../helpers/Utility.js');

    const settings = {
      backgrounds: ['dnd-players-handbook.origins', 'dnd5e.backgrounds'],
      classes: ['dnd-players-handbook.classes', 'dnd5e.classes'],
      subclasses: ['dnd5e.subclasses'],
      spells: ['dnd-players-handbook.origins'],
    };

    const { cleaned, changed, cleanedTypes } = sanitizeCompendiumSourcesSettings(settings);

    expect(changed).toBe(true);
    expect(cleanedTypes).toEqual(['backgrounds', 'classes', 'subclasses']);
    expect(cleaned.backgrounds).toEqual(['dnd-players-handbook.origins']);
    expect(cleaned.classes).toEqual(['dnd-players-handbook.classes']);
    expect(cleaned.subclasses).toEqual([]);
    expect(cleaned.spells).toEqual(['dnd-players-handbook.origins']);
  });

  it('reports unchanged when all pack IDs exist', async () => {
    const { sanitizeCompendiumSourcesSettings } = await import('../helpers/Utility.js');

    const settings = {
      backgrounds: ['dnd-players-handbook.origins'],
      classes: ['dnd-players-handbook.classes'],
    };

    const { cleaned, changed, cleanedTypes } = sanitizeCompendiumSourcesSettings(settings);

    expect(changed).toBe(false);
    expect(cleanedTypes).toEqual([]);
    expect(cleaned).toEqual(settings);
  });

  it('getPacksFromSettings persists cleaned sources for GMs', async () => {
    const settings = {
      backgrounds: ['dnd-players-handbook.origins', 'dnd5e.backgrounds'],
      classes: ['dnd-players-handbook.classes', 'dnd5e.classes'],
    };
    stubGame({ isGM: true, settings });

    const { getPacksFromSettings } = await import('../helpers/Utility.js');

    const packs = getPacksFromSettings('backgrounds');
    expect(packs.map((p) => p.collection)).toEqual(['dnd-players-handbook.origins']);

    // Coalesced microtask persist
    await Promise.resolve();
    await vi.waitFor(() => {
      expect(game.settings.set).toHaveBeenCalled();
    });

    expect(game.settings.set).toHaveBeenCalledWith(
      MODULE_ID,
      'compendiumSources',
      expect.objectContaining({
        backgrounds: ['dnd-players-handbook.origins'],
        classes: ['dnd-players-handbook.classes'],
      })
    );
    expect(Hooks.call).toHaveBeenCalledWith(
      'gas.compendiumSources.cleaned',
      expect.objectContaining({ persisted: true })
    );
  });

  it('getPacksFromSettings does not persist for non-GMs', async () => {
    const settings = {
      backgrounds: ['dnd-players-handbook.origins', 'dnd5e.backgrounds'],
    };
    stubGame({ isGM: false, settings });

    const { getPacksFromSettings } = await import('../helpers/Utility.js');
    getPacksFromSettings('backgrounds');

    await Promise.resolve();
    await Promise.resolve();

    expect(game.settings.set).not.toHaveBeenCalled();
  });
});
