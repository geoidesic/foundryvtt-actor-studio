import { MODULE_ID } from '~/src/helpers/constants';
import { getItemsArray } from '~/src/helpers/Utility';

export const AS_COMPLETE_FLAG = 'asComplete';
export const AS_RESUME_DISMISSED_FLAG = 'asResumeDismissed';
export const CREATION_SELECTIONS_FLAG = 'creationSelections';

export const ORIGIN_ITEM_TYPES = Object.freeze({
  race: 'race',
  background: 'background',
  class: 'class',
  subclass: 'subclass',
});

/**
 * Read a module flag from an Actor-like object.
 * @param {object} actor
 * @param {string} key
 * @returns {*}
 */
export function getActorStudioFlag(actor, key) {
  if (!actor || !key) return undefined;
  if (typeof actor.getFlag === 'function') {
    try {
      const value = actor.getFlag(MODULE_ID, key);
      if (value !== undefined) return value;
    } catch (_) {
      // Fall through to raw flags for tests and partial actor objects.
    }
  }
  return actor.flags?.[MODULE_ID]?.[key];
}

/**
 * @param {object} actor
 * @returns {object[]}
 */
export function getActorItemList(actor) {
  return getItemsArray(actor?.items);
}

/**
 * @param {object} actor
 * @param {string} type
 * @returns {object|null}
 */
export function findActorItemByType(actor, type) {
  if (!type) return null;
  return getActorItemList(actor).find((item) => item?.type === type) ?? null;
}

/**
 * True when the actor already has race, background, and class items.
 * @param {object} actor
 * @returns {boolean}
 */
export function actorHasOriginItems(actor) {
  return Boolean(
    findActorItemByType(actor, ORIGIN_ITEM_TYPES.race)
    && findActorItemByType(actor, ORIGIN_ITEM_TYPES.background)
    && findActorItemByType(actor, ORIGIN_ITEM_TYPES.class)
  );
}

/**
 * True when this document is a persisted world Actor.
 * Unsaved Actor.implementation documents used for new creation have no world id.
 * @param {object} actor
 * @returns {boolean}
 */
export function unwrapActorDocument(actor) {
  if (!actor) return null;
  if (actor.document && (actor.document.id || actor.document._id) && !actor.id) {
    return actor.document;
  }
  return actor;
}

export function isWorldActor(actor) {
  const document = unwrapActorDocument(actor);
  const id = document?.id ?? document?._id ?? null;
  if (!id) return false;
  const collection = globalThis.game?.actors;
  if (!collection || typeof collection.get !== 'function') return false;
  return Boolean(collection.get(id));
}

/**
 * Resolve the live world Actor for a document, if it exists.
 * @param {object} actor
 * @returns {object|null}
 */
export function resolveWorldActor(actor) {
  const document = unwrapActorDocument(actor);
  const id = document?.id ?? document?._id ?? null;
  if (!id) return null;
  const live = globalThis.game?.actors?.get?.(id);
  return live || (isWorldActor(document) ? document : null);
}

/**
 * Incomplete character: Actor Studio started but not finished, or a character
 * sheet missing race, background, or class.
 * Finished hand-built characters (all three origin items, no incomplete flag)
 * are treated as complete.
 * @param {object} actor
 * @returns {boolean}
 */
export function hasActorStudioCreationMarkers(actor) {
  actor = unwrapActorDocument(actor);
  if (!actor) return false;
  return Boolean(
    getActorStudioFlag(actor, CREATION_SELECTIONS_FLAG)
    || getActorStudioFlag(actor, 'droppedItems')
    || getActorStudioFlag(actor, 'advancementProgress')
  );
}

export function isIncompleteActorStudioCharacter(actor) {
  actor = unwrapActorDocument(actor);
  if (!actor || actor.type !== 'character') return false;

  const completeFlag = getActorStudioFlag(actor, AS_COMPLETE_FLAG);
  if (completeFlag === true) return false;
  if (completeFlag === false) return true;

  // Versions before asComplete still wrote droppedItems on finished characters.
  // Origin items mean that legacy character is playable and can level up.
  if (actorHasOriginItems(actor)) return false;
  if (hasActorStudioCreationMarkers(actor)) return true;

  return true;
}

/**
 * Whether opening this actor sheet should offer Actor Studio resume.
 * @param {object} actor
 * @returns {boolean}
 */
