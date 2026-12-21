<script>
  import { get } from 'svelte/store';
  import { readOnlyTabs, isLevelUp, newLevelValueForExistingClass, levelUpClassObject, classUuidForLevelUp } from '~/src/stores/index';
  import { characterClass } from '~/src/stores/storeDefinitions';
  import { MODULE_ID } from '~/src/helpers/constants';
  import { localize as t, enrichHTML } from "~/src/helpers/Utility";
  import { getContext, onDestroy, onMount, tick } from "svelte";
  import {
    availableSpells, selectedSpells, maxSpellLevel,
    initializeSpellSelection, loadAvailableSpells, addSpell, removeSpell,
    spellLimits, currentSpellCounts
  } from '~/src/stores/spellSelection';
  import {
    pendingSpellItemChoiceGrants,
    refreshPendingSpellItemChoiceGrants
  } from '~/src/stores/spellItemChoiceGrants';
  import { actorInGame } from '~/src/stores/storeDefinitions';
  import {
    determineSpellListClass,
    resolveSpellListClassForSelection,
    resolveSpellSourceClassIdentifier
  } from '~/src/helpers/LevelUpStateMachine';
  import SpellCounterGrid from '~/src/components/atoms/dnd5e/SpellCounterGrid.svelte';
  import SelectedSpellsPanel from '~/src/components/molecules/dnd5e/Spells/SelectedSpellsPanel.svelte';
  import AvailableSpellsPanel from '~/src/components/molecules/dnd5e/Spells/AvailableSpellsPanel.svelte';
  import SpellItemChoiceGrantsPanel from '~/src/components/molecules/dnd5e/Spells/SpellItemChoiceGrantsPanel.svelte';
  import {
    getSpellActivationDisplay,
    getSpellComponentsDisplay
  } from '~/src/helpers/spellLoading';
  const actor = getContext("#doc");

  // Prefer the in-game actor (post-advancement) over #doc, which can lag during creation.
  $: spellActor = $actorInGame || $actor;
  
  let loading = true;
  let keywordFilter = '';
  let expandedLevels = {};
  let selectedSpellsList = [];
  let scrolled = false;
  let cleanup;
  let lastAutoSelectSignature = '';
  let autoSelectInProgress = false;

  $: isDisabled = $readOnlyTabs.includes('spells');
  $: actorObject = $actor.toObject();

  // Get character class name for spell filtering and limits.
  // During level-up/multiclass, prefer the class being leveled when it grants
  // spellcasting; only fall back to actor-derived lists for subclass casters (EK/AT).
  $: characterClassName = (() => {
    const resolveCustomSpellListIdsFromClassStore = () => {
      try {
        const rawSpellLists = $characterClass?.getFlag?.(MODULE_ID, 'spellLists');
        const lists = Array.isArray(rawSpellLists)
          ? rawSpellLists
          : (rawSpellLists && typeof rawSpellLists === 'object' && Array.isArray(rawSpellLists.lists)
            ? rawSpellLists.lists
            : null);
        if (!lists || lists.length === 0) return null;
        return lists.map((entry) => String(entry || '').trim().toLowerCase()).filter(Boolean);
      } catch (error) {
        window.GAS?.log?.w?.('[SPELLS] Failed to resolve spellLists from class store:', error);
        return null;
      }
    };

    if ($isLevelUp) {
      const fromLevelUp = resolveSpellListClassForSelection({
        actor: $actor,
        isLevelUp: true,
        levelUpClassObject: $levelUpClassObject
      });
      if (fromLevelUp && (typeof fromLevelUp === 'string' || Array.isArray(fromLevelUp))) {
        window.GAS?.log?.d?.('[SPELLS] Using spell list for level-up selection:', fromLevelUp);
        return fromLevelUp;
      }
    }
    
    // Character creation: custom class may define explicit spell lists via flag.
    const classStoreSpellLists = resolveCustomSpellListIdsFromClassStore();
    if (classStoreSpellLists) {
      return classStoreSpellLists;
    }

    // Fallback: actor-derived spell list, then class identifier/name.
    // Never default to a real class (e.g. bard) — that falsely loads/warns on fighters.
    return determineSpellListClass($actor)
      || $characterClass?.system?.identifier
      || $characterClass?.name
      || null;
  })();

  $: sourceClassIdentifier = resolveSpellSourceClassIdentifier({
    isLevelUp: $isLevelUp,
    levelUpClassObject: $levelUpClassObject,
    characterClass: $characterClass
  });

  // Display label for UI headings/notices. Keep this as the class name while
  // internal filtering uses identifiers.
  $: displayClassName = (() => {
    if ($isLevelUp && $levelUpClassObject?.name) return $levelUpClassObject.name;
    if ($characterClass?.name) return $characterClass.name;
    if (Array.isArray(characterClassName)) return String(characterClassName[0] || '');
    return String(characterClassName || '');
  })();

  // Debug: log which class we think is being used for spell selection
  $: window.GAS?.log?.d?.('[SPELLS] selected class for spell tab:', {
    isLevelUp: $isLevelUp,
    characterClassName,
    characterClassStore: $characterClass,
    levelUpClassObject: $levelUpClassObject,
    classUuidForLevelUp: $classUuidForLevelUp,
    actorName: $actor?.name
  });
  
  // Debug the character class name calculation and reload spells when it changes
  $: {
    try {
      window.GAS.log.d('[SPELLS] characterClassName updated:', characterClassName, 'actor:', $actor?.name);
      // Reload spells when character class name changes (for level-up scenarios)
      if (characterClassName && $isLevelUp) {
        loadAvailableSpells(characterClassName);
      }
    } catch (error) {
      window.GAS.log.e('[SPELLS] Error in characterClassName reactive statement:', error);
    }
  }
  
  // Calculate the effective character level for spell calculations
  // For character creation: Always use level 1
  // For level-up: Use the new level value
  $: effectiveCharacterLevel = $isLevelUp && $newLevelValueForExistingClass 
    ? $newLevelValueForExistingClass 
    : 1; // Character creation is always level 1
  
  // Check if character class gets access to all spells
  $: hasAllSpellsAccess = $spellLimits.hasAllSpells;
  
  // Calculate max spell level based on character class and the effective level
  $: calculatedMaxSpellLevel = getMaxSpellLevelForClass(effectiveCharacterLevel, characterClassName, $actor);
  
  // For level-up scenarios, use the new level for spell level calculations
  $: levelUpAwareMaxSpellLevel = $isLevelUp && $newLevelValueForExistingClass 
    ? getMaxSpellLevelForClass($newLevelValueForExistingClass, characterClassName, $actor)
    : calculatedMaxSpellLevel;
  
  // Use our calculated max spell level if the store returns 0 (during character creation)
  $: effectiveMaxSpellLevel = $maxSpellLevel > 0 ? $maxSpellLevel : levelUpAwareMaxSpellLevel;
  
  // Calculate old max spell level for level-up scenarios
  $: oldMaxSpellLevel = $isLevelUp && $newLevelValueForExistingClass 
    ? getMaxSpellLevelForClass($newLevelValueForExistingClass - 1, characterClassName, $actor)
    : 0;

  function getSpellSelectionKey(spell) {
    return spell?.id || spell?._id || spell?.uuid || null;
  }

  function mapSelectionsToList(selectionMap) {
    if (!(selectionMap instanceof Map)) return [];

    return Array.from(selectionMap.entries()).map(([spellId, { itemData }]) => ({
      id: spellId,
      spell: itemData
    }));
  }

  function mergeAutoGrantedSelections(baseSelections, autoGrantedSpells) {
    const mergedSelections = [...baseSelections];
    const existingIds = new Set(baseSelections.map((selection) => selection.id));

    for (const spell of autoGrantedSpells) {
      const spellId = getSpellSelectionKey(spell);
      if (!spellId || existingIds.has(spellId)) continue;

      mergedSelections.push({
        id: spellId,
        spell
      });
      existingIds.add(spellId);
    }

    return mergedSelections;
  }
  
  function isSpellKnownForSourceClass(spellName, sourceClass = sourceClassIdentifier) {
    const name = String(spellName || '');
    if (!name) return false;
    const source = String(sourceClass || '').toLowerCase();
    return (actorSpells || []).some((item) => {
      if (item?.name !== name) return false;
      const itemSource = String(item?.system?.sourceClass || '').toLowerCase();
      // Match same sourceClass. Unscoped existing spells only block when we also
      // have no source class (single-class / legacy).
      return itemSource === source;
    });
  }

  function getAutoSelectedSpells() {
    const spells = $availableSpells || [];
    if (!hasAllSpellsAccess) return [];

    const rawMatches = ($isLevelUp && oldMaxSpellLevel > 0)
      ? spells.filter(spell => {
        const spellLevel = spell.system?.level || 0;
        return spellLevel > oldMaxSpellLevel && spellLevel <= levelUpAwareMaxSpellLevel;
      })
      : spells.filter(spell => {
        const spellLevel = spell.system?.level || 0;
        return spellLevel > 0 && spellLevel <= levelUpAwareMaxSpellLevel;
      });

    const uniqueByKey = new Map();
    for (const spell of rawMatches) {
      const key = getSpellSelectionKey(spell);
      if (!key) continue;
      if (isSpellKnownForSourceClass(spell?.name)) continue;
      if (!uniqueByKey.has(key)) {
        uniqueByKey.set(key, spell);
      }
    }

    return Array.from(uniqueByKey.values());
  }

  // For classes with "all spells" access (e.g. Cleric), derive a concrete spell count
  // matching what auto-populate will add, so the UI can show real numbers instead of "All" / 0.
  $: autoPopulateEligibleSpellCount = hasAllSpellsAccess
    ? getAutoSelectedSpells().length
    : $spellLimits.spells;

  $: displaySpellLimit = hasAllSpellsAccess
    ? autoPopulateEligibleSpellCount
    : $spellLimits.spells;

  // Check if this is a level-up with no new auto-selected spells and no cantrip updates.
  // Feature/feat ItemChoice grants (#176) still need the Spells tab when present.
  $: isLevelUpWithNoSpellUpdates = $isLevelUp
    && hasAllSpellsAccess
    && autoPopulateEligibleSpellCount === 0
    && $spellLimits.cantrips === 0
    && !($pendingSpellItemChoiceGrants?.length);

  $: shouldShowAllSpellsNotice = hasAllSpellsAccess && !isLevelUpWithNoSpellUpdates;

  async function autoSelectAllAccessSpells() {
    if (!hasAllSpellsAccess || loading) return;

    const autoSelectedSpells = getAutoSelectedSpells();
    const desiredIds = autoSelectedSpells
      .map(spell => getSpellSelectionKey(spell))
      .filter(Boolean)
      .sort();

    const signature = [
      $isLevelUp,
      oldMaxSpellLevel,
      levelUpAwareMaxSpellLevel,
      desiredIds.join('|')
    ].join('::');

    if (signature === lastAutoSelectSignature || autoSelectInProgress) return;

    autoSelectInProgress = true;
    try {
      const desiredSet = new Set(desiredIds);
      const currentSelections = get(selectedSpells);

      for (const [selectedSpellId, { itemData }] of currentSelections.entries()) {
        const level = itemData?.system?.level || 0;
        if (level > 0 && !desiredSet.has(selectedSpellId)) {
          removeSpell(selectedSpellId);
        }
      }

      for (const spell of autoSelectedSpells) {
        const spellId = getSpellSelectionKey(spell);
        const latestSelections = get(selectedSpells);
        if (spellId && !latestSelections.has(spellId)) {
          await addSpell(spell);
        }
      }

      lastAutoSelectSignature = signature;
    } finally {
      autoSelectInProgress = false;
    }
  }

  $: if (hasAllSpellsAccess && !loading) {
    autoSelectAllAccessSpells();
  }

  $: if (!hasAllSpellsAccess) {
    lastAutoSelectSignature = '';
  }
  
  // Debug logging for character data
  // $: {
  //   window.GAS.log.d(`[SPELLS DEBUG] Character data:`, {
  //     characterClass: $characterClass,
  //     characterClassName,
  //     effectiveCharacterLevel,
  //     newLevelValueForExistingClass: $newLevelValueForExistingClass,
  //     isLevelUp: $isLevelUp,
  //     storeMaxSpellLevel: $maxSpellLevel,
  //     calculatedMaxSpellLevel,
  //     levelUpAwareMaxSpellLevel,
  //     effectiveMaxSpellLevel,
  //     spellLimits: $spellLimits,
  //     progress: $spellProgress
  //   });
  // }
  
  // Cache for enriched spell names
  let enrichedNames = {};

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

  // Helper to get enriched HTML for spell name
  async function getEnrichedName(spell) {
    const key = spell.uuid || spell._id || spell.id;
    if (!enrichedNames[key]) {
      // Create a UUID link if we have a UUID, otherwise fall back to plain name
      let content;
      if (spell.uuid) {
        content = `@UUID[${spell.uuid}]{${spell.name}}`;
      } else {
        content = spell.name || "";
      }
      enrichedNames[key] = await enrichHTML(content, { async: true });
    }
    return enrichedNames[key];
  }

  // Calculate max spell level based on class and character level
  function getMaxSpellLevelForClass(level, className, actor = null) {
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
  }

  // Helper function to calculate max spell level by progression type
  function getMaxSpellLevelByProgression(level, progression, is2024Rules) {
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
  }

  // Helper function to calculate max spell level by class name (fallback)
  function getMaxSpellLevelByClassName(level, className, is2024Rules) {
    const normalizedClassName = String(className || '')
      .toLowerCase()
      .replace(/^dnd5e\.classes\./, '')
      .trim();

    // Standard D&D 5e spellcasting progression for full casters
    const fullCasters = ['bard', 'cleric', 'druid', 'sorcerer', 'wizard'];
    const halfCasters = ['paladin', 'ranger'];
    const thirdCasters = ['arcane trickster', 'arcane-trickster', 'eldritch knight', 'eldritch-knight', 'trickster'];
    const warlockProgression = ['warlock'];
    
    if (fullCasters.includes(normalizedClassName)) {
      // Full casters: spell level = Math.ceil(character level / 2), max 9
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
      // Third casters: spell level = Math.ceil((character level - 2) / 6), max 4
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
    
    // Non-spellcasting classes
    return 0;
  }

  function filterSpellForGrant(spell, grant) {
    if (!spell || !grant) return false;
    // List membership is applied when loading availableSpells for grant lists.
    // Only enforce the advancement's spell level restriction here.
    const level = spell.system?.level ?? 0;
    if (grant.levelRange) {
      if (level < grant.levelRange.min || level > grant.levelRange.max) return false;
    }
    if (grant.poolUuids?.length) {
      const ids = [spell.uuid, spell.flags?.dnd5e?.sourceId, spell.flags?.core?.sourceId].filter(Boolean);
      if (!ids.some((id) => grant.poolUuids.includes(id))) return false;
    }
    return true;
  }

  let spellLoadGeneration = 0;
  let grantAvailableSpells = [];

  async function loadSpellsForActorAndGrants(activeActor) {
    const loadGeneration = ++spellLoadGeneration;
    const isCancelled = () => loadGeneration !== spellLoadGeneration;
    loading = true;
    try {
      if (activeActor) {
        initializeSpellSelection(activeActor);
      }

      const grants = refreshPendingSpellItemChoiceGrants(activeActor);
      const grantLists = [...new Set(grants.flatMap((g) => g.spellLists || []).filter(Boolean))];

      const classIds = Array.isArray(characterClassName)
        ? characterClassName
        : (characterClassName ? [characterClassName] : []);
      const normalizedClassIds = classIds
        .map((id) => String(id || '').toLowerCase())
        .filter(Boolean);

      // Fighter + Magic Initiate: load grant lists only (class has no spell list).
      // Caster + grants: keep the class list separate from feature-grant lists.
      // Never fall back to a non-caster class id when grants are pending — that
      // yields an empty pool and "No spells available".
      const classHasSpellPicksNow = Boolean(
        ($spellLimits?.cantrips || 0) > 0
        || ($spellLimits?.spells || 0) > 0
        || $spellLimits?.hasAllSpells
      );
      let loadIds;
      if (classHasSpellPicksNow) {
        loadIds = normalizedClassIds;
      } else if (grantLists.length) {
        loadIds = grantLists;
      } else if (grants.length) {
        // Grants without list ids (allowDrops / unreadable restriction): load all
        // pack spells; per-grant levelRange still filters in the panel.
        loadIds = null;
      } else {
        // Teardown / non-caster with no grants: do not load a fallback class list
        // (previously defaulted to bard and warned after Actor Studio closed).
        loadIds = [];
      }

      window.GAS?.log?.d?.('[SPELLS] Loading spells for grants/class', {
        loadIds,
        grantLists,
        grantCount: grants.length,
        classHasSpellPicksNow
      });

      if (isCancelled()) return;

      const classLoad = loadIds === null
        ? loadAvailableSpells(null, { isCancelled })
        : loadIds.length
          ? loadAvailableSpells(
            loadIds.length === 1 ? loadIds[0] : loadIds,
            { isCancelled }
          )
          : Promise.resolve().then(() => {
            if (!isCancelled()) availableSpells.set([]);
            return [];
          });

      let grantLoad = null;
      if (classHasSpellPicksNow && grants.length) {
        const grantLoadIds = grantLists.length ? grantLists : null;
        grantLoad = loadAvailableSpells(
          grantLoadIds && grantLoadIds.length === 1 ? grantLoadIds[0] : grantLoadIds,
          { isCancelled, commit: false, notifyMissingSources: false }
        );
      }

      const [, loadedGrants] = await Promise.all([classLoad, grantLoad]);

      if (isCancelled()) return;

      if (grantLoad) {
        grantAvailableSpells = Array.isArray(loadedGrants) ? loadedGrants : [];
      } else {
        grantAvailableSpells = get(availableSpells) || [];
      }
    } finally {
      if (!isCancelled()) loading = false;
    }
  }

  let lastGrantSpellLoadKey = '';

  // Keep grants in sync when the in-game actor lands after advancements,
  // and reload spell pools when grant lists appear/change.
  $: if (spellActor) {
    refreshPendingSpellItemChoiceGrants(spellActor);
    const grantListsKey = ($pendingSpellItemChoiceGrants || [])
      .flatMap((g) => g.spellLists || [])
      .slice()
      .sort()
      .join('|');
    const loadKey = `${spellActor.id || spellActor.name || ''}:${grantListsKey}`;
    if (loadKey && loadKey !== lastGrantSpellLoadKey) {
      lastGrantSpellLoadKey = loadKey;
      loadSpellsForActorAndGrants(spellActor).catch((error) => {
        window.GAS?.log?.w?.('[SPELLS] Failed to load spells, retrying once:', error);
        if (lastGrantSpellLoadKey !== loadKey) return;
        loadSpellsForActorAndGrants(spellActor).catch((retryError) => {
          if (lastGrantSpellLoadKey === loadKey) lastGrantSpellLoadKey = '';
          window.GAS?.log?.w?.('[SPELLS] Failed to load spells:', retryError);
        });
      });
    }
  }

  // Fetch spells when component mounts
  onMount(async () => {
    const mountLoadKey = `${spellActor?.id || spellActor?.name || ''}:${
      ($pendingSpellItemChoiceGrants || []).flatMap((g) => g.spellLists || []).slice().sort().join('|')
    }`;
    if (!lastGrantSpellLoadKey || lastGrantSpellLoadKey !== mountLoadKey) {
      lastGrantSpellLoadKey = mountLoadKey;
      try {
        await loadSpellsForActorAndGrants(spellActor);
      } catch (error) {
        if (lastGrantSpellLoadKey === mountLoadKey) lastGrantSpellLoadKey = '';
        window.GAS?.log?.w?.('[SPELLS] Failed to load spells:', error);
      }
    }
    window.GAS.log.d('[SPELLS] Component mounted, availableSpells:', $availableSpells.length, 'grants:', $pendingSpellItemChoiceGrants.length, {
      actorName: spellActor?.name,
      actorInGame: $actorInGame?.name,
      docActor: $actor?.name,
      grantLists: ($pendingSpellItemChoiceGrants || []).map((g) => g.spellLists)
    });

    // Find the actual scrolling container (section.a from PCAppShell)
    const scrollingContainer = document.querySelector('#foundryvtt-actor-studio-pc-sheet section.a');
    if (scrollingContainer) {
      const handleScroll = () => {
        scrolled = scrollingContainer.scrollTop > 0;
      };
      scrollingContainer.addEventListener('scroll', handleScroll);
      
      // Cleanup on destroy
      cleanup = () => {
        scrollingContainer.removeEventListener('scroll', handleScroll);
      };
    }
  });

  onDestroy(() => {
    // Invalidate in-flight loads so late CompendiumBrowser results cannot toast
    // after Actor Studio has already closed.
    spellLoadGeneration += 1;
    if (cleanup) {
      cleanup();
    }
  });

  // Keep selected-spells UX consistent for all auto-granted classes by
  // deriving both manual selections and auto-granted preview from one path.
  $: {
    const mappedSelections = mapSelectionsToList($selectedSpells);
    if (!hasAllSpellsAccess) {
      selectedSpellsList = mappedSelections;
    } else {
      selectedSpellsList = mergeAutoGrantedSelections(mappedSelections, getAutoSelectedSpells());
    }
  }
  $: actorSpells = $actor.items.filter(item => item.type === 'spell');

  $: window.GAS.log.g(actorSpells);

  // Filter spells by keyword and character class
  $: filteredSpells = $availableSpells.filter(spell => {
    const matchesKeyword = spell.name.toLowerCase().includes(keywordFilter.toLowerCase());
    const spellLevel = spell.system?.level || 0;
    
    // Only show cantrips if character can learn them (cantrip limit > 0)
    // This fixes Rangers 2014 who get 0 cantrips but were still seeing cantrips in the list
    // Allow spells up to the character's max spell level
    // OR allow level 1 spells if the character has spell slots available (fixes Ranger 2024 issue)
    const withinCharacterLevel = hasAllSpellsAccess
      ? (spellLevel === 0 && $spellLimits.cantrips > 0)
      : (
        (spellLevel === 0 && $spellLimits.cantrips > 0) ||
        (spellLevel > 0 && spellLevel <= effectiveMaxSpellLevel) ||
        (spellLevel === 1 && $spellLimits.spells > 0)
      );
    
    const alreadySelected = selectedSpellsList.map(item => item.id).includes(spell._id);
    // Source-class aware: multiclass characters may learn the same spell name
    // under a different casting class (different attack/DC / prep list).
    const alreadyKnown = isSpellKnownForSourceClass(spell.name);

    // NOTE: class availability is already resolved by `loadAvailableSpells()` and
    // embedded in the `availableSpells` store. The UI should not re-run class
    // filtering here to avoid accidental double-filtering or divergent logic.
    return matchesKeyword && withinCharacterLevel && !alreadySelected && !alreadyKnown
  });
  
  // Debug filtered spells
  $: window.GAS.log.d('[SPELLS] Filtered spells count:', filteredSpells.length, 'from available:', $availableSpells.length);

  // Group spells by level
  $: spellsByLevel = filteredSpells.reduce((acc, spell) => {
    const level = spell.system?.level || 0;
    const levelKey = level === 0 ? 'Cantrips' : `Level ${level}`;
    if (!acc[levelKey]) {
      acc[levelKey] = [];
    }
    acc[levelKey].push(spell);
    return acc;
  }, {});

  // Debug logging for spell grouping
  // $: {
  //   if (Object.keys(spellsByLevel).length > 0) {
  //     window.GAS.log.d(`[SPELLS DEBUG] Spells by level:`, {
  //       totalFiltered: filteredSpells.length,
  //       groupedByLevel: Object.keys(spellsByLevel).map(level => ({
  //         level,
  //         count: spellsByLevel[level].length,
  //         samples: spellsByLevel[level].slice(0, 3).map(s => s.name)
  //       }))
  //     });
  //   }
  // }

  $: spellLevels = Object.keys(spellsByLevel).sort((a, b) => {
    if (a === 'Cantrips') return -1;
    if (b === 'Cantrips') return 1;
    const levelA = parseInt(a.replace('Level ', ''));
    const levelB = parseInt(b.replace('Level ', ''));
    return levelA - levelB;
  });

  // Toggle spell level expansion
  function toggleSpellLevel(level) {
    expandedLevels[level] = !expandedLevels[level];
    expandedLevels = { ...expandedLevels };
  }

  function handleKeywordFilter(event) {
    keywordFilter = event.currentTarget?.value || '';
  }

  // Add spell to selection
  async function addToSelection(spell) {
    // Always get the latest store values to avoid stale cap checks
    await tick();
    const spellLevel = spell.system?.level || 0;
    const isCantrip = spellLevel === 0;
    const counts = get(currentSpellCounts);
    const limits = get(spellLimits);
    const effectiveSpellLimit = hasAllSpellsAccess ? displaySpellLimit : limits.spells;

    if (hasAllSpellsAccess && !isCantrip) {
      return;
    }

    // Strict enforcement: check if adding this spell would exceed limits
    if (isCantrip && counts.cantrips >= limits.cantrips) {
      ui.notifications?.warn(t('Spells.CantripLimitReached'));
      return;
    }
    if (!isCantrip && counts.spells >= effectiveSpellLimit) {
      ui.notifications?.warn(t('Spells.SpellLimitReached'));
      return;
    }
    
    // Double-check that we're not adding duplicates
    const spellId = getSpellSelectionKey(spell);
    const currentSelections = get(selectedSpells);
    if (currentSelections.has(spellId)) {
      ui.notifications?.warn('Spell already selected');
      return;
    }
    
    await addSpell(spell);
  }

  // Remove spell from selection
  function removeFromSelection(spellId) {
    removeSpell(spellId);
  }

  function isLockedAutoSelectedSpell(spell) {
    const spellLevel = spell?.system?.level || 0;
    return hasAllSpellsAccess && spellLevel > 0;
  }

  // Get spell school display name
  function getSchoolName(spell, forList = false) {
    const school = spell.system?.school;
    if (!school || String(school).toLowerCase() === 'unknown') {
      return forList ? '' : '—';
    }
    return school;
  }

  // Get spell level display
  function getSpellLevelDisplay(spell) {
    const level = spell.system?.level || 0;
    return level === 0 ? t('Spells.Cantrip') : `${t('Spells.Level')} ${level}`;
  }

  // Activation badge: A/B/R/S/N (dnd5e 3.x cost + 4.x value)
  function getCastingTimeDisplay(spell) {
    return getSpellActivationDisplay(spell);
  }

  function getComponentsDisplay(spell) {
    return getSpellComponentsDisplay(spell);
  }

  $: displayedSelectedSpellCount = selectedSpellsList.filter((entry) => (entry?.spell?.system?.level || 0) > 0).length
  $: effectiveSelectedSpellCount = hasAllSpellsAccess ? displayedSelectedSpellCount : $currentSpellCounts.spells
  $: uiSpellLimit = hasAllSpellsAccess ? Math.max(displaySpellLimit, effectiveSelectedSpellCount) : displaySpellLimit
  $: cantripCountAtLimit = $currentSpellCounts.cantrips >= $spellLimits.cantrips
  $: spellCountAtLimit = effectiveSelectedSpellCount >= displaySpellLimit
  $: shouldHideSpellSearch = hasAllSpellsAccess && spellCountAtLimit
  $: hasClassSpellPicks = Boolean($spellLimits.cantrips || displaySpellLimit)
  $: shouldHideAvailableSpellsPanel = (hasAllSpellsAccess && spellCountAtLimit && $spellLimits.cantrips === 0)
    || !hasClassSpellPicks
</script>

<template lang="pug">
spells-tab-container.spells-tab-container(clas:readonlys="{isDisabled}")
 
  +if("isDisabled")
    .info-message {t('Spells.SpellsReadOnly')}
    +elseif("isLevelUpWithNoSpellUpdates")
      .info-message.no-updates-notice
        p 
          strong No spell updates needed for this level-up
        p
          span.capitalise {displayClassName}s have access to all spells of appropriate level. At level {$newLevelValueForExistingClass}, you still have access to the same spell levels (1-{effectiveMaxSpellLevel}) as before.
        p 
          em Your spell selection is complete - no changes needed.
    +elseif("shouldShowAllSpellsNotice")
      .info-message.all-spells-notice
        p
          strong.capitalise {displayClassName}s 
          +if("$isLevelUp")
            | automatically gain all newly available spells for this level.
            +else()
              | automatically gain all available spells for this level.
        p
          +if("$spellLimits.cantrips")
            em {effectiveSelectedSpellCount} spells are auto-selected. You only need to choose cantrips.
            +else()
              em {effectiveSelectedSpellCount} spells are auto-selected.
        +if("$spellLimits.cantrips")
          p 
            em Note: You still need to select your cantrips as they cannot be changed later.
  +if("!isDisabled")
    +if("hasClassSpellPicks")
      .sticky-header(class:hidden="{!scrolled}")
        SpellCounterGrid(
          cantripLabel="{t('Spells.Cantrips')}"
          spellLabel="{t('Spells.Spells')}"
          cantripCount="{$currentSpellCounts.cantrips}"
          cantripLimit="{$spellLimits.cantrips}"
          spellCount="{effectiveSelectedSpellCount}"
          spellLimit="{uiSpellLimit}"
          cantripCountAtLimit="{cantripCountAtLimit}"
          spellCountAtLimit="{spellCountAtLimit}"
        )
    +if("!hasClassSpellPicks")
      SpellItemChoiceGrantsPanel(
        availableSpells="{$availableSpells}"
        isDisabled="{isDisabled}"
        loading="{loading}"
        fillLayout="{true}"
        filterSpellForGrant="{filterSpellForGrant}"
      )
    .spells-tab
      +if("!loading && !hasClassSpellPicks && !($pendingSpellItemChoiceGrants?.length)")
        .info-message
          p {t('Spells.NoFeatureSpellGrantsFound')}
      +if("hasClassSpellPicks")
        SelectedSpellsPanel(
          scrolled="{scrolled}"
          cantripCountAtLimit="{cantripCountAtLimit}"
          spellCountAtLimit="{spellCountAtLimit}"
          currentCantrips="{$currentSpellCounts.cantrips}"
          currentSpells="{effectiveSelectedSpellCount}"
          cantripLimit="{$spellLimits.cantrips}"
          spellLimit="{uiSpellLimit}"
          selectedSpellsList="{selectedSpellsList}"
          isDisabled="{isDisabled}"
          isLockedAutoSelectedSpell="{isLockedAutoSelectedSpell}"
          removeFromSelection="{removeFromSelection}"
          getEnrichedName="{getEnrichedName}"
          getSpellLevelDisplay="{getSpellLevelDisplay}"
          getSchoolName="{getSchoolName}"
        )

      +if("hasClassSpellPicks")
        AvailableSpellsPanel(
          className="{displayClassName}"
          loading="{loading}"
          isDisabled="{isDisabled}"
          shouldHideAvailableSpellsPanel="{shouldHideAvailableSpellsPanel}"
          shouldHideSpellSearch="{shouldHideSpellSearch}"
          keywordFilter="{keywordFilter}"
          filteredSpells="{filteredSpells}"
          spellLevels="{spellLevels}"
          spellsByLevel="{spellsByLevel}"
          expandedLevels="{expandedLevels}"
          cantripCountAtLimit="{cantripCountAtLimit}"
          spellCountAtLimit="{spellCountAtLimit}"
          hasAllSpellsAccess="{hasAllSpellsAccess}"
          spellCountAtLimitForNotice="{spellCountAtLimit}"
          onKeywordFilter="{handleKeywordFilter}"
          toggleSpellLevel="{toggleSpellLevel}"
          addToSelection="{addToSelection}"
          getEnrichedName="{getEnrichedName}"
          getSchoolName="{getSchoolName}"
          getCastingTimeDisplay="{getCastingTimeDisplay}"
          getComponentsDisplay="{getComponentsDisplay}"
          grantAvailableSpells="{grantAvailableSpells}"
          filterSpellForGrant="{filterSpellForGrant}"
        )
</template>

<style lang="sass">
  @import "../../../../../styles/Mixins.sass"

  spells-tab-container,
  .spells-tab-container
    height: 100%
    width: 100%
    min-height: 0
    display: flex
    flex-direction: column
    overflow-x: hidden
    overflow-y: auto

    &.readonly
      opacity: 0.7
      pointer-events: none
      
      :global(*)
        cursor: default !important
    
  .info-message
    font-size: 0.8rem
    color: #666
    font-style: italic
    margin: 1rem
    padding: 1rem
    background: rgba(0, 0, 0, 0.05)
    border-radius: var(--border-radius)
    
    &.all-spells-notice
      background: rgba(0, 128, 0, 0.1)
      border: 1px solid rgba(0, 128, 0, 0.2)
      color: var(--gas-color-text)
      font-style: normal
      
      strong
        color: var(--dnd5e-color-gold, #b59e54)
        
      em
        font-size: 0.9em
        color: var(--gas-color-text)
        opacity: 0.8
    
    &.no-updates-notice
      background: rgba(66, 109, 190, 0.1)
      border: 1px solid rgba(66, 109, 190, 0.3)
      color: var(--gas-color-text)
      font-style: normal
      text-align: center
      
      strong
        color: var(--as-blue)
        font-size: 1.1em
        
      em
        font-size: 0.9em
        color: var(--gas-color-text)
        opacity: 0.8
        
      .auto-populate-section
        margin-top: 1rem
        
        .auto-populate-btn
          background: linear-gradient(135deg, #28a745, #20c997)
          color: white
          border: none
          padding: 0.75rem 1.5rem
          border-radius: 6px
          font-size: 0.95rem
          font-weight: 600
          cursor: pointer
          display: flex
          align-items: center
          gap: 0.5rem
          transition: all 0.3s ease
          box-shadow: 0 2px 8px rgba(40, 167, 69, 0.3)
          
          &:hover:not(:disabled)
            background: linear-gradient(135deg, #218838, #1ba085)
            transform: translateY(-2px)
            box-shadow: 0 4px 12px rgba(40, 167, 69, 0.4)
            
          &:active
            transform: translateY(0)
            
          &:disabled
            opacity: 0.6
            cursor: not-allowed
            transform: none
            box-shadow: none
            
          i.fas.fa-magic
            font-size: 1.1em

  .sticky-header
    position: sticky
    top: 27px
    left: 20px
    z-index: 5
    max-width: 200px
    &.hidden
      display: none

  .spells-tab
    display: flex
    flex-direction: row
    height: auto
    width: 100%
    flex: 1 0 auto
    min-height: 16rem
    min-width: 0
</style>
