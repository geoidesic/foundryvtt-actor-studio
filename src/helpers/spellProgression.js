import spellsKnownData from '~/src/stores/spellsKnown.json';
import { advancementEntriesToArray, getAdvancementEntryCount } from '~/src/helpers/Utility';

function getSpellsFromTable(classIdentifier, level, rulesVersion) {
  const normalizedClass = String(classIdentifier || '').toLowerCase();
  const numericLevel = Number(level) || 0;
  if (!normalizedClass || numericLevel <= 0) return null;

  const levelData = spellsKnownData.levels.find((entry) => Number(entry.level) === numericLevel);
  const rawValue = levelData?.[normalizedClass]?.[rulesVersion] ?? levelData?.[normalizedClass];
  if (typeof rawValue !== 'string') return null;

  const normalized = rawValue.trim();
  if (!normalized) return null;

  // New format: spells-only values (e.g. "6", "All")
  // Backward compatibility: old "cantrips / spells" format
  const spellsRaw = normalized.includes('/')
    ? normalized.split('/').map((entry) => String(entry ?? '').trim())[1]
    : normalized;

  if (!spellsRaw) return null;
  return {
    spells: Number.parseInt(spellsRaw, 10) || 0,
    hasAllSpells: spellsRaw.toLowerCase() === 'all'
  };
}

function isAllSpellsToken(raw) {
  return String(raw ?? '').trim().toLowerCase() === 'all';
}

/**
 * Read a ScaleValue entry at a level.
 * Returns { value, hasAllSpells } where value is a finite number or null.
 * "All" (any case) is treated as hasAllSpells=true with value=null.
 * Numeric parsing behavior is unchanged for backwards compatibility.
 */
function getScaleValueAtLevel(advancement, level) {
  const numericLevel = Number(level) || 0;
  const empty = { value: null, hasAllSpells: false };

  const extractEntry = (entry) => {
    if (entry === undefined || entry === null) return empty;

    const raw = (typeof entry === 'object' && !Array.isArray(entry))
      ? (entry.value ?? entry.number ?? entry.n)
      : entry;

    if (isAllSpellsToken(raw)) {
      return { value: null, hasAllSpells: true };
    }

    if (typeof entry === 'object' && !Array.isArray(entry)) {
      const parsedNested = Number.parseInt(raw, 10);
      if (Number.isFinite(parsedNested)) return { value: parsedNested, hasAllSpells: false };
    }

    const parsed = Number.parseInt(entry, 10);
    if (Number.isFinite(parsed)) return { value: parsed, hasAllSpells: false };
    return empty;
  };

  const getFromLevelMap = (mapLike) => {
    if (!mapLike || typeof mapLike !== 'object' || Array.isArray(mapLike)) return null;

    // Handle Map objects (dnd5e 5.3+)
    if (mapLike instanceof Map) {
      const exact = mapLike.get(numericLevel) ?? mapLike.get(String(numericLevel));
      if (exact !== undefined && exact !== null) {
        const parsed = extractEntry(exact);
        if (parsed.hasAllSpells || Number.isFinite(parsed.value)) return parsed;
      }
      // Fallback: find closest lower level
      const keys = Array.from(mapLike.keys()).map(k => Number(k)).filter(k => Number.isFinite(k) && k <= numericLevel).sort((a, b) => b - a);
      for (const key of keys) {
        const parsed = extractEntry(mapLike.get(key));
        if (parsed.hasAllSpells || Number.isFinite(parsed.value)) return parsed;
      }
      return null;
    }

    const exact = mapLike[String(numericLevel)] ?? mapLike[numericLevel];
    if (exact !== undefined && exact !== null) {
      const parsed = extractEntry(exact);
      if (parsed.hasAllSpells || Number.isFinite(parsed.value)) return parsed;
    }

    // Fallback: choose the closest lower level key if present.
    const levelKeys = Object.keys(mapLike)
      .map((k) => Number.parseInt(k, 10))
      .filter((k) => Number.isFinite(k) && k <= numericLevel)
      .sort((a, b) => b - a);
    for (const key of levelKeys) {
      const parsed = extractEntry(mapLike[String(key)] ?? mapLike[key]);
      if (parsed.hasAllSpells || Number.isFinite(parsed.value)) return parsed;
    }
    return null;
  };

  const configLevels = getFromLevelMap(advancement?.configuration?.levels);
  if (configLevels) return configLevels;

  const configScale = getFromLevelMap(advancement?.configuration?.scale);
  if (configScale) return configScale;

  const configValues = getFromLevelMap(advancement?.configuration?.values);
  if (configValues) return configValues;

  // Some ScaleValue payloads store level-indexed values as objects directly on value.
  const objectValue = getFromLevelMap(advancement?.value);
  if (objectValue) return objectValue;

  // Fallback for non-dnd5e map-based payloads that provide a plain progression array.
  const levelsArray = advancement?.levels;
  if (Array.isArray(levelsArray)) {
    const startLevel = Number(advancement?.level || 1);
    const index = numericLevel - startLevel;
    if (index >= 0 && index < levelsArray.length) {
      return extractEntry(levelsArray[index]);
    }
  }

  if (isAllSpellsToken(advancement?.value)) {
    return { value: null, hasAllSpells: true };
  }
  const directValue = Number.parseInt(advancement?.value, 10);
  if (Number.isFinite(directValue)) return { value: directValue, hasAllSpells: false };

  if (isAllSpellsToken(advancement?.configuration?.value)) {
    return { value: null, hasAllSpells: true };
  }
  const configValue = Number.parseInt(advancement?.configuration?.value, 10);
  if (Number.isFinite(configValue)) return { value: configValue, hasAllSpells: false };

  return empty;
}

