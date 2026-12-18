import { writable, get } from 'svelte/store';
import { MODULE_ID } from '~/src/helpers/constants';
import { safeGetSetting, bringActorStudioToFront } from '~/src/helpers/Utility';
import {
  readOnlyTabs,
  tabs,
  activeTab,
  levelUpTabs,
  levelUpPreAdvancementSelections,
  levelUpInProgress,
  isLevelUp,
  newLevelValueForExistingClass,
  levelUpClassObject
} from '~/src/stores/index';
import { actorInGame } from '~/src/stores/storeDefinitions';
import { destroyAdvancementManagers } from '~/src/helpers/AdvancementManager';
import { dropItemRegistry } from '~/src/stores/index';
import Finity from 'finity';
import { getSpellLimitsForClassLevel, getSpellDeltaForClassLevel } from '~/src/helpers/spellProgression';
import { hasPendingSpellItemChoiceGrants } from '~/src/helpers/spellItemChoiceGrants';

// Helper to safely get fromUuidSync
const fromUuidSync = (uuid) => {
  try {
    const resolver = foundry?.utils?.fromUuidSync || globalThis?.fromUuidSync;
    if (typeof resolver !== 'function') return null;
    return resolver(uuid) || null;
  } catch (error) {
    window.GAS.log.w('[LEVELUP] Error in fromUuidSync:', error);
    return null;
  }
};

function isCustomSpellListFilteringEnabled() {
  try {
    return game?.settings?.get(MODULE_ID, 'enableCustomSpellListFiltering') !== false;
  } catch (error) {
    window.GAS?.log?.w?.('[LEVELUP] Error reading enableCustomSpellListFiltering setting, defaulting to enabled:', error);
    return true;
  }
}

// Helper to suppress Tidy5e auto-reopen during level up
const suppressTidy5eAutoReopen = (suppress = true) => {
  try {
    const tidy5eModule = game.modules.get("tidy5e-sheet");
    if (tidy5eModule?.active) {
      // Update the level up in progress store
      levelUpInProgress.set(suppress);
      
      if (suppress) {
        window.GAS.log.d('[LEVELUP] Suppressing Tidy5e auto-reopen during level up');
        // Only suppress if we have a valid API method
        if (tidy5eModule.api?.setAutoReopen) {
          tidy5eModule.api.setAutoReopen(false);
        }
      } else {
        window.GAS.log.d('[LEVELUP] Restoring Tidy5e auto-reopen after level up');
        // Only restore if we have a valid API method
        if (tidy5eModule.api?.setAutoReopen) {
          tidy5eModule.api.setAutoReopen(true);
        }
      }
    } else {
      // Even if Tidy5e is not active, update the store
      levelUpInProgress.set(suppress);
    }
  } catch (error) {
    window.GAS.log.w('[LEVELUP] Error managing Tidy5e auto-reopen:', error);
    // Still update the store even if there's an error
    try {
      levelUpInProgress.set(suppress);
    } catch (e) {
      window.GAS.log.w('[LEVELUP] Error setting level up in progress store:', e);
    }
  }
};


/**
 * LevelUp workflow states
 */
export const LEVELUP_STATES = {
  IDLE: 'idle',
  SELECTING_CLASS_LEVEL: 'selecting_class_level',
  PROCESSING_ADVANCEMENTS: 'processing_advancements',
  SELECTING_SPELLS: 'selecting_spells',
  COMPLETED: 'completed',
  ERROR: 'error'
};

/**
 * LevelUp workflow events
 */
export const LEVELUP_EVENTS = {
  START_LEVEL_UP: 'start_level_up',
  CLASS_LEVEL_SELECTED: 'class_level_selected',
  ADVANCEMENTS_COMPLETE: 'advancements_complete',
  SPELLS_COMPLETE: 'spells_complete',
  SKIP_SPELLS: 'skip_spells',
  ERROR: 'error',
  RESET: 'reset'
};

/**
 * Determines the correct spell list class for a character, handling subclasses
 * @param {Actor} actor - The actor to analyze
 * @returns {string|string[]|null} - The class name(s) to use for spell filtering, or null if no spellcasting
 *                                    Can return a string for single list or array for multiple lists (custom classes)
 */
