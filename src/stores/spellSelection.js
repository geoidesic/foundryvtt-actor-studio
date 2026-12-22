import { writable, derived, get } from 'svelte/store';
import { MODULE_ID } from '~/src/helpers/constants';
import { getPacksFromSettings, extractItemsFromPacksAsync, advancementEntriesToArray } from '~/src/helpers/Utility';
import { readOnlyTabs, characterClass, characterSubClass, isLevelUp, newLevelValueForExistingClass, levelUpClassObject, classUuidForLevelUp } from '~/src/stores/index';
import {
  determineSpellListClass,
  parseSpellcastingFromDescription,
  resolveSpellSourceClassIdentifier
} from '~/src/helpers/LevelUpStateMachine';
import { collectTcrSpellClassUuids } from '~/src/helpers/tcrSpellClassUuids';
import {
  collectModuleSpellListPageUuids,
  isSpellAllowedByListMembership,
  isSpellAvailableToClassIdentifiers,
  resolveSpellListMembership,
  spellHasClassAssignment as spellHasClassAssignmentFromLists
} from '~/src/helpers/spellListJournalFilter';
import {
  fetchClassSpellsViaCompendiumBrowser,
  mapSpellDocToAvailableSpell,
  warnAboutMissingSpellSources
} from '~/src/helpers/spellLoading';
import DTPlugin from '~/src/plugins/donation-tracker';
import { getSpellLimitsForClassLevel, getSpellDeltaForClassLevel } from '~/src/helpers/spellProgression';

// Import spellsKnown data for determining spell limits
// Safe logging shim to avoid test failures when certain log methods (g/p) are missing
if (typeof window !== 'undefined') {
  window.GAS = window.GAS || {};
  window.GAS.log = window.GAS.log || {};
  const l = window.GAS.log;
  // Preserve existing spies if present
  l.d = l.d || ((...args) => console.debug(...args));
  l.w = l.w || ((...args) => console.warn(...args));
  l.e = l.e || ((...args) => console.error(...args));
  // General / pretty fallbacks map to debug by default
  l.g = l.g || l.d;
  l.p = l.p || l.d;
}

// Helper: produce a small, safe summary of a `_lazy.classes` object to avoid
// printing large prototypes or causing getters to run. Returns null when empty.
function safeInspectLazyClasses(lazy) {
  try {
    if (!lazy || typeof lazy !== 'object') return null;
    const keys = Object.keys(lazy || {}).slice(0, 10);
    const samples = keys.map(k => {
      const v = lazy[k];
      const type = v?.type || v?.constructor?.name || null;
      const id = v?.system?.identifier || v?.system?.id || v?._id || v?.uuid || null;
      const name = v?.name || v?.system?.name || null;
      return { key: k, type, id, name };
    });
    return { count: Object.keys(lazy).length, keys, samples };
  } catch (e) {
    return { error: String(e) };
  }
}

// Helper: filter documents by donation tracker permissions
function filterDocumentsByDT(pack, documents) {
  if (typeof game === 'undefined' || !game.modules?.get('donation-tracker')?.active || !game.settings?.get(MODULE_ID, 'enable-donation-tracker', false)) {
    return documents;
  }

  // If the pack has no DT folders, include everything
  if (!DTPlugin.packHasDTFolders(pack)) {
    return documents;
  }

  // Get allowed DT folder IDs for the current user
  const allowedDTFolderIds = DTPlugin.getDTFolderIdsFromPack(pack, true);
  const allDTFolderIds = DTPlugin.getDTFolderIdsFromPack(pack, false);

  const unregisteredAccess = game.settings.get(MODULE_ID, 'enable-donation-tracker-unregistered-access', false);

  // Game Masters bypass restrictions
  if (game.user.isGM) return documents;

  // Filter documents
  return documents.filter(doc => {
    // Normalize folder to string ID: full Document objects loaded via
    // pack.getDocuments() may have doc.folder as a Folder instance
    // (Foundry's ForeignDocumentField resolves it), whereas the
    // allowedDTFolderIds array contains plain string IDs.
    const folderId = doc.folder?.id ?? doc.folder;

    // If item is not in a folder
    if (!folderId) {
      return unregisteredAccess;
    }

    // If the item is in a folder that is not a real folder
    if (!pack.folders.get(folderId)) return false;

    // If the item is in a DT folder tree, include it
    if (allowedDTFolderIds.includes(folderId)) return true;

    // If item is in a folder that is not a DT folder
    if (!allDTFolderIds.includes(folderId)) {
      return unregisteredAccess;
    }

    return false;
  });
}

/**
 * True if the spell document has any class-list assignment (SRD / official-style).
 * Homebrew spells often omit this metadata; those should not be filtered out by class.
 * On dnd5e 6.x this is usually registry-backed (`system.spellLists` / forSpell).
 */
function spellHasClassAssignment(doc) {
  return spellHasClassAssignmentFromLists(doc);
}

function isCustomSpellListFilteringEnabled() {
  try {
    return game?.settings?.get(MODULE_ID, 'enableCustomSpellListFiltering') !== false;
  } catch (e) {
    return true;
  }
}

// Helper: summarize class information found on a spell document (labels, system, _lazy)
function inspectSpellClasses(doc) {
  try {
    const labels = doc.labels?.classes ?? null;
    const systemClasses = (() => {
      const sc = doc.system?.classes;
      if (!sc) return null;
      // system.classes may be an object with a `value` string or other shapes
      if (typeof sc === 'object' && sc.value) return sc.value;
      return sc;
    })();
    const lazySummary = safeInspectLazyClasses(doc._lazy?.classes || null);
    const lazyKeys = doc._lazy?.classes ? Object.keys(doc._lazy.classes).slice(0, 10) : [];
    return { labels, systemClasses, lazySummary, lazyKeys };
  } catch (e) {
    return { error: String(e) };
  }
}

// Store for managing the state of spell selection

// List of spells available for selection, fetched from selected compendiums
export const availableSpells = writable([]);

// Spells currently selected (Map<spellId, { itemData }>)
export const selectedSpells = writable(new Map());

// Current character for spellcasting detection
export const currentCharacter = writable(null);

// Derived store to check if character is a spellcaster
export const isSpellcaster = derived(
  [currentCharacter],
  ([$currentCharacter]) => {
    if (!$currentCharacter) return false;

    const actorData = $currentCharacter.system || $currentCharacter.data?.data;
    if (!actorData) return false;

    // Method 1: Check actor.system.spells (D&D 5e standard structure)
    if (actorData.spells) {
      const hasSpellSlots = Object.keys(actorData.spells).some(slotKey => {
        if (slotKey.startsWith('spell') && actorData.spells[slotKey]) {
          return actorData.spells[slotKey].max > 0;
        }
        return false;
      });
      
      if (hasSpellSlots) {
        window.GAS.log.d('[SPELLS] isSpellcaster: true (from actor.system.spells)');
        return true;
      }
    }

    // Method 2: Fallback to old spellcasting structure
    if (actorData.spellcasting && Object.keys(actorData.spellcasting).length > 0) {
      window.GAS.log.d('[SPELLS] isSpellcaster: true (from actor.system.spellcasting)');
      return true;
    }

    window.GAS.log.d('[SPELLS] isSpellcaster: false (no spell slots found)');
    return false;
  }
);

function warlockSpellLevelForClassLevel(classLevel) {
  const level = Number(classLevel) || 0;
  if (level >= 9) return 5;
  if (level >= 7) return 4;
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  if (level >= 1) return 1;
  return 0;
}

function classSpellcastingProgression(classDoc) {
  return classDoc?.system?.spellcasting?.progression
    || classDoc?.spellcasting?.progression
    || null;
}

function classIdentifierOf(classDoc) {
  return String(
    classDoc?.system?.identifier
    || classDoc?.identifier
    || classDoc?.name
    || ''
  ).toLowerCase();
}

function actorClassItems(actor) {
  const items = actor?.items;
  if (!items) return [];
  if (Array.isArray(items)) return items;
  if (Array.isArray(items.contents)) return items.contents;
  try { return Array.from(items); } catch (_) { return []; }
}

function warlockClassLevel(actor, classDoc, levelUpClassLevel) {
  if (Number(levelUpClassLevel) > 0) return Number(levelUpClassLevel);
  const identifier = classIdentifierOf(classDoc) || 'warlock';
  const match = actorClassItems(actor).find((item) =>
    item?.type === 'class' && classIdentifierOf(item) === identifier
  );
  return Number(match?.system?.levels || classDoc?.system?.levels || actor?.system?.details?.level || 0) || 0;
}

