import { MODULE_ID } from '~/src/helpers/constants';
import { safeGetSetting } from '~/src/helpers/Utility';

/**
 * True when Actor Studio spell selection is enabled (Spells tab owns spell picks).
 * Applies to both character creation and Level Up journeys.
 */
export function isSpellSelectionDelegationEnabled() {
  return Boolean(safeGetSetting(MODULE_ID, 'enableSpellSelection', false));
}

/**
 * dnd5e ItemChoice advancements for spells use configuration.type === "spell"
 * (Magic Initiate cantrips/1st-level, Magical Secrets, etc.).
 * Also accept restriction.type === "spell" and a non-null configuration.spell
 * block (3.3.1 / 5.x / 6.x shapes).
 *
 * @param {Object|null|undefined} advancement
 * @returns {boolean}
 */
export function isSpellItemChoiceAdvancement(advancement) {
  if (!advancement || advancement.type !== 'ItemChoice') return false;

  const configuration = advancement.configuration || {};
  const choiceType = configuration.type;
  if (choiceType === 'spell') return true;

  const restrictionType = configuration.restriction?.type || advancement.restriction?.type;
  if (restrictionType === 'spell') return true;

  // dnd5e 3.x gives every ItemChoice a default configuration.spell object,
  // including feat choices such as Sorcerer Metamagic. An explicit non-spell
  // choice type means this is not a spell grant.
  if (choiceType && choiceType !== 'spell') return false;
  if (restrictionType && restrictionType !== 'spell') return false;

  // Spell-config block present (ability / preparation rules) implies a spell ItemChoice
  // only when the choice type does not say otherwise.
  if (configuration.spell != null && !choiceType) return true;

  return false;
}

/**
 * @param {Object|null|undefined} flow Advancement flow from the manager step
 * @returns {boolean}
 */
export function isSpellItemChoiceFlow(flow) {
  return isSpellItemChoiceAdvancement(flow?.advancement);
}

/**
 * When spell selection is enabled, spell ItemChoice picks belong on the Spells tab
 * for both creation and Level Up (#306).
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
