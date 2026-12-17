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

const shouldDelegateSubclassAdvancementMock = vi.fn(() => false);

vi.mock('~/src/helpers/advancementSubclassDelegation', () => ({
  shouldDelegateSubclassAdvancement: (...args) => shouldDelegateSubclassAdvancementMock(...args)
}));

import {
  advancementMandatorySelectionsComplete,
  advancementStepHadPlayerChoice,
  advancementStepRequiresPlayerChoice,
  isAbilityScoreImprovementComplete,
  isAbilityScoreImprovementInteractive,
  isAutoSkipNonChoiceAdvancementsEnabled,
  isItemChoiceSelectionComplete,
  isPlayerAdvancementSelectionGuardrailsEnabled,
  isTraitSelectionComplete,
  markAdvancementChoiceControlsSeen,
  shouldAutoSkipAdvancementStep,
  shouldRunAdvancementAutoAdvance
} from '~/src/helpers/advancementChoiceDetection.js';

function createDialog({ type = null, finds = {}, formAttrs = {}, rootAttrs = {} } = {}) {
  const attrs = { ...rootAttrs };
  const root = {
    getAttribute: (name) => attrs[name] ?? null,
    setAttribute: (name, value) => {
      attrs[name] = value;
    }
  };

  const dialog = {
    0: root,
    attr: (name, value) => {
      if (value !== undefined) {
        attrs[name] = value;
        return dialog;
      }
      return attrs[name] ?? null;
    },
    find: (selector) => {
      if (selector === `[data-gas-had-choice="true"]`) {
        const marked = attrs['data-gas-had-choice'] === 'true';
        return {
          length: marked ? 1 : 0,
          first: () => ({ length: marked ? 1 : 0, attr: () => null }),
          toArray: () => [],
          filter: () => ({ length: 0, toArray: () => [] })
        };
      }

      if (selector === 'form[data-type]' && type) {
        return {
          length: 1,
          first: () => ({
            length: 1,
            attr: (name) => (name === 'data-type' ? type : null)
          })
        };
      }

      if (selector === 'form[data-type="ItemChoice"]') {
        if (type === 'ItemChoice' || formAttrs['data-type'] === 'ItemChoice') {
          return {
            length: 1,
            first: () => ({
              length: 1,
              attr: (name) => formAttrs[name] ?? (name === 'data-type' ? 'ItemChoice' : null)
            })
          };
        }
        return { length: 0, first: () => ({ length: 0, attr: () => null }) };
      }

      if (Object.prototype.hasOwnProperty.call(finds, selector)) {
        const value = finds[selector];
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          return {
            length: value.length ?? 1,
            first: () => ({
              length: value.length ?? 1,
              attr: (name) => value.attrs?.[name] ?? null,
              hasClass: (className) => Boolean(value.classes?.includes?.(className)),
              toArray: () => value.nodes ?? []
            }),
            toArray: () => value.nodes ?? [],
            filter: () => ({ length: value.length ?? 0, toArray: () => value.nodes ?? [] })
          };
        }

        const length = value;
        return {
          length,
          first: () => ({ length, attr: () => null, hasClass: () => false }),
          toArray: () => [],
          filter: () => ({ length: 0, toArray: () => [] })
        };
      }

      return {
        length: 0,
        first: () => ({ length: 0, attr: () => null, hasClass: () => false }),
        toArray: () => [],
        filter: () => ({ length: 0, toArray: () => [] })
      };
    }
  };

  return dialog;
}

