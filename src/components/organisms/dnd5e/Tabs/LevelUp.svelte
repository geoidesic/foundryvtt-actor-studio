<script>
import { getContext, onMount, tick, onDestroy } from "svelte";
import { MODULE_ID } from "~/src/helpers/constants";
import { localize as t } from "~/src/helpers/Utility";

import { 
  classUuidForLevelUp, 
  levelUpClassObject,
  subClassUuidForLevelUp,
  levelUpSubClassObject,
  selectedMultiClassUUID,
  newLevelValueForExistingClass,
  resetLevelUpStores,
  isLevelUp,
  levelUpClassGetsSubclassThisLevel,
  subclassLevelForLevelUp,
  isNewMultiClassSelected,
  isLevelUpAdvancementInProgress,
  activeRowClassKey,
  levelUpCombinedHtml,
  levelUpRichHTML,
  levelUpRichSubClassHTML,
  levelUpPreAdvancementSelections
} from "~/src/stores/index";
import { readOnlyTabs } from "~/src/stores";

import {
  extractItemsFromPacksSync,
  extractMapIteratorObjectProperties,
  getPacksFromSettings,
  illuminatedDescription,
  extractItemsFromPacksAsync,
  safeGetSetting,
  isSelectionAutomationEnabled,
  getSelectionAutomationValue,
  getAdvancementEntryCount,
  createSelectionRequestGuard,
} from "~/src/helpers/Utility.js";

import StandardTabLayout from "~/src/components/organisms/StandardTabLayout.svelte";
import IconSelect from "./../../../molecules/select/IconSelect.svelte";
import ClassLevelRow from "~/src/plugins/level-up/ClassLevelRow.svelte";
import LeftColDetails from "~/src/plugins/level-up/LevelUpExistingClassLeftCol.svelte";

/** LOCAL VARIABLES */
let 
  classValue = null,
  selectedMultiClassUUIDKey = null, //- tracks which class key (i.e. which existing class row) was selected
  subclassValue = null,
  subClassesIndex = [],
  classAdvancementArrayFiltered = [],
  subClassAdvancementArrayFiltered = [],
  classesPlaceholder = t('LevelUp.SelectMulticlass'),
  rowTooltip = "",
  richSubClassHTML = "",
  packs = getPacksFromSettings("classes"),
  subclasses,
  subClassesPacks = getPacksFromSettings("subclasses"),
  subclassesPlaceholder = t('Tabs.Classes.SubclassPlaceholder'),
  mapKeys = ["name->label", "img", "type", "folder", "uuid->value", "_id"], //- keys to extract from the packs map
  mappedClassIndex = extractItemsFromPacksSync(packs, mapKeys),
  classAdvancementComponents = {}
;
// Guards against out-of-order async loads when the user changes selection quickly.
const levelUpClassSelectionGuard = createSelectionRequestGuard();
const levelUpSubclassSelectionGuard = createSelectionRequestGuard();

const showLevelPreviewDropdown = safeGetSetting(
  MODULE_ID,
  'showLevelPreviewDropdown',
  false,
);

// Two-panel layout is available once there's content to split between panels.
// Without the preview setting, only split once a subclass has actually been picked.
$: classSelected = Boolean($classUuidForLevelUp);
$: isSubclassSelectVisible = Boolean($levelUpClassGetsSubclassThisLevel && subclasses.length);
$: subClassSelected = Boolean($subClassUuidForLevelUp);
$: canRenderTwoPanels = showLevelPreviewDropdown
  ? classSelected
  : classSelected && isSubclassSelectVisible && subClassSelected;
$: singlePanel = !canRenderTwoPanels;


window.GAS.log.d('[DEBUG] subClassesPacks:', subClassesPacks);
window.GAS.log.d('[DEBUG] compendiumSources settings:', safeGetSetting(MODULE_ID, 'compendiumSources', {}));

window.GAS.log.d('[DEBUG] subClassesPacks:', subClassesPacks);

/** CONTEXT VARIABLES */
const actor = getContext("#doc");

/** DECORATORS */
const decorators = {
  existingClassesCssClassForRow(classKey) {
    let css = getters.getCharacterClass(classKey).uuid === $selectedMultiClassUUID ? 'active' : ''
    if($isNewMultiClassSelected) {
      css += ' gold-button-disabled'
    } else {
        css += ' gold-button'
    }
    return css
  }
}

