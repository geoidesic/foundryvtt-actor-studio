/**
 * Pending spell ItemChoice grants on actor items (#176).
 * Reuses #306 detection; no description-prose parsing.
 */
import { get } from 'svelte/store';
import { isSpellItemChoiceAdvancement, isSpellSelectionDelegationEnabled } from '~/src/helpers/advancementSpellDelegation';
import {
  classUuidForLevelUp,
  isLevelUp,
  newLevelValueForExistingClass
} from '~/src/stores/storeDefinitions';

/**
 * Normalize system.advancement whether stored as array, Map-like, or id→data object.
 * @param {Item|object} item
 * @returns {object[]}
 */
export function getItemAdvancementEntries(item) {
  if (!item) return [];

  const byId = item.advancement?.byId;
  if (byId && typeof byId === 'object') {
    return Object.values(byId).filter(Boolean);
  }

  const raw = item.system?.advancement;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === 'object') return Object.values(raw).filter(Boolean);
  return [];
}

/** Default lists for Magic Initiate when restriction.list is missing/unreadable. */
export const MAGIC_INITIATE_SPELL_LISTS = ['cleric', 'druid', 'wizard'];

/**
 * @param {object|null|undefined} restriction
 * @returns {string[]} class identifiers (e.g. cleric) from restriction.list
 */
export function spellListIdentifiersFromRestriction(restriction) {
  if (!restriction) return [];
  const list = restriction.list;
  let entries = [];
  if (list instanceof Set) entries = [...list];
  else if (Array.isArray(list)) entries = list;
  else if (list && typeof list === 'object' && typeof list.values === 'function') {
    entries = [...list.values()];
  } else if (list && typeof list === 'object') {
    // Foundry SetField / plain object serialization fallbacks
    entries = Object.values(list);
  } else if (typeof list === 'string') {
    entries = [list];
  }

  return entries
    .map((entry) => String(entry || '').trim().toLowerCase())
    .filter(Boolean)
    .map((entry) => {
      // dnd5e registry keys are often `class:cleric` (see SpellListRegistry.forType)
      if (entry.includes(':')) {
        const [, identifier] = entry.split(':', 2);
        return identifier || entry;
      }
      return entry;
    })
    .filter(Boolean);
}

/**
 * @param {object|null|undefined} configuration
 * @returns {string[]} spell item UUIDs from configuration.pool
 */
export function spellUuidsFromPool(configuration) {
  const pool = configuration?.pool;
  if (!Array.isArray(pool)) return [];
  return pool
    .map((entry) => (typeof entry === 'string' ? entry : entry?.uuid))
    .map((uuid) => String(uuid || '').trim())
    .filter(Boolean);
}

/**
 * Spell level allowed by ItemChoice restriction.level (numeric string or "0").
 * @param {object|null|undefined} restriction
 * @returns {{ min: number, max: number }|null} null = no level filter
 */
export function spellLevelRangeFromRestriction(restriction) {
  if (!restriction) return null;
  const raw = restriction.level;
  if (raw === undefined || raw === null || raw === '') return null;
  if (raw === 'available' || raw === 'availableNoCantrips') return null;
  const level = parseInt(raw, 10);
  if (Number.isNaN(level)) return null;
  return { min: level, max: level };
}

function getAdvancementId(advancement) {
  return advancement?.id || advancement?._id || null;
}

/**
 * Prefer plain objects for MappingField / DataModel values.
 * @param {*} value
 * @returns {object}
 */
function asPlainObject(value) {
  if (!value || typeof value !== 'object') return {};
  if (typeof value.toObject === 'function') {
    try {
      const obj = value.toObject();
      return obj && typeof obj === 'object' ? obj : {};
    } catch (_) {
      // fall through
    }
  }
  if (value instanceof Map) return Object.fromEntries(value);
  return value;
}

