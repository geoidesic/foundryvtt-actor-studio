/**
 * Class spell filtering via dnd5e spell-list journal pages / registry.
 *
 * On dnd5e v4+ spells usually carry class labels. On v3.x (e.g. 3.3.1 + PHB)
 * those labels are absent, but modules still ship JournalEntryPage spell lists
 * under flags.dnd5e.spellLists. This helper resolves those lists so Actor Studio
 * can filter available spells by class identifier.
 */

const NAME_TO_IDENTIFIER = {
  artificer: 'artificer',
  bard: 'bard',
  cleric: 'cleric',
  druid: 'druid',
  paladin: 'paladin',
  ranger: 'ranger',
  sorcerer: 'sorcerer',
  warlock: 'warlock',
  wizard: 'wizard'
};

/**
 * @param {string|string[]|null|undefined} characterClassName
 * @returns {string[]} lowercase class/subclass identifiers
 */
export function normalizeSpellListClassIdentifiers(characterClassName) {
  const values = Array.isArray(characterClassName) ? characterClassName : [characterClassName];
  return values
    .map((entry) => String(entry || '').trim())
    .filter(Boolean)
    .map((entry) => {
      const lower = entry.toLowerCase();
      return NAME_TO_IDENTIFIER[lower] || lower;
    });
}

/**
 * Collect spell-list journal page UUIDs declared by active modules / system,
 * plus Actor Studio's custom spell-list journal pages when present.
 * @param {{ modules?: Iterable<any>, system?: any, journal?: Iterable<any>, moduleId?: string }} [options]
 * @returns {string[]}
 */
export function collectModuleSpellListPageUuids({ modules, system, journal, moduleId } = {}) {
  const uuids = new Set();

  const addLists = (lists) => {
    if (!Array.isArray(lists)) return;
    for (const uuid of lists) {
      const normalized = String(uuid || '').trim();
      if (normalized) uuids.add(normalized);
    }
  };

  const moduleCollection = modules ?? globalThis?.game?.modules;
  if (moduleCollection) {
    for (const mod of moduleCollection) {
      if (mod?.active === false) continue;
      addLists(mod?.flags?.dnd5e?.spellLists);
      addLists(mod?.manifest?.flags?.dnd5e?.spellLists);
      addLists(mod?.data?.flags?.dnd5e?.spellLists);
    }
  }

  const systemRef = system ?? globalThis?.game?.system;
  addLists(systemRef?.flags?.dnd5e?.spellLists);
  addLists(systemRef?.manifest?.flags?.dnd5e?.spellLists);

  // Actor Studio custom lists are stored as JournalEntry pages even on dnd5e v3.x
  // where dnd5e.registry.spellLists may be unavailable.
  try {
    const gasModuleId = moduleId || 'foundryvtt-actor-studio';
    const journalCollection = journal ?? globalThis?.game?.journal;
    if (journalCollection) {
      for (const entry of journalCollection) {
        const isGasJournal = typeof entry?.getFlag === 'function'
          ? entry.getFlag(gasModuleId, 'customSpellListJournal')
          : entry?.flags?.[gasModuleId]?.customSpellListJournal;
        if (!isGasJournal) continue;
        for (const page of entry.pages || []) {
          if (page?.type === 'spells' && page.uuid) uuids.add(page.uuid);
        }
      }
    }
  } catch (_) {
    // ignore journal scan failures
  }

  return [...uuids];
}

function addSpellUuidAliases(uuidSet, doc) {
  if (!doc) return;
  const candidates = [
    doc.uuid,
    doc._stats?.compendiumSource,
    doc.flags?.core?.sourceId,
    doc.flags?.dnd5e?.sourceId
  ];
  for (const value of candidates) {
    const normalized = String(value || '').trim();
    if (normalized) uuidSet.add(normalized);
  }
}

function collectSpellsFromPage(page, targetUuids, targetNames, fromUuidSync) {
  const spells = page?.system?.spells;
  const spellUuids = spells instanceof Set ? [...spells] : (Array.isArray(spells) ? spells : []);

  for (const spellUuid of spellUuids) {
    const normalized = String(spellUuid || '').trim();
    if (!normalized) continue;
    targetUuids.add(normalized);

    if (typeof fromUuidSync === 'function') {
      try {
        const indexed = fromUuidSync(normalized);
        const name = indexed?.name;
        if (name) targetNames.add(String(name).toLowerCase());
      } catch (_) {
        // ignore sync lookup failures
      }
    }
  }

  const unlinked = Array.isArray(page?.system?.unlinkedSpells) ? page.system.unlinkedSpells : [];
  for (const entry of unlinked) {
    const sourceUuid = String(entry?.source?.uuid || '').trim();
    if (sourceUuid) {
      targetUuids.add(sourceUuid);
      if (typeof fromUuidSync === 'function') {
        try {
          const indexed = fromUuidSync(sourceUuid);
          if (indexed?.name) targetNames.add(String(indexed.name).toLowerCase());
        } catch (_) {
          // ignore
        }
      }
    }
    const name = String(entry?.name || '').trim();
    if (name) targetNames.add(name.toLowerCase());
  }
}

