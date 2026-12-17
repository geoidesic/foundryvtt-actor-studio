import { MODULE_ID } from '~/src/helpers/constants';
import { safeGetSetting } from '~/src/helpers/Utility';
import {
  hasUnresolvedSpellAbilitySelect,
  shouldDelegateSpellItemChoice
} from '~/src/helpers/advancementSpellDelegation';
import { shouldDelegateSubclassAdvancement } from '~/src/helpers/advancementSubclassDelegation';
import { isHitPointAdvancementFullyAutomated } from '~/src/helpers/hitPointAdvancementMode';

/**
 * Selectors that indicate the player must make (or review) a choice on an
 * advancement step. Sourced from dnd5e Advancement Manager DOM patterns
 * documented in https://github.com/geoidesic/foundryvtt-actor-studio/issues/293
 *
 * Includes both dnd5e 3.3.1 (Foundry v12) and 5.x/6.0.x (Foundry v13/v14) controls.
 */
export const ADVANCEMENT_CHOICE_SELECTORS = [
  // Trait (3.3.1 trait-slots + 6.x formInput name="added")
  'select[name="added"]',
  'ol.trait-slots select',
  'form[data-type="Trait"] select',
  // ItemChoice (3.3.1 checkbox/radio + 6.x dnd5e-checkbox / browse pill)
  'form[data-type="ItemChoice"] input[type="checkbox"]',
  'form[data-type="ItemChoice"] input[type="radio"]',
  'form[data-type="ItemChoice"] dnd5e-checkbox',
  'form[data-type="ItemChoice"] [data-action="browse"]',
  'form[data-type="ItemChoice"] button[data-action="choice-browse"]',
  'form[data-type="ItemChoice"] button[data-action="browse-compendium"]',
  'form[data-type="ItemChoice"] .drop-target',
  // ItemGrant optional toggles + spell ability select (both versions)
  'form[data-type="ItemGrant"] input[type="checkbox"]',
  'form[data-type="ItemGrant"] input[type="radio"]',
  'form[data-type="ItemGrant"] dnd5e-checkbox',
  'form[data-type="ItemGrant"] select',
  'form[data-type="ItemGrant"] select[name="ability"]',
  'select[name="ability"]',
  // Size: only real selects. Fixed-size 3.3.1 steps use <input type="hidden" name="size">
  // and must remain auto-skippable (#293).
  'form[data-type="Size"] select',
  'form[data-type="Size"] select[name="size"]',
  'select[name="size"]',
  // ASI interactive only — readonly/fixed score inputs must NOT match
  'form[data-type="AbilityScoreImprovement"] select',
  'form[data-type="AbilityScoreImprovement"] [data-action="browse"]',
  'form[data-type="AbilityScoreImprovement"] [data-action="increase"]',
  'form[data-type="AbilityScoreImprovement"] [data-action="decrease"]',
  'form[data-type="AbilityScoreImprovement"] .pill-lg.empty[data-action="browse"]',
  'form[data-type="AbilityScoreImprovement"] .drop-area.empty',
  'form[data-type="AbilityScoreImprovement"] dnd5e-checkbox[name="asi-selected"]',
  'ul.ability-scores [data-action="increase"]',
  'ul.ability-scores [data-action="decrease"]',
  // Subclass / Feat browse (6.x pills; legacy selects if present)
  'form[data-type="Subclass"] select',
  'form[data-type="Subclass"] input[type="radio"]',
  'form[data-type="Subclass"] input[type="checkbox"]',
  'form[data-type="Subclass"] .pill-lg.empty[data-action="browse"]',
  'form[data-type="Subclass"] [data-action="browse"]',
  '.pill-lg.empty[data-action="browse"]',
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
  '[data-action="rollHitPoints"]',
  '[data-action="take-average"]',
  'input[type="radio"][value="average"]',
  'input[type="radio"][value="avg"]'
];

const EMPTY_BROWSE_SELECTORS = [
  '.pill-lg.empty[data-action="browse"]',
  '[data-action="browse"].empty',
  '.drop-area.empty'
];