/** FILTERS*/
const filters = {
  getFilteredSubclassIndex: async () => {
    window.GAS.log.d('[DEBUG] getFilteredSubclassIndex called');
    let mappedSubClassIndex = await extractItemsFromPacksAsync(
      subClassesPacks,
      ["name->label", "img", "type", "folder", "uuid->value", "_id"],
      ["system.classIdentifier"],
    );
    window.GAS.log.d('[DEBUG] mappedSubClassIndex before filtering:', mappedSubClassIndex);
    window.GAS.log.d('[DEBUG] levelUpClassObject:', $levelUpClassObject);
    window.GAS.log.d('[DEBUG] levelUpClassObject?.system?.identifier:', $levelUpClassObject?.system?.identifier);

    mappedSubClassIndex = mappedSubClassIndex.filter((x) => {
      const matches = x.system?.classIdentifier == $levelUpClassObject?.system?.identifier;
      window.GAS.log.d('[DEBUG] Checking subclass:', x.label, 'classIdentifier:', x.system?.classIdentifier, 'matches:', matches);
      return matches;
    });

    const output = mappedSubClassIndex
      .flat()
      .sort((a, b) => a.label.localeCompare(b.label));
    window.GAS.log.d('[DEBUG] Final filtered subclasses:', output);
    return output;
  }
}

/** GETTERS */
const getters = {
  /**
   * Retrieves class data for a specific class from the actor's classes
   * @param {string} classKey - The key identifier for the character class
   * @returns {Object} The class data object from the actor
   */
  getCharacterClass(classKey) {
    return classes[classKey];
  },
  /**
   * Checks if a class row is active based on the selected class
   * @param {string} classKey - The key identifier for the character class
   * @returns {boolean} True if the class row is active, false otherwise
   */
  isRowActive(classKey) {
  //   window.GAS.log.d('classKey', classKey)
  //   window.GAS.log.d('$classUuidForLevelUp', $classUuidForLevelUp)
    if(!$classUuidForLevelUp) return false;
  //   window.GAS.log.d('classKey', classKey)
  //   window.GAS.log.d('$levelUpClassObject.name.toLowerCase()', $levelUpClassObject.name.toLowerCase())
    return classKey === $levelUpClassObject.name.toLowerCase()
  },
  rowTooltip(classKey) {
    // Check if the class row is active
    if ($classUuidForLevelUp && classKey === $levelUpClassObject.name.toLowerCase()) {
      if(!$isLevelUpAdvancementInProgress) {
        return t('Cancel'); // Return "Cancel" if the row is active
      } else {
        return t('LevelUp.DisabledTooltip');
      }
    }
    return t('LevelUp.Button') + ' ' + classKey; // Default tooltip
  }
}

/** IMPORTERS */
const importers = {
  async importClassAdvancements() {
    if (!classAdvancementArrayFiltered?.length) return;
    for (const classAdvancement of classAdvancementArrayFiltered) {
      try {
        const module = await import(`~/src/components/molecules/dnd5e/Advancements/${classAdvancement.type}.svelte`);
        classAdvancementComponents[classAdvancement.type] = module.default;
      } catch (error) {
        window.GAS.log.e(`Failed to load component for ${classAdvancement.type}:`, error);
      }
    }
  },
  async importSubClassAdvancements() {
    if (!subClassAdvancementArrayFiltered?.length) return;
    for (const subClassAdvancement of subClassAdvancementArrayFiltered) {
      try {
        const module = await import(`~/src/components/molecules/dnd5e/Advancements/${subClassAdvancement.type}.svelte`);
        await tick();
        subClassAdvancementComponents[subClassAdvancement.type] = module.default;
      } catch (error) {
        window.GAS.log.e(`Failed to load component for ${subClassAdvancement.type}:`, error);
      }
    }
  },
}