// Derived store to get maximum spell level character can cast
export const maxSpellLevel = derived(
  [currentCharacter, isLevelUp, newLevelValueForExistingClass, levelUpClassObject, characterClass],
  ([$currentCharacter, $isLevelUp, $newLevelValueForExistingClass, $levelUpClassObject, $characterClass]) => {
    if (!$currentCharacter) return 0;

    const actorData = $currentCharacter.system || $currentCharacter.data?.data;
    if (!actorData) return 0;

    const selectionClass = ($isLevelUp && $levelUpClassObject) ? $levelUpClassObject : $characterClass;
    if (classSpellcastingProgression(selectionClass) === 'pact') {
      const classLevel = warlockClassLevel(
        $currentCharacter,
        selectionClass,
        $isLevelUp ? $newLevelValueForExistingClass : null
      );
      const pactLevel = warlockSpellLevelForClassLevel(classLevel);
      if (pactLevel > 0) {
        window.GAS.log.d('[SPELLS] maxSpellLevel from pact class level:', pactLevel, 'class level:', classLevel);
        return pactLevel;
      }
    }

    let hasPactMagic = false;

    // Method 1: Check actor.system.spells (D&D 5e standard structure)
    if (actorData.spells) {
      let maxLevel = 0;
      Object.keys(actorData.spells).forEach(slotKey => {
        const slotData = actorData.spells[slotKey];
        
        // Handle regular spell slots (spell1, spell2, etc.)
        if (slotKey.startsWith('spell') && slotData) {
          const slotLevel = parseInt(slotKey.replace('spell', ''));
          // Check if this spell level has any available slots
          if (slotLevel > maxLevel && slotData.max > 0) {
            maxLevel = slotLevel;
          }
        }
        
        // Handle warlock pact magic slots (pact)
        if (slotKey === 'pact' && slotData && slotData.max > 0) {
          hasPactMagic = true;
        }
      });
      
      if (maxLevel > 0) {
        window.GAS.log.d('[SPELLS] maxSpellLevel from actor.system.spells:', maxLevel);
        return maxLevel;
      }
    }

    // Method 2: Fallback to old spellcasting structure
    if (actorData.spellcasting) {
      let maxLevel = 0;
      Object.values(actorData.spellcasting).forEach(spellcastingData => {
        if (spellcastingData.slots) {
          Object.keys(spellcastingData.slots).forEach(slot => {
            // Handle regular spell slots
            if (slot.startsWith('spell')) {
              const slotLevel = parseInt(slot.replace('spell', ''));
              if (slotLevel > maxLevel && spellcastingData.slots[slot].max > 0) {
                maxLevel = slotLevel;
              }
            }
            // Handle pact magic
            if (slot === 'pact' && spellcastingData.slots[slot].max > 0) {
              hasPactMagic = true;
            }
          });
        }
      });
      
      if (maxLevel > 0) {
        window.GAS.log.d('[SPELLS] maxSpellLevel from actor.system.spellcasting:', maxLevel);
        return maxLevel;
      }
    }

    // Method 3: If we found pact magic, calculate warlock spell level from class level
    if (hasPactMagic) {
      // Get the character's level
      let characterLevel = 1;
      if (actorData.details?.level) {
        characterLevel = actorData.details.level;
      } else if ($isLevelUp && $newLevelValueForExistingClass) {
        characterLevel = $newLevelValueForExistingClass;
      } else if (actorData.classes) {
        // Sum up all class levels
        characterLevel = Object.values(actorData.classes).reduce((total, cls) => {
          return total + (cls.levels || cls.system?.levels || 0);
        }, 0);
      }

      // Warlock spell level progression (2014 rules - standard for Pact Magic)
      // Based on D&D 5e warlock table: spell levels increase at 3, 5, 7, and 9
      let warlockSpellLevel = 0;
      if (characterLevel >= 9) warlockSpellLevel = 5;
      else if (characterLevel >= 7) warlockSpellLevel = 4;
      else if (characterLevel >= 5) warlockSpellLevel = 3;
      else if (characterLevel >= 3) warlockSpellLevel = 2;
      else if (characterLevel >= 1) warlockSpellLevel = 1;

      if (warlockSpellLevel > 0) {
        window.GAS.log.d('[SPELLS] maxSpellLevel from warlock pact magic calculation:', warlockSpellLevel, 'at level:', characterLevel);
        return warlockSpellLevel;
      }
    }

    window.GAS.log.d('[SPELLS] maxSpellLevel: No spell slots found, returning 0');
    return 0;
  }
);

// Helper function to get spell limits from subclass advancement data
function getSpellLimitsFromSubclassAdvancement(actor, level) {
  if (!actor) {
    window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: No actor provided');
    return null;
  }

  window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: Starting with actor:', actor.name, 'level:', level);

  // Method 1: Check for subclass spellcasting via module flags (dropped items)
  const droppedItems = actor.getFlag(MODULE_ID, 'droppedItems');
  window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: droppedItems flag:', droppedItems);
  
  // Handle both array and object formats
  let subclassItems = [];
  if (Array.isArray(droppedItems)) {
    subclassItems = droppedItems.filter(item => item.type === 'subclass');
    window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: Found', subclassItems.length, 'subclass items from array format');
  } else if (droppedItems && typeof droppedItems === 'object' && droppedItems.subclass) {
    subclassItems = Array.isArray(droppedItems.subclass) ? droppedItems.subclass : [droppedItems.subclass];
    window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: Found', subclassItems.length, 'subclass items from object format');
  } else {
    window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: No subclass items found in droppedItems');
  }
  
  for (const item of subclassItems) {
    const subclassUuid = item.uuid;
    window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: Processing subclass item:', item.name, 'uuid:', subclassUuid);
    if (subclassUuid) {
      try {
        const subclassItem = fromUuidSync(subclassUuid);
        if (subclassItem) {
          window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: Successfully loaded subclass item:', subclassItem.name);
          window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: Subclass item structure:', {
            hasDocument: !!subclassItem.document,
            hasAdvancement: !!subclassItem.document?.advancement,
            hasByLevel: !!subclassItem.document?.advancement?.byLevel,
            byLevelKeys: subclassItem.document?.advancement?.byLevel ? Object.keys(subclassItem.document.advancement.byLevel) : 'none',
            // Also check direct properties
            hasDirectAdvancement: !!subclassItem.advancement,
            hasDirectByLevel: !!subclassItem.advancement?.byLevel,
            directByLevelKeys: subclassItem.advancement?.byLevel ? Object.keys(subclassItem.advancement.byLevel) : 'none',
            // Check system properties
            hasSystemAdvancement: !!subclassItem.system?.advancement,
            systemAdvancementType: typeof subclassItem.system?.advancement,
            // Log the full structure for debugging
            fullStructure: {
              keys: Object.keys(subclassItem),
              hasDocument: !!subclassItem.document,
              documentKeys: subclassItem.document ? Object.keys(subclassItem.document) : 'no document',
              hasAdvancement: !!subclassItem.advancement,
              advancementKeys: subclassItem.advancement ? Object.keys(subclassItem.advancement) : 'no advancement',
              hasSystem: !!subclassItem.system,
              systemKeys: subclassItem.system ? Object.keys(subclassItem.system) : 'no system'
            }
          });
          const limits = parseSpellLimitsFromAdvancement(subclassItem, level);
          if (limits) {
            window.GAS.log.d('[SPELLS] Found spell limits from subclass advancement:', limits);
            return limits;
          } else {
            window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: parseSpellLimitsFromAdvancement returned null for', subclassItem.name);
          }
        } else {
          window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: fromUuidSync returned null for uuid:', subclassUuid);
        }
      } catch (error) {
        window.GAS.log.w('[SPELLS] Error parsing subclass advancement:', error);
      }
    }
  }
  
  // Method 2: Check for subclass items on the actor
  const actorItems = actor.items || [];
  window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: Checking', actorItems.length, 'actor items for subclass type');
  for (const item of actorItems) {
    if (item.type === 'subclass') {
      window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: Found subclass item on actor:', item.name);
      const limits = parseSpellLimitsFromAdvancement(item, level);
      if (limits) {
        window.GAS.log.d('[SPELLS] Found spell limits from actor subclass item:', limits);
        return limits;
      } else {
        window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: parseSpellLimitsFromAdvancement returned null for actor subclass item:', item.name);
      }
    }
  }
  
  window.GAS.log.d('[SPELLS] getSpellLimitsFromSubclassAdvancement: No spell limits found, returning null');
  return null;
}

function getSpellcastingSubclassIdentifier(actor) {
  if (!actor) return '';

  const actorItems = actor.items || [];
  for (const item of actorItems) {
    if (item?.type !== 'subclass') continue;
    const progression = item?.system?.spellcasting?.progression;
    if (progression && progression !== 'none') {
      return String(item?.system?.identifier || item?.name || '').toLowerCase();
    }
  }

  return '';
}

function scaleEntriesFromSubclass(subclassItem) {
  const entries = [];
  const pushAll = (value) => {
    if (!value) return;
    if (Array.isArray(value)) entries.push(...value);
    else if (typeof value.values === 'function') entries.push(...value.values());
    else if (typeof value === 'object') entries.push(...Object.values(value));
  };

  pushAll(advancementEntriesToArray(subclassItem?.system?.advancement));
  pushAll(subclassItem?.advancement?.byId);
  pushAll(subclassItem?.document?.advancement?.byId);
  return entries.filter((entry) => entry?.type === 'ScaleValue');
}