function getChoicesObject(advancement) {
  const config = advancement?.configuration;
  // DataModel / MappingField: prefer serialized choices
  if (typeof config?.toObject === 'function') {
    const fromConfig = asPlainObject(config.toObject()?.choices);
    if (Object.keys(fromConfig).length) return fromConfig;
  }
  if (Array.isArray(advancement?.levels) && advancement.levels.length) {
    const fromLevels = {};
    for (const levelKey of advancement.levels) {
      const cfg = config?.choices?.[levelKey] ?? config?.choices?.[String(levelKey)];
      if (cfg) fromLevels[levelKey] = cfg;
    }
    if (Object.keys(fromLevels).length) return fromLevels;
  }
  return asPlainObject(config?.choices);
}

function getAddedForLevel(advancement, level) {
  const addedRoot = asPlainObject(advancement?.value?.added);
  return asPlainObject(addedRoot[level] ?? addedRoot[String(level)]);
}

function getChoiceCount(choices, level) {
  const cfg = choices?.[level] ?? choices?.[String(level)];
  if (!cfg) return 0;
  const plain = asPlainObject(cfg);
  return Math.max(0, parseInt(plain?.count ?? cfg?.count ?? 0, 10) || 0);
}

function getActorItems(actor) {
  if (!actor) return [];
  if (Array.isArray(actor.items)) return actor.items;
  if (Array.isArray(actor.items?.contents)) return actor.items.contents;
  if (actor.items && typeof actor.items[Symbol.iterator] === 'function') {
    return [...actor.items];
  }
  return [];
}

function numericLevel(value) {
  const level = Number(value);
  return Number.isFinite(level) && level > 0 ? level : 0;
}

function classItems(items) {
  return items.filter((item) => item?.type === 'class');
}

function isLevelUpTargetClass(item) {
  if (!get(isLevelUp)) return false;
  const target = get(classUuidForLevelUp);
  if (!target) return false;
  const candidates = [
    item?.uuid,
    item?.id,
    item?._id,
    item?.flags?.core?.sourceId,
    item?._stats?.compendiumSource,
    item?.system?.identifier
  ].filter(Boolean).map(String);
  return candidates.includes(String(target));
}

/**
 * Level reached by the item that owns an advancement.
 * Class and subclass advancements are keyed by class level.
 * Race, background, and feat advancements are keyed by character level.
 * Level 0 means the choice is available as soon as the item is gained.
 */
function reachedLevelForItem(item, actor, items) {
  const classes = classItems(items);
  const characterLevel = Math.max(
    1,
    numericLevel(actor?.system?.details?.level),
    classes.reduce((sum, cls) => sum + numericLevel(cls.system?.levels), 0)
  );

  const levelUpTarget = get(isLevelUp) ? numericLevel(get(newLevelValueForExistingClass)) : 0;

  if (item?.type === 'class') {
    let level = Math.max(1, numericLevel(item.system?.levels));
    const matchesTarget = isLevelUpTargetClass(item) || (levelUpTarget && classes.length === 1);
    if (matchesTarget && levelUpTarget) level = Math.max(level, levelUpTarget);
    return level;
  }

  if (item?.type === 'subclass') {
    const identifier = item.system?.classIdentifier;
    const parent = classes.find((cls) => identifier && cls.system?.identifier === identifier) || (classes.length === 1 ? classes[0] : null);
    if (parent) return reachedLevelForItem(parent, actor, items);
  }

  if (levelUpTarget) {
    const currentClasses = classes.reduce((sum, cls) => sum + numericLevel(cls.system?.levels), 0);
    const targetClass = classes.find((cls) => isLevelUpTargetClass(cls));
    if (targetClass) {
      const withoutTarget = currentClasses - numericLevel(targetClass.system?.levels);
      return Math.max(characterLevel, withoutTarget + levelUpTarget);
    }
    if (classes.length === 1) return Math.max(characterLevel, levelUpTarget);
    return Math.max(characterLevel, currentClasses + 1);
  }

  return characterLevel;
}

/**
 * Collect unfilled spell ItemChoice grants from an actor's embedded items.
 * Only when enableSpellSelection is on (delegated to Spells tab).
 *
 * @param {Actor|null|undefined} actor
 * @returns {Array<object>}
 */