function determineSpellListClass(actor) {
  if (!actor) return null;
  
  const actorData = actor.system || actor.data?.data;
  if (!actorData) return null;
  
  window.GAS.log.d('[LEVELUP] determineSpellListClass called for actor:', actor.name);
  
  // ============================================================================
  // Method 0: Check for CUSTOM spell lists advancement flag
  // This is ONLY for custom/homebrew classes that have been explicitly configured
  // Standard D&D classes will NOT have this flag and will use existing logic below
  // ============================================================================
  const droppedItems = actor.getFlag(MODULE_ID, 'droppedItems');
  const customSpellListFilteringEnabled = isCustomSpellListFilteringEnabled();
  
  const normalizeSpellListIdentifiers = (lists) => {
    if (!Array.isArray(lists)) return null;

    // Backward compatibility: older data may store class names ("Wizard"),
    // while new behavior stores identifiers ("wizard").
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

    const normalized = lists
      .map((entry) => String(entry || '').trim())
      .filter(Boolean)
      .map((entry) => {
        const lower = entry.toLowerCase();
        return NAME_TO_IDENTIFIER[lower] || lower;
      });

    return normalized.length > 0 ? normalized : null;
  };

  if (customSpellListFilteringEnabled && droppedItems) {
    // Check subclass first (subclass spell lists override class spell lists)
    let subclassItems = [];
    if (Array.isArray(droppedItems)) {
      subclassItems = droppedItems.filter(item => item.type === 'subclass');
    } else if (typeof droppedItems === 'object' && droppedItems.subclass) {
      subclassItems = Array.isArray(droppedItems.subclass) ? droppedItems.subclass : [droppedItems.subclass];
    }
    
    for (const item of subclassItems) {
      const subclassUuid = item.uuid;
      if (subclassUuid) {
        try {
          const subclassItem = fromUuidSync(subclassUuid);
          if (subclassItem) {
            const rawSpellLists = subclassItem.getFlag(MODULE_ID, 'spellLists');
            const customSpellLists = Array.isArray(rawSpellLists)
              ? rawSpellLists
              : (rawSpellLists && typeof rawSpellLists === 'object' && Array.isArray(rawSpellLists.lists)
                ? rawSpellLists.lists
                : null);
            const normalizedSpellListIds = normalizeSpellListIdentifiers(customSpellLists);
            if (normalizedSpellListIds && normalizedSpellListIds.length > 0) {
              window.GAS.log.d('[LEVELUP] Found CUSTOM spell lists flag on subclass:', subclassItem.name, '->', normalizedSpellListIds);
              return normalizedSpellListIds; // Return identifier array for custom subclasses
            }
          }
        } catch (error) {
          window.GAS.log.w('[LEVELUP] Error checking custom spell lists on subclass:', error);
        }
      }
    }
    
    // Check class
    let classItems = [];
    if (Array.isArray(droppedItems)) {
      classItems = droppedItems.filter(item => item.type === 'class');
    } else if (typeof droppedItems === 'object' && droppedItems.class) {
      classItems = Array.isArray(droppedItems.class) ? droppedItems.class : [droppedItems.class];
    }
    
    for (const item of classItems) {
      const classUuid = item.uuid;
      if (classUuid) {
        try {
          const classItem = fromUuidSync(classUuid);
          if (classItem) {
            const rawSpellLists = classItem.getFlag(MODULE_ID, 'spellLists');
            const customSpellLists = Array.isArray(rawSpellLists)
              ? rawSpellLists
              : (rawSpellLists && typeof rawSpellLists === 'object' && Array.isArray(rawSpellLists.lists)
                ? rawSpellLists.lists
                : null);
            const normalizedSpellListIds = normalizeSpellListIdentifiers(customSpellLists);
            if (normalizedSpellListIds && normalizedSpellListIds.length > 0) {
              window.GAS.log.d('[LEVELUP] Found CUSTOM spell lists flag on class:', classItem.name, '->', normalizedSpellListIds);
              return normalizedSpellListIds; // Return identifier array for custom classes
            }
          }
        } catch (error) {
          window.GAS.log.w('[LEVELUP] Error checking custom spell lists on class:', error);
        }
      }
    }
  }
  
  // ============================================================================
  // EXISTING LOGIC FOR STANDARD D&D CLASSES - UNCHANGED
  // Method 1: Check for subclass spellcasting via module flags (dropped items)
  // ============================================================================
  window.GAS.log.d('[LEVELUP] droppedItems flag:', droppedItems, 'isArray:', Array.isArray(droppedItems));
  window.GAS.log.d('[LEVELUP] droppedItems flag:', droppedItems, 'isArray:', Array.isArray(droppedItems));
  
  // Handle both array and object formats
  let subclassItems = [];
  if (Array.isArray(droppedItems)) {
    subclassItems = droppedItems.filter(item => item.type === 'subclass');
  } else if (droppedItems && typeof droppedItems === 'object' && droppedItems.subclass) {
    subclassItems = Array.isArray(droppedItems.subclass) ? droppedItems.subclass : [droppedItems.subclass];
  }
  
  for (const item of subclassItems) {
    const subclassUuid = item.uuid;
    if (subclassUuid) {
      try {
        // Try to get the subclass item to parse its description
        const subclassItem = fromUuidSync(subclassUuid);
        if (subclassItem) {
          const spellListClass = parseSpellcastingFromDescription(subclassItem);
          if (spellListClass) {
            window.GAS.log.d('[LEVELUP] Found subclass spellcasting via droppedItems:', subclassItem.name, '->', spellListClass);
            return spellListClass;
          }
        }
      } catch (error) {
        window.GAS.log.w('[LEVELUP] Error parsing subclass from droppedItems:', error);
      }
    }
  }
  
  // Method 2: Check for subclass items on the actor
  const actorItems = actor.items || [];
  window.GAS.log.d('[LEVELUP] Checking actor items:', actorItems.map(i => ({ name: i.name, type: i.type })));
  for (const item of actorItems) {
    if (item.type === 'subclass') {
      window.GAS.log.d('[LEVELUP] Found subclass item:', item.name, 'identifier:', item.system?.identifier);
      const spellListClass = parseSpellcastingFromDescription(item);
      if (spellListClass) {
        window.GAS.log.d('[LEVELUP] Found subclass spellcasting via actor items:', item.name, '->', spellListClass);
        return spellListClass;
      }
      
      // Also check by identifier for known subclasses
      const identifier = item.system?.identifier?.toLowerCase();
      if (identifier === 'eldritch-knight' || identifier === 'eldritchknight') {
        window.GAS.log.d('[LEVELUP] Found Eldritch Knight by identifier -> Wizard');
        return 'Wizard';
      } else if (identifier === 'arcane-trickster' || identifier === 'arcanetrickster' || identifier == 'trickster') {
        window.GAS.log.d('[LEVELUP] Found Arcane Trickster by identifier -> Wizard');
        return 'Wizard';
      } else if (identifier === 'aberrant-mind' || identifier === 'aberrantmind') {
        window.GAS.log.d('[LEVELUP] Found Aberrant Mind by identifier -> Sorcerer');
        return 'Sorcerer';
      }
    }
  }
  
  // Method 3: Check for subclass in class data
  const classes = actorData.classes || {};
  window.GAS.log.d('[LEVELUP] actor classes:', Object.keys(classes));
  window.GAS.log.d('[LEVELUP] actorData structure:', {
    classes: classes,
    hasClasses: !!classes,
    classesKeys: Object.keys(classes),
    actorItems: actor.items?.map(i => ({ name: i.name, type: i.type })) || []
  });
  
  for (const [className, classData] of Object.entries(classes)) {
    const subclass = classData?.system?.subclass;
    window.GAS.log.d('[LEVELUP] class', className, 'subclass:', subclass);
    if (subclass) {
      // Check if this is a known spellcasting subclass
      const subclassLower = subclass.toLowerCase();
      if (['eldritchknight', 'arcanetrickster', 'aberrantmind', 'trickster'].includes(subclassLower)) {
        // These subclasses use specific spell lists
        if (subclassLower === 'eldritchknight' || subclassLower === 'arcanetrickster' || subclassLower == 'trickster') {
          window.GAS.log.d('[LEVELUP] Found subclass in class data:', subclass, '-> Wizard');
          return 'Wizard';
        } else if (subclassLower === 'aberrantmind') {
          window.GAS.log.d('[LEVELUP] Found subclass in class data:', subclass, '-> Sorcerer');
          return 'Sorcerer';
        }
      }
    }
  }
  
  // Method 4: Fallback to base class spellcasting
  const classKeys = Object.keys(classes);
  if (classKeys.length > 0) {
    const baseClass = classKeys[0];
    window.GAS.log.d('[LEVELUP] Using base class for spell list:', baseClass);
    return baseClass;
  }
  
  window.GAS.log.d('[LEVELUP] No spellcasting class found, returning null');
  return null;
}