function scaleCountAtLevel(advancement, level) {
  const scale = advancement?.configuration?.scale;
  if (!scale || typeof scale !== 'object') return null;

  const keys = (scale instanceof Map ? Array.from(scale.keys()) : Object.keys(scale))
    .map((key) => Number(key))
    .filter((key) => Number.isFinite(key) && key <= level)
    .sort((a, b) => b - a);
  if (!keys.length) return 0;

  const entry = scale instanceof Map
    ? (scale.get(keys[0]) ?? scale.get(String(keys[0])))
    : (scale[keys[0]] ?? scale[String(keys[0])]);
  const raw = (entry && typeof entry === 'object') ? (entry.value ?? entry.number ?? entry.n) : entry;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Read Cantrips Known / Spells Known from dnd5e ScaleValue configuration.scale.
 * ScaleValue.levels is the list of class levels, not the spell counts.
 */
function readSubclassScaleSpellLimits(subclassItem, level) {
  const advancements = scaleEntriesFromSubclass(subclassItem);
  let cantrips = null;
  let spells = null;
  let sawScale = false;

  for (const advancement of advancements) {
    if (!advancement?.configuration?.scale) continue;
    sawScale = true;
    const title = String(advancement.title || '').toLowerCase();
    const count = scaleCountAtLevel(advancement, level);
    if (count === null) continue;
    if (title.includes('cantrip')) cantrips = count;
    else if (title.includes('spell')) spells = count;
  }

  if (!sawScale) return null;
  return {
    cantrips: Math.max(0, cantrips ?? 0),
    spells: Math.max(0, spells ?? 0),
    hasAllSpells: false,
  };
}

// Helper function to parse spell limits from advancement data
function parseSpellLimitsFromAdvancement(subclassItem, level) {
  if (!subclassItem) {
    window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: No subclassItem provided');
    return null;
  }
  
  window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Starting with subclassItem:', subclassItem.name, 'level:', level);
  
  // Check if this subclass actually grants spellcasting
  // Only certain subclasses grant spellcasting (e.g., Eldritch Knight, Arcane Trickster)
  // Most subclasses (e.g., Hunter Ranger, Champion Fighter) do NOT grant spellcasting
  const spellcasting = subclassItem.system?.spellcasting;
  const hasSpellcastingProgression = spellcasting && 
    (spellcasting.progression === 'third' || spellcasting.progression === 'half' || spellcasting.progression === 'full');
  
  window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Spellcasting check:', {
    hasSpellcasting: !!spellcasting,
    progression: spellcasting?.progression,
    hasSpellcastingProgression
  });
  
  if (!hasSpellcastingProgression) {
    window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Subclass does NOT grant spellcasting, returning null');
    return null;
  }

  const scaleLimits = readSubclassScaleSpellLimits(subclassItem, level);
  if (scaleLimits) {
    window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Using ScaleValue configuration.scale', scaleLimits);
    return scaleLimits;
  }
  
  // Try multiple possible locations for the advancement data
  let byLevel = null;
  let levelAdvancements = null;
  
  // Method 1: Check document.advancement.byLevel (new D&D 5e structure)
  if (subclassItem.document?.advancement?.byLevel) {
    byLevel = subclassItem.document.advancement.byLevel;
    levelAdvancements = byLevel[level];
    window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Found advancement in document.advancement.byLevel');
  }
  // Method 2: Check direct advancement.byLevel (alternative structure)
  else if (subclassItem.advancement?.byLevel) {
    byLevel = subclassItem.advancement.byLevel;
    levelAdvancements = byLevel[level];
    window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Found advancement in direct advancement.byLevel');
  }
  // Method 3: Check system.advancement.byLevel (system structure)
  else if (subclassItem.system?.advancement?.byLevel) {
    byLevel = subclassItem.system.advancement.byLevel;
    levelAdvancements = byLevel[level];
    window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Found advancement in system.advancement.byLevel');
  }
  
  if (byLevel && levelAdvancements !== undefined) {
    window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Found byLevel structure:', {
      byLevelKeys: Object.keys(byLevel),
      levelAdvancements: levelAdvancements,
      isArray: Array.isArray(levelAdvancements)
    });
    
    if (Array.isArray(levelAdvancements)) {
      let cantrips = 0;
      let spells = 0;
      
      window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Processing', levelAdvancements.length, 'advancements for level', level);
      
      for (const advancement of levelAdvancements) {
        window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Processing advancement:', {
          type: advancement.type,
          title: advancement.title,
          value: advancement.value,
          fullAdvancement: JSON.stringify(advancement, null, 2)
        });
        
        if (advancement.type === 'ScaleValue' && advancement.title) {
          const title = advancement.title.toLowerCase();
          
          if (title.includes('cantrip')) {
            // For cantrips, it's usually a fixed value, not a scale
            cantrips = parseInt(advancement.value) || 0;
            window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Found cantrips:', cantrips);
          } else if (title.includes('spell')) {
            // For spells (prepared or known), it's a scale value array
            window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Found Spells advancement:', {
              type: advancement.type,
              title: advancement.title,
              value: advancement.value,
              hasLevels: advancement.levels,
              levelsType: typeof advancement.levels,
              levelsIsArray: Array.isArray(advancement.levels),
              levelsLength: advancement.levels?.length,
              fullAdvancementStructure: JSON.stringify(advancement, null, 2)
            });
            
            if (advancement.levels && Array.isArray(advancement.levels)) {
              // The levels array is 0-indexed, so level 3 (first level of spellcasting) is index 0
              const levelIndex = level - 3; // Eldritch Knight starts at level 3
              window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Spells levels array:', advancement.levels, 'levelIndex:', levelIndex);
              if (levelIndex >= 0 && levelIndex < advancement.levels.length) {
                spells = advancement.levels[levelIndex];
                window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Found spells:', spells);
              } else {
                window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: levelIndex out of range:', levelIndex, 'array length:', advancement.levels.length);
              }
            } else {
              window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Spells advancement has no levels array:', advancement.levels);
            }
          }
        }
      }
      
      // Fallback for cantrips if not found in advancement data
      // Eldritch Knight gets 2 cantrips at level 3 according to the description
      if (cantrips === 0 && level >= 3) {
        cantrips = 2;
        window.GAS.log.d('[SPELLS] Using fallback cantrip count for Eldritch Knight:', cantrips);
      }
      
      window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: Final values:', { cantrips, spells, level });
      
      if (cantrips > 0 || spells > 0) {
        window.GAS.log.d('[SPELLS] Parsed from D&D 5e advancement structure:', { cantrips, spells, level });
        return { cantrips, spells, hasAllSpells: false };
      } else {
        window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: No valid cantrips or spells found in advancement data');
      }
    } else {
      window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: levelAdvancements is not an array:', levelAdvancements);
    }
  } else {
    window.GAS.log.d('[SPELLS] parseSpellLimitsFromAdvancement: No advancement.byLevel found in any location');
  }
  
  // Fallback to old advancement table structure
  if (subclassItem.system?.advancement) {
    const advancement = advancementEntriesToArray(subclassItem.system.advancement);
    if (advancement.length === 0) {
      return null;
    }
    
    // Find the advancement entry for the current level
    const levelAdvancement = advancement.find(adv => adv.level === level);
    if (!levelAdvancement || !levelAdvancement.entries) {
      return null;
    }
    
    let cantrips = 0;
    let spells = 0;
    
    // Parse the advancement entries to find cantrips and prepared spells
    for (const entry of levelAdvancement.entries) {
      if (entry.type === 'entries' && Array.isArray(entry.entries)) {
        for (const subEntry of entry.entries) {
          if (subEntry.type === 'table' && subEntry.rows) {
            // Parse table rows to find cantrips and prepared spells
            for (const row of subEntry.rows) {
              if (Array.isArray(row) && row.length >= 2) {
                const description = row[0]?.toLowerCase() || '';
                const value = row[1];
                
                if (description.includes('cantrip')) {
                  cantrips = parseInt(value) || 0;
                } else if (description.includes('prepared spell') || description.includes('spells prepared')) {
                  spells = parseInt(value) || 0;
                }
              }
            }
          }
        }
      }
    }
    
    if (cantrips > 0 || spells > 0) {
      window.GAS.log.d('[SPELLS] Parsed from old advancement table structure:', { cantrips, spells, level });
      return { cantrips, spells, hasAllSpells: false };
    }
  }
  
  return null;
}

// Derived store for spell limits based on character class and level
export const spellLimits = derived(
  [characterClass, levelUpClassObject, classUuidForLevelUp, isLevelUp, newLevelValueForExistingClass, currentCharacter],
  ([$characterClass, $levelUpClassObject, $classUuidForLevelUp, $isLevelUp, $newLevelValueForExistingClass, $currentCharacter]) => {
    // Calculate the effective character level for spell selection
    // For character creation: Always use level 1
    // For level-up: Use the new level value
    const effectiveCharacterLevel = $isLevelUp && $newLevelValueForExistingClass
      ? $newLevelValueForExistingClass
      : 1; // Character creation is always level 1

    // Determine the correct spell list class (handles subclasses)
    // During level-up, prefer the class the user selected to level (levelUpClassObject)
    const spellListClass = ($isLevelUp && $levelUpClassObject)
      ? ($levelUpClassObject.system?.identifier || $levelUpClassObject.name || $levelUpClassObject.label)
      : determineSpellListClass($currentCharacter);

    const className = spellListClass
      || $characterClass?.system?.identifier
      || $characterClass?.name
      || $characterClass?.label
      || $characterClass;

    // If we still don't have a class name during level-up, try the classUuidForLevelUp as a last resort
    // (helps when store wiring is incomplete)
    const resolvedClassName = className || $classUuidForLevelUp;

    const getFirstActorClassIdentifier = () => {
      const actorItems = $currentCharacter?.items;
      if (!actorItems) return null;

      const classItem = typeof actorItems.find === 'function'
        ? actorItems.find((item) => item?.type === 'class')
        : null;

      return classItem?.system?.identifier || classItem?.name || null;
    };

    const looksLikeDocumentUuid = (value) => {
      if (typeof value !== 'string') return false;
      const lower = value.toLowerCase();
      return lower.startsWith('actor.') || lower.includes('.item.') || lower.startsWith('compendium.');
    };

    const getClassIdentifierFromActorItemUuid = (uuid, actor) => {
      if (typeof uuid !== 'string' || !actor?.items) return null;

      const uuidParts = uuid.split('.');
      const itemIndex = uuidParts.findIndex((part) => String(part).toLowerCase() === 'item');
      const itemId = itemIndex >= 0 ? uuidParts[itemIndex + 1] : null;
      if (!itemId) return null;

      const classItem = typeof actor.items.find === 'function'
        ? actor.items.find((item) => item?.id === itemId && item?.type === 'class')
        : null;

      return classItem?.system?.identifier || classItem?.name || null;
    };

    let normalizedClassName = resolvedClassName;
    if (looksLikeDocumentUuid(normalizedClassName)) {
      const doc = fromUuidSync(normalizedClassName);
      if (doc) {
        normalizedClassName = doc.system?.identifier || doc.name || normalizedClassName;
      } else {
        const actorItemIdentifier = getClassIdentifierFromActorItemUuid(normalizedClassName, $currentCharacter);
        if (actorItemIdentifier) {
          normalizedClassName = actorItemIdentifier;
        } else {
          // Fallback: extract identifier from UUID (e.g., 'sorcerer' from 'Compendium.dnd5e.classes.Item.sorcerer')
          const uuidParts = normalizedClassName.split('.');
          const potentialId = uuidParts[uuidParts.length - 1];
          if (potentialId && potentialId !== 'Item') {
            normalizedClassName = potentialId;
          }
        }
      }
    }

    if (!normalizedClassName || !effectiveCharacterLevel) {
      return { cantrips: 0, spells: 0 };
    }

    // Normalize className to lowercase to match spellsKnown.json keys
    const classNameLower = typeof normalizedClassName === 'string' ? normalizedClassName.toLowerCase() : normalizedClassName;
    const rulesVersion = window.GAS?.dnd5eRules || '2014';

    // First, try to get spell limits from subclass advancement data
    // For level-up scenarios, we need to calculate the difference between old and new levels
    window.GAS.log.d('🔍 [spellLimits] CHECKING SUBCLASS ADVANCEMENT:', {
      isLevelUp: $isLevelUp,
      effectiveCharacterLevel,
      newLevelValue: $newLevelValueForExistingClass,
      hasCharacter: !!$currentCharacter,
      currentCharacterType: typeof $currentCharacter,
      currentCharacterKeys: $currentCharacter ? Object.keys($currentCharacter).slice(0, 10) : 'null',
      currentCharacterName: $currentCharacter?.name || 'no name'
    });

    const subclassLimits = getSpellLimitsFromSubclassAdvancement($currentCharacter, effectiveCharacterLevel);
    
    window.GAS.log.d('🔍 [spellLimits] SUBCLASS LIMITS RESULT:', subclassLimits);
    
    if (subclassLimits) {
      // If this is a level-up, we need to calculate the difference
      if ($isLevelUp && $newLevelValueForExistingClass) {
        const oldLevel = $newLevelValueForExistingClass - 1;
        
        window.GAS.log.d('📈 [spellLimits] LEVEL-UP DETECTED, calculating difference:', {
          oldLevel,
          newLevel: $newLevelValueForExistingClass
        });
        
        const oldSubclassLimits = getSpellLimitsFromSubclassAdvancement($currentCharacter, oldLevel);
        
        window.GAS.log.d('📊 [spellLimits] OLD LEVEL LIMITS:', oldSubclassLimits);
        
        const isFirstThirdCasterSpellLevel = oldLevel === 2 && $newLevelValueForExistingClass === 3;
        const spellcastingSubclassIdentifier = getSpellcastingSubclassIdentifier($currentCharacter);
        const isKnownThirdCasterSubclass = ['eldritch-knight', 'eldritchknight', 'arcane-trickster', 'arcanetrickster', 'trickster']
          .includes(spellcastingSubclassIdentifier);

        if (oldSubclassLimits || (isFirstThirdCasterSpellLevel && isKnownThirdCasterSubclass)) {
          const baselineOldLimits = oldSubclassLimits || { cantrips: 0, spells: 0, hasAllSpells: false };

          const cantripDifference = Math.max(0, subclassLimits.cantrips - baselineOldLimits.cantrips);
          const spellDifference = Math.max(0, subclassLimits.spells - baselineOldLimits.spells);
          
          const result = {
            cantrips: cantripDifference,
            spells: spellDifference,
            hasAllSpells: subclassLimits.hasAllSpells
          };

          if (!oldSubclassLimits) {
            window.GAS.log.w('⚠️ [spellLimits] Old subclass limits missing during known third-caster transition; using zero baseline');
          }
          
          window.GAS.log.d('✅ [spellLimits] USING SUBCLASS ADVANCEMENT (DIFFERENCE):', {
            oldLevel,
            newLevel: $newLevelValueForExistingClass,
            oldLimits: baselineOldLimits,
            oldLimitsFound: !!oldSubclassLimits,
            spellcastingSubclassIdentifier,
            newLimits: subclassLimits,
            result
          });
          
          return result;
        }

        window.GAS.log.w('⚠️ [spellLimits] Could not get old level limits, falling through to base class calculation');
      } else {
        // For character creation or if we couldn't get old limits, use the total
        window.GAS.log.d('✅ [spellLimits] USING SUBCLASS ADVANCEMENT (TOTAL - character creation):', subclassLimits);
        return subclassLimits;
      }
    } else {
      window.GAS.log.d('⏭️ [spellLimits] No subclass limits found, falling back to BASE CLASS calculation');
    }

    // Fallback to class progression resolver (advancement-aware with JSON fallback)
    // For level-up scenarios, calculate the difference between old and new levels
    if ($isLevelUp && $newLevelValueForExistingClass) {
      const oldLevel = $newLevelValueForExistingClass - 1; // Current level is new level - 1
      const newLevel = $newLevelValueForExistingClass;
      const classItem = $levelUpClassObject || $characterClass;

      window.GAS.log.d('📚 [spellLimits] BASE CLASS CALCULATION (level-up):', {
        classNameLower,
        rulesVersion,
        oldLevel,
        newLevel
      });

      const deltaLimits = getSpellDeltaForClassLevel({
        classIdentifier: classNameLower,
        classItem,
        oldLevel,
        newLevel,
        rulesVersion
      });
      if (!deltaLimits) {
        window.GAS.log.w('⚠️ [spellLimits] No spell data found for class:', classNameLower, 'at levels:', oldLevel, newLevel);
        return { cantrips: 0, spells: 0 };
      }

      window.GAS.log.d('✅ [spellLimits] BASE CLASS CALCULATION RESULT (level-up difference):', {
        oldLevel, 
        newLevel, 
        className: classNameLower,
        result: deltaLimits
      });

      return deltaLimits;
    } else if ($isLevelUp && !$newLevelValueForExistingClass && $levelUpClassObject) {
      // NEW MULTICLASS scenario: adding a new spellcasting class (e.g. Rogue multiclassing into Bard)
      // Treat as level 1 of the new spellcasting class, using the levelUpClassObject as classItem
      window.GAS.log.d('📚 [spellLimits] NEW MULTICLASS CALCULATION:', {
        classNameLower,
        rulesVersion,
        levelUpClassName: $levelUpClassObject.system?.identifier || $levelUpClassObject.name
      });

      const limits = getSpellLimitsForClassLevel({
        classIdentifier: classNameLower,
        classItem: $levelUpClassObject,
        level: 1,
        rulesVersion
      });
      if (!limits) {
        window.GAS.log.w('⚠️ [spellLimits] No spell data found for new multiclass:', classNameLower, 'at level 1');
        return { cantrips: 0, spells: 0 };
      }

      window.GAS.log.d('✅ [spellLimits] NEW MULTICLASS CALCULATION RESULT:', limits);
      return limits;
    } else {
      // Character creation scenario - use total spells for level 1
      const limits = getSpellLimitsForClassLevel({
        classIdentifier: classNameLower,
        classItem: $characterClass,
        level: 1,
        rulesVersion
      });
      if (!limits) {
        window.GAS.log.w('[SPELLS] No spell data found for class:', classNameLower, 'at level 1');
        return { cantrips: 0, spells: 0 };
      }
      
      window.GAS.log.d('[SPELLS] Using base class limits (character creation):', limits);
      return limits;
    }
  }
);