const ALWAYS_CHOICE_TYPES = new Set([
  'ItemChoice',
  'Subclass',
  'Feat'
  // AbilityScoreImprovement is NOT always a choice: racial fixed ASI
  // (all locked scores, 0 points) is informational and should auto-skip.
]);

const NEVER_CHOICE_TYPES = new Set([
  'ScaleValue',
  // 6.x informational enchantment summary — no player selection.
  'ModifyItem'
]);

const includesHitPoints = (value) => {
  if (typeof value !== 'string') return false;
  return /hit\s*points?|hitpoints|\bhp\b/i.test(value);
};

const KNOWN_ADVANCEMENT_TYPES = [
  'ItemChoice',
  'ItemGrant',
  'Trait',
  'HitPoints',
  'ScaleValue',
  'AbilityScoreImprovement',
  'Subclass',
  'Feat',
  'Size',
  'ModifyItem'
];

const getFormAdvancementType = ($dialog) => {
  if (!$dialog || typeof $dialog.find !== 'function') return null;

  const typeForm = $dialog.find('form[data-type]').first();
  if (typeForm?.length && typeof typeForm.attr === 'function') {
    return typeForm.attr('data-type') || null;
  }

  // Prefer known advancement type values so enriched content data-type attrs
  // (e.g. roll links) are not treated as the flow type.
  for (const knownType of KNOWN_ADVANCEMENT_TYPES) {
    const typed = $dialog.find(`[data-type="${knownType}"]`).first();
    if (typed?.length && typeof typed.attr === 'function') {
      return typed.attr('data-type') || knownType;
    }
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

const elementHasClass = (collection, className) => {
  if (!collection?.length) return false;
  if (typeof collection.hasClass === 'function') {
    return Boolean(collection.hasClass(className));
  }
  return Boolean(collection[0]?.classList?.contains?.(className));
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
 * World GM setting: block Next/Complete until mandatory advancement
 * selections are finished. Off by default.
 */
export function isPlayerAdvancementSelectionGuardrailsEnabled() {
  return Boolean(safeGetSetting(MODULE_ID, 'playerAdvancementSelectionGuardrails', false));
}

/**
 * Whether AdvancementManager should attempt auto-advance this tick.
 * Full automation (debug / Quench) or the selective GM skip setting.
 */
export function shouldRunAdvancementAutoAdvance(isFullAutomationEnabled) {
  if (isFullAutomationEnabled) return true;
  return isAutoSkipNonChoiceAdvancementsEnabled();
}

const HAD_CHOICE_ATTR = 'data-gas-had-choice';

const getDialogRoot = ($dialog) => {
  if (!$dialog) return null;
  if ($dialog[0]) return $dialog[0];
  return null;
};

const getCurrentAdvancementId = ($dialog, context = {}) => {
  if (context.advancementId != null && context.advancementId !== '') {
    return String(context.advancementId);
  }
  if (!$dialog || typeof $dialog.find !== 'function') return null;
  const form = $dialog.find('form[data-id], form[data-advancement-id]').first();
  if (form?.length && typeof form.attr === 'function') {
    return form.attr('data-id') || form.attr('data-advancement-id') || null;
  }
  return null;
};

const clearStickyChoiceMark = ($dialog) => {
  const root = getDialogRoot($dialog);
  if (root?.removeAttribute) root.removeAttribute(HAD_CHOICE_ATTR);
  if (typeof $dialog?.removeAttr === 'function') $dialog.removeAttr(HAD_CHOICE_ATTR);
};

const getStickyChoiceMark = ($dialog) => {
  if (!$dialog) return null;
  const root = getDialogRoot($dialog);
  const fromRoot = root?.getAttribute?.(HAD_CHOICE_ATTR);
  if (fromRoot) return fromRoot;
  if (typeof $dialog.attr === 'function') {
    return $dialog.attr(HAD_CHOICE_ATTR) || null;
  }
  return null;
};

/**
 * Mark the current advancement *step* as having presented a player decision.
 * Sticky per advancement id so Trait does not auto-skip after the last select
 * is filled — without poisoning later informational steps on the same manager.
 */
export function markAdvancementChoiceControlsSeen($dialog, context = {}) {
  if (!$dialog || typeof $dialog.find !== 'function') return false;
  if (!advancementStepRequiresPlayerChoice($dialog, context)) return false;

  const stepId = getCurrentAdvancementId($dialog, context) || 'true';
  const root = getDialogRoot($dialog);
  if (root?.setAttribute) {
    root.setAttribute(HAD_CHOICE_ATTR, stepId);
  }
  if (typeof $dialog.attr === 'function') {
    $dialog.attr(HAD_CHOICE_ATTR, stepId);
  }
  return true;
}

const traitFlowHasConfiguredChoices = (flow) => {
  const choices = flow?.advancement?.configuration?.choices;
  if (!Array.isArray(choices) || !choices.length) return false;
  return choices.some((entry) => {
    const count = Number.parseInt(entry?.count, 10);
    return Number.isFinite(count) && count > 0;
  });
};

/**
 * Whether this step needs (or already needed) a player decision during this visit.
 * Used so completing a Trait/Size/etc. selection does not auto-click Next.
 */
export function advancementStepHadPlayerChoice($dialog, context = {}) {
  const stepId = getCurrentAdvancementId($dialog, context);
  const marked = getStickyChoiceMark($dialog);

  if (marked && stepId && marked === stepId) {
    return true;
  }

  // Stale boolean mark from an earlier step on the reused manager element.
  if (marked === 'true') {
    if (advancementStepRequiresPlayerChoice($dialog, context)) return true;
    clearStickyChoiceMark($dialog);
  }

  // Mark from a different advancement id — ignore for this step.
  if (marked && stepId && marked !== stepId && marked !== 'true') {
    // keep mark for if we navigate back; do not treat current info step as choice
  }

  const advancementType = context.advancementType || (
    $dialog && typeof $dialog.find === 'function' ? getFormAdvancementType($dialog) : null
  );
  if (advancementType === 'Trait' && traitFlowHasConfiguredChoices(context.flow)) {
    return true;
  }

  return advancementStepRequiresPlayerChoice($dialog, context);
}

/**
 * True when ASI still needs player input (points, feat, or +/- controls).
 * False for racial fixed ASI (0 points / staticIncrease): Foundry still renders
 * number inputs for non-fixed scores, but canAdjust is off so there are no
 * adjustment controls — those inputs must not count as a player choice.
 */
export function isAbilityScoreImprovementInteractive($dialog, flow = null) {
  const pointsTotal = flow?.advancement?.configuration?.points ?? flow?.points?.total;
  if (pointsTotal) return true;
  if (flow?.advancement?.allowFeat) return true;

  if (!$dialog || typeof $dialog.find !== 'function') return false;

  // staticIncrease (0 points): template omits .adjustment-button entirely.
  // Points ASI always renders those controls (even when aria-disabled).
  return dialogMatchesAnySelector($dialog, [
    'form[data-type="AbilityScoreImprovement"] [data-action="browse"]',
    'form[data-type="AbilityScoreImprovement"] .pill-lg.empty[data-action="browse"]',
    'form[data-type="AbilityScoreImprovement"] .drop-area.empty',
    'form[data-type="AbilityScoreImprovement"] dnd5e-checkbox[name="asi-selected"]',
    'form[data-type="AbilityScoreImprovement"] [data-action="increase"]',
    'form[data-type="AbilityScoreImprovement"] [data-action="decrease"]',
    'form[data-type="AbilityScoreImprovement"] .adjustment-button',
    'ul.ability-scores [data-action="increase"]',
    'ul.ability-scores [data-action="decrease"]',
    'ul.ability-scores .adjustment-button',
    '.drop-area.empty'
  ]);
}

const dialogIsCompleteStep = ($dialog) => {
  if (!$dialog || typeof $dialog.find !== 'function') return false;
  const hasNext = Boolean($dialog.find('[data-action="next"]')?.length);
  const hasComplete = Boolean($dialog.find('[data-action="complete"]')?.length);
  return hasComplete && !hasNext;
};

/**
 * Selective auto-skip (#293): advance informational steps only.
 * - Never auto-skip a step that needs/needed a player decision (sticky).
 * - Never auto-click Complete (unless allowComplete, i.e. full Quench automation).
 *
 * @param {JQuery|Object} $dialog
 * @param {Object} [context]
 * @param {{ allowComplete?: boolean }} [options]
 * @returns {boolean}
 */
export function shouldAutoSkipAdvancementStep($dialog, context = {}, options = {}) {
  if (!$dialog || typeof $dialog.find !== 'function') return false;

  markAdvancementChoiceControlsSeen($dialog, context);

  if (!options.allowComplete && dialogIsCompleteStep($dialog)) {
    return false;
  }

  if (advancementStepHadPlayerChoice($dialog, context)) {
    return false;
  }

  return true;
}

const parseNonNegativeInt = (value, fallback = 0) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

const getSelectedCount = (selected) => {
  if (!selected) return 0;

  // dnd5e 6.x ItemChoice.selected is a Map<uuid, count>.
  if (typeof selected.values === 'function' && typeof selected.get === 'function') {
    let sum = 0;
    for (const value of selected.values()) {
      sum += typeof value === 'number' ? value : 1;
    }
    return sum;
  }

  if (typeof selected.size === 'number') return selected.size;
  if (Array.isArray(selected)) return selected.length;
  return 0;
};

const getItemChoiceForm = ($dialog) => {
  if (!$dialog || typeof $dialog.find !== 'function') return null;
  const form = $dialog.find('form[data-type="ItemChoice"]').first();
  if (form?.length) return form;
  // dnd5e 6.x may stamp data-type on the ApplicationV2 root form after first render.
  const typed = $dialog.find('[data-type="ItemChoice"]').first();
  return typed?.length ? typed : null;
};

const getFlowItemChoiceCounts = (flow) => {
  if (!flow) return null;

  if (flow.counts
    && typeof flow.counts.current === 'number'
    && typeof flow.counts.max === 'number') {
    return flow.counts;
  }

  if (typeof flow.advancement?.getCounts === 'function') {
    const level = flow.level ?? flow.advancement?.level;
    try {
      const counts = flow.advancement.getCounts(level);
      if (counts
        && typeof counts.current === 'number'
        && typeof counts.max === 'number') {
        return counts;
      }
    } catch (error) {
      // Fall through to legacy paths.
    }
  }

  return null;
};

/**
 * ItemChoice is complete when Chosen current >= max (max 0 counts as complete).
 * Supports dnd5e 3.3.1 (data-current/data-max + Set selected) and 6.0.x (flow.counts).
 *
 * When enableSpellSelection is on, spell ItemChoices are delegated to the Spells tab
 * (#306): spell picks do not block Next; unresolved ability selects still do.
 */
export function isItemChoiceSelectionComplete($dialog, flow = null) {
  if (shouldDelegateSpellItemChoice(flow)) {
    return !hasUnresolvedSpellAbilitySelect($dialog);
  }

  const counts = getFlowItemChoiceCounts(flow);
  if (counts) {
    return counts.current >= counts.max;
  }

  if (flow?.selected && flow?.advancement?.configuration?.choices) {
    const level = flow.level ?? flow.advancement?.level;
    const levelConfig = flow.advancement.configuration.choices?.[level]
      ?? flow.advancement.configuration.choices?.[String(level)];
    if (levelConfig) {
      const max = parseNonNegativeInt(levelConfig.count, 0);
      return getSelectedCount(flow.selected) >= max;
    }
  }

  const form = getItemChoiceForm($dialog);
  if (form) {
    const current = parseNonNegativeInt(
      typeof form.attr === 'function' ? form.attr('data-current') : null,
      -1
    );
    const max = parseNonNegativeInt(
      typeof form.attr === 'function' ? form.attr('data-max') : null,
      -1
    );

    if (current >= 0 && max >= 0) {
      return current >= max;
    }
  }

  // dnd5e 6.x DOM fallback: unselected options stay enabled until full;
  // empty browse pill is shown only while more selections are required.
  if ($dialog && typeof $dialog.find === 'function') {
    if (dialogMatchesAnySelector($dialog, ['.pill-lg.empty[data-action="browse"]'])) {
      return false;
    }

    const choiceControls = $dialog.find(
      'form[data-type="ItemChoice"] input[type="checkbox"], form[data-type="ItemChoice"] dnd5e-checkbox, [data-type="ItemChoice"] dnd5e-checkbox'
    );
    const nodes = typeof choiceControls.toArray === 'function' ? choiceControls.toArray() : [];
    if (nodes.length) {
      const hasEnabledUnchecked = nodes.some((el) => {
        if (!el) return false;
        const disabled = Boolean(el.disabled || el.hasAttribute?.('disabled'));
        const checked = Boolean(el.checked || el.hasAttribute?.('checked'));
        return !disabled && !checked;
      });
      return !hasEnabledUnchecked;
    }

    // Form present without readable counts: fail closed.
    if (form) return false;
  }

  return true;
}

/**
 * Trait is incomplete while an empty slot select is still on the page.
 * Covers 3.3.1 trait-slots and 6.0.x formInput name="added".
 */
export function isTraitSelectionComplete($dialog) {
  if (!$dialog || typeof $dialog.find !== 'function') return true;
  return !dialogMatchesAnySelector($dialog, [
    'select[name="added"]',
    'ol.trait-slots select',
    'form[data-type="Trait"] select'
  ]);
}

const isAsiFeatChosen = ($dialog, flow = null) => {
  if (flow?.feat) {
    // v3: Item document; v5/v6: { item, uuid } or Item.
    if (flow.feat.item || flow.feat.uuid) return true;
    if (flow.feat.documentName === 'Item' || flow.feat.name) return true;
  }

  if (!$dialog || typeof $dialog.find !== 'function') return false;

  const legacyDrop = $dialog.find('.drop-area').first();
  if (legacyDrop?.length && !elementHasClass(legacyDrop, 'empty')) {
    return true;
  }

  // Modern feat pill with a selected uuid and delete control.
  if (dialogMatchesAnySelector($dialog, [
    '.feat-section .pill-lg[data-uuid]:not(.empty)',
    'form[data-type="AbilityScoreImprovement"] .pill-lg[data-uuid]:not(.empty) [data-action="deleteItem"]'
  ])) {
    return true;
  }

  return false;
};

const isAsiModeSelected = ($dialog, flow = null) => {
  if (flow?.advancement?.value?.type === 'asi') return true;

  if (!$dialog || typeof $dialog.find !== 'function') return false;

  const asiBoxes = $dialog.find(
    'dnd5e-checkbox[name="asi-selected"], input[name="asi-selected"]'
  );
  const nodes = typeof asiBoxes.toArray === 'function' ? asiBoxes.toArray() : [];
  if (nodes.some((el) => el?.checked || el?.hasAttribute?.('checked'))) {
    return true;
  }

  // Legacy UI has no ASI-vs-feat checkbox; score controls imply ASI mode.
  return dialogMatchesAnySelector($dialog, [
    '.ability-scores [data-action="increase"]',
    '.ability-scores [data-action="decrease"]',
    'ul.ability-scores input'
  ]);
};

/**
 * ASI is complete when a feat is chosen, ASI mode has spent all points,
 * or there are no points to assign.
 * Supports 3.3.1 drop-area/assignments and 6.0.x pill/points APIs.
 */
export function isAbilityScoreImprovementComplete($dialog, flow = null) {
  if (isAsiFeatChosen($dialog, flow)) return true;

  // Modern rules: player must pick ASI or a feat before score controls appear.
  if (dialogMatchesAnySelector($dialog, ['.pill-lg.empty[data-action="browse"]'])) {
    if (!isAsiModeSelected($dialog, flow)) return false;
  }

  if (flow?.points && typeof flow.points.available === 'number') {
    return flow.points.available <= 0;
  }

  const pointsTotal = flow?.advancement?.configuration?.points;
  if (flow && !pointsTotal) return true;

  const assignments = flow?.assignments ?? flow?.advancement?.value?.assignments;
  if (assignments && typeof pointsTotal === 'number') {
    const assigned = Object.values(assignments).reduce(
      (sum, value) => sum + (Number(value) || 0),
      0
    );
    return assigned >= pointsTotal;
  }

  // DOM fallback: enabled increase controls imply unspent points.
  if ($dialog && typeof $dialog.find === 'function') {
    const increaseControls = $dialog.find('[data-action="increase"]');
    const nodes = typeof increaseControls.toArray === 'function'
      ? increaseControls.toArray()
      : [];
    if (nodes.some((el) => el && !el.disabled && !el.hasAttribute?.('disabled'))) {
      return false;
    }
    if (!nodes.length && increaseControls?.length) {
      return false;
    }
  }

  return true;
}

/**
 * Subclass / Feat browse steps are incomplete while the empty browse pill remains.
 * When Class / Level Up already selected a subclass, Subclass steps are complete (#219).
 * Do not pass a hardcoded Subclass type — Feat steps must not inherit that delegation.
 */
export function isBrowseSelectionComplete($dialog, flow = null) {
  if (shouldDelegateSubclassAdvancement(flow, null, $dialog)) return true;
  // ApplicationV1 SubclassFlow caches the pick on flow.subclass; V2 uses advancement.value.
  if (flow?.subclass || flow?.item) return true;
  if (flow?.feat?.item || flow?.feat?.uuid) return true;

  if (!$dialog || typeof $dialog.find !== 'function') return false;

  if (dialogMatchesAnySelector($dialog, EMPTY_BROWSE_SELECTORS)) {
    return false;
  }

  return dialogMatchesAnySelector($dialog, [
    '.pill-lg[data-uuid]',
    'form[data-type="Subclass"] [data-uuid]',
    'form[data-type="Feat"] [data-uuid]'
  ]);
}

/**
 * Whether every mandatory selection on the current advancement step is done.
 * Optional ItemGrant checkboxes never block. Fail closed for unreadable
 * dialogs that still look like choice steps.
 *
 * Compatible with dnd5e 3.3.1 (Foundry v12) and 6.0.x (Foundry v14).
 *
 * @param {JQuery|Object} $dialog
 * @param {Object} [context]
 * @param {string|null} [context.advancementType]
 * @param {Object|null} [context.flow]
 * @returns {boolean}
 */
export function advancementMandatorySelectionsComplete($dialog, context = {}) {
  if (!$dialog || typeof $dialog.find !== 'function') {
    return false;
  }

  const advancementType = context.advancementType || getFormAdvancementType($dialog);
  const flow = context.flow ?? null;

  if (advancementType && NEVER_CHOICE_TYPES.has(advancementType)) {
    return true;
  }

  // Optional-only grants: checkboxes are opt-in and must not block Next.
  if (advancementType === 'ItemGrant') {
    return true;
  }

  if (isHitPointStep($dialog, advancementType, context)) {
    return true;
  }

  if (advancementType === 'ItemChoice' || getItemChoiceForm($dialog)) {
    // Spell picks with enableSpellSelection: complete unless ability is unresolved.
    return isItemChoiceSelectionComplete($dialog, flow);
  }

  if (advancementType === 'Trait') {
    return isTraitSelectionComplete($dialog);
  }

  if (advancementType === 'AbilityScoreImprovement') {
    return isAbilityScoreImprovementComplete($dialog, flow);
  }

  if (advancementType === 'Subclass' || advancementType === 'Feat') {
    // Class / Level Up owns subclass when already selected (#219).
    if (advancementType === 'Subclass' && shouldDelegateSubclassAdvancement(flow, advancementType, $dialog)) {
      return true;
    }
    return isBrowseSelectionComplete($dialog, flow);
  }

  // Generic trait-like dropdown slots (some packs omit data-type).
  if (dialogMatchesAnySelector($dialog, ['select[name="added"]', 'ol.trait-slots select'])) {
    return isTraitSelectionComplete($dialog);
  }

  // Generic modern browse pills (Subclass/Feat without data-type yet).
  if (dialogMatchesAnySelector($dialog, EMPTY_BROWSE_SELECTORS)) {
    return false;
  }

  // No recognized mandatory controls → allow Next.
  if (!advancementStepRequiresPlayerChoice($dialog, { ...context, advancementType })) {
    return true;
  }

  // Unknown choice step: allow when there are no empty required selects.
  const selects = $dialog.find('select');
  const selectNodes = typeof selects.toArray === 'function' ? selects.toArray() : [];
  if (selectNodes.some((el) => el && !el.value)) {
    return false;
  }

  return true;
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
  const flow = context.flow ?? null;

  if (advancementType && NEVER_CHOICE_TYPES.has(advancementType)) {
    return false;
  }

  // Spell ItemChoice with enableSpellSelection: Spells tab owns picks (#306).
  // Ability select (if present and empty) still requires a player choice.
  if (shouldDelegateSpellItemChoice(flow)) {
    return hasUnresolvedSpellAbilitySelect($dialog);
  }

  // Subclass with Class / Level Up selection already made (#219).
  // dnd5e 3.3.1 has no Subclass advancement; 5.x/6.x SubclassFlow is skipped when AS owns the pick.
  if (shouldDelegateSubclassAdvancement(flow, advancementType, $dialog)) {
    return false;
  }

  if (advancementType && ALWAYS_CHOICE_TYPES.has(advancementType)) {
    return true;
  }

  if (advancementType === 'AbilityScoreImprovement') {
    return isAbilityScoreImprovementInteractive($dialog, context.flow ?? null);
  }

  if (isHitPointStep($dialog, advancementType, context)) {
    // Average and auto-roll are fully GM-driven; allow/force-roll still need the player.
    if (isHitPointAdvancementFullyAutomated()) {
      return false;
    }
    return true;
  }

  if (dialogMatchesAnySelector($dialog, ADVANCEMENT_CHOICE_SELECTORS)) {
    return true;
  }

  // ItemGrant / Trait with no remaining choice controls → safe to skip.
  // Optional checkboxes / ability selects are covered by ADVANCEMENT_CHOICE_SELECTORS.
  if (advancementType === 'ItemGrant' || advancementType === 'Trait') {
    // Defense in depth for version-specific control variants.
    if (dialogMatchesAnySelector($dialog, [
      'select[name="ability"]',
      'select[name="added"]',
      'ol.trait-slots select',
      'input[type="checkbox"]',
      'input[type="radio"]',
      'dnd5e-checkbox'
    ])) {
      return true;
    }
    return false;
  }

  // Unknown type with no recognized choice controls: allow skip only when
  // there are also no generic interactive inputs beyond footer navigation.
  // Includes dnd5e 6.x custom checkbox element.
  const interactive = $dialog.find(
    'input:not([type="hidden"]), select, textarea, [contenteditable="true"], dnd5e-checkbox'
  );
  if (interactive?.length) {
    return true;
  }

  return false;
}

export default {
  ADVANCEMENT_CHOICE_SELECTORS,
  isAutoSkipNonChoiceAdvancementsEnabled,
  isPlayerAdvancementSelectionGuardrailsEnabled,
  shouldRunAdvancementAutoAdvance,
  markAdvancementChoiceControlsSeen,
  advancementStepHadPlayerChoice,
  shouldAutoSkipAdvancementStep,
  isItemChoiceSelectionComplete,
  isTraitSelectionComplete,
  isAbilityScoreImprovementInteractive,
  isAbilityScoreImprovementComplete,
  isBrowseSelectionComplete,
  advancementMandatorySelectionsComplete,
  advancementStepRequiresPlayerChoice
};