/** EVENT HANDLERS */
const eventHandlers = {
  /**
   * Handles adding a level to an existing class
   * Updates state and loads relevant class advancements
   * @param {string} classKey - The key identifier for the character class
   */
  clickAddLevel: async (classKey) => {
    if ($readOnlyTabs.includes('level-up')) return; // Freeze interactions when read-only
    if ($isNewMultiClassSelected) return;
    const isUnset = Boolean($selectedMultiClassUUID) && Boolean($newLevelValueForExistingClass);
    if(isUnset) return;

    const isCurrent = levelUpClassSelectionGuard.begin();
    levelUpSubclassSelectionGuard.invalidate();

    window.GAS.log.d('classKey', classKey)
    $levelUpClassObject = getters.getCharacterClass(classKey)
    window.GAS.log.d('classKey', classKey)
    window.GAS.log.d('$levelUpClassObject', $levelUpClassObject)
    $classUuidForLevelUp = $levelUpClassObject.uuid
    $subClassUuidForLevelUp = null;
    $levelUpSubClassObject = null;
    subclassValue = null;
    subClassAdvancementArrayFiltered = [];
    richSubClassHTML = "";
    $selectedMultiClassUUID = false
    $activeRowClassKey = classKey;
    $levelUpPreAdvancementSelections.characterClass = classKey
    $levelUpPreAdvancementSelections.isMultiClass = false
    /**
     * Updates the newLevelValueForExistingClass store with the next level for this class
     * Calculates new level by adding 1 to the character's current level in this class
     * Example: If a Fighter is level 3, this sets newLevelValueForExistingClass to 4
     */
    $newLevelValueForExistingClass = $levelUpClassObject?.system?.levels + 1
    
    await tick();
    if (!isCurrent()) return;
    subClassesIndex = await filters.getFilteredSubclassIndex();
    if (!isCurrent()) return;
    window.GAS.log.d('[DEBUG] Loaded subclasses for existing class:', subClassesIndex);
    await tick();
    if (!isCurrent()) return;
    importers.importClassAdvancements();
    const descriptionHtml = $levelUpClassObject?.system?.description?.value || "";
    const nextRichHTML = await illuminatedDescription(descriptionHtml, $levelUpClassObject);
    if (!isCurrent()) return;
    $levelUpRichHTML = nextRichHTML;
  },
  /**
   * Handles cancellation of multiclass selection
   * Resets all class and subclass related state
   */
  clickCancel: async () => {
    if ($readOnlyTabs.includes('level-up')) return; // Freeze interactions when read-only
    levelUpClassSelectionGuard.invalidate();
    levelUpSubclassSelectionGuard.invalidate();
    $selectedMultiClassUUID = false
    classValue = null
    $subClassUuidForLevelUp = null
    selectedMultiClassUUIDKey = null
    $classUuidForLevelUp = false
    newLevelValueForExistingClass.set(false)
    $activeRowClassKey = null;

    delete $levelUpPreAdvancementSelections.characterClass
    delete $levelUpPreAdvancementSelections.isMultiClass
  },
  /**
   * Click will either add a level to the clicked class or cancel the level up selection
   * @param classKey
   */
  handleRowActivation: (classKey) => {
    return () => {
      if ($readOnlyTabs.includes('level-up')) return; // Freeze interactions when read-only
      const nameOfClickedClass = getters.getCharacterClass(classKey).name;
      const isMultiClassMode = $classUuidForLevelUp && nameOfClickedClass == $levelUpClassObject.name;

      if(isMultiClassMode) {
        eventHandlers.clickCancel();
      } else {
        eventHandlers.clickAddLevel(classKey);
      }
    };
  },
  handleRowDeactivation: (classKey) => {
    return () => {
      if ($readOnlyTabs.includes('level-up')) return; // Freeze interactions when read-only
      eventHandlers.clickCancel();
    };
  },
  /**
   * Handles the selection of a new class for multiclassing
   * Resets subclass state and updates available options
   * @param {string} option - The UUID of the selected class
   */
  selectMultiClassHandler: async (option) => {
    if ($readOnlyTabs.includes('level-up')) return; // Freeze interactions when read-only
    const isCurrent = levelUpClassSelectionGuard.begin();
    levelUpSubclassSelectionGuard.invalidate();

    $subClassUuidForLevelUp = null;
    $levelUpSubClassObject = null;
    subclassValue = null;
    richSubClassHTML = "";
    window.GAS.log.d('option', option)
    const selectedClass = await fromUuid(option);
    if (!isCurrent()) return;
    $levelUpClassObject = selectedClass;
    window.GAS.log.d('levelUpClassObject', $levelUpClassObject)
    $selectedMultiClassUUID = option;
    $classUuidForLevelUp = option;
    $activeRowClassKey = null;
    $levelUpPreAdvancementSelections.multiClass = option;
    $levelUpPreAdvancementSelections.isMultiClass = true;
    
    
    await tick();
    if (!isCurrent()) return;
    subClassesIndex = await filters.getFilteredSubclassIndex();
    if (!isCurrent()) return;
    window.GAS.log.d('[DEBUG] Loaded subclasses for multiclass:', subClassesIndex);
    await tick();
    if (!isCurrent()) return;
    importers.importClassAdvancements();
    const descriptionHtml = selectedClass?.system?.description?.value || "";
    const nextRichHTML = await illuminatedDescription(descriptionHtml, selectedClass);
    if (!isCurrent()) return;
    $levelUpRichHTML = nextRichHTML;

    Hooks.call('gas.richhtmlReady', $levelUpRichHTML);

    // window.GAS.log.d('subClassesIndex', subClassesIndex)
  },
  /**
   * Handles the selection of a subclass
   * Updates state and loads relevant subclass advancements
   * @param {string} option - The UUID of the selected subclass
   */
  selectSubClassHandler: async (option) => {
    if ($readOnlyTabs.includes('level-up')) return; // Freeze interactions when read-only
    const isCurrent = levelUpSubclassSelectionGuard.begin();
    $subClassUuidForLevelUp = option.value ?? option ?? null;
    const selectedSubClass = await fromUuid($subClassUuidForLevelUp);
    if (!isCurrent()) return;
    $levelUpSubClassObject = selectedSubClass;
    subclassValue = $subClassUuidForLevelUp;
    // window.GAS.log.d('$subClassUuidForLevelUp', $subClassUuidForLevelUp)
    await tick();
    if (!isCurrent()) return;
    importers.importSubClassAdvancements();
    const descriptionHtml = selectedSubClass?.system?.description?.value || "";
    const nextRichHTML = await illuminatedDescription(
      descriptionHtml,
      selectedSubClass
    );
    if (!isCurrent()) return;
    richSubClassHTML = nextRichHTML;
    $levelUpPreAdvancementSelections.subClass = $subClassUuidForLevelUp;
  }
}