// Derived store for current spell counts
export const currentSpellCounts = derived(
  [selectedSpells],
  ([$selectedSpells]) => {
    const selectedSpellsList = Array.from($selectedSpells.values());
    const currentCantrips = selectedSpellsList.filter(s => (s.itemData.system?.level || 0) === 0).length;
    const currentSpells = selectedSpellsList.filter(s => (s.itemData.system?.level || 0) > 0).length;

    return {
      cantrips: currentCantrips,
      spells: currentSpells,
      total: currentCantrips + currentSpells
    };
  }
);

// Derived store for spell selection progress
export const spellProgress = derived(
  [spellLimits, currentSpellCounts, isLevelUp, characterClass, newLevelValueForExistingClass],
  ([$spellLimits, $currentSpellCounts, $isLevelUp, $characterClass, $newLevelValueForExistingClass]) => {
    // For classes that get "All" spells, only cantrips are required choices
    const hasAllSpells = $spellLimits.hasAllSpells;

    let totalRequired, totalSelected, progressPercentage, isComplete;

    // Special case: Level-up with no spell level increases for "All spells" classes
    if ($isLevelUp && hasAllSpells && $characterClass && $newLevelValueForExistingClass) {
      const className = $characterClass.name || $characterClass.label || $characterClass;

      // Calculate max spell levels for old and new levels
      const getMaxSpellLevelForClass = (level, className, actor = null) => {
        // Get the current D&D rules version
        const rulesVersion = window.GAS?.dnd5eRules || '2014';
        const is2024Rules = rulesVersion === '2024';
        
        // If we have an actor, try to determine spellcasting progression from actor's spellcasting system
        if (actor) {
          const actorData = actor.system || actor.data?.data;
          if (actorData?.spellcasting) {
            // Check if this is subclass spellcasting (like Eldritch Knight)
            const spellcastingEntries = Object.values(actorData.spellcasting);
            for (const entry of spellcastingEntries) {
              if (entry.progression) {
                // Use the progression from the actor's spellcasting system
                return getMaxSpellLevelByProgression(level, entry.progression, is2024Rules);
              }
            }
          }
        }
        
        // Fallback to class-based detection
        return getMaxSpellLevelByClassName(level, className, is2024Rules);
      };

      // Helper function to calculate max spell level by progression type
      const getMaxSpellLevelByProgression = (level, progression, is2024Rules) => {
        switch (progression) {
          case 'full':
            return Math.min(9, Math.ceil(level / 2));
          case 'half':
            if (is2024Rules) {
              return Math.min(5, Math.ceil(level / 4));
            } else {
              return Math.min(5, Math.ceil((level - 1) / 4));
            }
          case 'third':
            return Math.min(4, Math.ceil((level - 2) / 6));
          case 'pact':
            // Warlock progression
            if (level >= 17) return 5;
            if (level >= 11) return 3;
            if (level >= 7) return 2;
            if (level >= 1) return 1;
            return 0;
          default:
            return 0;
        }
      };

      // Helper function to calculate max spell level by class name (fallback)
      const getMaxSpellLevelByClassName = (level, className, is2024Rules) => {
        const normalizedClassName = String(className || '').toLowerCase().trim();
        const fullCasters = ['bard', 'cleric', 'druid', 'sorcerer', 'wizard'];
        const halfCasters = ['paladin', 'ranger'];
        const thirdCasters = ['arcane trickster', 'eldritch knight'];
        const warlockProgression = ['warlock'];

        if (fullCasters.includes(normalizedClassName)) {
          return Math.min(9, Math.ceil(level / 2));
        } else if (halfCasters.includes(normalizedClassName)) {
          // Half casters: Different progression for 2014 vs 2024 rules
          if (is2024Rules) {
            // 2024 rules: Half casters start spellcasting at level 1
            return Math.min(5, Math.ceil(level / 4));
          } else {
            // 2014 rules: Half casters start spellcasting at level 2
            return Math.min(5, Math.ceil((level - 1) / 4));
          }
        } else if (thirdCasters.includes(normalizedClassName)) {
          return Math.min(4, Math.ceil((level - 2) / 6));
        } else if (warlockProgression.includes(normalizedClassName)) {
          // Warlocks have their own progression based on D&D 5e warlock table
          // Spell levels increase at 3, 5, 7, and 9
          if (level >= 9) return 5;
          if (level >= 7) return 4;
          if (level >= 5) return 3;
          if (level >= 3) return 2;
          if (level >= 1) return 1;
          return 0;
        } else if (normalizedClassName === 'artificer') {
          // Artificers: Different progression for 2014 vs 2024 rules
          if (is2024Rules) {
            // 2024 rules: Artificers start spellcasting at level 1
            return Math.min(5, Math.ceil(level / 4));
          } else {
            // 2014 rules: Artificers start spellcasting at level 2
            if (level < 2) return 0;
            return Math.min(5, Math.ceil((level - 1) / 4));
          }
        }
        return 0;
      };

      // Get the current character for spellcasting detection
      const currentActor = get(currentCharacter);
      const oldMaxSpellLevel = getMaxSpellLevelForClass($newLevelValueForExistingClass - 1, className, currentActor);
      const newMaxSpellLevel = getMaxSpellLevelForClass($newLevelValueForExistingClass, className, currentActor);

      // If no new spell levels gained AND no new cantrips to select, mark as complete automatically
      if (newMaxSpellLevel <= oldMaxSpellLevel && $spellLimits.cantrips === 0) {
        return {
          totalRequired: 0,
          totalSelected: 0,
          progressPercentage: 100,
          isComplete: true,
          limits: $spellLimits,
          counts: $currentSpellCounts,
          hasAllSpells,
          noUpdatesNeeded: true
        };
      }
    }

    if (hasAllSpells) {
      // Classes with all spells: only count cantrips as required for progress
      // since they automatically get access to all other spells
      totalRequired = $spellLimits.cantrips;
      totalSelected = $currentSpellCounts.cantrips;

      if (totalRequired > 0) {
        progressPercentage = Math.round((totalSelected / totalRequired) * 100);
        isComplete = totalSelected >= totalRequired;
      } else {
        progressPercentage = 100;
        isComplete = true;
      }
    } else {
      // Regular spellcasters: count both cantrips and spells as required
      totalRequired = $spellLimits.cantrips + $spellLimits.spells;
      totalSelected = $currentSpellCounts.total;

      if (totalRequired > 0) {
        progressPercentage = Math.round((totalSelected / totalRequired) * 100);
        isComplete = totalSelected >= totalRequired;
      } else {
        progressPercentage = 100;
        isComplete = true;
      }
    }

    return {
      totalRequired,
      totalSelected,
      progressPercentage,
      isComplete,
      limits: $spellLimits,
      counts: $currentSpellCounts,
      hasAllSpells,
      noUpdatesNeeded: false
    };
  }
);