/**
 * Build membership sets for the requested class identifiers.
 *
 * @param {object} options
 * @param {string|string[]} options.classIdentifiers
 * @param {string[]} [options.pageUuids]
 * @param {Function} [options.fromUuid]
 * @param {Function} [options.fromUuidSync]
 * @param {{ forType?: Function }} [options.registry]
 * @returns {Promise<{
 *   allowedUuids: Set<string>,
 *   allowedNames: Set<string>,
 *   allListedUuids: Set<string>,
 *   allListedNames: Set<string>,
 *   hasLists: boolean
 * }>}
 */
export async function resolveSpellListMembership({
  classIdentifiers,
  pageUuids,
  fromUuid = globalThis.fromUuid,
  fromUuidSync = globalThis.fromUuidSync,
  registry = globalThis?.dnd5e?.registry?.spellLists
} = {}) {
  const identifiers = new Set(normalizeSpellListClassIdentifiers(classIdentifiers));
  const allowedUuids = new Set();
  const allowedNames = new Set();
  const allListedUuids = new Set();
  const allListedNames = new Set();

  if (identifiers.size === 0) {
    return { allowedUuids, allowedNames, allListedUuids, allListedNames, hasLists: false };
  }

  const absorbList = (list, { allow = false } = {}) => {
    if (!list) return;
    const uuids = list.uuids instanceof Set ? list.uuids : null;
    if (uuids) {
      for (const uuid of uuids) {
        allListedUuids.add(uuid);
        if (allow) allowedUuids.add(uuid);
      }
    }
    const indexes = list.indexes;
    if (Array.isArray(indexes)) {
      for (const indexed of indexes) {
        if (!indexed?.name) continue;
        const lower = String(indexed.name).toLowerCase();
        allListedNames.add(lower);
        if (allow) allowedNames.add(lower);
      }
    }
  };

  // Prefer native registry when present (dnd5e v4+/v5/v6).
  // Populate allListed* from every registered list so "unassigned" detection
  // does not treat other-class official spells as homebrew.
  if (registry && typeof registry.forType === 'function') {
    try {
      const options = Array.isArray(registry.options) ? registry.options : [];
      if (options.length > 0) {
        for (const opt of options) {
          const typeKey = opt.value || (opt.type && opt.identifier ? `${opt.type}:${opt.identifier}` : null);
          if (!typeKey) continue;
          const list = registry.forType(typeKey);
          const listIdentifier = String(
            list?.metadata?.identifier || String(typeKey).split(':')[1] || ''
          ).toLowerCase();
          absorbList(list, { allow: listIdentifier && identifiers.has(listIdentifier) });
        }
      } else {
        for (const identifier of identifiers) {
          for (const type of ['class', 'subclass']) {
            absorbList(registry.forType(type, identifier), { allow: true });
          }
        }
      }
    } catch (_) {
      // ignore registry lookup errors and fall through to journal pages
    }
  }

  const pages = Array.isArray(pageUuids) ? pageUuids : collectModuleSpellListPageUuids();
  if (typeof fromUuid === 'function' && pages.length > 0) {
    for (const pageUuid of pages) {
      let page = null;
      try {
        page = await fromUuid(pageUuid);
      } catch (_) {
        continue;
      }
      if (!page || page.type !== 'spells') continue;

      const pageIdentifier = String(page.system?.identifier || '').trim().toLowerCase();
      collectSpellsFromPage(page, allListedUuids, allListedNames, fromUuidSync);

      if (pageIdentifier && identifiers.has(pageIdentifier)) {
        collectSpellsFromPage(page, allowedUuids, allowedNames, fromUuidSync);
      }
    }
  }

  return {
    allowedUuids,
    allowedNames,
    allListedUuids,
    allListedNames,
    hasLists: allowedUuids.size > 0 || allowedNames.size > 0
  };
}

/**
 * @param {object} doc spell document-like
 * @param {{ allowedUuids: Set<string>, allowedNames: Set<string>, allListedUuids: Set<string>, allListedNames: Set<string> }} membership
 * @param {boolean} includeUnassigned when true, include spells not present on any known list
 * @returns {boolean}
 */