function getSpellLimitsFromAdvancements(classItem, level, { classIdentifier, rulesVersion } = {}) {
  const advancements = advancementEntriesToArray(classItem?.system?.advancement);
  if (advancements.length === 0) return null;

  const numericLevel = Number(level) || 0;
  if (numericLevel <= 0) return null;

  const applicable = advancements.filter((adv) =>
    adv?.type === 'ScaleValue' && Number(adv?.level || 0) <= numericLevel
  );
  if (!applicable.length) return null;

  let cantrips = null;
  let spellsKnown = null;
  let preparedSpells = null;
  let hasAllSpells = false;

  for (const advancement of applicable) {
    const title = String(advancement?.title || '').toLowerCase();
    const scale = getScaleValueAtLevel(advancement, numericLevel);
    const value = scale.value;
    const entryHasAllSpells = scale.hasAllSpells === true;

    // "All" only applies to leveled spell progression, not cantrips.
    if (entryHasAllSpells) {
      if (title === 'cantrips known' || title.includes('cantrip')) continue;

      if (
        title === 'spells known'
        || (title.includes('spell') && !title.includes('prepared'))
      ) {
        hasAllSpells = true;
        spellsKnown = 0;
      }
      continue;
    }

    if (!Number.isFinite(value)) continue;

    if (title === 'cantrips known' || title.includes('cantrip')) {
      cantrips = value;
      continue;
    }

    if (title === 'spells known') {
      spellsKnown = value;
      continue;
    }

    if (title.includes('prepared') && title.includes('spell')) {
      preparedSpells = value;
      continue;
    }

    if (title.includes('spell') && !title.includes('prepared')) {
      spellsKnown = value;
    }
  }

  const normalizedClass = String(classIdentifier || '').toLowerCase();
  const shouldUsePreparedAsSpellsKnown = (
    rulesVersion === '2024'
    && normalizedClass === 'sorcerer'
    && spellsKnown === null
    && preparedSpells !== null
    && !hasAllSpells
  );
  const resolvedSpells = hasAllSpells
    ? 0
    : (spellsKnown ?? (shouldUsePreparedAsSpellsKnown ? preparedSpells : null));

  if (cantrips === null && resolvedSpells === null && !hasAllSpells) return null;

  return {
    cantrips: cantrips === null ? null : Math.max(0, cantrips),
    spells: resolvedSpells === null ? null : Math.max(0, resolvedSpells),
    hasAllSpells
  };
}