// Helper to safely get fromUuidSync
const fromUuidSync = (uuid) => {
  try {
    const resolver = foundry?.utils?.fromUuidSync || globalThis?.fromUuidSync;
    if (typeof resolver !== 'function') return null;
    return resolver(uuid) || null;
  } catch (error) {
    window.GAS.log.w('[SPELLS] Error in fromUuidSync:', error);
    return null;
  }
};

// Function to initialize character data for spell selection
export function initializeSpellSelection(actor) {
  try {
    // Clear previous spell selections to prevent persistence across characters
    selectedSpells.set(new Map());
    window.GAS.log.d('[SPELLS DEBUG] Cleared previous spell selections');

    currentCharacter.set(actor);

    // Determine character level - check classes or use a default
    const actorData = actor.system || actor.data?.data;
    let level = 1;

    if (actorData.details?.level) {
      level = actorData.details.level;
    } else if (actorData.classes) {
      // Sum up class levels
      level = Object.values(actorData.classes).reduce((total, cls) => {
        return total + (cls.levels || cls.system?.levels || 0);
      }, 0);
    }

    window.GAS.log.d('[SPELLS DEBUG] Initialized spell selection for level:', level);
    return level;
  } catch (error) {
    console.error('[SPELLS DEBUG] Error initializing spell selection:', error);
    return 1;
  }
}

const spellPackDocumentCache = new Map();
const spellPackIndexCache = new Map();
const spellResultCache = new Map();
const spellResultInflight = new Map();
let spellCacheHooksBound = false;

function packCacheId(pack) {
  return pack?.collection || pack?.metadata?.id || pack?.metadata?.name || '';
}

export function invalidateSpellLoadCache() {
  spellPackDocumentCache.clear();
  spellPackIndexCache.clear();
  spellResultCache.clear();
  spellResultInflight.clear();
}

function bindSpellCacheInvalidation() {
  if (spellCacheHooksBound || typeof Hooks === 'undefined' || typeof Hooks.on !== 'function') return;
  spellCacheHooksBound = true;
  Hooks.on('updateCompendium', () => invalidateSpellLoadCache());
  Hooks.on('createCompendium', () => invalidateSpellLoadCache());
  Hooks.on('deleteCompendium', () => invalidateSpellLoadCache());
  for (const hook of [
    'createJournalEntry',
    'updateJournalEntry',
    'deleteJournalEntry',
    'createJournalEntryPage',
    'updateJournalEntryPage',
    'deleteJournalEntryPage'
  ]) {
    Hooks.on(hook, () => invalidateSpellLoadCache());
  }
  Hooks.on('updateSetting', (setting) => {
    const key = setting?.key || '';
    if (key === `${MODULE_ID}.customSpellLists` || key === `${MODULE_ID}.compendiumSources`) {
      invalidateSpellLoadCache();
    }
  });
}

function cachedPackDocuments(pack) {
  bindSpellCacheInvalidation();
  const key = packCacheId(pack);
  const cached = spellPackDocumentCache.get(key);
  if (cached) return cached;
  const pending = Promise.resolve()
    .then(() => pack.getDocuments())
    .catch((error) => {
      spellPackDocumentCache.delete(key);
      throw error;
    });
  spellPackDocumentCache.set(key, pending);
  return pending;
}

function cachedPackIndex(pack, options) {
  bindSpellCacheInvalidation();
  const fields = [...(options?.fields || [])].sort().join(',');
  const key = `${packCacheId(pack)}::${fields}`;
  const cached = spellPackIndexCache.get(key);
  if (cached) return cached;
  const pending = Promise.resolve()
    .then(() => pack.getIndex(options))
    .catch((error) => {
      spellPackIndexCache.delete(key);
      throw error;
    });
  spellPackIndexCache.set(key, pending);
  return pending;
}

function settingValue(key, fallback) {
  try {
    if (typeof game === 'undefined' || !game.settings?.get) return fallback;
    const value = game.settings.get(MODULE_ID, key);
    return value === undefined ? fallback : value;
  } catch (_) {
    return fallback;
  }
}

function spellLoadCacheKey(characterClassName) {
  const packs = getPacksFromSettings('spells') || [];
  const ids = Array.isArray(characterClassName) ? characterClassName : [characterClassName];
  const tcrActive = typeof game !== 'undefined' && game.modules?.get('tcr-main-module')?.active;
  let tcrUuids = [];
  if (tcrActive) {
    try {
      const levelUp = get(isLevelUp);
      tcrUuids = collectTcrSpellClassUuids({
        actor: get(currentCharacter),
        selectedClass: levelUp ? null : get(characterClass),
        selectedSubClass: levelUp ? null : get(characterSubClass),
        levelUpClass: levelUp ? get(levelUpClassObject) : null,
        levelUpClassUuid: levelUp ? get(classUuidForLevelUp) : null
      });
    } catch (_) {
      tcrUuids = [];
    }
  }

  return JSON.stringify({
    ids: ids.map((id) => String(id || '').toLowerCase()).filter(Boolean).sort(),
    packs: packs.map(packCacheId),
    version: window.GAS?.dnd5eVersion ?? null,
    tcr: Boolean(tcrActive),
    tcrUuids: [...tcrUuids].map(String).sort(),
    customLists: isCustomSpellListFilteringEnabled(),
    dt: settingValue('enable-donation-tracker', false),
    dtUnregistered: settingValue('enable-donation-tracker-unregistered-access', false),
    user: typeof game !== 'undefined' ? game.user?.id ?? null : null,
    gm: typeof game !== 'undefined' ? Boolean(game.user?.isGM) : false
  });
}

/**
 * Fetch spells, reusing cached compendium documents and previously filtered results.
 */
export async function loadAvailableSpells(characterClassName = null, options = {}) {
  const {
    isCancelled = () => false,
    commit = true
  } = options || {};

  const key = spellLoadCacheKey(characterClassName);
  let spells = spellResultCache.get(key);

  if (!spells) {
    let pending = spellResultInflight.get(key);
    if (!pending) {
      const outcome = { failed: false };
      pending = loadAvailableSpellsUncached(characterClassName, {
        ...options,
        commit: false,
        isCancelled: () => false,
        outcome
      }).then((loaded) => {
        const result = Array.isArray(loaded) ? loaded : [];
        if (spellResultInflight.get(key) === pending) {
          if (!outcome.failed) spellResultCache.set(key, result);
          spellResultInflight.delete(key);
        }
        return result;
      }).catch((error) => {
        if (spellResultInflight.get(key) === pending) spellResultInflight.delete(key);
        throw error;
      });
      spellResultInflight.set(key, pending);
    }
    spells = await pending;
  }

  if (commit && !isCancelled()) availableSpells.set(spells);
  return spells;
}