/**
 * Resolve which spell list class to use for spell selection.
 * During level-up into a spellcasting class, prefer that class over existing
 * actor spellcasting classes (critical for multiclass). Fall back to
 * subclass-derived lists (e.g. Eldritch Knight) when the leveled class itself
 * has no spellcasting progression.
 *
 * @param {object} options
 * @param {Actor|null} options.actor
 * @param {boolean} options.isLevelUp
 * @param {Item|object|null} options.levelUpClassObject - Class being leveled / multiclassed into
 * @returns {string|string[]|null}
 */
function resolveSpellListClassForSelection({ actor = null, isLevelUp = false, levelUpClassObject = null } = {}) {
  if (isLevelUp && levelUpClassObject) {
    const progression = levelUpClassObject.system?.spellcasting?.progression;
    if (progression && progression !== 'none') {
      const fromLevelUp = levelUpClassObject.system?.identifier || levelUpClassObject.name || null;
      window.GAS.log.d('[LEVELUP] resolveSpellListClassForSelection: using level-up class', fromLevelUp);
      return fromLevelUp;
    }
  }

  const fromActor = determineSpellListClass(actor);
  if (fromActor) {
    window.GAS.log.d('[LEVELUP] resolveSpellListClassForSelection: using actor-derived class', fromActor);
    return fromActor;
  }

  return null;
}

/**
 * Resolve the dnd5e `system.sourceClass` identifier for spells being added.
 * Prefer the class currently being leveled (or multiclassed into).
 *
 * @param {object} options
 * @param {boolean} options.isLevelUp
 * @param {Item|object|null} options.levelUpClassObject
 * @param {Item|object|null} options.characterClass
 * @returns {string|null}
 */
function resolveSpellSourceClassIdentifier({
  isLevelUp = false,
  levelUpClassObject = null,
  characterClass = null
} = {}) {
  const fromLevelUp = levelUpClassObject?.system?.identifier || levelUpClassObject?.identifier || null;
  if (isLevelUp && fromLevelUp) return String(fromLevelUp).toLowerCase();

  const fromCharacterClass = characterClass?.system?.identifier || characterClass?.identifier || null;
  if (fromCharacterClass) return String(fromCharacterClass).toLowerCase();

  return null;
}

/**
 * Parses spellcasting feature description to determine spell list class
 * @param {Item} item - The subclass item to analyze
 * @returns {string|null} - The spell list class, or null if not found
 */
function parseSpellcastingFromDescription(item) {
  if (!item) return null;
  
  // Method 1: Check subclass spellcasting.ability field first (most reliable)
  // This is set on the subclass item itself
  const subclassSpellcasting = item.system?.spellcasting;
  if (subclassSpellcasting && subclassSpellcasting.ability) {
    const ability = subclassSpellcasting.ability.toLowerCase();
    window.GAS.log.d('[LEVELUP] Found spellcasting ability on subclass:', item.name, 'ability:', ability);
    
    // Map ability modifiers to spell list classes
    switch (ability) {
      case 'int':
        return 'Wizard'; // Intelligence = Wizard spells (Eldritch Knight, Arcane Trickster)
      case 'wis':
        return 'Cleric'; // Wisdom = Cleric spells (or Druid, but default to Cleric for subclasses)
      case 'cha':
        // Charisma could be Sorcerer, Warlock, or Bard - check description for clues
        const description = item.system?.description?.value || item.description?.value || '';
        if (description.match(/warlock/i)) {
          return 'Warlock';
        }
        // Default to Sorcerer for charisma-based subclasses (like Aberrant Mind)
        return 'Sorcerer';
      default:
        break; // Fall through to description parsing
    }
  }
  
  // Method 2: Check description for spell list mentions (fallback)
  const description = item.system?.description?.value || item.description?.value || '';
  if (!description) return null;
  
  // Look for patterns like "Wizard spell list" in the description
  const wizardMatch = description.match(/wizard\s+spell\s+list/i);
  if (wizardMatch) {
    return 'Wizard';
  }
  
  const sorcererMatch = description.match(/sorcerer\s+spell\s+list/i);
  if (sorcererMatch) {
    return 'Sorcerer';
  }
  
  const bardMatch = description.match(/bard\s+spell\s+list/i);
  if (bardMatch) {
    return 'Bard';
  }
  
  const clericMatch = description.match(/cleric\s+spell\s+list/i);
  if (clericMatch) {
    return 'Cleric';
  }
  
  const druidMatch = description.match(/druid\s+spell\s+list/i);
  if (druidMatch) {
    return 'Druid';
  }
  
  const paladinMatch = description.match(/paladin\s+spell\s+list/i);
  if (paladinMatch) {
    return 'Paladin';
  }
  
  const rangerMatch = description.match(/ranger\s+spell\s+list/i);
  if (rangerMatch) {
    return 'Ranger';
  }
  
  const warlockMatch = description.match(/warlock\s+spell\s+list/i);
  if (warlockMatch) {
    return 'Warlock';
  }
  
  return null;
}