export function getSpellLimitsForClassLevel({ classIdentifier, classItem, level, rulesVersion = '2014' }) {
  const fromAdvancements = getSpellLimitsFromAdvancements(classItem, level, { classIdentifier, rulesVersion });
  const fromTable = getSpellsFromTable(classIdentifier, level, rulesVersion);

  if (!fromAdvancements && !fromTable) return null;

  const hasAllSpells = Boolean(fromAdvancements?.hasAllSpells || fromTable?.hasAllSpells);

  return {
    // Cantrip limits come from advancements only; table cantrip data is intentionally ignored.
    cantrips: Math.max(0, fromAdvancements?.cantrips ?? 0),
    // Spells-known comes from explicit Spells Known advancement, else fallback to spellsKnown.json.
    // "All" casters never require a numeric spell pick count.
    spells: hasAllSpells ? 0 : Math.max(0, (fromAdvancements?.spells ?? fromTable?.spells ?? 0)),
    hasAllSpells
  };
}

export function getSpellDeltaForClassLevel({
  classIdentifier,
  classItem,
  oldLevel,
  newLevel,
  rulesVersion = '2014'
}) {
  const oldLimits = getSpellLimitsForClassLevel({ classIdentifier, classItem, level: oldLevel, rulesVersion });
  const newLimits = getSpellLimitsForClassLevel({ classIdentifier, classItem, level: newLevel, rulesVersion });
  if (!oldLimits || !newLimits) return null;

  if (oldLimits.hasAllSpells || newLimits.hasAllSpells) {
    return {
      cantrips: Math.max(0, newLimits.cantrips - oldLimits.cantrips),
      spells: 0,
      hasAllSpells: true
    };
  }

  return {
    cantrips: Math.max(0, newLimits.cantrips - oldLimits.cantrips),
    spells: Math.max(0, newLimits.spells - oldLimits.spells),
    hasAllSpells: false
  };
}

const FULL_CASTERS = new Set(['bard', 'cleric', 'druid', 'sorcerer', 'wizard']);
const HALF_CASTERS = new Set(['paladin', 'ranger']);
const THIRD_CASTERS = new Set([
  'arcane trickster',
  'arcane-trickster',
  'arcanetrickster',
  'eldritch knight',
  'eldritch-knight',
  'eldritchknight',
  'trickster'
]);

function normalizeClassIdentifier(value) {
  if (Array.isArray(value)) return normalizeClassIdentifier(value[0]);
  return String(value || '')
    .toLowerCase()
    .replace(/^dnd5e\.classes\./, '')
    .trim();
}

function classIdentifierOf(classDoc) {
  return normalizeClassIdentifier(
    classDoc?.system?.identifier
    || classDoc?.identifier
    || classDoc?.name
    || classDoc
  );
}

function classSpellcastingProgression(classDoc) {
  return classDoc?.system?.spellcasting?.progression
    || classDoc?.spellcasting?.progression
    || null;
}

function actorItems(actor) {
  const items = actor?.items;
  if (!items) return [];
  if (Array.isArray(items)) return items;
  if (Array.isArray(items.contents)) return items.contents;
  try { return Array.from(items); } catch (_) { return []; }
}

/**
 * Spellcasting progression implied by a core class or subclass identifier.
 * @param {string} identifier
 * @returns {'full'|'half'|'third'|'pact'|'artificer'|null}
 */
export function spellcastingProgressionForClassIdentifier(identifier) {
  const normalized = normalizeClassIdentifier(identifier);
  if (!normalized) return null;
  if (FULL_CASTERS.has(normalized)) return 'full';
  if (HALF_CASTERS.has(normalized)) return 'half';
  if (normalized === 'warlock') return 'pact';
  if (normalized === 'artificer') return 'artificer';
  if (THIRD_CASTERS.has(normalized)) return 'third';
  return null;
}

function pactSpellLevelForClassLevel(classLevel) {
  const level = Number(classLevel) || 0;
  if (level >= 9) return 5;
  if (level >= 7) return 4;
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  if (level >= 1) return 1;
  return 0;
}

/**
 * Highest spell level a class can learn at the given class level.
 * Uses class level, not combined multiclass spell slots.
 *
 * @param {string} progression
 * @param {number} classLevel
 * @param {{ rulesVersion?: string, classIdentifier?: string }} [options]
 * @returns {number}
 */
