/**
 * CompendiumBrowser + SpellList based spell loading for dnd5e v4+.
 * Prefers stable system.identifier matching so SpellLists that point at one SRD
 * still resolve spells from GAS-configured packs of another SRD.
 */

import { normalizeSpellListClassIdentifiers } from '~/src/helpers/spellListJournalFilter.js';

/**
 * Extract the compendium collection id from a Foundry UUID.
 * @param {string|null|undefined} uuid
 * @returns {string|null}
 */
export function extractPackCollectionFromUuid(uuid) {
  const match = String(uuid || '').match(
    /^Compendium\.(.+)\.(Actor|Item|JournalEntry|Scene|Macro|RollTable|Playlist|Cards|Adventure)\./
  );
  return match?.[1] || null;
}

/**
 * Collect SpellList identifiers/uuids/names for the requested class identifiers.
 * @param {string|string[]|null|undefined} classIdentifiers
 * @param {{ registry?: { forType?: Function }, types?: string[] }} [options]
 */
export function collectSpellListTargets(classIdentifiers, {
  registry = globalThis?.dnd5e?.registry?.spellLists,
  types = ['class', 'subclass']
} = {}) {
  const identifiers = normalizeSpellListClassIdentifiers(classIdentifiers);
  const spellIdentifiers = new Set();
  const spellUuids = new Set();
  const spellNames = new Set();
  const lists = [];

  if (!registry || typeof registry.forType !== 'function' || identifiers.length === 0) {
    return { lists, spellIdentifiers, spellUuids, spellNames, hasTargets: false };
  }

  for (const identifier of identifiers) {
    for (const type of types) {
      let list = null;
      try {
        list = registry.forType(type, identifier);
      } catch (_) {
        continue;
      }
      if (!list) continue;
      lists.push(list);

      const listIdentifiers = list.identifiers instanceof Set
        ? list.identifiers
        : (Array.isArray(list.identifiers) ? list.identifiers : []);
      for (const value of listIdentifiers) {
        const normalized = String(value || '').trim().toLowerCase();
        if (normalized) spellIdentifiers.add(normalized);
      }

      const listUuids = list.uuids instanceof Set
        ? list.uuids
        : (Array.isArray(list.uuids) ? list.uuids : []);
      for (const uuid of listUuids) {
        const normalized = String(uuid || '').trim();
        if (normalized) spellUuids.add(normalized);
      }

      if (Array.isArray(list.indexes)) {
        for (const indexed of list.indexes) {
          const name = String(indexed?.name || '').trim().toLowerCase();
          if (name) spellNames.add(name);
          const indexedId = String(indexed?.system?.identifier || '').trim().toLowerCase();
          if (indexedId) spellIdentifiers.add(indexedId);
        }
      }
    }
  }

  return {
    lists,
    spellIdentifiers,
    spellUuids,
    spellNames,
    hasTargets: spellIdentifiers.size > 0 || spellUuids.size > 0
  };
}

/**
 * Build CompendiumBrowser FilterDescription entries for SpellList targets.
 * Identifier filters are preferred for cross-SRD compatibility.
 * @param {{ spellIdentifiers?: Set<string>, spellUuids?: Set<string> }} targets
 * @returns {object[]}
 */
export function buildCompendiumBrowserFilters(targets = {}) {
  const identifiers = targets.spellIdentifiers instanceof Set
    ? targets.spellIdentifiers
    : new Set(targets.spellIdentifiers || []);
  if (identifiers.size > 0) {
    return [{ k: 'system.identifier', o: 'in', v: new Set(identifiers) }];
  }

  const uuids = targets.spellUuids instanceof Set
    ? targets.spellUuids
    : new Set(targets.spellUuids || []);
  if (uuids.size > 0) {
    return [{ k: 'uuid', o: 'in', v: new Set(uuids) }];
  }

  return [];
}

/**
 * @param {Array<{ collection?: string, metadata?: { id?: string } }|string>} packs
 * @returns {string[]} pack collection ids in GAS settings order
 */
export function getOrderedGasPackCollectionIds(packs) {
  return (packs || [])
    .map((pack) => pack?.collection || pack?.metadata?.id || (typeof pack === 'string' ? pack : null))
    .filter(Boolean);
}

/**
 * @param {Array<{ collection?: string, metadata?: { id?: string } }|string>} packs
 * @returns {Set<string>}
 */