/** REACTIVE VARIABLES */
$: classAdvancementComponents = {};
$: subClassAdvancementComponents = {};
$: subClassProp = $subClassUuidForLevelUp;
$: classProp = $selectedMultiClassUUID;
$: shouldShowSubclassPreview = subclasses.length && $levelUpClassGetsSubclassThisLevel && (window.GAS.dnd5eVersion < 4 || window.GAS.dnd5eRules == '2014');
$: classes = window.GAS.dnd5eVersion >= 4 ? $actor.classes : $actor._classes;
$: classKeys = Object.keys(classes);
$: html = $levelUpClassObject?.system?.description.value || "";
$: newLevel = $isNewMultiClassSelected ? 1 : $newLevelValueForExistingClass;
// Subclass content goes above class content when they share a single panel.
$: wrappedSubClassHTML = richSubClassHTML ? `<div class="actor-studio-subclass">${richSubClassHTML}</div>` : '';
$: combinedHtml = $classUuidForLevelUp ? `${wrappedSubClassHTML}${$levelUpRichHTML}` : '';
$: $levelUpCombinedHtml = $levelUpRichHTML;
/**
 * Filters available classes for multiclassing
 * Excludes classes the character already has and sorts alphabetically
 */
  $: filteredClassIndex = mappedClassIndex
    .filter((i) => {
      // First check if it's a class type
      if (i.type !== 'class') return false;
      
      // Then check if the class is already in the character's classes
      // Compare by name (case-insensitive)
      const classNameLower = i.label.toLowerCase();
      return !classKeys.some(key => key.toLowerCase() === classNameLower);
    })
    .sort((a, b) => a.label.localeCompare(b.label))
/**
 * Tracks existing class data and levels
 * Updates when classes or active class changes
 */
  $: existingCLassLevels = classKeys.map((classKey, index) => {
    const classObj = classes[classKey]
    // window.GAS.log.d('classObj_' + index, classObj)
    // window.GAS.log.d('classObj.system.levels', classObj.system.levels)
    return classObj.system.levels;
  });
/**
 * Manages subclass list state
 * Flattens and sorts subclass data when subClassesIndex changes
 */
   $: if(subClassesIndex?.length) {
    subclasses = subClassesIndex.flat().sort((a, b) => a.label.localeCompare(b.label));
    window.GAS.log.d('[DEBUG] subclasses set from subClassesIndex:', subclasses);
  } else {
    subclasses = [];
    window.GAS.log.d('[DEBUG] subclasses set to empty array');
  }