export function isSpellAllowedByListMembership(doc, membership, includeUnassigned = true) {
  if (!doc || doc.type !== 'spell') return false;
  if (!membership?.hasLists) return true;

  const candidateUuids = new Set();
  addSpellUuidAliases(candidateUuids, doc);

  for (const uuid of candidateUuids) {
    if (membership.allowedUuids.has(uuid)) return true;
  }

  const name = String(doc.name || '').trim().toLowerCase();
  if (name && membership.allowedNames.has(name)) return true;

  if (!includeUnassigned) return false;

  for (const uuid of candidateUuids) {
    if (membership.allListedUuids.has(uuid)) return false;
  }
  if (name && membership.allListedNames.has(name)) return false;

  // Not present on any known official/module list → treat as unassigned/homebrew.
  return true;
}

/**
 * True if the spell is associated with any class/subclass spell list.
 * On dnd5e 6.x this usually comes from the spell-list registry, not stored fields.
 */
export function spellHasClassAssignment(doc, registry = globalThis?.dnd5e?.registry?.spellLists) {
  try {
    const typedLists = doc?.system?.spellLists;
    if (typedLists instanceof Set && typedLists.size > 0) return true;
    if (Array.isArray(typedLists) && typedLists.length > 0) return true;

    const uuid = doc?._stats?.compendiumSource || doc?.uuid;
    if (uuid && registry && typeof registry.forSpell === 'function') {
      const lists = registry.forSpell(uuid);
      if (lists && typeof lists.size === 'number' && lists.size > 0) return true;
    }

    const lc = doc?.labels?.classes;
    if (lc != null) {
      if (Array.isArray(lc)) return lc.length > 0;
      if (String(lc).trim() !== '') return true;
    }

    const sc = doc?.system?.classes;
    if (sc) {
      if (typeof sc === 'object' && sc.value != null && String(sc.value).trim() !== '') return true;
      if (typeof sc === 'string' && sc.trim() !== '') return true;
    }

    const lazy = doc?._lazy?.classes;
    if (lazy && typeof lazy === 'object' && Object.keys(lazy).length > 0) return true;

    return false;
  } catch (_) {
    return false;
  }
}

/**
 * Check whether a spell belongs to one of the provided class identifiers using
 * modern dnd5e APIs first, then legacy label/string checks.
 */
export function isSpellAvailableToClassIdentifiers(doc, classIdentifiers, {
  registry = globalThis?.dnd5e?.registry?.spellLists,
  membership = null,
  includeUnassigned = true
} = {}) {
  if (!doc || doc.type !== 'spell') return false;
  const identifiers = normalizeSpellListClassIdentifiers(classIdentifiers);
  if (identifiers.length === 0) return true;

  if (membership?.hasLists) {
    return isSpellAllowedByListMembership(doc, membership, includeUnassigned);
  }

  const typedLists = doc.system?.spellLists;
  if (typedLists instanceof Set || Array.isArray(typedLists)) {
    for (const identifier of identifiers) {
      if (typedLists.has?.(`class:${identifier}`) || typedLists.has?.(`subclass:${identifier}`)) {
        return true;
      }
      if (Array.isArray(typedLists) && typedLists.some((entry) => {
        const value = String(entry || '').toLowerCase();
        return value === `class:${identifier}` || value === `subclass:${identifier}` || value === identifier;
      })) {
        return true;
      }
    }
  }

  if (registry && typeof registry.forType === 'function') {
    for (const identifier of identifiers) {
      for (const type of ['class', 'subclass']) {
        try {
          const list = registry.forType(type, identifier);
          if (list && typeof list.has === 'function' && list.has(doc)) return true;
          const indexes = list?.indexes;
          if (Array.isArray(indexes) && indexes.some((entry) => String(entry?.name || '').toLowerCase() === String(doc.name || '').toLowerCase())) {
            return true;
          }
        } catch (_) {
          // continue
        }
      }
    }
  }

  const spellClasses = doc.labels?.classes;
  if (typeof spellClasses === 'string') {
    const lower = spellClasses.toLowerCase();
    if (spellClasses.trim().length === 0) return includeUnassigned;
    if (identifiers.some((identifier) => lower.includes(identifier))) return true;
  } else if (Array.isArray(spellClasses)) {
    if (spellClasses.length === 0) {
      // empty labels often means registry miss; fall through to unassigned handling
    } else if (identifiers.some((identifier) => spellClasses.some((entry) => {
      if (typeof entry !== 'string') return false;
      const lower = entry.toLowerCase();
      return lower === identifier || lower.includes(identifier);
    }))) {
      return true;
    }
  }

  if (!includeUnassigned) return false;
  return !spellHasClassAssignment(doc, registry);
}
