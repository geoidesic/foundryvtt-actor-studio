/**
 * Pending spell ItemChoice grants on actor items (#176).
 * Reuses #306 detection; no description-prose parsing.
 */
import { isSpellItemChoiceAdvancement, isSpellSelectionDelegationEnabled } from '~/src/helpers/advancementSpellDelegation';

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
  } else if (typeof list === 'string') {
    entries = [list];
  }

  return entries
    .map((entry) => String(entry || '').trim().toLowerCase())
    .filter(Boolean)
    .map((entry) => entry.replace(/^class:/, ''));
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

function getAddedForLevel(advancement, level) {
  const added = advancement?.value?.added;
  if (!added || typeof added !== 'object') return {};
  return added[level] ?? added[String(level)] ?? {};
}

function getChoiceCount(advancement, level) {
  const choices = advancement?.configuration?.choices;
  if (!choices || typeof choices !== 'object') return 0;
  const cfg = choices[level] ?? choices[String(level)];
  return Math.max(0, parseInt(cfg?.count ?? 0, 10) || 0);
}

/**
 * Collect unfilled spell ItemChoice grants from an actor's embedded items.
 * Only when enableSpellSelection is on (delegated to Spells tab).
 *
 * @param {Actor|null|undefined} actor
 * @returns {Array<object>}
 */
export function collectPendingSpellItemChoiceGrants(actor) {
  if (!actor?.items || !isSpellSelectionDelegationEnabled()) return [];

  const grants = [];
  for (const item of actor.items) {
    for (const advancement of getItemAdvancementEntries(item)) {
      if (!isSpellItemChoiceAdvancement(advancement)) continue;

      const advancementId = getAdvancementId(advancement);
      if (!advancementId) continue;

      const choices = advancement.configuration?.choices;
      if (!choices || typeof choices !== 'object') continue;

      for (const levelKey of Object.keys(choices)) {
        const max = getChoiceCount(advancement, levelKey);
        if (max <= 0) continue;

        const added = getAddedForLevel(advancement, levelKey);
        const current = Object.keys(added).length;
        if (current >= max) continue;

        const levelNum = parseInt(levelKey, 10);
        const level = Number.isNaN(levelNum) ? levelKey : levelNum;
        const restriction = advancement.configuration?.restriction || {};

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
          spellLists: spellListIdentifiersFromRestriction(restriction),
          levelRange: spellLevelRangeFromRestriction(restriction),
          ability: advancement.value?.ability || null,
          spellConfig: advancement.configuration?.spell || null
        });
      }
    }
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

  const updates = {
    [`system.advancement.${grant.advancementId}.value.added.${level}`]: existing
  };
  if (abilityVal) {
    updates[`system.advancement.${grant.advancementId}.value.ability`] = abilityVal;
  }

  await item.update(updates);
  return true;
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