describe('advancementChoiceDetection', () => {
  beforeEach(() => {
    safeGetSetting.mockImplementation((module, key, defaultValue) => defaultValue);
    shouldDelegateSubclassAdvancementMock.mockReturnValue(false);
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

  describe('isPlayerAdvancementSelectionGuardrailsEnabled', () => {
    it('is off by default', () => {
      expect(isPlayerAdvancementSelectionGuardrailsEnabled()).toBe(false);
    });

    it('reads the world setting', () => {
      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'playerAdvancementSelectionGuardrails') return true;
        return defaultValue;
      });
      expect(isPlayerAdvancementSelectionGuardrailsEnabled()).toBe(true);
    });
  });

  describe('advancementMandatorySelectionsComplete', () => {
    it('fails closed for unreadable dialogs', () => {
      expect(advancementMandatorySelectionsComplete(null)).toBe(false);
      expect(advancementMandatorySelectionsComplete({})).toBe(false);
    });

    it('treats ItemGrant optional checkboxes as complete', () => {
      const dialog = createDialog({
        type: 'ItemGrant',
        finds: { 'form[data-type="ItemGrant"] input[type="checkbox"]': 2 }
      });
      expect(advancementMandatorySelectionsComplete(dialog)).toBe(true);
    });

    it('requires ItemChoice current to meet max', () => {
      const incomplete = createDialog({
        type: 'ItemChoice',
        formAttrs: { 'data-type': 'ItemChoice', 'data-current': '1', 'data-max': '2' }
      });
      expect(isItemChoiceSelectionComplete(incomplete)).toBe(false);
      expect(advancementMandatorySelectionsComplete(incomplete)).toBe(false);

      const complete = createDialog({
        type: 'ItemChoice',
        formAttrs: { 'data-type': 'ItemChoice', 'data-current': '2', 'data-max': '2' }
      });
      expect(isItemChoiceSelectionComplete(complete)).toBe(true);
      expect(advancementMandatorySelectionsComplete(complete)).toBe(true);
    });

    it('treats spell ItemChoice as complete when enableSpellSelection is on (#306)', () => {
      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'enableSpellSelection') return true;
        return defaultValue;
      });

      const dialog = createDialog({
        type: 'ItemChoice',
        formAttrs: { 'data-type': 'ItemChoice', 'data-current': '0', 'data-max': '2' }
      });
      const spellFlow = {
        counts: { current: 0, max: 2, full: false },
        advancement: { type: 'ItemChoice', configuration: { type: 'spell' } }
      };

      expect(isItemChoiceSelectionComplete(dialog, spellFlow)).toBe(true);
      expect(advancementMandatorySelectionsComplete(dialog, {
        advancementType: 'ItemChoice',
        flow: spellFlow
      })).toBe(true);
      expect(advancementStepRequiresPlayerChoice(dialog, {
        advancementType: 'ItemChoice',
        flow: spellFlow
      })).toBe(false);
    });

    it('still requires ability on delegated spell ItemChoice when unset (#306)', () => {
      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'enableSpellSelection') return true;
        return defaultValue;
      });

      const dialog = createDialog({
        type: 'ItemChoice',
        finds: {
          'select[name="ability"]': {
            length: 1,
            nodes: [{ value: '', disabled: false, hasAttribute: () => false }]
          }
        }
      });
      const spellFlow = {
        counts: { current: 0, max: 2, full: false },
        advancement: { type: 'ItemChoice', configuration: { type: 'spell' } }
      };

      expect(isItemChoiceSelectionComplete(dialog, spellFlow)).toBe(false);
      expect(advancementMandatorySelectionsComplete(dialog, {
        advancementType: 'ItemChoice',
        flow: spellFlow
      })).toBe(false);
      expect(advancementStepRequiresPlayerChoice(dialog, {
        advancementType: 'ItemChoice',
        flow: spellFlow
      })).toBe(true);
    });

    it('does not delegate non-spell ItemChoice when enableSpellSelection is on', () => {
      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'enableSpellSelection') return true;
        return defaultValue;
      });

      const dialog = createDialog({
        type: 'ItemChoice',
        formAttrs: { 'data-type': 'ItemChoice', 'data-current': '0', 'data-max': '1' }
      });
      const featFlow = {
        counts: { current: 0, max: 1, full: false },
        advancement: { type: 'ItemChoice', configuration: { type: 'feat' } }
      };

      expect(isItemChoiceSelectionComplete(dialog, featFlow)).toBe(false);
      expect(advancementStepRequiresPlayerChoice(dialog, {
        advancementType: 'ItemChoice',
        flow: featFlow
      })).toBe(true);
    });

    it('uses flow.selected for ItemChoice when available', () => {
      const dialog = createDialog({ type: 'ItemChoice' });
      const incompleteFlow = {
        level: 1,
        selected: new Set(['a']),
        advancement: { configuration: { choices: { 1: { count: 2 } } } }
      };
      expect(isItemChoiceSelectionComplete(dialog, incompleteFlow)).toBe(false);

      const completeFlow = {
        level: 1,
        selected: new Set(['a', 'b']),
        advancement: { configuration: { choices: { 1: { count: 2 } } } }
      };
      expect(isItemChoiceSelectionComplete(dialog, completeFlow)).toBe(true);
    });

    it('uses flow.counts for dnd5e 6.x ItemChoice without data-current/max', () => {
      const dialog = createDialog({ type: 'ItemChoice' });
      expect(
        isItemChoiceSelectionComplete(dialog, {
          counts: { current: 1, max: 2, full: false }
        })
      ).toBe(false);
      expect(
        isItemChoiceSelectionComplete(dialog, {
          counts: { current: 2, max: 2, full: true }
        })
      ).toBe(true);
    });

    it('treats Map selected counts as complete when full (dnd5e 6.x)', () => {
      const dialog = createDialog({ type: 'ItemChoice' });
      const selected = new Map([['a', 1], ['b', 1]]);
      expect(
        isItemChoiceSelectionComplete(dialog, {
          level: 1,
          selected,
          advancement: { configuration: { choices: { 1: { count: 2 } } } }
        })
      ).toBe(true);
    });

    it('requires Trait dropdown slots to be filled', () => {
      const incomplete = createDialog({
        type: 'Trait',
        finds: { 'select[name="added"]': 1 }
      });
      expect(isTraitSelectionComplete(incomplete)).toBe(false);
      expect(advancementMandatorySelectionsComplete(incomplete)).toBe(false);

      const complete = createDialog({ type: 'Trait' });
      expect(isTraitSelectionComplete(complete)).toBe(true);
      expect(advancementMandatorySelectionsComplete(complete)).toBe(true);
    });

    it('requires ASI points or a feat', () => {
      const dialog = createDialog({ type: 'AbilityScoreImprovement' });
      expect(
        isAbilityScoreImprovementComplete(dialog, {
          assignments: { str: 1 },
          advancement: { configuration: { points: 2 } }
        })
      ).toBe(false);

      expect(
        isAbilityScoreImprovementComplete(dialog, {
          assignments: { str: 2 },
          advancement: { configuration: { points: 2 } }
        })
      ).toBe(true);

      expect(
        isAbilityScoreImprovementComplete(dialog, {
          feat: { uuid: 'Feat.x' },
          assignments: {},
          advancement: { configuration: { points: 2 } }
        })
      ).toBe(true);
    });

    it('blocks modern ASI while empty browse pill remains and ASI is not selected', () => {
      const dialog = createDialog({
        type: 'AbilityScoreImprovement',
        finds: { '.pill-lg.empty[data-action="browse"]': 1 }
      });
      expect(isAbilityScoreImprovementComplete(dialog)).toBe(false);
      expect(advancementMandatorySelectionsComplete(dialog)).toBe(false);
    });

    it('uses flow.points.available for dnd5e 6.x ASI', () => {
      const dialog = createDialog({ type: 'AbilityScoreImprovement' });
      expect(
        isAbilityScoreImprovementComplete(dialog, {
          points: { available: 1, total: 2, assigned: 1 }
        })
      ).toBe(false);
      expect(
        isAbilityScoreImprovementComplete(dialog, {
          points: { available: 0, total: 2, assigned: 2 }
        })
      ).toBe(true);
    });

    it('blocks Subclass while empty browse pill remains', () => {
      const incomplete = createDialog({
        type: 'Subclass',
        finds: { '.pill-lg.empty[data-action="browse"]': 1 }
      });
      expect(advancementMandatorySelectionsComplete(incomplete)).toBe(false);

      const complete = createDialog({
        type: 'Subclass',
        finds: { '.pill-lg[data-uuid]': 1 }
      });
      expect(advancementMandatorySelectionsComplete(complete)).toBe(true);
    });

    it('treats Subclass as complete when Class / Level Up already selected (#219)', () => {
      shouldDelegateSubclassAdvancementMock.mockReturnValue(true);
      const dialog = createDialog({
        type: 'Subclass',
        finds: { '.pill-lg.empty[data-action="browse"]': 1 }
      });
      const flow = { advancement: { type: 'Subclass' } };

      expect(advancementMandatorySelectionsComplete(dialog, {
        advancementType: 'Subclass',
        flow
      })).toBe(true);
      expect(advancementStepRequiresPlayerChoice(dialog, {
        advancementType: 'Subclass',
        flow
      })).toBe(false);
    });

    it('allows ScaleValue and HitPoints through', () => {
      expect(advancementMandatorySelectionsComplete(createDialog({ type: 'ScaleValue' }))).toBe(true);
      expect(advancementMandatorySelectionsComplete(createDialog({ type: 'HitPoints' }))).toBe(true);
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

    it('requires a choice for interactive AbilityScoreImprovement', () => {
      const dialog = createDialog({
        type: 'AbilityScoreImprovement',
        finds: { 'ul.ability-scores [data-action="increase"]': 1 }
      });
      expect(isAbilityScoreImprovementInteractive(dialog)).toBe(true);
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('does not require a choice for fixed/locked AbilityScoreImprovement', () => {
      // 3.3.1 staticIncrease still renders editable-looking number inputs for
      // non-fixed scores (no readonly), but omits .adjustment-button controls.
      const dialog = createDialog({
        type: 'AbilityScoreImprovement',
        finds: {
          'ul.ability-scores input[type="number"]': {
            length: 6,
            nodes: [
              { readOnly: false, disabled: false, hasAttribute: () => false },
              { readOnly: false, disabled: false, hasAttribute: () => false },
              { readOnly: true, disabled: false, hasAttribute: (n) => n === 'readonly' },
              { readOnly: true, disabled: false, hasAttribute: (n) => n === 'readonly' },
              { readOnly: true, disabled: false, hasAttribute: (n) => n === 'readonly' },
              { readOnly: false, disabled: false, hasAttribute: () => false }
            ]
          }
        }
      });
      expect(isAbilityScoreImprovementInteractive(dialog)).toBe(false);
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);
      expect(shouldAutoSkipAdvancementStep(dialog, {
        advancementType: 'AbilityScoreImprovement',
        advancementId: 'asi-fixed'
      })).toBe(true);
    });

    it('does not let a prior choice step sticky-mark block a later Size info step', () => {
      const sizeStep = createDialog({
        type: 'Size',
        finds: {
          '[data-action="next"]': 1,
          'form[data-id]': {
            length: 1,
            attrs: { 'data-id': 'size-1' }
          }
        },
        // Stale mark from a previous Trait step on the reused manager element
        rootAttrs: { 'data-gas-had-choice': 'trait-prev' }
      });
      // Make form[data-id] resolvable for getCurrentAdvancementId
      const originalFind = sizeStep.find;
      sizeStep.find = (selector) => {
        if (selector === 'form[data-id], form[data-advancement-id]') {
          return {
            length: 1,
            first: () => ({
              length: 1,
              attr: (name) => (name === 'data-id' ? 'size-1' : null)
            })
          };
        }
        return originalFind(selector);
      };
      expect(shouldAutoSkipAdvancementStep(sizeStep, {
        advancementType: 'Size',
        advancementId: 'size-1'
      })).toBe(true);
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

    it('requires a choice for ItemGrant spell ability select (3.3.1 / 6.x)', () => {
      const dialog = createDialog({
        type: 'ItemGrant',
        finds: { 'select[name="ability"]': 1 }
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('requires a choice for ItemGrant optional dnd5e-checkbox (6.x)', () => {
      const dialog = createDialog({
        type: 'ItemGrant',
        finds: { 'form[data-type="ItemGrant"] dnd5e-checkbox': 1 }
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('requires a choice for Size select (3.3.1 / 6.x)', () => {
      const dialog = createDialog({
        type: 'Size',
        finds: { 'select[name="size"]': 1 }
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('does not require a choice for fixed Size with only hidden input', () => {
      // 3.3.1 fixed-size flows use <input type="hidden" name="size"> — must not
      // be treated as a choice control (see Dragonborn Size stall).
      const dialog = createDialog({
        type: 'Size',
        finds: {
          'form[data-type="Size"] [name="size"]': 1,
          'input[type="hidden"][name="size"]': 1
        }
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);
      expect(shouldAutoSkipAdvancementStep(dialog, { advancementType: 'Size' })).toBe(true);
    });

    it('auto-skips informational Size when Next is available', () => {
      const dialog = createDialog({
        type: 'Size',
        finds: { '[data-action="next"]': 1 }
      });
      expect(shouldAutoSkipAdvancementStep(dialog, { advancementType: 'Size' })).toBe(true);
    });

    it('does not auto-skip Complete even on informational steps', () => {
      const dialog = createDialog({
        type: 'ScaleValue',
        finds: { '[data-action="complete"]': 1 }
      });
      expect(shouldAutoSkipAdvancementStep(dialog, { advancementType: 'ScaleValue' })).toBe(false);
      expect(
        shouldAutoSkipAdvancementStep(dialog, { advancementType: 'ScaleValue' }, { allowComplete: true })
      ).toBe(true);
    });

    it('keeps Trait non-skippable after choice controls were seen', () => {
      const withSelect = createDialog({
        type: 'Trait',
        finds: {
          'select[name="added"]': 1,
          '[data-action="next"]': 1
        }
      });
      expect(markAdvancementChoiceControlsSeen(withSelect, {
        advancementType: 'Trait',
        advancementId: 'trait-1'
      })).toBe(true);
      expect(advancementStepHadPlayerChoice(withSelect, {
        advancementType: 'Trait',
        advancementId: 'trait-1'
      })).toBe(true);

      // Same visit after the select is filled/removed from the DOM.
      const afterFill = createDialog({
        type: 'Trait',
        finds: { '[data-action="next"]': 1 },
        rootAttrs: { 'data-gas-had-choice': 'trait-1' }
      });
      expect(shouldAutoSkipAdvancementStep(afterFill, {
        advancementType: 'Trait',
        advancementId: 'trait-1'
      })).toBe(false);
    });

    it('keeps Trait non-skippable when flow config still has choices', () => {
      const dialog = createDialog({
        type: 'Trait',
        finds: { '[data-action="next"]': 1 }
      });
      expect(
        shouldAutoSkipAdvancementStep(dialog, {
          advancementType: 'Trait',
          flow: { advancement: { configuration: { choices: [{ count: 1, pool: [] }] } } }
        })
      ).toBe(false);
    });

    it('does not require a choice for ModifyItem summary (6.x)', () => {
      const dialog = createDialog({ type: 'ModifyItem' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);
    });

    it('requires a choice for Subclass empty browse pill (6.x)', () => {
      const dialog = createDialog({
        type: 'Subclass',
        finds: { '.pill-lg.empty[data-action="browse"]': 1 }
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('requires a choice for ItemChoice dnd5e-checkbox (6.x)', () => {
      const dialog = createDialog({
        type: 'ItemChoice',
        finds: { 'form[data-type="ItemChoice"] dnd5e-checkbox': 2 }
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('requires a choice for HitPoints unless average or auto-roll is forced', () => {
      const dialog = createDialog({ type: 'HitPoints' });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);

      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'forceTakeAverageHitPoints') return true;
        return defaultValue;
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);

      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'hitPointAdvancementMode') return 'rollAuto';
        return defaultValue;
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(false);

      safeGetSetting.mockImplementation((module, key, defaultValue) => {
        if (key === 'hitPointAdvancementMode') return 'roll';
        return defaultValue;
      });
      expect(advancementStepRequiresPlayerChoice(dialog)).toBe(true);
    });

    it('treats unknown types with interactive inputs as requiring a choice', () => {
      const dialog = createDialog({
        type: 'CustomThing',
        finds: {
          'input:not([type="hidden"]), select, textarea, [contenteditable="true"], dnd5e-checkbox': 1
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