export function collectPendingSpellItemChoiceGrants(actor) {
  if (!actor || !isSpellSelectionDelegationEnabled()) return [];

  const items = getActorItems(actor);
  if (!items.length) return [];

  const grants = [];
  for (const item of items) {
    for (const advancement of getItemAdvancementEntries(item)) {
      // Live Advancement instances + plain/compendium-shaped data.
      let forDetect = advancement;
      if (typeof advancement.toObject === 'function') {
        try {
          const raw = advancement.toObject();
          forDetect = { ...raw, type: advancement.type || raw?.type };
        } catch (_) {
          forDetect = advancement;
        }
      }
      if (!isSpellItemChoiceAdvancement(advancement) && !isSpellItemChoiceAdvancement(forDetect)) {
        continue;
      }

      const advancementId = getAdvancementId(advancement);
      if (!advancementId) continue;

      const choices = getChoicesObject(advancement);
      const levelKeys = Object.keys(choices);
      if (!levelKeys.length) continue;

      const reachedLevel = reachedLevelForItem(item, actor, items);

      for (const levelKey of levelKeys) {
        const choiceLevel = parseInt(levelKey, 10);
        // A choice configured for a later level is not due yet.
        if (!Number.isNaN(choiceLevel) && choiceLevel > reachedLevel) continue;

        let max = getChoiceCount(choices, levelKey);
        let current = Object.keys(getAddedForLevel(advancement, levelKey)).length;

        if (typeof advancement.getCounts === 'function') {
          try {
            const counts = advancement.getCounts(levelKey);
            if (counts && typeof counts === 'object') {
              max = Math.max(0, parseInt(counts.max ?? max, 10) || 0);
              current = Math.max(0, parseInt(counts.current ?? current, 10) || 0);
              if (counts.full) continue;
            }
          } catch (_) {
            // keep plain counts
          }
        }

        if (max <= 0) continue;
        if (current >= max) continue;

        const levelNum = parseInt(levelKey, 10);
        const level = Number.isNaN(levelNum) ? levelKey : levelNum;
        const configuration = typeof advancement.configuration?.toObject === 'function'
          ? advancement.configuration.toObject()
          : (advancement.configuration || forDetect.configuration || {});
        const liveRestriction = advancement.configuration?.restriction;
        const restriction = configuration.restriction
          || asPlainObject(liveRestriction)
          || forDetect.configuration?.restriction
          || {};

        let spellLists = spellListIdentifiersFromRestriction(restriction);
        // Live SetField may not serialize through a shallow restriction copy
        if (!spellLists.length && liveRestriction?.list) {
          spellLists = spellListIdentifiersFromRestriction(liveRestriction);
        }
        // Magic Initiate (and similarly named) without readable list → C/D/W
        if (!spellLists.length && /magic\s*initiate/i.test(String(item.name || ''))) {
          spellLists = [...MAGIC_INITIATE_SPELL_LISTS];
        }

        const poolUuids = spellUuidsFromPool(configuration)
          .concat(spellUuidsFromPool(advancement.configuration));

        grants.push({
          key: `${item.id}:${advancementId}:${levelKey}`,
          itemId: item.id,
          itemName: item.name,
          itemType: item.type,
          advancementId,
          title: advancement.title || advancement.name || item.name,
          level,
          levelKey: String(levelKey),
          max,
          current,
          remaining: max - current,
          restriction,
          spellLists: [...new Set(spellLists)],
          poolUuids: [...new Set(poolUuids)],
          levelRange: spellLevelRangeFromRestriction(restriction)
            || spellLevelRangeFromRestriction(liveRestriction),
          ability: advancement.value?.ability || null,
          spellConfig: configuration.spell || advancement.configuration?.spell || null
        });
      }
    }
  }

  if (typeof window !== 'undefined' && window.GAS?.log) {
    window.GAS.log.d('[SPELL GRANTS] collectPending', {
      actorName: actor.name,
      itemCount: items.length,
      grantCount: grants.length,
      grants: grants.map((g) => ({
        key: g.key,
        title: g.title,
        remaining: g.remaining,
        spellLists: g.spellLists,
        poolUuids: g.poolUuids?.length || 0
      }))
    });
  }

  return grants;
}