export function maxSpellLevelForProgression(progression, classLevel, options = {}) {
  const level = Number(classLevel) || 0;
  const rulesVersion = options.rulesVersion || '2014';
  const identifier = normalizeClassIdentifier(options.classIdentifier);
  const is2024 = rulesVersion === '2024';

  if (level <= 0) return 0;

  switch (progression) {
    case 'full':
      return Math.min(9, Math.ceil(level / 2));
    case 'half': {
      const startsAtFirstLevel = is2024 || identifier === 'artificer';
      if (!startsAtFirstLevel && level < 2) return 0;
      return Math.min(5, Math.ceil(level / 4));
    }
    case 'artificer':
      return Math.min(5, Math.ceil(level / 4));
    case 'third':
      if (level < 3) return 0;
      return Math.min(4, Math.ceil(level / 6));
    case 'pact':
      return pactSpellLevelForClassLevel(level);
    default:
      return 0;
  }
}

function actorSubclassSpellcastingDoc(actor) {
  for (const item of actorItems(actor)) {
    if (item?.type !== 'subclass') continue;
    const progression = classSpellcastingProgression(item);
    if (progression && progression !== 'none') return item;
    if (spellcastingProgressionForClassIdentifier(classIdentifierOf(item))) return item;
  }
  return null;
}

/**
 * Resolve the spellcasting progression for the class currently selecting spells.
 * Prefers the class being leveled; subclass progression is used only when that
 * class itself is not a spellcaster (Eldritch Knight / Arcane Trickster).
 */
export function resolveSpellcastingProgressionForSelection({
  classDoc = null,
  subclassDoc = null,
  classIdentifier = null,
  actor = null
} = {}) {
  const identifier = normalizeClassIdentifier(classIdentifier) || classIdentifierOf(classDoc);
  const fromClass = classSpellcastingProgression(classDoc);
  if (fromClass && fromClass !== 'none') return fromClass;

  const fromIdentifier = spellcastingProgressionForClassIdentifier(identifier);
  if (fromIdentifier) return fromIdentifier;

  const subclass = subclassDoc || actorSubclassSpellcastingDoc(actor);
  const fromSubclass = classSpellcastingProgression(subclass);
  if (fromSubclass && fromSubclass !== 'none') return fromSubclass;

  return spellcastingProgressionForClassIdentifier(classIdentifierOf(subclass));
}

/**
 * Class level used for spell learning. New multiclass picks are level 1.
 */
export function selectionClassLevelForSpells({
  actor = null,
  classDoc = null,
  isLevelUp = false,
  newLevelValue = null
} = {}) {
  const numericNewLevel = Number(newLevelValue);
  if (isLevelUp && numericNewLevel > 0) return numericNewLevel;

  const identifier = classIdentifierOf(classDoc);
  const match = actorItems(actor).find((item) =>
    item?.type === 'class' && classIdentifierOf(item) === identifier
  );

  if (isLevelUp) {
    if (match) return (Number(match.system?.levels) || 0) + 1;
    return 1;
  }

  return Number(match?.system?.levels || classDoc?.system?.levels || 1) || 1;
}

/**
 * Max spell level the current class selection may learn.
 * Returns `{ progression, maxSpellLevel }`. `progression` is null when unknown.
 */
export function resolveMaxSpellLevelForClassSelection({
  classDoc = null,
  subclassDoc = null,
  classIdentifier = null,
  classLevel = 1,
  rulesVersion = '2014',
  actor = null
} = {}) {
  const identifier = normalizeClassIdentifier(classIdentifier) || classIdentifierOf(classDoc);
  const progression = resolveSpellcastingProgressionForSelection({
    classDoc,
    subclassDoc,
    classIdentifier: identifier,
    actor
  });

  if (!progression || progression === 'none') {
    return { progression: progression || null, maxSpellLevel: 0 };
  }

  return {
    progression,
    maxSpellLevel: maxSpellLevelForProgression(progression, classLevel, {
      rulesVersion,
      classIdentifier: identifier
    })
  };
}
