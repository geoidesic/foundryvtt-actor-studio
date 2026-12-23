import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';

vi.mock('~/src/helpers/Utility', () => ({
  localize: (key) => key,
}));

const MODULE_ID = 'foundryvtt-actor-studio';

function createSettingsRegistry(entries) {
  const registry = new Map();
  const values = new Map();

  for (const [key, config] of Object.entries(entries)) {
    registry.set(`${MODULE_ID}.${key}`, { requiresReload: Boolean(config.requiresReload) });
    values.set(key, config.value);
  }

  return {
    registry,
    values,
    api: {
      settings: registry,
      get: vi.fn((moduleId, key) => {
        if (moduleId !== MODULE_ID) return undefined;
        return values.get(key);
      }),
      set: vi.fn(async (moduleId, key, value) => {
        if (moduleId !== MODULE_ID) return value;
        values.set(key, value);
        return value;
      }),
    },
  };
}

describe('centralized settings reload confirmation (#330)', () => {
  let helpers;
  let confirm;
  let settingsStore;

  beforeEach(async () => {
    vi.resetModules();
    confirm = vi.fn().mockResolvedValue(true);

    settingsStore = createSettingsRegistry({
      debug: { requiresReload: true, value: false },
      'debug.hooks': { requiresReload: true, value: false },
      enableEquipmentSelection: { requiresReload: false, value: false },
      compendiumSources: { requiresReload: true, value: { spells: ['dnd5e.spells'] } },
    });

    globalThis.foundry = {
      applications: {
        api: {
          DialogV2: { confirm },
        },
      },
      utils: {
        deepClone: (value) => JSON.parse(JSON.stringify(value)),
        equals: (left, right) => JSON.stringify(left) === JSON.stringify(right),
      },
    };

    globalThis.game = {
      settings: settingsStore.api,
      user: { can: vi.fn().mockReturnValue(true) },
      userId: 'gm-user',
      socket: { emit: vi.fn() },
    };

    globalThis.window = globalThis.window || {};
    globalThis.window.location = { reload: vi.fn() };

    helpers = await import('~/src/settings/confirmationHelpers.js');
  });

  it('prompts once after a batch that changes a requiresReload setting', async () => {
    const reloaded = await helpers.withSettingsReloadBatch(async () => {
      await game.settings.set(MODULE_ID, 'debug', true);
      await game.settings.set(MODULE_ID, 'debug.hooks', true);
    });

    expect(reloaded).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(game.socket.emit).toHaveBeenCalledWith('reload');
    expect(window.location.reload).toHaveBeenCalledTimes(1);
  });

  it('does not prompt when a batch only writes settings that do not require reload', async () => {
    const reloaded = await helpers.withSettingsReloadBatch(async () => {
      await game.settings.set(MODULE_ID, 'enableEquipmentSelection', true);
    });

    expect(reloaded).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(window.location.reload).not.toHaveBeenCalled();
  });

  it('does not prompt when requiresReload values are unchanged', async () => {
    const reloaded = await helpers.withSettingsReloadBatch(async () => {
      await game.settings.set(MODULE_ID, 'debug', false);
    });

    expect(reloaded).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('suppresses per-setting onChange prompts while a batch is in progress', async () => {
    confirm.mockResolvedValue(false);

    await helpers.withSettingsReloadBatch(async () => {
      await game.settings.set(MODULE_ID, 'debug', true);
      await helpers.handleReloadRequiredSettingChange();
      await game.settings.set(MODULE_ID, 'debug.hooks', true);
      await helpers.handleReloadRequiredSettingChange();
    });

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(window.location.reload).not.toHaveBeenCalled();
  });

  it('prompts from onChange when a requiresReload setting is written outside a menu batch', async () => {
    confirm.mockResolvedValue(false);

    const result = await helpers.handleReloadRequiredSettingChange(true, {}, 'gm-user');

    expect(result).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('does not prompt other clients when a different user changed a requiresReload setting', async () => {
    const result = await helpers.handleReloadRequiredSettingChange(true, {}, 'other-user');

    expect(result).toBeUndefined();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('does not reload when the confirm dialog is declined', async () => {
    confirm.mockResolvedValue(false);

    const reloaded = await helpers.withSettingsReloadBatch(async () => {
      await game.settings.set(MODULE_ID, 'compendiumSources', { spells: [] });
    });

    expect(reloaded).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(game.socket.emit).not.toHaveBeenCalled();
    expect(window.location.reload).not.toHaveBeenCalled();
  });

  it('clears batch state if a save throws so the next save can still prompt', async () => {
    await expect(helpers.withSettingsReloadBatch(async () => {
      throw new Error('save failed');
    })).rejects.toThrow('save failed');

    const reloaded = await helpers.withSettingsReloadBatch(async () => {
      await game.settings.set(MODULE_ID, 'debug', true);
    });

    expect(reloaded).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});

describe('settings reload registration (#330)', () => {
  const settingsRoot = path.join(process.cwd(), 'src/settings');

  function readSettingsFile(relativePath) {
    return fs.readFileSync(path.join(settingsRoot, relativePath), 'utf8');
  }

  it('marks settings that only take effect after a world reload', () => {
    expect(readSettingsFile('index.ts')).toContain("requiresReload: true");
    expect(readSettingsFile('index.ts')).toContain('handleReloadRequiredSettingChange');

    const diagnostics = readSettingsFile('diagnostics/registerDiagnosticsSettings.js');
    expect(diagnostics).toContain("game.settings.register(MODULE_ID, 'debug'");
    expect(diagnostics).toContain("game.settings.register(MODULE_ID, 'debug.hooks'");
    expect(diagnostics.match(/requiresReload: true/g)?.length).toBe(2);
    expect(diagnostics).toContain('handleReloadRequiredSettingChange');

    const progression = readSettingsFile('progression/registerProgressionSettings.js');
    expect(progression).toContain("game.settings.register(MODULE_ID, 'forceDnd5eLevelUpAutomation'");
    expect(progression).toContain('requiresReload: true');

    const spells = readSettingsFile('spell/registerSpellSettings.js');
    expect(spells).toContain("game.settings.register(MODULE_ID, 'customSpellLists'");
    expect(spells).toContain('requiresReload: true');
  });

  it('routes every settings save through the shared reload batch helper', () => {
    const saveFiles = [
      'CompendiumSourcesAppShell.svelte',
      'SpellListManagerApp.svelte',
      'abilityScores/AbilityScoresSettingsAppShell.svelte',
      'equipment/EquipmentSettingsAppShell.svelte',
      'progression/ProgressionSettingsAppShell.svelte',
      'ui/UISettingsAppShell.svelte',
      'spell/SpellSettingsAppShell.svelte',
      'accessControl/AccessControlSettingsAppShell.svelte',
      'compendiumDisplay/CompendiumDisplaySettingsAppShell.svelte',
      'diagnostics/DiagnosticsSettingsAppShell.svelte',
      'compendiumSourcesSubmenu.js',
    ];

    for (const relativePath of saveFiles) {
      const content = readSettingsFile(relativePath);
      expect(content).toContain('withSettingsReloadBatch');
      expect(content).not.toContain('showReloadRequiredConfirm');
    }
  });
});
