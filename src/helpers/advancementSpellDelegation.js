import { MODULE_ID } from '~/src/helpers/constants';
import { safeGetSetting } from '~/src/helpers/Utility';

/**
 * True when Actor Studio spell selection is enabled (Spells tab owns spell picks).
 */
export function isSpellSelectionDelegationEnabled() {
  return Boolean(safeGetSetting(MODULE_ID, 'enableSpellSelection', false));
}

/**
 * dnd5e ItemChoice advancements for spells use configuration.type === "spell"
 * (Magic Initiate cantrips/1st-level, Magical Secrets, etc.).
 *
 * @param {Object|null|undefined} advancement
 * @returns {boolean}
 */
export function isSpellItemChoiceAdvancement(advancement) {
  if (!advancement || advancement.type !== 'ItemChoice') return false;
  return advancement.configuration?.type === 'spell';
}

/**
 * @param {Object|null|undefined} flow Advancement flow from the manager step
 * @returns {boolean}
 */
export function isSpellItemChoiceFlow(flow) {
  return isSpellItemChoiceAdvancement(flow?.advancement);
}

/**
 * When spell selection is enabled, spell ItemChoice picks belong on the Spells tab.
 *
 * @param {Object|null|undefined} flow
 * @returns {boolean}
 */
export function shouldDelegateSpellItemChoice(flow) {
  return isSpellSelectionDelegationEnabled() && isSpellItemChoiceFlow(flow);
}

/**
 * Spellcasting ability (and similar) still belong on Advancements.
 * Incomplete when an enabled ability select has no value.
 *
 * @param {JQuery|Object|null} $dialog
 * @returns {boolean}
 */
export function hasUnresolvedSpellAbilitySelect($dialog) {
  if (!$dialog || typeof $dialog.find !== 'function') return false;

  const selects = $dialog.find('select[name="ability"]');
  const nodes = typeof selects.toArray === 'function' ? selects.toArray() : [];
  if (!nodes.length && selects?.length) {
    // jQuery-like stub with length but no toArray
    for (let i = 0; i < selects.length; i += 1) {
      const el = selects[i];
      if (el && !el.disabled && !el.hasAttribute?.('disabled') && !el.value) {
        return true;
      }
    }
    return false;
  }

  return nodes.some((el) => {
    if (!el) return false;
    const disabled = Boolean(el.disabled || el.hasAttribute?.('disabled'));
    return !disabled && !el.value;
  });
}

export default {
  isSpellSelectionDelegationEnabled,
  isSpellItemChoiceAdvancement,
  isSpellItemChoiceFlow,
  shouldDelegateSpellItemChoice,
  hasUnresolvedSpellAbilitySelect
};
