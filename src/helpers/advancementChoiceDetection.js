import { MODULE_ID } from '~/src/helpers/constants';
import { safeGetSetting } from '~/src/helpers/Utility';

/**
 * Selectors that indicate the player must make (or review) a choice on an
 * advancement step. Sourced from dnd5e Advancement Manager DOM patterns
 * documented in https://github.com/geoidesic/foundryvtt-actor-studio/issues/293
 */
export const ADVANCEMENT_CHOICE_SELECTORS = [
  'select[name="added"]',
  'ol.trait-slots select',
  'form[data-type="Trait"] select',
  'form[data-type="ItemChoice"] input[type="checkbox"]',
  'form[data-type="ItemChoice"] input[type="radio"]',
  'form[data-type="ItemChoice"] [data-action="browse"]',
  'form[data-type="ItemChoice"] button[data-action="choice-browse"]',
  'form[data-type="ItemChoice"] button[data-action="browse-compendium"]',
  'form[data-type="ItemChoice"] .drop-target',
  'form[data-type="ItemGrant"] input[type="checkbox"]',
  'form[data-type="ItemGrant"] input[type="radio"]',
  'form[data-type="AbilityScoreImprovement"] input',
  'form[data-type="AbilityScoreImprovement"] select',
  'form[data-type="AbilityScoreImprovement"] [data-action="browse"]',
  'form[data-type="Subclass"] select',
  'form[data-type="Subclass"] input[type="radio"]',
  'form[data-type="Subclass"] input[type="checkbox"]',
  '[data-action="browse"]',
  'button[data-action="choice-browse"]',
  'button[data-action="browse-compendium"]',
  'button.item-choice-browse'
];

const HIT_POINT_CHOICE_SELECTORS = [
  'input[type="checkbox"].averageCheckbox',
  'dnd5e-checkbox.average-checkbox',
  'dnd5e-checkbox[name="useAverage"]',
  'input.rollResult',
  'input.roll-result',
  'button.rollButton',
  'button.roll-button',
  '[data-action="roll"]',
  '[data-action="roll-hit-points"]',
  '[data-action="take-average"]',
  'input[type="radio"][value="average"]',
  'input[type="radio"][value="avg"]'
];

const ALWAYS_CHOICE_TYPES = new Set([
  'ItemChoice',
  'AbilityScoreImprovement',
  'Subclass',
  'Feat'
]);

const NEVER_CHOICE_TYPES = new Set([
  'ScaleValue'
]);

const includesHitPoints = (value) => {
  if (typeof value !== 'string') return false;
  return /hit\s*points?|hitpoints|\bhp\b/i.test(value);
};

const getFormAdvancementType = ($dialog) => {
  if (!$dialog || typeof $dialog.find !== 'function') return null;

  const typeForm = $dialog.find('form[data-type]').first();
  if (typeForm?.length && typeof typeForm.attr === 'function') {
    return typeForm.attr('data-type') || null;
  }

  const typed = $dialog.find('[data-type]').first();
  if (typed?.length && typeof typed.attr === 'function') {
    return typed.attr('data-type') || null;
  }

  return null;
};

const dialogMatchesAnySelector = ($dialog, selectors) => {
  if (!$dialog || typeof $dialog.find !== 'function') return false;
  return selectors.some((selector) => {
    try {
      return Boolean($dialog.find(selector)?.length);
    } catch (error) {
      return false;
    }
  });
};

const isHitPointStep = ($dialog, advancementType, context = {}) => {
  if (includesHitPoints(advancementType) || advancementType === 'HitPoints') {
    return true;
  }
  if (includesHitPoints(context?.title) || includesHitPoints(context?.advancementType)) {
    return true;
  }
  return dialogMatchesAnySelector($dialog, HIT_POINT_CHOICE_SELECTORS);
};

/**
 * World GM setting: auto-click Next/Complete on advancement steps that need
 * no player choice. Off by default.
 */
export function isAutoSkipNonChoiceAdvancementsEnabled() {
  return Boolean(safeGetSetting(MODULE_ID, 'autoSkipNonChoiceAdvancements', false));
}

/**
 * Whether AdvancementManager should attempt auto-advance this tick.
 * Full automation (debug / Quench) or the selective GM skip setting.
 */
export function shouldRunAdvancementAutoAdvance(isFullAutomationEnabled) {
  if (isFullAutomationEnabled) return true;
  return isAutoSkipNonChoiceAdvancementsEnabled();
}

/**
 * Detect whether the current advancement dialog still requires player input.
 * Fail closed: unknown / unreadable dialogs are treated as requiring a choice.
 *
 * @param {JQuery|Object} $dialog Captured advancement dialog root
 * @param {Object} [context]
 * @param {string|null} [context.advancementType]
 * @param {string} [context.title]
 * @returns {boolean}
 */
export function advancementStepRequiresPlayerChoice($dialog, context = {}) {
  if (!$dialog || typeof $dialog.find !== 'function') {
    return true;
  }

  const advancementType = context.advancementType || getFormAdvancementType($dialog);

  if (advancementType && NEVER_CHOICE_TYPES.has(advancementType)) {
    return false;
  }

  if (advancementType && ALWAYS_CHOICE_TYPES.has(advancementType)) {
    return true;
  }

  if (isHitPointStep($dialog, advancementType, context)) {
    // When the GM forces average HP, the player no longer has a meaningful choice.
    if (safeGetSetting(MODULE_ID, 'forceTakeAverageHitPoints', false)) {
      return false;
    }
    return true;
  }

  if (dialogMatchesAnySelector($dialog, ADVANCEMENT_CHOICE_SELECTORS)) {
    return true;
  }

  // ItemGrant / Trait with no interactive choice controls → safe to skip.
  if (advancementType === 'ItemGrant' || advancementType === 'Trait') {
    return false;
  }

  // Unknown type with no recognized choice controls: allow skip only when
  // there are also no generic interactive inputs beyond footer navigation.
  const interactive = $dialog.find(
    'input:not([type="hidden"]), select, textarea, [contenteditable="true"]'
  );
  if (interactive?.length) {
    return true;
  }

  return false;
}

export default {
  ADVANCEMENT_CHOICE_SELECTORS,
  isAutoSkipNonChoiceAdvancementsEnabled,
  shouldRunAdvancementAutoAdvance,
  advancementStepRequiresPlayerChoice
};