/**
 * @param {Actor|null|undefined} actor
 * @returns {boolean}
 */
export function hasPendingSpellItemChoiceGrants(actor) {
  return collectPendingSpellItemChoiceGrants(actor).length > 0;
}

/**
 * Apply selected spell UUIDs for one grant onto the live actor:
 * createItemData + applySpellChanges + createEmbeddedDocuments + write
 * advancement.value.added (same linkage shape as ItemChoice.apply).
 *
 * @param {Actor} actor
 * @param {object} grant
 * @param {string[]} spellUuids
 * @param {string|null} [ability]
 * @returns {Promise<boolean>}
 */
export async function applySpellItemChoiceGrant(actor, grant, spellUuids, ability = null) {
  if (!actor || !grant || !Array.isArray(spellUuids) || spellUuids.length === 0) {
    return false;
  }

  const item = actor.items.get(grant.itemId);
  if (!item) {
    window.GAS?.log?.e?.('[SPELL GRANTS] Parent item not found:', grant.itemId);
    return false;
  }

  const advancement = item.advancement?.byId?.[grant.advancementId]
    || getItemAdvancementEntries(item).find((a) => getAdvancementId(a) === grant.advancementId);

  if (!advancement) {
    window.GAS?.log?.e?.('[SPELL GRANTS] Advancement not found:', grant.advancementId);
    return false;
  }

  const level = grant.levelKey ?? grant.level;
  const abilityVal = ability || grant.ability || advancement.value?.ability || null;
  const needed = Math.max(0, grant.remaining ?? spellUuids.length);
  const uuids = spellUuids.slice(0, needed);
  const itemsToCreate = [];

  for (const uuid of uuids) {
    let itemData = null;
    if (typeof advancement.createItemData === 'function') {
      itemData = await advancement.createItemData(uuid);
    } else {
      const source = await fromUuid(uuid);
      if (!source) continue;
      itemData = game.items?.fromCompendium?.(source) || source.toObject?.();
      if (itemData) {
        itemData._id = foundry.utils.randomID();
        foundry.utils.setProperty(itemData, 'flags.dnd5e.sourceId', uuid);
      }
    }
    if (!itemData) continue;

    if (itemData.type === 'spell' && advancement.configuration?.spell?.applySpellChanges) {
      advancement.configuration.spell.applySpellChanges(itemData, {
        ability: abilityVal || undefined
      });
    }

    itemsToCreate.push(itemData);
  }

  if (!itemsToCreate.length) return false;

  const created = await actor.createEmbeddedDocuments('Item', itemsToCreate);
  const existing = foundry.utils.duplicate(
    foundry.utils.getProperty(item, `system.advancement.${grant.advancementId}.value.added.${level}`)
    || getAddedForLevel(advancement, level)
    || {}
  );

  created.forEach((doc, index) => {
    const uuid = uuids[index];
    if (doc?.id && uuid) existing[doc.id] = uuid;
  });

  await writeSpellItemChoiceAdvancementValue(item, grant.advancementId, level, existing, abilityVal);
  return true;
}

