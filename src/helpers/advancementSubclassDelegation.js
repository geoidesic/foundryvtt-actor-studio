import { get } from 'svelte/store';
import {
  characterSubClass,
  isLevelUp,
  levelUpSubClassObject,
  subClassUuidForLevelUp
} from '~/src/stores/storeDefinitions';

/**
 * Resolve a uuid-bearing subclass-like value (document, or plain { uuid, name }).
 * @param {*} value
 * @returns {Object|null}
 */
function asSubclassSelection(value) {
  if (!value || value === false) return null;
  if (typeof value === 'string') {
    return value ? { uuid: value } : null;
  }
  if (value.uuid) return value;
  return null;
}

/**
 * True when Actor Studio Class / Level Up tab already holds a subclass selection.
 * Those tabs own the pick; Advancements should not ask again (#219).
 *
 * Works for character creation (`characterSubClass`) and Level Up
 * (`levelUpSubClassObject` / `subClassUuidForLevelUp`).
 *
 * @returns {Object|null} Selected subclass document-like object with uuid, or null
 */
export function getActorStudioSelectedSubclass() {
  const levelUp = Boolean(get(isLevelUp));

  const fromLevelUpObject = asSubclassSelection(get(levelUpSubClassObject));
  const fromLevelUpUuid = asSubclassSelection(get(subClassUuidForLevelUp));
  const fromCreation = asSubclassSelection(get(characterSubClass));

  // Prefer Level Up stores during level-up so a stale creation selection cannot win.
  if (levelUp) {
    return fromLevelUpObject || fromLevelUpUuid || fromCreation;
  }

  return fromCreation || fromLevelUpObject || fromLevelUpUuid;
}

/**
 * Whether the current journey is Level Up (vs character creation).
 * Used for notice copy (#219).
 * @returns {boolean}
 */
export function isActorStudioLevelUpJourney() {
  return Boolean(get(isLevelUp));
}

/**
 * @param {Object|null|undefined} advancement
 * @returns {boolean}
 */
export function isSubclassAdvancement(advancement) {
  return Boolean(advancement && advancement.type === 'Subclass');
}

/**
 * SubclassFlow exists on dnd5e 4+/5.x (ApplicationV1) and 6.x (ApplicationV2).
 * dnd5e 3.3.1 has no Subclass advancement type — this stays false there.
 *
 * @param {Object|null|undefined} flow Advancement flow from the manager step
 * @returns {boolean}
 */
export function isSubclassAdvancementFlow(flow) {
  return isSubclassAdvancement(flow?.advancement);
}

/**
 * DOM / context heuristics for Subclass steps across V1 form shells and V2 apps.
 *
 * @param {JQuery|Object|null|undefined} $dialog
 * @param {string|null|undefined} advancementType
 * @returns {boolean}
 */
export function isSubclassAdvancementDialog($dialog, advancementType = null) {
  if (advancementType === 'Subclass') return true;
  if (!$dialog || typeof $dialog.find !== 'function') return false;

  const typed = $dialog.find('form[data-type="Subclass"]');
  if (typed?.length) return true;

  // V2 DEFAULT_OPTIONS.classes includes "subclass"
  const classed = $dialog.find('form.subclass');
  if (classed?.length) return true;

  if (typeof $dialog.hasClass === 'function' && $dialog.hasClass('subclass')) {
    return true;
  }
  if ($dialog[0]?.classList?.contains?.('subclass')) {
    return true;
  }

  // Dialog root is the Subclass form itself (common when capturing the form node).
  if (typeof $dialog.attr === 'function' && $dialog.attr('data-type') === 'Subclass') {
    return true;
  }
  if ($dialog[0]?.getAttribute?.('data-type') === 'Subclass') {
    return true;
  }

  return false;
}

/**
 * When Class / Level Up already selected a subclass, Subclass advancement UI
 * on the Advancements tab is redundant (#219).
 *
 * No-ops on dnd5e 3.3.1 (no Subclass advancement). On 5.x/6.x, requires a
 * Subclass step plus an AS-owned selection from Class or Level Up.
 *
 * @param {Object|null|undefined} flow
 * @param {string|null|undefined} [advancementType]
 * @param {JQuery|Object|null|undefined} [$dialog]
 * @returns {boolean}
 */
export function shouldDelegateSubclassAdvancement(flow = null, advancementType = null, $dialog = null) {
  const isSubclass =
    isSubclassAdvancementFlow(flow)
    || isSubclassAdvancementDialog($dialog, advancementType);

  if (!isSubclass) return false;
  return Boolean(getActorStudioSelectedSubclass());
}

/**
 * i18n key for the Advancements notice (Class vs Level Up).
 * @returns {string}
 */
export function getSubclassDelegatedNoticeKey() {
  return isActorStudioLevelUpJourney()
    ? 'AdvancementTab.SubclassDelegatedNoticeLevelUp'
    : 'AdvancementTab.SubclassDelegatedNoticeClass';
}

export default {
  getActorStudioSelectedSubclass,
  isActorStudioLevelUpJourney,
  isSubclassAdvancement,
  isSubclassAdvancementFlow,
  isSubclassAdvancementDialog,
  shouldDelegateSubclassAdvancement,
  getSubclassDelegatedNoticeKey
};