export function shouldPromptIncompleteActorResume(actor) {
  if (!isIncompleteActorStudioCharacter(actor)) return false;
  if (getActorStudioFlag(actor, AS_RESUME_DISMISSED_FLAG) === true) return false;
  if (actor.isOwner === false && globalThis.game?.user?.isGM !== true) return false;
  return true;
}

/**
 * Skip dropping an origin item that is already on the actor.
 * @param {object} actor
 * @param {string} dropId - race | subRace | background | characterClass | characterSubClass
 * @returns {boolean}
 */
export function shouldQueueOriginDrop(actor, dropId) {
  const typeByDropId = {
    race: ORIGIN_ITEM_TYPES.race,
    subRace: ORIGIN_ITEM_TYPES.race,
    background: ORIGIN_ITEM_TYPES.background,
    characterClass: ORIGIN_ITEM_TYPES.class,
    characterSubClass: ORIGIN_ITEM_TYPES.subclass,
  };
  const type = typeByDropId[dropId];
  if (!type) return true;
  return !findActorItemByType(actor, type);
}

/**
 * Tabs that already have origin data and should stay read-only on resume.
 * @param {object} actor
 * @returns {string[]}
 */
export function isPostCreateIncomplete(actor) {
  actor = unwrapActorDocument(actor);
  const completeFlag = getActorStudioFlag(actor, AS_COMPLETE_FLAG);
  if (completeFlag === true) return false;
  if (completeFlag === false) return true;
  if (actorHasOriginItems(actor)) return false;
  return hasActorStudioCreationMarkers(actor);
}

export function getDroppedOriginRecord(actor, type) {
  const dropped = getActorStudioFlag(actor, 'droppedItems');
  if (!dropped || typeof dropped !== 'object') return null;
  const entry = dropped[type];
  if (Array.isArray(entry)) return entry[entry.length - 1] ?? null;
  return entry ?? null;
}

export function getSavedCreationSelectionUuid(actor, type) {
  const saved = getActorStudioFlag(actor, CREATION_SELECTIONS_FLAG);
  if (!saved || typeof saved !== 'object') return null;
  return saved[type] || null;
}

export function hasSavedOriginSelections(actor) {
  return Boolean(
    getSavedCreationSelectionUuid(actor, 'race')
    && getSavedCreationSelectionUuid(actor, 'background')
    && getSavedCreationSelectionUuid(actor, 'class')
  );
}

function readWorldSetting(key, fallback) {
  try {
    const value = globalThis.game?.settings?.get?.(MODULE_ID, key);
    if (value !== undefined) return value;
  } catch (_) {
    // Use the provided fallback when settings are unavailable.
  }
  return fallback;
}

export function getEnabledAbilityGenerationMethods() {
  return [
    { value: 1, enabled: readWorldSetting('allowManualInput', true) },
    { value: 2, enabled: readWorldSetting('allowPointBuy', '4d6kh3') },
    { value: 3, enabled: readWorldSetting('allowRolling', false) },
    { value: 4, enabled: readWorldSetting('allowStandardArray', false) },
  ].filter((option) => option.enabled).map((option) => option.value);
}

export function getResumeAbilityGenerationMethod() {
  const enabled = getEnabledAbilityGenerationMethods();
  if (enabled.includes(4)) return 4;
  return enabled[0] ?? null;
}

/**
 * Resolve a compendium/world item UUID, with a pack lookup fallback when
 * fromUuid cannot load the document.
 * @param {string} uuid
 * @returns {Promise<object|null>}
 */
export async function resolveItemUuid(uuid) {
  if (!uuid || typeof uuid !== 'string') return null;

  try {
    const resolver = globalThis.fromUuid || globalThis.foundry?.utils?.fromUuid;
    if (typeof resolver === 'function') {
      const doc = await resolver(uuid);
      if (doc) return doc;
    }
  } catch (_) {
    // Fall through to pack lookup.
  }

  try {
    const parts = uuid.split('.');
    const itemIndex = parts.findIndex((part) => part === 'Item');
    if (parts[0] === 'Compendium' && itemIndex > 1) {
      const packKey = parts.slice(1, itemIndex).join('.');
      const documentId = parts[itemIndex + 1];
      const pack = globalThis.game?.packs?.get?.(packKey);
      if (pack && documentId && typeof pack.getDocument === 'function') {
        const resolved = await pack.getDocument(documentId);
        if (resolved) return resolved;
      }
    }
  } catch (_) {
    // Unresolvable UUID.
  }

  return null;
}