export function getGasPackCollectionIds(packs) {
  return new Set(getOrderedGasPackCollectionIds(packs));
}

/**
 * Restrict CompendiumBrowser results to GAS-configured spell packs.
 * Preserves GAS source order so later name-deduping prefers earlier packs.
 * @param {object[]} docs
 * @param {object[]} packs
 * @returns {object[]}
 */
export function filterDocumentsByGasSources(docs, packs) {
  const orderedPacks = getOrderedGasPackCollectionIds(packs);
  const allowed = new Set(orderedPacks);
  if (!allowed.size) return [];

  const packRank = new Map(orderedPacks.map((id, index) => [id, index]));
  return (docs || [])
    .filter((doc) => {
      const packId = doc?.pack || extractPackCollectionFromUuid(doc?.uuid);
      return Boolean(packId && allowed.has(packId));
    })
    .sort((left, right) => {
      const leftPack = left?.pack || extractPackCollectionFromUuid(left?.uuid);
      const rightPack = right?.pack || extractPackCollectionFromUuid(right?.uuid);
      return (packRank.get(leftPack) ?? 0) - (packRank.get(rightPack) ?? 0);
    });
}

/**
 * Compare SpellList identifiers against documents found in GAS sources.
 * @param {{ spellIdentifiers?: Set<string> }} targets
 * @param {object[]} foundDocs
 */
export function detectMissingSpellListSources(targets, foundDocs) {
  const expected = targets?.spellIdentifiers instanceof Set
    ? targets.spellIdentifiers
    : new Set(targets?.spellIdentifiers || []);

  const foundIdentifiers = new Set();
  for (const doc of foundDocs || []) {
    const identifier = String(doc?.system?.identifier || '').trim().toLowerCase();
    if (identifier) foundIdentifiers.add(identifier);
  }

  const missingIdentifiers = [...expected].filter((id) => !foundIdentifiers.has(id)).sort();

  return {
    missingIdentifiers,
    missingCount: missingIdentifiers.length,
    expectedCount: expected.size,
    foundCount: (foundDocs || []).length
  };
}

/**
 * Map a spell document/index entry into the availableSpells store shape.
 * Avoids reading the deprecated SpellData#preparation getter.
 * @param {object} doc
 * @returns {object}
 */
export function mapSpellDocToAvailableSpell(doc) {
  const sys = doc?.system || {};
  const prepObj = (() => {
    if (sys.method !== undefined || sys.prepared !== undefined) {
      return { mode: sys.method ?? 'prepared', prepared: sys.prepared ?? false };
    }
    const rawPrep = doc?._source?.system?.preparation;
    if (rawPrep) {
      return { mode: rawPrep.mode ?? 'prepared', prepared: rawPrep.prepared ?? false };
    }
    return { mode: 'prepared', prepared: false };
  })();

  return {
    _id: doc.id || doc._id,
    name: doc.name,
    img: doc.img,
    type: doc.type,
    uuid: doc.uuid,
    system: {
      level: sys.level,
      school: sys.school,
      identifier: sys.identifier,
      preparation: prepObj,
      components: sys.components,
      description: sys.description,
      activation: sys.activation
    },
    labels: doc.labels
  };
}

/**
 * Resolve CompendiumBrowser.fetch + Item document class from the live dnd5e API.
 * @param {{ fetchFn?: Function|null, documentClass?: object|null }} [overrides]
 */
export function resolveCompendiumBrowserApi({
  fetchFn = globalThis?.dnd5e?.applications?.CompendiumBrowser?.fetch,
  documentClass = globalThis?.CONFIG?.Item?.documentClass ?? globalThis?.Item
} = {}) {
  return {
    fetchFn: typeof fetchFn === 'function' ? fetchFn : null,
    documentClass: documentClass || null
  };
}

/**
 * Fetch class spells via CompendiumBrowser using SpellList identifiers, then
 * post-filter to GAS packs. Callers should fall back on !ok.
 *
 * @param {object} options
 * @param {string|string[]} options.classIdentifiers
 * @param {object[]} options.packs GAS spell packs from getPacksFromSettings('spells')
 * @param {{ forType?: Function }} [options.registry]
 * @param {Function|null} [options.fetchFn]
 * @param {object|null} [options.documentClass]
 * @returns {Promise<{
 *   ok: boolean,
 *   reason?: string,
 *   error?: Error,
 *   spells: object[],
 *   missing: ReturnType<typeof detectMissingSpellListSources>|null,
 *   targets?: ReturnType<typeof collectSpellListTargets>
 * }>}
 */