/**
 * Filters class advancements for the current level
 * Maps advancement data to include IDs for component rendering
 */
   $: if (getAdvancementEntryCount($levelUpClassObject?.system?.advancement)) {
    classAdvancementArrayFiltered = $levelUpClassObject?.advancement?.byLevel?.[newLevel] ?? [];
  } else {
    classAdvancementArrayFiltered = [];
  }

// $: window.GAS.log.d('$classUuidForLevelUp', $classUuidForLevelUp)

onMount(async () => {
  // resetLevelUpStores();
  // window.GAS.log.d('$levelUpPreAdvancementSelections', $levelUpPreAdvancementSelections)
  if($levelUpPreAdvancementSelections.isMultiClass) {
    await eventHandlers.selectMultiClassHandler($levelUpPreAdvancementSelections.multiClass);
  } else {
    if($levelUpPreAdvancementSelections.characterClass) {
      await eventHandlers.clickAddLevel($levelUpPreAdvancementSelections.characterClass);
    }
    if($levelUpPreAdvancementSelections.subClass) {
      await eventHandlers.selectSubClassHandler($levelUpPreAdvancementSelections.subClass);
    }
  }

  if (!isSelectionAutomationEnabled()) {
    return;
  }

  if ($classUuidForLevelUp) {
    return;
  }

  const configuredClass = getSelectionAutomationValue('levelUpClass');
  const configuredSubClass = getSelectionAutomationValue('levelUpSubClass');

  if (configuredClass) {
    const normalizedClassKey = String(configuredClass).toLowerCase();
    const matchingClassKey = classKeys.find((key) => key.toLowerCase() === normalizedClassKey);

    if (matchingClassKey) {
      await eventHandlers.clickAddLevel(matchingClassKey);
    } else {
      await eventHandlers.selectMultiClassHandler(configuredClass);
    }
  } else if (classKeys.length) {
    await eventHandlers.clickAddLevel(classKeys[0]);
  }

  if (configuredSubClass && $levelUpClassGetsSubclassThisLevel) {
    await eventHandlers.selectSubClassHandler(configuredSubClass);
  }
});

