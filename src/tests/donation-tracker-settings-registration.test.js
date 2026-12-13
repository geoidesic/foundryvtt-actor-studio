import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#runtime/svelte/store/fvtt/settings', () => {
  class TJSGameSettings {
    constructor(namespace) {
      this.namespace = namespace;
    }
    registerAll = vi.fn();
  }
  return { TJSGameSettings };
});

vi.mock('~/src/helpers/Utility', () => ({
  camelCaseToTitleCase: (value) => value
}));

vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio'
}));

describe('DonationTrackerGameSettings registration', () => {
  let DonationTrackerGameSettings;

  beforeEach(async () => {
    vi.resetModules();
    globalThis.game = {
      modules: {
        get: vi.fn((id) => (id === 'donation-tracker' ? { active: true } : undefined))
      },
      settings: {
        settings: new Map(),
        get: vi.fn((module, key) => {
          if (module === 'donation-tracker' && key === 'server') return '';
          if (module === 'donation-tracker' && key === 'membershipLevels') {
            return { levels: [] };
          }
          throw new Error(`${module}.${key} is not a registered game setting`);
        })
      },
      membership: undefined,
      user: { isGM: true },
      i18n: { localize: (key) => key }
    };
    globalThis.window = { GAS: { log: { i: vi.fn(), w: vi.fn() } } };

    DonationTrackerGameSettings = (await import('~/src/settings/DonationTrackerGameSettings.js')).default;
    DonationTrackerGameSettings.registerAll.mockClear();
  });

  it('registers developer rank settings at ready without membershipReady', () => {
    DonationTrackerGameSettings.init();

    const keys = DonationTrackerGameSettings.registerAll.mock.calls[0][0].map((s) => s.key);
    expect(keys).toContain('enable-donation-tracker');
    expect(keys).toContain('donation-tracker-rank-member');
    expect(keys).toContain('donation-tracker-rank-benefactor');
  });

  it('is idempotent across ready + membershipReady', () => {
    DonationTrackerGameSettings.init();
    const firstBatch = DonationTrackerGameSettings.registerAll.mock.calls[0][0];
    for (const setting of firstBatch) {
      game.settings.settings.set(`foundryvtt-actor-studio.${setting.key}`, setting);
    }

    DonationTrackerGameSettings.registerAll.mockClear();
    game.membership = {
      RANKS: { NONE: -1, member: 0, benefactor: 1 }
    };

    DonationTrackerGameSettings.init();
    expect(DonationTrackerGameSettings.registerAll).not.toHaveBeenCalled();
  });

  it('registers configured membership level ids when not in developer mode', () => {
    game.settings.get = vi.fn((module, key) => {
      if (module === 'donation-tracker' && key === 'server') return 'https://example.test';
      if (module === 'donation-tracker' && key === 'membershipLevels') {
        return { levels: [{ id: 'member' }, { id: 'patron' }] };
      }
      throw new Error(`${module}.${key} is not a registered game setting`);
    });

    DonationTrackerGameSettings.init();

    const keys = DonationTrackerGameSettings.registerAll.mock.calls[0][0].map((s) => s.key);
    expect(keys).toContain('donation-tracker-rank-member');
    expect(keys).toContain('donation-tracker-rank-patron');
  });
});