// Function to fetch spells from compendiums with hybrid approach for class filtering
async function loadAvailableSpellsUncached(characterClassName = null, options = {}) {
  const {
    notifyMissingSources = true,
    isCancelled = () => false,
    commit = true,
    outcome = null
  } = options || {};

  try {
    // Get spell compendium sources from settings
    const packs = getPacksFromSettings("spells");

    window.GAS.log.d('[SPELLS DEBUG] loadAvailableSpells called:', {
      characterClassName,
      packsFound: packs?.length || 0,
      packs: packs?.map(p => p.collection) || 'No packs',
      dnd5eVersion: window.GAS?.dnd5eVersion,
      willUseClassFiltering: window.GAS?.dnd5eVersion >= 4 && characterClassName
    });

    if (!packs || packs.length === 0) {
      if (commit && !isCancelled()) availableSpells.set([]);
      console.warn("[SPELLS DEBUG] No spell compendiums configured in settings");
      // window.GAS.log.d("[SPELLS DEBUG] No spell compendiums configured");
      return [];
    }

    if (isCancelled()) return;

    // window.GAS.log.d('[SPELLS DEBUG] Loading spells, character class:', characterClassName);

    let allSpells = [];

    // Wait for dnd5e registries (spell lists) when available — critical on v5/v6
    // where class membership is registry-backed rather than stored on the spell.
    try {
      if (globalThis.dnd5e?.registry?.ready) {
        await globalThis.dnd5e.registry.ready;
      }
    } catch (error) {
      window.GAS.log.w('[SPELLS] Failed waiting for dnd5e registry ready:', error);
    }

    // Resolve class spell-list membership once (registry + module journal pages).
    // Used by both modern (v4+) and legacy (v3 + PHB) filtering paths.
    let spellListMembership = null;
    if (characterClassName) {
      const hasTCRModule = typeof game !== 'undefined' && game.modules?.get('tcr-main-module')?.active;
      // TCR uses its own flag-based UUID matching on v3; skip journal/registry there.
      if (!(hasTCRModule && !(window.GAS?.dnd5eVersion >= 4))) {
        try {
          spellListMembership = await resolveSpellListMembership({
            classIdentifiers: characterClassName,
            pageUuids: collectModuleSpellListPageUuids()
          });
          window.GAS.log.d('[SPELLS DEBUG] spell-list membership:', {
            classIdentifiers: characterClassName,
            hasLists: spellListMembership?.hasLists,
            allowedCount: spellListMembership?.allowedUuids?.size || 0,
            listedCount: spellListMembership?.allListedUuids?.size || 0
          });
        } catch (error) {
          window.GAS.log.w('[SPELLS] Failed to resolve spell-list membership:', error);
        }
      }
    }

    // dnd5e v4+: prefer CompendiumBrowser + SpellList identifiers (cross-SRD safe),
    // then post-filter to GAS sources. Fall back to pack iteration on failure.
    let usedCompendiumBrowser = false;
    if (characterClassName && window.GAS?.dnd5eVersion >= 4) {
      const cbResult = await fetchClassSpellsViaCompendiumBrowser({
        classIdentifiers: characterClassName,
        packs,
        registry: globalThis.dnd5e?.registry?.spellLists
      });

      window.GAS.log.d('[SPELLS DEBUG] CompendiumBrowser spell load:', {
        ok: cbResult.ok,
        reason: cbResult.reason,
        spellCount: cbResult.spells?.length || 0,
        missingCount: cbResult.missing?.missingCount || 0
      });

      if (cbResult.ok) {
        if (isCancelled()) return;
        usedCompendiumBrowser = true;
        allSpells.push(...cbResult.spells);
        // Multi-list loads (e.g. Magic Initiate C/D/W) often report edition-rename
        // "misses" that are noise in the UI — keep a console log only.
        const listCount = Array.isArray(characterClassName)
          ? characterClassName.filter(Boolean).length
          : (characterClassName ? 1 : 0);
        if (!isCancelled() && notifyMissingSources && listCount <= 1) {
          warnAboutMissingSpellSources(cbResult.missing, characterClassName);
        } else if (cbResult.missing?.missingCount) {
          window.GAS.log.d('[SPELLS] Multi-list missing SpellList entries (UI warn suppressed):', {
            classIdentifiers: characterClassName,
            missingCount: cbResult.missing.missingCount,
            expectedCount: cbResult.missing.expectedCount,
            foundCount: cbResult.missing.foundCount
          });
        }

        // Keep homebrew / unassigned spells available when that setting is enabled.
        if (isCustomSpellListFilteringEnabled() && spellListMembership?.hasLists) {
          const seenUuids = new Set(allSpells.map((spell) => spell.uuid).filter(Boolean));
          for (const pack of packs) {
            try {
              const index = await cachedPackIndex(pack, {
                fields: ['system.level', 'system.school', 'system.identifier']
              });
              for (const entry of index.values()) {
                if (entry.type !== 'spell' || seenUuids.has(entry.uuid)) continue;
                const allowedLoose = isSpellAllowedByListMembership(entry, spellListMembership, true);
                const allowedStrict = isSpellAllowedByListMembership(entry, spellListMembership, false);
                if (allowedLoose && !allowedStrict) {
                  allSpells.push(mapSpellDocToAvailableSpell(entry));
                  seenUuids.add(entry.uuid);
                }
              }
            } catch (error) {
              window.GAS.log.w('[SPELLS] Failed to supplement unassigned spells from', pack.collection, error);
            }
          }
        }
      } else if (cbResult.reason && cbResult.reason !== 'unavailable') {
        window.GAS.log.d('[SPELLS] CompendiumBrowser path unavailable, falling back to pack iteration:', cbResult.reason, cbResult.error);
      }
    }

    // dnd5e 3.x reads full pack documents. Start every configured pack together
    // so the loop below reuses those in-flight reads instead of loading packs one by one.
    if (characterClassName && !(window.GAS?.dnd5eVersion >= 4)) {
      await Promise.all(packs.map((pack) => cachedPackDocuments(pack).catch(() => [])));
    }

    for (const pack of packs) {
      // window.GAS.log.d('[SPELLS DEBUG] Processing pack:', pack.collection);

      if (characterClassName) {
        // VERSION-BASED APPROACH: D&D 5e v4+ has class data, v3.x does not
        if (window.GAS?.dnd5eVersion >= 4) {
          if (usedCompendiumBrowser) {
            // Class spells already loaded via CompendiumBrowser + GAS source filter.
            continue;
          }

          // D&D 5e v4+ fallback - USE CLASS FILTERING (class data exists on spells)
          
          // Support for multiple spell lists (custom classes with array of spell lists)
          const classNamesToCheck = Array.isArray(characterClassName) ? characterClassName : [characterClassName];
          window.GAS.log.d(`[SPELLS DEBUG] D&D 5e v4+ - Processing pack with class filtering: ${pack.collection}, checking classes:`, classNamesToCheck);

          // Load all documents from the pack
          const allDocs = await cachedPackDocuments(pack);
          window.GAS.log.d(`[SPELLS DEBUG] Loaded ${allDocs.length} documents from ${pack.collection}`);

          const filteredSpells = [];

          // Filter by class and convert to our format
          const includeUnassigned = isCustomSpellListFilteringEnabled();
          for (const doc of allDocs) {
            if (doc.type === "spell") {
              // dnd5e 6.x: class membership lives in the spell-list registry.
              // Falling back to empty labels.classes + "include unassigned" was
              // incorrectly treating every official spell as homebrew.
              const availableToClass = isSpellAvailableToClassIdentifiers(doc, classNamesToCheck, {
                membership: spellListMembership,
                includeUnassigned
              });

              if (availableToClass) {
                filteredSpells.push(mapSpellDocToAvailableSpell(doc));
              }
            }
          }

          allSpells.push(...filteredSpells);
          // window.GAS.log.d(`[SPELLS DEBUG] Filtered ${filteredSpells.length} spells for class ${characterClassName} from ${pack.collection}`);

        } else {
          // D&D 5e v3.x - normally no class data exists on spells, but tcr-main-module
          // adds spell class associations via item flags for D&D 3.x compatibility.
          const hasTCRModule = typeof game !== 'undefined' && game.modules?.get("tcr-main-module")?.active;

          if (hasTCRModule) {
            // tcr-main-module stores flags["tcr-main-module"]["spellClasses"] on each spell
            // as an object whose keys are class/subclass UUIDs and values are document names.
            // Load full documents so we can read flags (flags are not indexed).
            window.GAS.log.d('[SPELLS DEBUG] tcr-main-module detected – using flag-based class filtering for D&D 5e v3.x');

            const allDocs = await cachedPackDocuments(pack);

            // Filter by donation tracker permissions
            const dtFilteredDocs = filterDocumentsByDT(pack, allDocs);
            window.GAS.log.d(`[SPELLS DEBUG] tcr-main-module: after DT filtering ${dtFilteredDocs.length} documents from ${pack.collection}`);

            const filteredSpells = [];

            // Collect all class/subclass UUIDs for the current character.
            const activeActor = get(currentCharacter);
            const $isLevelUp = get(isLevelUp);
            const levelUpClass = $isLevelUp ? get(levelUpClassObject) : null;
            const levelUpUuid = $isLevelUp ? get(classUuidForLevelUp) : null;
            const charClass = !$isLevelUp ? get(characterClass) : null;
            const charSubClass = !$isLevelUp ? get(characterSubClass) : null;
            const classUuidsToCheck = new Set(collectTcrSpellClassUuids({
              actor: activeActor,
              selectedClass: charClass,
              selectedSubClass: charSubClass,
              levelUpClass,
              levelUpClassUuid: levelUpUuid
            }));

            window.GAS.log.d('[SPELLS DEBUG] tcr-main-module – class UUIDs to check:', [...classUuidsToCheck]);
            if (classUuidsToCheck.size === 0) {
              window.GAS.log.w('[SPELLS] tcr-main-module active but no class UUID found – showing only unrestricted spells. Check that a class has been selected.');
            }

            for (const doc of dtFilteredDocs) {
              if (doc.type !== "spell") continue;

              const tcrSpellClasses = doc.flags?.["tcr-main-module"]?.spellClasses;
              let availableToClass;

              // spellClasses can be an array of UUID strings OR an object with UUID keys
              const isArray = Array.isArray(tcrSpellClasses);
              const isEmpty = isArray
                ? tcrSpellClasses.length === 0
                : !tcrSpellClasses || Object.keys(tcrSpellClasses).length === 0;

              if (isEmpty) {
                // Strict mode: require explicit class assignment and exclude classless spells.
                // Extended mode: classless / unassigned spells are available to all classes.
                availableToClass = isCustomSpellListFilteringEnabled();
              } else if (classUuidsToCheck.size === 0) {
                // No character class UUID available – do not include restricted spells.
                availableToClass = false;
              } else {
                // Include only if one of the character's class/subclass UUIDs matches.
                if (isArray) {
                  availableToClass = [...classUuidsToCheck].some(uuid => tcrSpellClasses.includes(uuid));
                } else {
                  availableToClass = [...classUuidsToCheck].some(uuid => uuid in tcrSpellClasses);
                }
              }

              if (availableToClass) {
                // Preserve activation / components / properties (v3 used to stub these empty → "Unknown").
                filteredSpells.push(mapSpellDocToAvailableSpell(doc));
              }
            }

            allSpells.push(...filteredSpells);
            window.GAS.log.d(`[SPELLS DEBUG] tcr-main-module: filtered ${filteredSpells.length} spells from ${pack.collection}`);

          } else {
            // D&D 5e v3.x without tcr-main-module.
            // Spells themselves usually lack class labels, but PHB / other modules
            // still provide class spell lists as JournalEntryPage documents.
            const allDocs = await cachedPackDocuments(pack);
            const dtFilteredDocs = filterDocumentsByDT(pack, allDocs);
            window.GAS.log.d(`[SPELLS DEBUG] D&D 5e v3.x: after DT filtering ${dtFilteredDocs.length} documents from ${pack.collection}`);

            let spells;
            if (spellListMembership?.hasLists) {
              const includeUnassigned = isCustomSpellListFilteringEnabled();
              spells = dtFilteredDocs
                .filter((doc) => isSpellAllowedByListMembership(doc, spellListMembership, includeUnassigned))
                .map(mapSpellDocToAvailableSpell);
              window.GAS.log.d(
                `[SPELLS DEBUG] D&D 5e v3.x journal-list filter: ${spells.length}/${dtFilteredDocs.length} spells for`,
                characterClassName,
                'from',
                pack.collection
              );
            } else {
              // No module/system spell lists available – keep legacy show-all behavior.
              window.GAS.log.d('[SPELLS DEBUG] D&D 5e v3.x: no spell-list journals found; skipping class filtering');
              spells = dtFilteredDocs
                .filter((doc) => doc.type === 'spell')
                .map(mapSpellDocToAvailableSpell);
            }

            allSpells.push(...spells);
            if (spells.length === 0) {
              try {
                window.GAS.log.p(`[SPELLS DEBUG] [INDEX EMPTY] pack=${pack.collection}`);
              } catch (e) {
                // ignore logging failures
              }
            }
          }
        }
      } else {
        // NO CLASS FILTERING: Use index data only (much faster)
        // window.GAS.log.d('[SPELLS DEBUG] Using index-only approach (no class filtering)');

        // Get basic index with system properties (these ARE indexable)
        const index = await cachedPackIndex(pack, {
          fields: [
            'system.level',
            'system.school',
            'system.activation',
            'system.components',
            'system.properties'
          ]
        });

        // Convert index to array for processing
        const indexEntries = Array.from(index.values());

        const spells = indexEntries
          .filter(entry => entry.type === "spell")
          .map(entry => mapSpellDocToAvailableSpell(entry));

        allSpells.push(...spells);
        // window.GAS.log.d(`[SPELLSDEBUG ] Loaded ${spells.length} spells (index only) from ${pack.collection}`);
        if (spells.length === 0) {
          try {
            const sampleTypes = indexEntries.slice(0, 5).map(e => ({ name: e.name, type: e.type }));
            // window.GAS.log.p(`[SPELLS DEBUG] [INDEX ONLY EMPTY] pack=${pack.collection} indexEntries=${indexEntries.length} sample=${JSON.stringify(sampleTypes)}`);
          } catch (e) {
            window.GAS.log.p(`[SPELLS DEBUG] [INDEX ONLY EMPTY] pack=${pack.collection} indexEntries=${indexEntries.length}`);
          }
        }
      }
    }

    // Handle duplicates - keep only the first instance of each spell name
    const seenSpells = new Map();
    const uniqueSpells = [];
    for (const spell of allSpells) {
      const uniqueKey = spell.name.toLowerCase();
      if (!seenSpells.has(uniqueKey)) {
        uniqueSpells.push(spell);
        seenSpells.set(uniqueKey, true);
      } else {
        window.GAS.log.d(`[SPELLS DEBUG] Skipping duplicate spell: ${spell.name} (uuid: ${spell.uuid})`);
      }
    }

    // Sort spells by level, then by name
    uniqueSpells.sort((a, b) => {
      const levelA = a.system?.level || 0;
      const levelB = b.system?.level || 0;
      if (levelA !== levelB) {
        return levelA - levelB;
      }
      return a.name.localeCompare(b.name);
    });

    if (isCancelled()) return uniqueSpells;

    // Update the store with spells
    if (commit) availableSpells.set(uniqueSpells);
    window.GAS.log.d('[SPELLS] Final loaded spells:', uniqueSpells.length);
    window.GAS.log.d('[SPELLS DEBUG] FINAL RESULT: Set availableSpells store with', uniqueSpells.length, 'spells for class:', characterClassName);
    if (uniqueSpells.length === 0) {
      // When no spells survive filtering, dump helpful state
      try {
        // window.GAS.log.p('[SPELLS DEBUG] [NO_SPELLS] All spells filtered out', {
        //   packs: packs?.map(p => p.collection) || [],
        //   packsFound: packs?.length || 0,
        //   characterClassName
        // });
      } catch (e) {
        window.GAS.log.p('[SPELLS DEBUG] [NO_SPELLS] All spells filtered out packs=' + (packs?.map(p => p.collection).join(',') || '') + ' class=' + String(characterClassName));
      }
    }

    return uniqueSpells;
  } catch (error) {
    console.error("Error loading available spells:", error);
    if (outcome) outcome.failed = true;
    if (commit && !isCancelled()) availableSpells.set([]);
    return [];
  }
}