/**
 * LevelUp workflow context
 */
export const levelUpFSMContext = {
  isProcessing: writable(false),
  actor: undefined,
  lastFailure: null,

  _getMaxSpellLevelForProgression: function (level, progression, classIdentifier = '') {
    const rulesVersion = window.GAS?.dnd5eRules || '2014';
    const is2024Rules = rulesVersion === '2024';
    const normalizedProgression = String(progression || '').toLowerCase();
    const normalizedClass = String(classIdentifier || '').toLowerCase();
    const numericLevel = Number(level) || 0;

    const resolvedProgression = normalizedProgression || (() => {
      if (['bard', 'cleric', 'druid', 'sorcerer', 'wizard'].includes(normalizedClass)) return 'full';
      if (['paladin', 'ranger', 'artificer'].includes(normalizedClass)) return 'half';
      if (normalizedClass === 'warlock') return 'pact';
      return 'none';
    })();

    switch (resolvedProgression) {
      case 'full':
        return Math.max(0, Math.min(9, Math.ceil(numericLevel / 2)));
      case 'half':
        return Math.max(0, Math.min(5, is2024Rules
          ? Math.ceil(numericLevel / 4)
          : Math.ceil((numericLevel - 1) / 4)));
      case 'third':
        return Math.max(0, Math.min(4, Math.ceil((numericLevel - 2) / 6)));
      case 'pact':
        if (numericLevel >= 9) return 5;
        if (numericLevel >= 7) return 4;
        if (numericLevel >= 5) return 3;
        if (numericLevel >= 3) return 2;
        return numericLevel >= 1 ? 1 : 0;
      default:
        return 0;
    }
  },

  _shouldRequireSpellSelectionForLevelUp: function (actor) {
    if (!get(isLevelUp)) return null;

    const targetLevel = Number(get(newLevelValueForExistingClass) || 0);
    if (!Number.isFinite(targetLevel) || targetLevel <= 0) return null;

    const selectedClass = get(levelUpClassObject);
    const classIdentifier = String(
      selectedClass?.system?.identifier
      || selectedClass?.name
      || ''
    ).toLowerCase();

    if (!classIdentifier) return null;

    const oldLevel = Math.max(1, targetLevel - 1);
    const rulesVersion = window.GAS?.dnd5eRules || '2014';
    console.log('[LEVELUP] _shouldRequireSpellSelectionForLevelUp:', { targetLevel, classIdentifier, oldLevel, rulesVersion });
    const oldParsed = getSpellLimitsForClassLevel({
      classIdentifier,
      classItem: selectedClass,
      level: oldLevel,
      rulesVersion
    });
    const newParsed = getSpellLimitsForClassLevel({
      classIdentifier,
      classItem: selectedClass,
      level: targetLevel,
      rulesVersion
    });
    console.log('[LEVELUP] Parsed values:', { oldParsed, newParsed });

    if (!oldParsed || !newParsed) return null;

    const parsedDelta = getSpellDeltaForClassLevel({
      classIdentifier,
      classItem: selectedClass,
      oldLevel,
      newLevel: targetLevel,
      rulesVersion
    }) || { cantrips: 0, spells: 0, hasAllSpells: false };
    const cantripDifference = parsedDelta.cantrips;

    if (oldParsed.hasAllSpells || newParsed.hasAllSpells) {
      const classEntry = Object.values(actor?.classes || {}).find((entry) =>
        String(entry?.system?.identifier || entry?.name || '').toLowerCase() === classIdentifier
      );

      const progression = classEntry?.system?.spellcasting?.progression
        || selectedClass?.system?.spellcasting?.progression
        || 'none';

      const oldMaxSpellLevel = levelUpFSMContext._getMaxSpellLevelForProgression(oldLevel, progression, classIdentifier);
      const newMaxSpellLevel = levelUpFSMContext._getMaxSpellLevelForProgression(targetLevel, progression, classIdentifier);
      const result = cantripDifference > 0 || newMaxSpellLevel > oldMaxSpellLevel;
      console.log('[LEVELUP] Level-up spell selection result (hasAll):', result);
      return result;
    }

    const spellDifference = parsedDelta.spells;
    const result = cantripDifference > 0 || spellDifference > 0;
    console.log('[LEVELUP] Level-up spell selection result:', result);
    return result;
  },
  
  /**
   * Determines if spell selection should be shown for level-up
   */
  _shouldShowSpellSelection: function (actor) {
    const enableSpellSelection = safeGetSetting(MODULE_ID, 'enableSpellSelection', false);
    if (!enableSpellSelection) return false;
    
    if (!actor) {
      // Try to get actor from actorInGame store as fallback
      const storeActor = get(actorInGame);
      if (!storeActor) return false;
      actor = storeActor;
    }

    // Feature/feat spell ItemChoice grants (#176)
    if (hasPendingSpellItemChoiceGrants(actor)) {
      window.GAS.log.d('[LEVELUP] Showing spell selection for pending feature spell grants');
      return true;
    }
    
    // Check for spellcasting in multiple ways:
    // 1. Class-based spellcasting (base classes like Wizard, Cleric)
    // 2. Actor system spellcasting (granted through advancements like Eldritch Knight)
    // 3. Known spellcasting subclasses (fallback for hardcoded detection)
    
    const classes = actor.classes || {};
    const preSelections = get(levelUpPreAdvancementSelections);
    let classEntries = Object.entries(classes);
    
    if (!classEntries.length && preSelections?.characterClass) {
      classEntries = [[preSelections.characterClass.system?.identifier || preSelections.characterClass.name || 'selected-class', preSelections.characterClass]];
    }
    
    if (!classEntries.length) {
      window.GAS.log.d('[LEVELUP] No classes found (actor or pre-selection), returning false for spellcaster check');
      return false;
    }
    
    const classDataList = classEntries.map(([, classData]) => classData).filter(Boolean);
    const classNamesLower = classDataList
      .map((classData) => (classData?.system?.identifier || classData?.name || '').toLowerCase())
      .filter(Boolean);
    
    // Method 1: Check class-based spellcasting progression
    // This is the PRIMARY check - if any class has spellcasting progression, the actor is a spellcaster
    const spellcastingInfo = classDataList.map((classData) => {
      const progression = classData?.system?.spellcasting?.progression;
      return { 
        className: classData?.name || classData?.system?.identifier || 'unknown-class',
        identifier: classData?.system?.identifier,
        progression,
        isSpellcaster: progression && progression !== "none"
      };
    });
    
    const hasClassSpellcasting = spellcastingInfo.some(info => info.isSpellcaster);
    
    // Check if ANY class explicitly has progression: "none" - if so, skip actor-level checks entirely
    const hasExplicitNonSpellcaster = spellcastingInfo.some(info => info.progression === "none");
    
    // CRITICAL: Check if actor has subclass items that grant spellcasting (e.g., Eldritch Knight)
    // This must be checked BEFORE deciding to skip actor-level spellcasting checks
    const actorItems = actor.items || [];
    const hasSubclassWithSpellcasting = actorItems.some(item => {
      if (item.type === 'subclass' && item.system?.spellcasting) {
        const subclassProgression = item.system.spellcasting.progression;
        return subclassProgression && subclassProgression !== 'none';
      }
      return false;
    });
    
    // Method 2: Check actor system spellcasting (granted through advancements)
    // Only check this if:
    // 1. NO class has spellcasting progression, AND
    // 2. Either: (a) NO class explicitly has progression: "none", OR (b) a subclass grants spellcasting
    const actorData = actor.system || actor.data?.data;
    
    let hasActorSpellcasting = false;
    let hasTraditionalSpellcasting = false;
    let hasSpellSlots = false;
    let hasPactMagic = false;
    
    // Check actor-level spellcasting if:
    // - No class has spellcasting AND no class explicitly says "none", OR
    // - A subclass grants spellcasting (overrides the "none" check)
    if (!hasClassSpellcasting && (!hasExplicitNonSpellcaster || hasSubclassWithSpellcasting)) {
      // Check for traditional spellcasting system
      hasTraditionalSpellcasting = actorData?.spellcasting && Object.keys(actorData.spellcasting).length > 0;
      
      // Check for spell slots added by advancements (like Eldritch Knight)
      hasSpellSlots = actorData?.spells && Object.values(actorData.spells || {}).some(slot => 
        slot && slot.type === 'spell' && slot.max > 0
      );
      
      // Check for pact magic slots (only count if they have max > 0 and actor has Warlock class)
      // DEBUG: Log what we're actually checking
      window.GAS.log.d('[LEVELUP] Checking for pact magic:', {
        hasSpells: !!actorData?.spells,
        spellsType: typeof actorData?.spells,
        spellsValue: actorData?.spells,
        spellsKeys: actorData?.spells ? Object.keys(actorData.spells) : [],
        spellsValues: actorData?.spells ? Object.values(actorData.spells) : [],
        classNamesLower
      });
      
      hasPactMagic = actorData?.spells && 
        typeof actorData.spells === 'object' && 
        Object.values(actorData.spells).some(slot => 
          slot && typeof slot === 'object' && slot.type === 'pact' && slot.max > 0
        ) && 
        classNamesLower.includes('warlock');
      
      hasActorSpellcasting = hasTraditionalSpellcasting || hasSpellSlots || hasPactMagic;
    }
    
    // Method 3: Fallback check for known spellcasting classes/subclasses
    const knownSpellcastingClasses = [
      'bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard',
      'artificer', 'aberrantmind', 'arcanetrickster', 'eldritchknight', 'trickster'
    ];
    const hasKnownSpellcastingClass = classNamesLower.some(className => 
      knownSpellcastingClasses.includes(className)
    );
    
    // Method 4: Check for subclass spellcasting that might be granted through advancements
    // This is a more aggressive check for cases where the actor system hasn't been updated yet
    const hasSubclassSpellcasting = classNamesLower.some(lowerClassName => {
      // Check for known spellcasting subclasses
      return ['eldritchknight', 'arcanetrickster', 'aberrantmind', 'trickster'].includes(lowerClassName);
    });
    
    // Method 5: Check for subclass in the class data itself (e.g., fighter with eldritchknight subclass)
    const hasSubclassInClassData = classDataList.some(classData => {
      const subclass = classData?.system?.subclass;
      return subclass && ['eldritchknight', 'arcanetrickster', 'aberrantmind', 'trickster'].includes(subclass.toLowerCase());
    });
    
    const isSpellcaster = hasClassSpellcasting || hasActorSpellcasting || hasKnownSpellcastingClass || hasSubclassSpellcasting || hasSubclassInClassData;

    const levelUpSpellSelectionRequired = levelUpFSMContext._shouldRequireSpellSelectionForLevelUp(actor);
    if (typeof levelUpSpellSelectionRequired === 'boolean') {
      const shouldShowForLevelUp = isSpellcaster && levelUpSpellSelectionRequired;
      window.GAS.log.d('[LEVELUP] Level-up spell selection requirement check:', {
        isSpellcaster,
        levelUpSpellSelectionRequired,
        shouldShowForLevelUp,
        actorName: actor?.name,
        targetLevel: get(newLevelValueForExistingClass)
      });
      return shouldShowForLevelUp;
    }
    
    window.GAS.log.d('[LEVELUP] Spellcasting detection:', {
      spellcastingInfo,
      classNamesLower,
      hasClassSpellcasting,
      hasExplicitNonSpellcaster,
      hasSubclassWithSpellcasting,
      hasTraditionalSpellcasting,
      hasSpellSlots,
      hasPactMagic,
      hasActorSpellcasting,
      hasKnownSpellcastingClass,
      hasSubclassSpellcasting,
      hasSubclassInClassData,
      isSpellcaster,
      actorName: actor.name,
      actorSpellcasting: actorData?.spellcasting,
      actorSpells: actorData?.spells,
      actorSpellcastingKeys: actorData?.spellcasting ? Object.keys(actorData.spellcasting) : [],
      classSpellcastingInfo: spellcastingInfo
    });
    
    return isSpellcaster;
  }
};

