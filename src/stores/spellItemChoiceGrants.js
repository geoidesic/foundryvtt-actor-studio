import { derived, get, writable } from 'svelte/store';
import {
  collectPendingSpellItemChoiceGrants,
  applyAllSpellItemChoiceGrantSelections
} from '~/src/helpers/spellItemChoiceGrants';

/** @type {import('svelte/store').Writable<object[]>} */
export const pendingSpellItemChoiceGrants = writable([]);

/**
 * Map<grantKey, spellLike[]>
 * @type {import('svelte/store').Writable<Map<string, object[]>>}
 */
export const spellItemChoiceGrantSelections = writable(new Map());

export function refreshPendingSpellItemChoiceGrants(actor) {
  const grants = collectPendingSpellItemChoiceGrants(actor);
  pendingSpellItemChoiceGrants.set(grants);

  // Drop selections for grants that no longer exist
  spellItemChoiceGrantSelections.update((map) => {
    const next = new Map();
    const keys = new Set(grants.map((g) => g.key));
    for (const [key, value] of map.entries()) {
      if (keys.has(key)) next.set(key, value);
    }
    return next;
  });

  return grants;
}

export function clearSpellItemChoiceGrantState() {
  pendingSpellItemChoiceGrants.set([]);
  spellItemChoiceGrantSelections.set(new Map());
}

export function setSpellItemChoiceGrantSelection(grantKey, spells) {
  spellItemChoiceGrantSelections.update((map) => {
    const next = new Map(map);
    next.set(grantKey, Array.isArray(spells) ? spells : []);
    return next;
  });
}

export function addSpellToItemChoiceGrant(grantKey, spell, max) {
  spellItemChoiceGrantSelections.update((map) => {
    const next = new Map(map);
    const current = [...(next.get(grantKey) || [])];
    const uuid = spell?.uuid || spell?.flags?.dnd5e?.sourceId;
    if (uuid && current.some((s) => (s?.uuid || s?.flags?.dnd5e?.sourceId) === uuid)) {
      return map;
    }
    if (current.length >= max) return map;
    current.push(spell);
    next.set(grantKey, current);
    return next;
  });
}

export function removeSpellFromItemChoiceGrant(grantKey, spell) {
  const uuid = spell?.uuid || spell?.flags?.dnd5e?.sourceId || spell?.id;
  spellItemChoiceGrantSelections.update((map) => {
    const next = new Map(map);
    const current = next.get(grantKey) || [];
    next.set(
      grantKey,
      current.filter((s) => {
        const id = s?.uuid || s?.flags?.dnd5e?.sourceId || s?.id;
        return id !== uuid;
      })
    );
    return next;
  });
}

export const spellItemChoiceGrantProgress = derived(
  [pendingSpellItemChoiceGrants, spellItemChoiceGrantSelections],
  ([$grants, $selections]) => {
    const totalRequired = $grants.reduce((sum, g) => sum + (g.remaining || 0), 0);
    const totalSelected = $grants.reduce((sum, g) => {
      const selected = $selections.get(g.key) || [];
      return sum + Math.min(selected.length, g.remaining || 0);
    }, 0);

    const isComplete = $grants.every((g) => {
      const selected = $selections.get(g.key) || [];
      return selected.length >= (g.remaining || 0);
    });

    return {
      grants: $grants,
      totalRequired,
      totalSelected,
      isComplete: $grants.length === 0 || isComplete,
      hasGrants: $grants.length > 0,
      progressPercentage: totalRequired > 0
        ? Math.round((totalSelected / totalRequired) * 100)
        : 100
    };
  }
);

export async function finalizeSpellItemChoiceGrants(actor) {
  const progress = get(spellItemChoiceGrantProgress);
  if (!progress.hasGrants) return { applied: 0, failed: 0, skipped: true };
  if (!progress.isComplete) {
    return { applied: 0, failed: progress.grants.length, incomplete: true };
  }

  const selections = get(spellItemChoiceGrantSelections);
  const result = await applyAllSpellItemChoiceGrantSelections(actor, selections);
  clearSpellItemChoiceGrantState();
  return result;
}

export default {
  pendingSpellItemChoiceGrants,
  spellItemChoiceGrantSelections,
  spellItemChoiceGrantProgress,
  refreshPendingSpellItemChoiceGrants,
  clearSpellItemChoiceGrantState,
  setSpellItemChoiceGrantSelection,
  addSpellToItemChoiceGrant,
  removeSpellFromItemChoiceGrant,
  finalizeSpellItemChoiceGrants
};