// Function to add a spell to selected spells
export async function addSpell(spell) {
  try {
    const spellId = spell.id || spell._id;

    if (!spellId) {
      console.error("Spell has no id:", spell);
      ui.notifications?.warn("Spell has no ID");
      return;
    }

    // Try to get full spell data via fromUuid first
    let fullSpellData = null;
    if (spell.uuid) {
      try {
        const fromUuid = foundry.utils?.fromUuid || globalThis.fromUuid;
        if (fromUuid) {
          fullSpellData = await fromUuid(spell.uuid);
        }
      } catch (error) {
        window.GAS.log.w('[SPELLS] fromUuid failed for', spell.name, error);
      }
    }

    // If fromUuid failed, use the spell data we already have
    if (!fullSpellData) {
      window.GAS.log.d('[SPELLS] Using direct spell data for', spell.name);
      // The spell object from availableSpells already has all the data we need
      fullSpellData = spell;
    }

    selectedSpells.update(spells => {
      const newSpells = new Map(spells);
      newSpells.set(spellId, { itemData: fullSpellData });
      return newSpells;
    });

  } catch (error) {
    console.error("Error adding spell:", error);
    ui.notifications?.warn("Error adding spell");
  }
}

// Function to remove a spell from selected spells
export function removeSpell(spellId) {
  try {
    selectedSpells.update(spells => {
      const newSpells = new Map(spells);
      newSpells.delete(spellId);
      return newSpells;
    });
  } catch (error) {
    console.error("Error removing spell:", error);
    ui.notifications?.warn("Error removing spell");
  }
}

// Function to finalize spell selection and add them to the character
export async function finalizeSpellSelection(actor) {
  // window.GAS.log.d('[SPELLS] finalizeSpellSelection called with actor:', actor?.name);

  if (!actor) {
    ui.notifications.error("No active character");
    return false;
  }

  try {
    const resolveLiveActor = (inputActor) => {
      if (!inputActor) return null;

      if (inputActor.id && typeof globalThis.game?.actors?.get === 'function') {
        const liveById = globalThis.game.actors.get(inputActor.id);
        if (liveById) return liveById;
      }

      const actorName = String(inputActor.name || '').trim();
      if (actorName && Array.isArray(globalThis.game?.actors?.contents)) {
        const sameNameActors = globalThis.game.actors.contents.filter((actorDoc) => actorDoc?.name === actorName);
        if (sameNameActors.length) return sameNameActors[sameNameActors.length - 1];
      }

      return inputActor;
    };

    const targetActor = resolveLiveActor(actor);
    if (!targetActor?.id || (typeof globalThis.game?.actors?.get === 'function' && !globalThis.game.actors.get(targetActor.id))) {
      const debugActor = {
        inputActorId: actor?.id || null,
        inputActorName: actor?.name || null,
        resolvedActorId: targetActor?.id || null,
        resolvedActorName: targetActor?.name || null
      };
      window.GAS.log.e('[SPELLS][finalize] Could not resolve a live actor for spell creation', debugActor);
      ui.notifications?.error('Unable to add spells: character no longer exists in world actors');
      return false;
    }

    const spells = get(selectedSpells);
    try {
      const actorDebug = {
        name: targetActor?.name,
        id: targetActor?.id,
        hasCreateEmbeddedDocuments: typeof targetActor?.createEmbeddedDocuments === 'function',
        itemsType: targetActor?.items ? (targetActor.items.constructor?.name || typeof targetActor.items) : 'none',
        itemsCount: (() => {
          try {
            if (!targetActor?.items) return 0;
            if (typeof targetActor.items.size === 'number') return targetActor.items.size;
            if (Array.isArray(targetActor.items)) return targetActor.items.length;
            if (typeof targetActor.items === 'object') return Object.keys(targetActor.items).length;
            return -1;
          } catch { return -1; }
        })()
      };
      window.GAS.log.d('[SPELLS][finalize] Starting finalizeSpellSelection', actorDebug);
      window.GAS.log.d('[SPELLS][finalize] Selected spells map size:', spells?.size ?? 0);
    } catch (e) {
      // best-effort logging only
    }
  window.GAS.log.d('[SPELLS][finalize] spells selected and to be added', spells);
    if (spells.size === 0) {
      ui.notifications.warn("No spells selected");
      return false;
    }

    const sourceClassIdentifier = resolveSpellSourceClassIdentifier({
      isLevelUp: get(isLevelUp),
      levelUpClassObject: get(levelUpClassObject),
      characterClass: get(characterClass)
    });
    const sourceClassProgression = (() => {
      const levelUpClass = get(levelUpClassObject);
      const charClass = get(characterClass);
      const classDoc = (get(isLevelUp) && levelUpClass) ? levelUpClass : charClass;
      return classDoc?.system?.spellcasting?.progression || null;
    })();

    // Convert selected spells to items that can be added to the character
    const spellItems = Array.from(spells.values()).map(({ itemData }) => {
      const spellObject = typeof itemData.toObject === 'function'
        ? itemData.toObject()
        : foundry.utils.deepClone(itemData);

      // Strip document / ownership metadata that can carry stale references.
      // Keep the compendium source so the sheet can show the source book and class tags.
      const compendiumSource = spellObject._stats?.compendiumSource
        || spellObject.flags?.dnd5e?.sourceId
        || spellObject.flags?.core?.sourceId
        || spellObject.uuid
        || itemData?.uuid
        || null;

      delete spellObject._id;
      delete spellObject.uuid;
      delete spellObject.parent;
      delete spellObject.pack;
      delete spellObject.folder;
      delete spellObject.sort;

      if (compendiumSource) {
        spellObject._stats = { compendiumSource };
        spellObject.flags = spellObject.flags || {};
        spellObject.flags.core = {
          ...(spellObject.flags.core || {}),
          sourceId: spellObject.flags.core?.sourceId || compendiumSource,
        };
      } else if (spellObject._stats && typeof spellObject._stats === 'object') {
        delete spellObject._stats;
      }

      if (Array.isArray(spellObject.effects)) {
        spellObject.effects = spellObject.effects.map((effect) => {
          const cleanedEffect = foundry.utils.deepClone(effect);
          if (cleanedEffect?._id) delete cleanedEffect._id;
          if (cleanedEffect?.origin) delete cleanedEffect.origin;
          return cleanedEffect;
        });
      }

      // Tag spells with the class that granted them so multiclass prep/slots work.
      if (sourceClassIdentifier) {
        spellObject.system = spellObject.system || {};
        spellObject.system.sourceClass = sourceClassIdentifier;

        const spellLevel = Number(spellObject.system.level || 0);
        if (sourceClassProgression === 'pact' && spellLevel > 0) {
          // dnd5e 3.x reads preparation.mode; dnd5e 4+/5.x lists Pact Magic from system.method.
          spellObject.system.preparation = spellObject.system.preparation || {};
          spellObject.system.preparation.mode = 'pact';
          spellObject.system.method = 'pact';
        }
      }

      return spellObject;
    });

  window.GAS.log.d('[SPELLS][finalize] Creating', spellItems.length, 'spell items:', spellItems.map(s => s.name));

    // Check for existing spells and handle duplicates similar to shop
    const itemsToCreate = [];

    // Resolve various actor shapes: Actor Document with .items Collection/Array/Map or a plain POJO
    const resolveActorItems = (act) => {
      // If actor has Collection-like .items with .find, return as-is
      if (act.items && typeof act.items.find === 'function') return act.items;
      // If items is a Map or an object, convert to array
      if (act.items && typeof act.items === 'object') return Array.isArray(act.items) ? act.items : Object.values(act.items);
      // If actor appears to be a lightweight data object, try to locate live Actor document by id
      if (act.id && typeof globalThis.game?.actors?.get === 'function') {
        const live = globalThis.game.actors.get(act.id);
        if (live) return live.items;
      }
      // Fallback: empty array
      return [];
    };

    const actorItems = resolveActorItems(targetActor);
    try {
      const existingNames = (() => {
        try {
          if (!actorItems) return [];
          if (typeof actorItems.map === 'function') return actorItems.map(i => i?.name).filter(Boolean);
          return [];
        } catch { return []; }
      })();
      window.GAS.log.d('[SPELLS][finalize] Actor existing items (names):', existingNames);
    } catch {}

    for (const spellItem of spellItems) {
      // Normalize lookup against different item shapes.
      // Same spell name with a different sourceClass is allowed for multiclass.
      const incomingSource = String(spellItem?.system?.sourceClass || '').toLowerCase();
      let existingSpell = null;
      try {
        const matchesDuplicate = (i) => {
          if (!i || i.type !== 'spell' || i.name !== spellItem.name) return false;
          const existingSource = String(i.system?.sourceClass || '').toLowerCase();
          return existingSource === incomingSource;
        };
        if (actorItems && typeof actorItems.find === 'function') {
          existingSpell = actorItems.find(matchesDuplicate);
        } else if (Array.isArray(actorItems)) {
          existingSpell = actorItems.find(matchesDuplicate);
        }
      } catch (e) {
        window.GAS.log.w('[SPELLS] Error while searching actor items for duplicates:', e);
      }

      if (existingSpell) {
        window.GAS.log.d('[SPELLS][finalize] Found existing spell on actor for same sourceClass, skipping:', spellItem.name, incomingSource || '(none)');
        continue;
      }

      window.GAS.log.d('[SPELLS][finalize] New spell, will create:', spellItem.name, 'sourceClass:', incomingSource || '(none)');
      itemsToCreate.push(spellItem);
    }

    // Create new spells in a single batch if possible
    if (itemsToCreate.length > 0) {
      try {
        window.GAS.log.d('[SPELLS][finalize] About to create items. Using actor.createEmbeddedDocuments? ', typeof actor.createEmbeddedDocuments === 'function');
        if (typeof targetActor.createEmbeddedDocuments === 'function') {
          const createdSpells = await targetActor.createEmbeddedDocuments("Item", itemsToCreate);
          window.GAS.log.d('[SPELLS][finalize] Created spells via createEmbeddedDocuments:', createdSpells?.length ?? itemsToCreate.length);
        } else if (typeof Item === 'function' && typeof Item.create === 'function') {
          // Fallback: create each item with Item.create({ parent: actor })
          const created = [];
          for (const data of itemsToCreate) {
            try {
              const createdItem = await Item.create(data, { parent: targetActor });
              created.push(createdItem);
            } catch (e) {
              window.GAS.log.w('[SPELLS] Failed to create item via Item.create:', data.name, e);
            }
          }
          window.GAS.log.d('[SPELLS][finalize] Created spells via Item.create fallback:', created.length);
        } else {
          window.GAS.log.w('[SPELLS][finalize] No API available to create embedded items on actor');
        }
      } catch (e) {
        window.GAS.log.e('[SPELLS][finalize] Error creating spell items:', e);
        throw e;
      }
    }

    // Make the spells tab readonly
    readOnlyTabs.update(tabs => [...tabs, 'spells']);

    // Clear the selection after the tab is readonly so the UI does not briefly re-render empty state.
    selectedSpells.set(new Map());

    // Check if we're in level-up mode and handle workflow accordingly
    const isLevelUpMode = get(isLevelUp);
    if (isLevelUpMode) {
      window.GAS.log.d('[SPELLS][finalize] Level-up mode detected, triggering LevelUp workflow completion');
      // Import and trigger the LevelUp workflow completion
      const { handleSpellsCompleteLevelUp } = await import('~/src/lib/workflow');
      await handleSpellsCompleteLevelUp();
    }

    ui.notifications?.info(`Added ${itemsToCreate.length} spells to character`);
    window.GAS.log.d('[SPELLS][finalize] Completed finalizeSpellSelection. itemsToCreate:', itemsToCreate.length);
    return true;

  } catch (error) {
    console.error("Error finalizing spell selection:", error);
    ui.notifications?.error("Error adding spells to character: " + error.message);
    return false;
  }
}