export function getOriginSourceUuid(item) {
  if (!item) return null;
  const candidates = [
    item._stats?.compendiumSource,
    item.flags?.core?.sourceId,
    item.flags?.[MODULE_ID]?.sourceUuid,
    typeof item.getFlag === 'function' ? item.getFlag(MODULE_ID, 'sourceUuid') : null,
    item.uuid,
  ];
  for (const uuid of candidates) {
    if (typeof uuid === 'string' && uuid.length > 0 && !uuid.toLowerCase().startsWith('actor.')) {
      return uuid;
    }
  }
  return typeof item.uuid === 'string' ? item.uuid : null;
}

export function getResumeReadOnlyTabs(actor) {
  const readOnly = [];
  if (findActorItemByType(actor, ORIGIN_ITEM_TYPES.race) || getDroppedOriginRecord(actor, 'race') || getSavedCreationSelectionUuid(actor, 'race')) {
    readOnly.push('race');
  }
  if (findActorItemByType(actor, ORIGIN_ITEM_TYPES.background) || getDroppedOriginRecord(actor, 'background') || getSavedCreationSelectionUuid(actor, 'background')) {
    readOnly.push('background');
  }
  if (findActorItemByType(actor, ORIGIN_ITEM_TYPES.class) || getDroppedOriginRecord(actor, 'class') || getSavedCreationSelectionUuid(actor, 'class')) {
    readOnly.push('class');
  }
  if (
    isPostCreateIncomplete(actor)
    || (readOnly.includes('race') && readOnly.includes('background') && readOnly.includes('class'))
  ) {
    readOnly.unshift('abilities');
  }
  return readOnly;
}

/**
 * First creation tab that still needs a selection.
 * @param {object} actor
 * @param {string[]} tabOrder
 * @returns {string}
 */
export function getFirstMissingOriginTab(actor, tabOrder = ['abilities', 'race', 'background', 'class']) {
  const hasRace = findActorItemByType(actor, ORIGIN_ITEM_TYPES.race) || getDroppedOriginRecord(actor, 'race') || getSavedCreationSelectionUuid(actor, 'race');
  const hasBackground = findActorItemByType(actor, ORIGIN_ITEM_TYPES.background) || getDroppedOriginRecord(actor, 'background') || getSavedCreationSelectionUuid(actor, 'background');
  const hasClass = findActorItemByType(actor, ORIGIN_ITEM_TYPES.class) || getDroppedOriginRecord(actor, 'class') || getSavedCreationSelectionUuid(actor, 'class');
  if (!hasRace && tabOrder.includes('race')) return 'race';
  if (!hasBackground && tabOrder.includes('background')) return 'background';
  if (!hasClass && tabOrder.includes('class')) return 'class';
  return tabOrder[0] || 'abilities';
}

async function setActorStudioFlag(actor, key, value) {
  if (!actor || typeof actor.setFlag !== 'function') return;
  await actor.setFlag(MODULE_ID, key, value);
}

/**
 * Mark a world actor as an unfinished Actor Studio character.
 * @param {object} actor
 * @returns {Promise<void>}
 */
export async function markActorStudioCreationStarted(actor) {
  await setActorStudioFlag(actor, AS_COMPLETE_FLAG, false);
}

/**
 * Persist the origin UUIDs chosen before advancements so a mid-advancement
 * close can restore selections even though dnd5e has not committed the item yet.
 * @param {object} actor
 * @param {{ race?: object, background?: object, class?: object, subclass?: object }} selections
 */
export async function persistCreationSelections(actor, selections = {}) {
  if (!actor || typeof actor.setFlag !== 'function') return;
  const payload = {
    race: getOriginSourceUuid(selections.race),
    background: getOriginSourceUuid(selections.background),
    class: getOriginSourceUuid(selections.class),
    subclass: getOriginSourceUuid(selections.subclass),
  };
  await actor.setFlag(MODULE_ID, CREATION_SELECTIONS_FLAG, payload);
}

/**
 * Mark a world actor as Actor Studio complete.
 * @param {object} actor
 * @returns {Promise<void>}
 */
export async function markActorStudioCreationComplete(actor) {
  await setActorStudioFlag(actor, AS_COMPLETE_FLAG, true);
}

/**
 * Stop auto-prompting this actor; the sheet Continue button remains available.
 * @param {object} actor
 * @returns {Promise<void>}
 */
export async function dismissActorStudioResumePrompt(actor) {
  await setActorStudioFlag(actor, AS_RESUME_DISMISSED_FLAG, true);
}