export async function fetchClassSpellsViaCompendiumBrowser({
  classIdentifiers,
  packs,
  registry = globalThis?.dnd5e?.registry?.spellLists,
  fetchFn,
  documentClass
} = {}) {
  const api = resolveCompendiumBrowserApi({ fetchFn, documentClass });
  if (!api.fetchFn || !api.documentClass) {
    return { ok: false, reason: 'unavailable', spells: [], missing: null };
  }

  const targets = collectSpellListTargets(classIdentifiers, { registry });
  if (!targets.hasTargets) {
    return { ok: false, reason: 'no-targets', spells: [], missing: null, targets };
  }

  const filters = buildCompendiumBrowserFilters(targets);
  if (!filters.length) {
    return { ok: false, reason: 'no-filters', spells: [], missing: null, targets };
  }

  let results;
  try {
    results = await api.fetchFn(api.documentClass, {
      types: new Set(['spell']),
      filters,
      // Full documents keep preparation/description parity with the pack path.
      index: false,
      indexFields: new Set([
        'system.level',
        'system.school',
        'system.identifier',
        'system.method',
        'system.prepared',
        'system.components',
        'system.description',
        'system.activation'
      ])
    });
  } catch (error) {
    return { ok: false, reason: 'fetch-error', error, spells: [], missing: null, targets };
  }

  if (!Array.isArray(results) || results.length === 0) {
    return { ok: false, reason: 'empty', spells: [], missing: null, targets };
  }

  const gasFiltered = filterDocumentsByGasSources(results, packs);
  if (!gasFiltered.length) {
    return {
      ok: false,
      reason: 'filtered-empty',
      spells: [],
      missing: detectMissingSpellListSources(targets, []),
      targets
    };
  }

  const missing = detectMissingSpellListSources(targets, gasFiltered);
  return {
    ok: true,
    spells: gasFiltered.map(mapSpellDocToAvailableSpell),
    missing,
    targets
  };
}

/**
 * Notify (GM) + log when SpellList entries are missing from configured sources.
 * @param {{ missingCount?: number, missingIdentifiers?: string[], expectedCount?: number, foundCount?: number }} missing
 * @param {string|string[]} classIdentifiers
 * @param {{ localize?: Function, notify?: Function, logWarn?: Function, isGM?: boolean }} [options]
 */
export function warnAboutMissingSpellSources(missing, classIdentifiers, {
  localize = (key, data) => {
    const fullKey = `GAS.${key}`;
    if (typeof globalThis?.game?.i18n?.format === 'function') {
      return globalThis.game.i18n.format(fullKey, data);
    }
    if (typeof globalThis?.game?.i18n?.localize === 'function') {
      return globalThis.game.i18n.localize(fullKey);
    }
    return key;
  },
  notify = (...args) => globalThis?.ui?.notifications?.warn?.(...args),
  logWarn = (...args) => globalThis?.window?.GAS?.log?.w?.(...args),
  isGM = globalThis?.game?.user?.isGM
} = {}) {
  if (!missing?.missingCount) return;

  const classLabel = Array.isArray(classIdentifiers)
    ? classIdentifiers.join(', ')
    : String(classIdentifiers || '');
  const sample = (missing.missingIdentifiers || []).slice(0, 8).join(', ');
  const more = missing.missingCount > 8
    ? ` (+${missing.missingCount - 8} more)`
    : '';

  const message = typeof localize === 'function'
    ? localize('Spells.MissingSources', {
      class: classLabel,
      missing: missing.missingCount,
      expected: missing.expectedCount,
      found: missing.foundCount,
      sample: `${sample}${more}`
    })
    : `[SPELLS] ${missing.missingCount}/${missing.expectedCount} SpellList spells missing for ${classLabel}: ${sample}${more}`;

  logWarn?.('[SPELLS] Missing SpellList entries in configured sources:', {
    classIdentifiers,
    missingCount: missing.missingCount,
    expectedCount: missing.expectedCount,
    foundCount: missing.foundCount,
    missingIdentifiers: missing.missingIdentifiers
  });

  if (isGM && typeof notify === 'function') {
    notify(message);
  }
}