/**
 * Creates the LevelUp-specific Finity state machine
 */
export function createLevelUpStateMachine() {
  const fsm = Finity
    .configure()
    .initialState('idle')
    
    // IDLE STATE
    .state('idle')
      .on('start_level_up').transitionTo('selecting_class_level')
      .on('reset').transitionTo('idle')
      .on('error').transitionTo('idle')
      .onEnter((context) => {
        if (levelUpFSMContext.isProcessing) levelUpFSMContext.isProcessing.set(false);
        
        // Destroy advancement managers when returning to idle
        try {
          destroyAdvancementManagers();
        } catch (error) {
          window.GAS.log.e('[LEVELUP] Error destroying advancement managers on idle:', error);
        }
        
        // Restore Tidy5e auto-reopen when returning to idle
        suppressTidy5eAutoReopen(false);
      })
    
    // SELECTING CLASS/LEVEL STATE
    .state('selecting_class_level')
      .on('class_level_selected').transitionTo('processing_advancements')
      .on('error').transitionTo('error')
      .on('reset').transitionTo('idle')
      .onEnter((context) => {
        if (levelUpFSMContext.isProcessing) levelUpFSMContext.isProcessing.set(false);
        window.GAS.log.d('[LEVELUP] Entered SELECTING_CLASS_LEVEL state');
        
        // Suppress Tidy5e auto-reopen during level up
        suppressTidy5eAutoReopen(true);

        // Do not clear MODULE_ID.originalSheetClass here.
        // It is captured when opening Actor Studio level-up from the sheet and
        // must remain available until completion / gas.close restore.
        
        // Ensure we're on the level-up tab
        activeTab.set('level-up');
      })
    
    // PROCESSING ADVANCEMENTS STATE
    .state('processing_advancements')
      .do(async (state, context) => {
        if (levelUpFSMContext.isProcessing) levelUpFSMContext.isProcessing.set(true);
        window.GAS.log.d('[LEVELUP] Entered PROCESSING_ADVANCEMENTS state');
        levelUpFSMContext.lastFailure = null;

        try {
          // Process advancement queue asynchronously
          const queueProcessed = await dropItemRegistry.advanceQueue(true);
          if (!queueProcessed) {
            throw new Error('[LEVELUP] Failed to process advancement queue');
          }
          
          // Add a longer delay to ensure actor is fully updated after advancements
          // Advancements might update the actor's spellcasting system asynchronously
          await new Promise(resolve => setTimeout(resolve, 500));

          const contextActor = levelUpFSMContext.actor || get(actorInGame);
          const refreshedActor = contextActor?.id
            ? (game.actors?.get(contextActor.id) || contextActor)
            : contextActor;

          if (refreshedActor) {
            levelUpFSMContext.actor = refreshedActor;
            actorInGame.set(refreshedActor);
          }
          
          window.GAS.log.d('[LEVELUP] Advancement queue completed, checking for spellcasting...');
        } catch (error) {
          const message = error?.message || String(error);
          levelUpFSMContext.lastFailure = {
            state: 'processing_advancements',
            message,
            stack: error?.stack || null,
            at: Date.now()
          };

          window.GAS.log.e('[LEVELUP] processing_advancements failed:', error);
          console.error('[GAS_LEVELUP_FSM_TRACE] processing_advancements_error', {
            message,
            stack: error?.stack || null
          });
          throw error;
        }
      })
        .onSuccess()
          .transitionTo('selecting_spells').withCondition((context) => {
            const actor = levelUpFSMContext.actor || get(actorInGame);
            const shouldShow = levelUpFSMContext._shouldShowSpellSelection(actor);
            window.GAS.log.d('[LEVELUP] advancements_complete -> selecting_spells condition:', shouldShow);
            window.GAS.log.d('[LEVELUP] Actor spellcasting data:', {
              actorName: actor?.name,
              classes: Object.keys(actor?.classes || {}),
              actorSpellcasting: actor?.system?.spellcasting,
              actorSpells: actor?.system?.spells,
              hasActorSpellcasting: actor?.system?.spellcasting && Object.keys(actor.system.spellcasting).length > 0,
              hasSpellSlots: actor?.system?.spells && Object.values(actor.system.spells).some(slot => 
                slot.type === 'spell' && slot.max > 0
              )
            });
            if (!shouldShow) {
              window.GAS.log.d('[LEVELUP] Spells tab skipped from advancements_complete because actor is not a spellcaster');
            }
            return shouldShow;
          })
          .transitionTo('completed') // Default fallback - no spell selection needed
        .onFailure().transitionTo('error')
      .on('reset').transitionTo('idle')
      .on('error').transitionTo('error')
    
    // SELECTING SPELLS STATE
    .state('selecting_spells')
      .on('spells_complete').transitionTo('completed')
      .on('skip_spells').transitionTo('completed')
      .on('error').transitionTo('error')
      .on('reset').transitionTo('idle')
      .onEnter((context) => {
        if (levelUpFSMContext.isProcessing) levelUpFSMContext.isProcessing.set(false);
        window.GAS.log.d('[LEVELUP] Entered SELECTING_SPELLS state');
        
        // Always destroy advancement managers to prevent them from persisting
        try {
          destroyAdvancementManagers();
          window.GAS.log.d('[LEVELUP] Destroyed advancement managers before spell selection');
        } catch (error) {
          window.GAS.log.e('[LEVELUP] Error destroying advancement managers:', error);
        }

        // Freeze the Level Up tab to prevent further changes after advancements
        try {
          const currentReadOnly = get(readOnlyTabs) || [];
          if (!currentReadOnly.includes('level-up')) {
            readOnlyTabs.update(t => [...t, 'level-up']);
            window.GAS.log.d('[LEVELUP] Marked level-up tab as read-only');
          }
        } catch (e) {
          window.GAS.log.w('[LEVELUP] Unable to set level-up tab read-only:', e);
        }
        
        // Initialize spell selection for the level-up actor
        const actor = levelUpFSMContext.actor || get(actorInGame);
        if (actor) {
          try {
            // Import spell selection functions
            import('~/src/stores/spellSelection').then(({ initializeSpellSelection, loadAvailableSpells }) => {
              window.GAS.log.d('[LEVELUP] Initializing spell selection for actor:', actor.name);
              initializeSpellSelection(actor);
              
              // Prefer the class being leveled (multiclass-safe); fall back to actor/subclass lists
              const spellListClass = resolveSpellListClassForSelection({
                actor,
                isLevelUp: true,
                levelUpClassObject: get(levelUpClassObject)
              });
              if (spellListClass) {
                loadAvailableSpells(spellListClass);
                window.GAS.log.d('[LEVELUP] Loading spells for spell list class:', spellListClass);
              }
            });
          } catch (error) {
            window.GAS.log.e('[LEVELUP] Error initializing spell selection:', error);
          }
        }
        
        // Double-check that actor is actually a spellcaster before adding spell tab
        const isSpellcaster = levelUpFSMContext._shouldShowSpellSelection(actor);
        window.GAS.log.d('[LEVELUP] Verifying spellcaster status in onEnter:', { isSpellcaster, actorName: actor?.name });
        
        if (isSpellcaster) {
          // Force remove advancement tab and add spells tab
          levelUpTabs.update(t => {
            window.GAS.log.d('[LEVELUP] Current levelUpTabs before filtering:', t);
            
            // Remove advancement tab if present
            const filteredTabs = t.filter(tab => {
              const shouldKeep = tab.id !== "advancements";
              if (!shouldKeep) {
                window.GAS.log.d('[LEVELUP] Removing advancement tab:', tab);
              }
              return shouldKeep;
            });
            
            // Add spells tab if not present
            if (!filteredTabs.find(tab => tab.id === "spells")) {
              const spellsTab = { label: "Spells", id: "spells", component: "Spells" };
              filteredTabs.push(spellsTab);
              window.GAS.log.d('[LEVELUP] Added spells tab:', spellsTab);
            }
            
            window.GAS.log.d('[LEVELUP] Final levelUpTabs after filtering:', filteredTabs);
            return filteredTabs;
          });
          setTimeout(() => activeTab.set("spells"), 0);
          window.GAS.log.d('[LEVELUP] Set active tab to spells');
        } else {
          window.GAS.log.w('[LEVELUP] Actor is not a spellcaster but entered selecting_spells state - transitioning to completed');
          // If we somehow entered this state for a non-spellcaster, immediately skip to completed
          const levelUpFSM = getLevelUpFSM();
          levelUpFSM.handle(LEVELUP_EVENTS.SKIP_SPELLS);
        }
      })
    
    // COMPLETED STATE
    .state('completed')
      .on('reset').transitionTo('idle')
      .onEnter((context) => {
        if (levelUpFSMContext.isProcessing) levelUpFSMContext.isProcessing.set(false);
        window.GAS.log.d('[LEVELUP] Entered COMPLETED state');
        
        // Destroy advancement managers
        try {
          destroyAdvancementManagers();
        } catch (error) {
          window.GAS.log.e('[LEVELUP] Error destroying advancement managers on completed:', error);
        }
        
        // Restore Tidy5e auto-reopen before opening actor sheet
        suppressTidy5eAutoReopen(false);
        
        const actor = levelUpFSMContext.actor || get(actorInGame);
        if (actor) {
          // Open actor sheet on completion.
          (async () => {
            const closeTraceId = `lvlup-close-${Date.now()}`;
            const refreshedActor = actor?.id ? (game.actors?.get(actor.id) || actor) : actor;
            levelUpFSMContext.actor = refreshedActor;
            actorInGame.set(refreshedActor);

            window.GAS.log.d(`[GAS_CLOSE_TRACE] [${closeTraceId}] LEVELUP_COMPLETED begin`, {
              actorId: refreshedActor?.id || null,
              actorName: refreshedActor?.name || null,
              hasSheet: !!refreshedActor?.sheet,
              coreSheetFlag: refreshedActor?.getFlag?.('core', 'sheetClass'),
              originalSheetClassFlag: refreshedActor?.getFlag?.(MODULE_ID, 'originalSheetClass'),
              sheetConstructor: refreshedActor?.sheet?.constructor?.name,
              sheetInstanceId: refreshedActor?.sheet?.id
            });

            // Do NOT restore sheet class here — leave originalSheetClass flag in place
            // so the gas.close hook's restorePendingActorSheetsAfterLevelUp() can do it
            // properly via _onSheetChange (avoiding orphaned sheet instances).

            // If there's a pending originalSheetClass (non-default sheet like Tidy5e),
            // skip rendering altogether to avoid a brief flash of the dnd5e sheet before
            // restoreActorSheetAfterLevelUp closes it and re-opens with the correct class.
            const pendingRestore = refreshedActor.getFlag(MODULE_ID, 'originalSheetClass');
            if (pendingRestore === undefined || pendingRestore === null) {
              try {
                window.GAS.log.d(`[GAS_CLOSE_TRACE] [${closeTraceId}] LEVELUP_COMPLETED before_sheet_render`);
                await refreshedActor.sheet.render(true);
                window.GAS.log.d(`[GAS_CLOSE_TRACE] [${closeTraceId}] LEVELUP_COMPLETED after_sheet_render`);
              } catch (error) {
                window.GAS.log.e(`[GAS_CLOSE_TRACE] [${closeTraceId}] LEVELUP_COMPLETED sheet_render_error`, error);
              }
            } else {
              window.GAS.log.d(`[GAS_CLOSE_TRACE] [${closeTraceId}] LEVELUP_COMPLETED skip_render_pending_restore`, {
                originalSheetClass: pendingRestore
              });
            }

            setTimeout(() => bringActorStudioToFront(), 0);
            setTimeout(() => bringActorStudioToFront(), 100);
            
            // Close Actor Studio immediately
            window.GAS.log.d(`[GAS_CLOSE_TRACE] [${closeTraceId}] LEVELUP_COMPLETED before_hooks_call gas.close`);
            console.warn(`[GAS_CLOSE_TRACE_CONSOLE] [${closeTraceId}] LEVELUP_COMPLETED before Hooks.call(gas.close)`, {
              actorId: refreshedActor?.id || null,
              actorName: refreshedActor?.name || null
            });
            Hooks.call("gas.close");
            window.GAS.log.d(`[GAS_CLOSE_TRACE] [${closeTraceId}] LEVELUP_COMPLETED after_hooks_call gas.close`);
            console.warn(`[GAS_CLOSE_TRACE_CONSOLE] [${closeTraceId}] LEVELUP_COMPLETED after Hooks.call(gas.close)`);
          })();
        } else {
          // No actor, just close Actor Studio
          const closeTraceId = `lvlup-close-${Date.now()}`;
          window.GAS.log.d(`[GAS_CLOSE_TRACE] [${closeTraceId}] LEVELUP_COMPLETED no_actor_before_hooks_call gas.close`);
          console.warn(`[GAS_CLOSE_TRACE_CONSOLE] [${closeTraceId}] LEVELUP_COMPLETED no_actor_before Hooks.call(gas.close)`);
          Hooks.call("gas.close");
          window.GAS.log.d(`[GAS_CLOSE_TRACE] [${closeTraceId}] LEVELUP_COMPLETED no_actor_after_hooks_call gas.close`);
          console.warn(`[GAS_CLOSE_TRACE_CONSOLE] [${closeTraceId}] LEVELUP_COMPLETED no_actor_after Hooks.call(gas.close)`);
        }
      })
    
    // ERROR STATE
    .state('error')
      .on('reset').transitionTo('idle')
      .onEnter((context) => {
        if (levelUpFSMContext.isProcessing) levelUpFSMContext.isProcessing.set(false);
        const lastFailureMessage = levelUpFSMContext.lastFailure?.message || null;
        window.GAS.log.e('[LEVELUP] Entered ERROR state:', {
          contextError: context?.error,
          lastFailure: levelUpFSMContext.lastFailure
        });
        console.error('[GAS_LEVELUP_FSM_TRACE] entered_error_state', {
          contextError: context?.error,
          lastFailure: levelUpFSMContext.lastFailure
        });

        const errorMessage = context?.error || lastFailureMessage;
        if (errorMessage) ui.notifications.error(errorMessage);
      })
    
    .global()
      .onStateEnter((context, state) => {
        console.log('[LEVELUP] Entering state:', state);
        console.warn('[GAS_LEVELUP_FSM_TRACE] onStateEnter', { state });
      })
      .onStateExit((context, state) => {
        console.log('[LEVELUP] Exiting state:', state);
        console.warn('[GAS_LEVELUP_FSM_TRACE] onStateExit', { state });
      })
      .onTransition((context, fromState, toState) => {
        console.log('[LEVELUP] Transitioning from', fromState, 'to', toState);
        console.warn('[GAS_LEVELUP_FSM_TRACE] onTransition', { fromState, toState });
      })
    .start();
  
  return fsm;
}

