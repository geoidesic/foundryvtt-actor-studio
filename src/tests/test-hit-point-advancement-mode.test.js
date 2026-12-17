import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio'
}));

const safeGetSetting = vi.fn((module, key, defaultValue) => defaultValue);

vi.mock('~/src/helpers/Utility', () => ({
  safeGetSetting: (...args) => safeGetSetting(...args)
}));

import {
  getHitPointAdvancementMode,
  HIT_POINT_ADVANCEMENT_MODES,
  isHitPointAdvancementForced,
  isHitPointAdvancementFullyAutomated,
  setHitPointAdvancementMode
} from '~/src/helpers/hitPointAdvancementMode.js';

describe('hitPointAdvancementMode helper', () => {
  beforeEach(() => {
    safeGetSetting.mockImplementation((module, key, defaultValue) => defaultValue);
    global.game = {
      settings: {
        set: vi.fn(async () => undefined)
      }
    };
  });

  it('defaults to allow', () => {
    expect(getHitPointAdvancementMode()).toBe(HIT_POINT_ADVANCEMENT_MODES.ALLOW);
    expect(isHitPointAdvancementForced()).toBe(false);
    expect(isHitPointAdvancementFullyAutomated()).toBe(false);
  });

  it('maps legacy forceTakeAverageHitPoints true to average', () => {
    safeGetSetting.mockImplementation((module, key, defaultValue) => {
      if (key === 'forceTakeAverageHitPoints') return true;
      return defaultValue;
    });

    expect(getHitPointAdvancementMode()).toBe(HIT_POINT_ADVANCEMENT_MODES.AVERAGE);
    expect(isHitPointAdvancementForced()).toBe(true);
    expect(isHitPointAdvancementFullyAutomated()).toBe(true);
  });

  it('prefers explicit non-allow mode over legacy boolean', () => {
    safeGetSetting.mockImplementation((module, key, defaultValue) => {
      if (key === 'hitPointAdvancementMode') return 'rollAuto';
      if (key === 'forceTakeAverageHitPoints') return true;
      return defaultValue;
    });

    expect(getHitPointAdvancementMode()).toBe(HIT_POINT_ADVANCEMENT_MODES.ROLL_AUTO);
  });

  it('treats force roll as forced but not fully automated', () => {
    safeGetSetting.mockImplementation((module, key, defaultValue) => {
      if (key === 'hitPointAdvancementMode') return 'roll';
      return defaultValue;
    });

    expect(isHitPointAdvancementForced()).toBe(true);
    expect(isHitPointAdvancementFullyAutomated()).toBe(false);
  });

  it('syncs legacy boolean when saving the new mode', async () => {
    await setHitPointAdvancementMode('average');
    expect(game.settings.set).toHaveBeenCalledWith(
      'foundryvtt-actor-studio',
      'hitPointAdvancementMode',
      'average'
    );
    expect(game.settings.set).toHaveBeenCalledWith(
      'foundryvtt-actor-studio',
      'forceTakeAverageHitPoints',
      true
    );

    await setHitPointAdvancementMode('roll');
    expect(game.settings.set).toHaveBeenCalledWith(
      'foundryvtt-actor-studio',
      'forceTakeAverageHitPoints',
      false
    );
  });
});