// Function to auto-populate all spells for classes that get access to all spells
export async function autoPopulateAllSpells(characterClassName, maxSpellLevel, actor, isLevelUp = false, oldMaxSpellLevel = 0) {
  const raiseAutoPopulateDialogAboveActorStudio = () => {
    try {
      if (typeof document === 'undefined') return;

      const actorStudioElement = document.querySelector('#foundryvtt-actor-studio-pc-sheet');
      if (!actorStudioElement) return;

      const actorStudioZ = Number.parseInt(globalThis.getComputedStyle(actorStudioElement).zIndex, 10);
      const targetDialogZ = Number.isFinite(actorStudioZ) ? actorStudioZ + 3 : 1000;

      const dialogElements = Array.from(document.querySelectorAll('.window-app.dialog, .dialog, .app.dialog, .dialog.application'));
      if (dialogElements.length === 0) return;

      const latestDialog = dialogElements[dialogElements.length - 1];
      const dialogZ = Number.parseInt(globalThis.getComputedStyle(latestDialog).zIndex, 10);

      if (!Number.isFinite(dialogZ) || !Number.isFinite(actorStudioZ) || dialogZ <= actorStudioZ) {
        latestDialog.style.zIndex = String(targetDialogZ);
      }

      if (latestDialog.tabIndex < 0 || latestDialog.getAttribute('tabindex') === null) {
        latestDialog.tabIndex = -1;
      }
      latestDialog.focus?.({ preventScroll: true });
    } catch (error) {
      window.GAS?.log?.w?.('[SPELLS] Failed to raise auto-populate dialog', error);
    }
  };

  try {
    // window.GAS.log.d('[SPELLS] Auto-populating spells for', characterClassName, 'up to level', maxSpellLevel, 'isLevelUp:', isLevelUp, 'oldMaxSpellLevel:', oldMaxSpellLevel);

    // Get current available spells
    const currentSpells = get(availableSpells);
    const currentLimits = get(spellLimits);

    if (currentSpells.length === 0) {
      ui.notifications?.warn("No spells available to auto-populate");
      return false;
    }

    // For level-up scenarios, only add spells of the NEW maximum level
    // For character creation, add all spells up to max level
    let spellsToAdd;
    if (isLevelUp && oldMaxSpellLevel > 0) {
      // Level-up: add spells for any newly accessible levels (greater than oldMaxSpellLevel
      // and less than or equal to the new maxSpellLevel). Previously this only added
      // spells exactly at maxSpellLevel which could miss spells at intermediate levels.
      spellsToAdd = currentSpells.filter(spell => {
        const spellLevel = spell.system?.level || 0;
        return spellLevel > oldMaxSpellLevel && spellLevel <= maxSpellLevel;
      });
    } else {
      // Character creation: add all spells up to max level (excluding cantrips)
      spellsToAdd = currentSpells.filter(spell => {
        const spellLevel = spell.system?.level || 0;
        return spellLevel > 0 && spellLevel <= maxSpellLevel;
      });
    }

    if (spellsToAdd.length === 0) {
      if (isLevelUp) {
        ui.notifications?.info("No new spells available for this level up");
      } else {
        ui.notifications?.warn("No spells to auto-populate for this level");
      }
      return false;
    }

    // Create appropriate dialog content based on context
    let dialogContent;
    if (isLevelUp && oldMaxSpellLevel > 0) {
      dialogContent = `
        <p><strong>${characterClassName}s</strong> have access to all spells of appropriate level.</p>
        <p>Would you like to automatically add all ${spellsToAdd.length} new level ${maxSpellLevel} spells to your spellbook?</p>
        <p><em>Note: This will only add spells of the new maximum level (${maxSpellLevel}) that you gained access to.</em></p>
      `;
    } else {
      dialogContent = `
        <p><strong>${characterClassName}s</strong> have access to all spells of appropriate level.</p>
        <p>Would you like to automatically add all ${spellsToAdd.length} spells (levels 1-${maxSpellLevel}) to your spellbook?</p>
        <p><em>Note: You'll still need to select your cantrips manually, as those are limited and cannot be changed later.</em></p>
      `;
    }

    // Ask user for confirmation
    const dialogRaiseTimers = [0, 50, 150].map((delay) => setTimeout(raiseAutoPopulateDialogAboveActorStudio, delay));

    const confirmed = await Dialog.confirm({
      title: `Auto-populate ${characterClassName} Spells`,
      content: dialogContent,
      yes: () => true,
      no: () => false,
      defaultYes: true
    });

    dialogRaiseTimers.forEach((timerId) => clearTimeout(timerId));

    if (!confirmed) {
      return false;
    }

    // Add all spells to selection
    let addedCount = 0;
    for (const spell of spellsToAdd) {
      try {
        await addSpell(spell);
        addedCount++;
      } catch (error) {
        console.warn(`Failed to add spell ${spell.name}:`, error);
      }
    }

    ui.notifications?.info(`Auto-populated ${addedCount} spells for ${characterClassName}`);
    // window.GAS.log.d('[SPELLS] Auto-populated', addedCount, 'spells');

    return true;

  } catch (error) {
    console.error("Error auto-populating spells:", error);
    ui.notifications?.error("Error auto-populating spells: " + error.message);
    return false;
  }
}

// Make the stores globally available for other components to access
if (typeof window !== 'undefined') {
  if (!window.GAS) window.GAS = {};
  window.GAS.availableSpells = availableSpells;
  window.GAS.selectedSpells = selectedSpells;
  window.GAS.isSpellcaster = isSpellcaster;
  window.GAS.maxSpellLevel = maxSpellLevel;
  window.GAS.spellLimits = spellLimits;
  window.GAS.currentSpellCounts = currentSpellCounts;
  window.GAS.spellProgress = spellProgress;
  window.GAS.initializeSpellSelection = initializeSpellSelection;
  window.GAS.loadAvailableSpells = loadAvailableSpells;
  window.GAS.addSpell = addSpell;
  window.GAS.removeSpell = removeSpell;
  window.GAS.finalizeSpellSelection = finalizeSpellSelection;
  window.GAS.autoPopulateAllSpells = autoPopulateAllSpells;
}