// Provide a getter for the singleton LevelUp FSM instance
let levelUpFSM;
export function getLevelUpFSM() {
  if (!levelUpFSM) {
    levelUpFSM = createLevelUpStateMachine();

    // Wrap handle to expose every event sent to the LevelUp FSM.
    try {
      const originalHandle = levelUpFSM.handle;
      levelUpFSM.handle = function(eventName, context) {
        let currentState = 'unknown';
        try {
          currentState = levelUpFSM.getCurrentState ? levelUpFSM.getCurrentState() : 'unknown';
        } catch (error) {
          // Ignore diagnostic state-read failures.
        }

        console.warn('[GAS_LEVELUP_FSM_TRACE] handle', {
          eventName,
          currentState,
          hasContext: !!context
        });

        try {
          const result = originalHandle.call(this, eventName, context);
          const nextState = levelUpFSM.getCurrentState ? levelUpFSM.getCurrentState() : 'unknown';
          console.warn('[GAS_LEVELUP_FSM_TRACE] handle_result', {
            eventName,
            fromState: currentState,
            toState: nextState
          });
          return result;
        } catch (error) {
          console.error('[GAS_LEVELUP_FSM_TRACE] handle_error', {
            eventName,
            currentState,
            error
          });
          throw error;
        }
      };
    } catch (error) {
      console.error('[GAS_LEVELUP_FSM_TRACE] failed_to_wrap_handle', error);
    }

    // Expose the FSM on window.GAS for debugging
    if (typeof window !== 'undefined') {
      window.GAS = window.GAS || {};
      window.GAS.levelUpFSM = levelUpFSM;
      console.log('window.GAS.levelUpFSM assigned:', window.GAS.levelUpFSM);
    }
  }
  return levelUpFSM;
}

export default {
  createLevelUpStateMachine,
  getLevelUpFSM,
  levelUpFSMContext,
  LEVELUP_STATES,
  LEVELUP_EVENTS
};

// Export the helper functions for use in other components
export {
  determineSpellListClass,
  parseSpellcastingFromDescription,
  resolveSpellListClassForSelection,
  resolveSpellSourceClassIdentifier
};