function clonePlain(value) {
  if (value == null) return value;
  if (typeof foundry !== 'undefined' && foundry.utils?.deepClone) {
    return foundry.utils.deepClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function advancementSource(item) {
  return item?._source?.system?.advancement ?? item?.system?.advancement;
}

function entryId(entry) {
  return entry?._id ?? entry?.id ?? null;
}

/**
 * dnd5e 3.x stores system.advancement as an array. A dotted update keyed by
 * advancement id turns that array into an object, and class migration then
 * throws `system.advancement.find is not a function`.
 * If a previous write already produced that object, restore the array.
 */
export function advancementArrayFromSource(source) {
  if (Array.isArray(source)) return clonePlain(source);
  if (!source || typeof source !== 'object') return null;
  if (typeof source.toObject === 'function') {
    try {
      const serialized = source.toObject();
      if (Array.isArray(serialized)) return clonePlain(serialized);
    } catch (_) {
      // fall through
    }
  }

  const entries = Object.entries(source).filter(([, value]) => value && typeof value === 'object');
  if (!entries.length) return null;
  const hasNumericKeys = entries.some(([key]) => /^\d+$/.test(key));

  // Object keyed by advancement id is the newer mapping shape. Only treat it as
  // a damaged array when numeric indexes are present, which happens when an
  // array received named properties.
  if (!hasNumericKeys) return null;

  entries.sort(([a], [b]) => {
    const an = /^\d+$/.test(a);
    const bn = /^\d+$/.test(b);
    if (an && bn) return Number(a) - Number(b);
    if (an) return -1;
    if (bn) return 1;
    return 0;
  });
  const restored = [];
  const positions = new Map();
  for (const [key, value] of entries) {
    const entry = clonePlain(value);
    if (!entryId(entry) && !/^\d+$/.test(key)) entry._id = key;
    const id = entryId(entry);
    if (id && positions.has(id)) {
      // A named property added by a dotted update holds the newer value.
      if (!/^\d+$/.test(key)) restored[positions.get(id)] = entry;
      continue;
    }
    if (id) positions.set(id, restored.length);
    restored.push(entry);
  }
  return restored;
}

/**
 * Persist ItemChoice value.added without changing an array advancement into an object.
 */
export async function writeSpellItemChoiceAdvancementValue(item, advancementId, level, added, abilityVal = null) {
  const source = advancementSource(item);
  const array = advancementArrayFromSource(source);

  if (array) {
    const index = array.findIndex((entry) => entryId(entry) === advancementId);
    if (index === -1) {
      throw new Error(`Advancement ${advancementId} was not found on ${item.name || item.id}`);
    }
    const entry = array[index];
    entry.value = entry.value && typeof entry.value === 'object' ? entry.value : {};
    entry.value.added = entry.value.added && typeof entry.value.added === 'object' ? entry.value.added : {};
    entry.value.added[level] = added;
    if (abilityVal) entry.value.ability = abilityVal;

    await item.update({ 'system.advancement': array });
    return;
  }

  const updates = {
    [`system.advancement.${advancementId}.value.added.${level}`]: added
  };
  if (abilityVal) {
    updates[`system.advancement.${advancementId}.value.ability`] = abilityVal;
  }
  await item.update(updates);
}

/**
 * Apply all store selections for pending grants.
 * @param {Actor} actor
 * @param {Map<string, { uuid?: string, id?: string }[]>} selectionsByGrantKey
 * @returns {Promise<{ applied: number, failed: number }>}
 */
export async function applyAllSpellItemChoiceGrantSelections(actor, selectionsByGrantKey) {
  const grants = collectPendingSpellItemChoiceGrants(actor);
  let applied = 0;
  let failed = 0;

  for (const grant of grants) {
    const selected = selectionsByGrantKey?.get?.(grant.key) || [];
    const uuids = selected
      .map((spell) => spell?.uuid || spell?.flags?.dnd5e?.sourceId || spell?._stats?.compendiumSource)
      .filter(Boolean);

    if (uuids.length < grant.remaining) {
      window.GAS?.log?.w?.('[SPELL GRANTS] Incomplete selection for grant:', grant.key, {
        needed: grant.remaining,
        got: uuids.length
      });
      failed += 1;
      continue;
    }

    const ok = await applySpellItemChoiceGrant(actor, grant, uuids.slice(0, grant.remaining), grant.ability);
    if (ok) applied += 1;
    else failed += 1;
  }

  return { applied, failed };
}

export default {
  getItemAdvancementEntries,
  spellListIdentifiersFromRestriction,
  spellLevelRangeFromRestriction,
  collectPendingSpellItemChoiceGrants,
  hasPendingSpellItemChoiceGrants,
  applySpellItemChoiceGrant,
  applyAllSpellItemChoiceGrantSelections
};
