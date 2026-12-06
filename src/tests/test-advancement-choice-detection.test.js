/**
 * Choice detection for selective auto-skip of non-choice advancement steps (#293).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio'
}));

const safeGetSetting = vi.fn((module, key, defaultValue) => defaultValue);

vi.mock('~/src/helpers/Utility', () => ({
  safeGetSetting: (...args) => safeGetSetting(...args)
}));

import {
  advancementStepRequiresPlayerChoice,
  isAutoSkipNonChoiceAdvancementsEnabled,
  shouldRunAdvancementAutoAdvance
} from '~/src/helpers/advancementChoiceDetection.js';

function createDialog({ type = null, finds = {} } = {}) {
  return {
    find: (selector) => {
      if (selector === 'form[data-type]' && type) {
        return {
          length: 1,
          first: () => ({
            length: 1,
            attr: (name) => (name === 'data-type' ? type : null)
          })
        };
      }

      if (Object.prototype.hasOwnProperty.call(finds, selector)) {
        const length = finds[selector];
        return { length, first: () => ({ length, attr: () => null }) };
      }

      return { length: 0, first: () => ({ length: 0, attr: () => null }) };
    }
  };
}

describe('advancementChoiceDetection', () => {
  beforeEach(() => {
    safeGetSetting.mockImplementation((module, key, defaultValue) => defaultValue);
  });

  describe('isAutoSkipNonChoiceAdvancementsEnabled', () => {
    it('is off by default', () => {
      expect(isAutoSkipNonChoiceAdvancementsEnabled()).toBe(false);
    });

    it('reads the world setting', () => {
      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'autoSkipNonChoiceAdvancements') return true;
        return defaultValue;
      });
      expect(isAutoSkipNonChoiceAdvancementsEnabled()).toBe(true);
    });
  });

  describe('shouldRunAdvancementAutoAdvance', () => {
    it('runs for full automation even when setting is off', () => {
      expect(shouldRunAdvancementAutoAdvance(true)).toBe(true);
    });

    it('runs when selective skip setting is on', () => {
      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'autoSkipNonChoiceAdvancements') return true;
        return defaultValue;
      });
      expect(shouldRunAdvancementAutoAdvance(false)).toBe(true);
    });

    it('does not run when neither full automation nor setting is on', () => {
      expect(shouldRunAdvancementAutoAdvance(false)).toBe(false);
    });
  });

  describe('advancementStepRequiresPlayerChoice', () => {
    it('fails closed for unreadable dialogs', () => {
      expect(advancementStepRequiresPlayerChoice(null)).toBe(true);
      expect(advancementStepRequiresPlayerChoice({})).toBe(true);
    });

    it('does not require a choice for ScaleValue', () => {
      const dialog = createDialog({ type: 'ScaleValue' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);
    });

    it('requires a choice for ItemChoice', () => {
      const dialog = createDialog({ type: 'ItemChoice' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('requires a choice for AbilityScoreImprovement', () => {
      const dialog = createDialog({ type: 'AbilityScoreImprovement' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('requires a choice for Subclass', () => {
      const dialog = createDialog({ type: 'Subclass' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('requires a choice for Trait when a select is present', () => {
      const dialog = createDialog({
        type: 'Trait',
        finds: { 'select[name="added"]': 1 }
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('does not require a choice for Trait without interactive controls', () => {
      const dialog = createDialog({ type: 'Trait' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);
    });

    it('requires a choice for ItemGrant with checkboxes', () => {
      const dialog = createDialog({
        type: 'ItemGrant',
        finds: { 'form[data-type="ItemGrant"] input[type="checkbox"]': 3 }
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('does not require a choice for ItemGrant without checkboxes', () => {
      const dialog = createDialog({ type: 'ItemGrant' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);
    });

    it('requires a choice for HitPoints unless average is forced', () => {
      const dialog = createDialog({ type: 'HitPoints' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);

      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'forceTakeAverageHitPoints') return true;
        return defaultValue;
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);
    });

    it('treats unknown types with interactive inputs as requiring a choice', () => {
      const dialog = createDialog({
        type: 'CustomThing',
        finds: {
          'input:not([type="hidden"]), select, textarea, [contenteditable="true"]': 1
        }
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('allows unknown types with no interactive inputs to be skipped', () => {
      const dialog = createDialog({ type: 'CustomThing' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);
    });
  });
});