onDestroy(() => {
  // resetLevelUpStores();
});
</script>
<template lang="pug">
StandardTabLayout(title="{t('LevelUp.Title')}" showTitle="{false}" tabName="level-up" singlePanel="{singlePanel}" contentClass="{singlePanel ? 'class-tab-single-panel' : ''}")
  div(slot="left")
    +if("window.GAS.debug")
      //- pre classUuidForLevelUp {$classUuidForLevelUp}
      //- pre selectedMultiClassUUID {$selectedMultiClassUUID}
      //- pre isLevelUpAdvancementInProgress {$isLevelUpAdvancementInProgress}
      //- pre newLevelValueForExistingClass {$newLevelValueForExistingClass}
      //- pre levelUpClassObject {$levelUpClassObject}
      //- pre classUuidForLevelUp {$classUuidForLevelUp}
      //- pre levelUpSubClassObject {$levelUpSubClassObject}
      //- pre subClassUuidForLevelUp {$subClassUuidForLevelUp}
      //- pre activeRowClassKey {$activeRowClassKey}
      //- pre selectedMultiClassUUID {$selectedMultiClassUUID}
      //- pre levelUpClassGetsSubclassThisLevel {$levelUpClassGetsSubclassThisLevel}
      //- pre subclasses {subclasses}
      //- pre classKeys {classKeys}

      
    +if("!$selectedMultiClassUUID")
      h1.flex {t('LevelUp.ExistingClassesTitle')}
      +if("$classUuidForLevelUp")
        p.left {$isLevelUpAdvancementInProgress ? t('LevelUp.DisabledDescription') : t('LevelUp.CancelDescription')}
        +else 
          p.left {t('LevelUp.ExistingClassesDescription')}
      +each("classKeys as classKey, index")
        
        +if("$activeRowClassKey == classKey")
          //- Active row with "Cancel" tooltip
          ClassLevelRow(
            cssClasses="{decorators.existingClassesCssClassForRow(classKey)}"
            eventHandler!="{eventHandlers.handleRowDeactivation(classKey)}"
            imgSrc="{getters.getCharacterClass(classKey)?.img}"
            oldLevel="{existingCLassLevels[index]}"
            classKey="{classKey}"
            iconClass="fas fa-times"
            newLevel="{$newLevelValueForExistingClass}"
            tooltip="{getters.rowTooltip(classKey)}"

            disabled="{$isLevelUpAdvancementInProgress}"
          )
          +else
            //- Inactive row with default tooltip
            +if("!$classUuidForLevelUp")
              ClassLevelRow(
                imgSrc="{getters.getCharacterClass(classKey)?.img}"
                cssClasses="{decorators.existingClassesCssClassForRow(classKey)}"
                eventHandler!="{eventHandlers.handleRowActivation(classKey)}"
                oldLevel="{existingCLassLevels[index]}"
                classKey="{classKey}"
                tooltip="{getters.rowTooltip(classKey)}"
                iconClass="{$classUuidForLevelUp ? '' : 'fas fa-plus'}"
              )

    +if("!$newLevelValueForExistingClass") 
      p.mt-md.left {t('LevelUp.MultiClassesDescription')}

      h1.flexrow.mt-lg
        .flex2.left {t('LevelUp.NewClassTitle')}
        +if("$selectedMultiClassUUID")
          .flex0
            button.mt-sm.gold-button(style="padding-right: 2px" type="button" on:mousedown="{eventHandlers.clickCancel}")
              i(class="fas fa-times")
      IconSelect.icon-select( options="{filteredClassIndex}" data-tooltip="{t('LevelUp.SelectClass')}" placeHolder="{classesPlaceholder}" handler="{eventHandlers.selectMultiClassHandler}" id="characterClass-select" bind:value="{$selectedMultiClassUUID}" )

    +if("$classUuidForLevelUp")
      
      +if("showLevelPreviewDropdown")
        h2.flexrow.mt-md {t('LevelUp.LevelAdvancements')}

      +if("showLevelPreviewDropdown")
        LeftColDetails(classAdvancementArrayFiltered="{classAdvancementArrayFiltered}" level="{newLevel}" )
        
        //- Subclass selection section (for 2014 rules or 2024 rules < version 4)
        +if("shouldShowSubclassPreview")
          ul.icon-list
            li.left
              .flexrow
                .flex0.relative.image
                  img.icon(src="{`modules/${MODULE_ID}/assets/dnd5e/3.x/subclass.svg`}" alt="{t('AltText.Subclass')}")
                .flex2 {t('SubClass')}

      //- Subclass selection is required for classes that gain a subclass at this level.
      //- Keep it independent from the optional advancement preview setting.
      +if("$levelUpClassGetsSubclassThisLevel")
        h3.left.mt-md {t('LevelUp.Subclass')}
        +if("subclasses.length")
          .flexrow
            .flex0.required(class="{$levelUpSubClassObject ? '' : 'active'}") *
            .flex3
              IconSelect.icon-select.mb-md(active="{subClassProp}" options="{subclasses}" placeHolder="{subclassesPlaceholder}" handler="{eventHandlers.selectSubClassHandler}" id="subClass-select" bind:value="{subclassValue}" truncateWidth="17" disabled="{$isLevelUpAdvancementInProgress}")
          +else()
            p
              i.fas.fa-exclamation-triangle.icon(style="color: #ff6b6b;").left.mr-sm
              | No subclasses available. Ask your GM to check compendium sources for subclasses are assigned in the settings.

      +if("singlePanel")
        .description-fill.mt-sm
          | {@html combinedHtml}
      +if("canRenderTwoPanels && richSubClassHTML")
        .description-fill.mt-sm
          | {@html wrappedSubClassHTML}

  div(slot="right")
    +if("$classUuidForLevelUp")
      h1 {$levelUpClassObject?.name || ''}
    | {@html $levelUpRichHTML}
</template>
<style lang="sass" scoped>
  @use "../../../../../styles/Mixins.sass" as mixins

  :global(.icon-select)
    position: relative

  .gold-button-disabled
    +mixins.gold-button(null)
  .gold-button
    +mixins.gold-button  

  :global(.icon-select)
    position: relative

  .badge.inset
    +mixins.badge
    +mixins.inset
    display: inline-block
    white-space: nowrap

  .description-fill
    color: inherit
    font-size: 0.9375rem
    line-height: 1.5
    word-wrap: break-word
    word-break: break-word

  :global(.icon-select)
    position: relative

  :global(.class-tab-single-panel .col-a)
    flex: 1 1 100%
    max-width: 100%
    width: 100%

  :global(.class-tab-single-panel .description-fill)
    width: 100%
    word-wrap: break-word
    word-break: break-word
</style>