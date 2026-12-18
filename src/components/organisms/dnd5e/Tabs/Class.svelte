<script>
  import SvelteSelect from "svelte-select";
  import StandardTabLayout from "~/src/components/organisms/StandardTabLayout.svelte";
  import {
    extractMapIteratorObjectProperties,
    extractItemsFromPacksSync,
    getPacksFromSettings,
    getAdvancementValue,
    getSubclassLevel,
    getAdvancementEntryCount,
    advancementEntriesToArray,
    illuminatedDescription, safeGetSetting,
    isSelectionAutomationEnabled,
    getSelectionAutomationValue,
    createSelectionRequestGuard,
    canCommitSelectionWrite,
    getFilteredSubclassesForClassIdentifier,
    getSubclassPackIndexEntries,
  } from "~/src/helpers/Utility.js";


  import { getContext, onDestroy, onMount, tick } from "svelte";
  import {
    characterClass,
    characterSubClass,
    level,
    subClassesForClass,
    readOnlyTabs,
  } from "~/src/stores/index";
  import { localize as t} from "~/src/helpers/Utility";
  import { TJSSelect } from "@typhonjs-fvtt/standard/component/form";
  import { MODULE_ID } from "~/src/helpers/constants";
  import DonationTracker from "~/src/plugins/donation-tracker";
  import StartingEquipment from "~/src/components/molecules/dnd5e/StartingEquipment.svelte";
  import StartingGold from "~/src/components/molecules/dnd5e/StartingGold.svelte";
  import ClassDescriptionPanel from "~/src/components/molecules/dnd5e/ClassDescriptionPanel.svelte";
  import ClassSelector from "~/src/components/molecules/dnd5e/ClassSelector.svelte";
  import SubclassSelector from "~/src/components/molecules/dnd5e/SubclassSelector.svelte";
  import AdvancementIconList from "~/src/components/molecules/dnd5e/AdvancementIconList.svelte";
  import CollapsibleSectionHeader from "~/src/components/atoms/dnd5e/CollapsibleSectionHeader.svelte";
  import { clearEquipmentSelections } from "~/src/stores/equipmentSelections";

  const isDisabled = getContext('isDisabled') || false;
  import { goldRoll } from "~/src/stores/storeDefinitions";

  let richHTML = "",
    html = "",
    richSubClassHTML = "",
    selectedCharacterClass = null,
    activeSubClass = null,
    classValue = null,
    subclassValue = null,
    subClassesIndex,
    subclasses,
    classesPlaceholder = t('Tabs.Classes.Placeholder'),
    subclassesPlaceholder = t('Tabs.Classes.SubclassPlaceholder'),
    packs = getPacksFromSettings("classes"),
    subClassesPacks = getPacksFromSettings("subclasses"),
    classAdvancementArrayFiltered = [],
    classAdvancementExpanded = false,
    equipmentSelectionExpanded = false,
    subClassAdvancementArrayFiltered = [],
    subClassAdvancementExpanded = false,
    mappedClassIndex = extractItemsFromPacksSync(packs, [
      "name->label",
      "img",
      "type",
      "folder",
      "uuid->value",
      "_id",
    ]),
    filteredClassIndex;
  // Guards against out-of-order async loads when the user changes selection quickly.
  const classSelectionGuard = createSelectionRequestGuard();
  const subclassSelectionGuard = createSelectionRequestGuard();

  const showPackLabelInSelect = safeGetSetting(
    MODULE_ID,
    "showPackLabelInSelect",
    false
  );
  const showLevelPreviewDropdown = safeGetSetting(
    MODULE_ID,
    "showLevelPreviewDropdown",
    false
  );

  filteredClassIndex = mappedClassIndex
    .filter((i) => {
      return i.type == "class";
    })
    .sort((a, b) =>
      a.label.localeCompare(showPackLabelInSelect ? b.compoundLabel : b.label),
    );

  // window.GAS.log.d('packs', packs);
  // window.GAS.log.d('mappedClassIndex', mappedClassIndex);
  // window.GAS.log.d('subClassesPacks', subClassesPacks);

  const levelOptions = [];
  for (let i = 1; i <= 20; i++) {
    levelOptions.push({ label: t('Tabs.Classes.Level') + " " + i, value: i });
  }

  const selectStyles = {
    // width: '50%',
    // display: 'inline-block',
    // fontSize: 'smaller',
  };

  const actor = getContext("#doc");

  const levelSelectHandler = async (option) => {
    subClassesIndex = await getFilteredSubclassIndex();
    await tick();
    importClassAdvancements();
    importSubClassAdvancements();
  };

  const getFilteredSubclassIndex = async () => {
    return getFilteredSubclassesForClassIdentifier(
      $characterClass?.system?.identifier,
      subClassesPacks,
    );
  };

  // Warm subclass pack index once so the first class pick is not paying getIndex cost.
  onMount(() => {
    getSubclassPackIndexEntries(subClassesPacks).catch((error) => {
      window.GAS?.log?.w?.('[Class] Failed to warm subclass pack index', error);
    });
  });

  const handleSelectClass = async (option) => {
    const isCurrent = classSelectionGuard.begin();
    // Invalidate any in-flight subclass loads when the class changes.
    subclassSelectionGuard.invalidate();

    // Dropdown updates immediately; keep local value in sync for reactive write guards.
    classValue = option;
    selectedCharacterClass = option;

    // Reset workflow state when class changes
    const fsm = window.GAS?.workflowFSM;
    if (fsm) {
      const currentState = fsm.getCurrentState();
      if (currentState === 'creating_character') {
        fsm.handle('reset');
      }
    }

    activeSubClass = null;
    $characterSubClass = null;
    subclassValue = null;
    subClassAdvancementArrayFiltered = [];
    richSubClassHTML = "";

    // Reset gold roll when changing class
    goldRoll.set(0);

    const selectedClass = await fromUuid(option);
    if (!isCurrent()) return;
    window.GAS.log.d('handleSelectClass', selectedClass);

    $characterClass = selectedClass;

    clearEquipmentSelections();

    await tick();
    if (!isCurrent()) return;

    // Subclass options (cached index) and description enrich in parallel — only the
    // selected class document was fully loaded above (#282).
    await Promise.all([
      (async () => {
        subClassesIndex = await getFilteredSubclassIndex();
        if (!isCurrent()) return;
        $subClassesForClass = subClassesIndex;
      })(),
      updateClassRichHTML(),
    ]);
    if (!isCurrent()) return;

    await tick();
    if (!isCurrent()) return;
    await importClassAdvancements();
  };

  async function updateClassRichHTML() {
    if (!$characterClass) {
      richHTML = "";
      return;
    }
    const currentClass = $characterClass;
    const classUuid = currentClass.uuid;
    // `classValue` is the pending dropdown selection; skip if user already picked another class.
    if (!canCommitSelectionWrite(classUuid, classValue)) return;
    const descriptionHtml = currentClass?.system?.description?.value || "";
    const nextRichHTML = await illuminatedDescription(descriptionHtml, currentClass);
    if ($characterClass?.uuid !== classUuid) return;
    if (!canCommitSelectionWrite(classUuid, classValue)) return;
    richHTML = nextRichHTML;
    Hooks.call("gas.richhtmlReady", richHTML);
  }

  const importClassAdvancements = async () => {
    // Reset the components object first
    classAdvancementComponents = {};

    for (const classAdvancement of classAdvancementArrayFiltered) {
      try {
        const module = await import(
          `~/src/components/molecules/dnd5e/Advancements/${classAdvancement.type}.svelte`
        );
        classAdvancementComponents[classAdvancement.type] = module.default;
        await tick();
      } catch (error) {
        window.GAS.log.e(
          `Failed to load component for ${classAdvancement.type}:`,
          error,
        );
      }
    }
  };

  const handleSelectSubClass = async (option) => {
    const isCurrent = subclassSelectionGuard.begin();
    const selectedSubClass = await fromUuid(option);
    if (!isCurrent()) return;

    $characterSubClass = selectedSubClass;
    activeSubClass = option;
    if(!subclassValue) {
      subclassValue = option;
    }
    await tick();
    if (!isCurrent()) return;
    importClassAdvancements();
    importSubClassAdvancements();
    const descriptionHtml = selectedSubClass?.system?.description?.value || "";
    const nextRichHTML = await illuminatedDescription(
      descriptionHtml,
      selectedSubClass,
    );
    if (!isCurrent()) return;
    richSubClassHTML = nextRichHTML;
  };

  const importSubClassAdvancements = async () => {
    for (const subClassAdvancement of subClassAdvancementArrayFiltered) {
      try {
        const module = await import(
          `~/src/components/molecules/dnd5e/Advancements/${subClassAdvancement.type}.svelte`
        );
        await tick();
        subClassAdvancementComponents[subClassAdvancement.type] =
          module.default;
      } catch (error) {
        window.GAS.log.e(
          `Failed to load component for ${subClassAdvancement.type}:`,
          error,
        );
      }
    }
  };

  const toggleClassAdvancements = () => {
    classAdvancementExpanded = !classAdvancementExpanded;
  };
  const toggleEquipmentSelection = () => {
    equipmentSelectionExpanded = !equipmentSelectionExpanded;
  };

  const toggleSubClassAdvancements = () => {
    subClassAdvancementExpanded = !subClassAdvancementExpanded;
  };

  // $: window.GAS.log.d('subclasses', subclasses);

  $: html = $characterClass?.system?.description.value || "";
  $: subClassProp = activeSubClass;
  $: classProp = selectedCharacterClass;
  $: classAdvancementComponents = {};
  $: subClassAdvancementComponents = {};
  $: subClassLevel = $characterClass
    ? getSubclassLevel($characterClass, MODULE_ID)
    : false;
  $: classGetsSubclassThisLevel = subClassLevel && subClassLevel === $level;
  // isDisabled now handled by StandardTabLayout

  // Description enrich runs from handleSelectClass (parallel with subclass index).
  // Do not also reactive-call updateClassRichHTML here — that double-enriched (#282 / #295).

  $: subClassHeader = "";

  $: showSubclassSelect = $characterClass && subclasses.length && subClassLevel == 1;

  $: wrappedSubClassHTML = $characterClass
    ? `${richSubClassHTML ? `<div class="actor-studio-subclass">${subClassHeader}${richSubClassHTML}</div>` : ""}` : "";

  $: combinedHtml = $characterClass
    ? `${wrappedSubClassHTML}${richHTML}`
    : "";

  $: if (subClassesIndex?.length) {
    subclasses = subClassesIndex
      .flat()
      .sort((a, b) => a.label.localeCompare(b.label));
  } else {
    subclasses = [];
  }

  $: if ($readOnlyTabs.includes("class")) {
    classAdvancementExpanded = true;
  }

  $: if (getAdvancementEntryCount($characterSubClass?.system?.advancement)) {
    subClassAdvancementArrayFiltered = advancementEntriesToArray(
      $characterSubClass.system.advancement,
    ).filter((value) => value.level === $level);
  } else {
    subClassAdvancementArrayFiltered = [];
  }

  $: if (getAdvancementEntryCount($characterClass?.system?.advancement)) {
    classAdvancementArrayFiltered = advancementEntriesToArray(
      $characterClass.system.advancement,
    ).filter((value) => value.level === $level);
  } else {
    classAdvancementArrayFiltered = [];
  }



  // The two-panel layout is available only after class and subclass selection.
  // The responsive layout determines how the panels fit; these state flags determine
  // which content is allowed in each panel.
  $: classSelected = Boolean($characterClass);
  $: isSubclassSelectVisible = Boolean(showSubclassSelect);
  $: subClassSelected = Boolean($characterSubClass);
  $: canRenderTwoPanels =
    showLevelPreviewDropdown ? classSelected : 
    classSelected && isSubclassSelectVisible && subClassSelected;
  $: singlePanel = !canRenderTwoPanels;


  onMount(async () => {
    let classUuid, subclassUuid;
    if (isSelectionAutomationEnabled()) {
      classUuid = getSelectionAutomationValue('characterClass');
      subclassUuid = getSelectionAutomationValue('characterSubClass');
    } else {
      classUuid = $characterClass?.uuid;
      subclassUuid = $characterSubClass?.uuid;
    }
    if (classUuid) {
      await handleSelectClass(classUuid);
    }
    if (subclassUuid) {
      await handleSelectSubClass(subclassUuid);
    }
  });

</script>

<template lang="pug">
StandardTabLayout(title="{t('Tabs.Classes.Title')}" showTitle="{true}" tabName="class" singlePanel="{singlePanel}" contentClass="{singlePanel ? 'class-tab-single-panel' : ''}")
  div(slot="left")
    .class-tab-selects
      ClassSelector(
        active="{classProp}"
        options="{filteredClassIndex}"
        value="{classValue}"
        handler="{handleSelectClass}"
        disabled="{isDisabled}"
      )
      +if("showSubclassSelect")
        h2.left {t('SubClass')}
        SubclassSelector(
          active="{subClassProp}"
          options="{subclasses}"
          value="{subclassValue}"
          handler="{handleSelectSubClass}"
          disabled="{isDisabled}"
        )
    +if("$characterClass")
      +if("singlePanel")
        ClassDescriptionPanel(html="{combinedHtml}")
      +if("canRenderTwoPanels && richSubClassHTML")
        ClassDescriptionPanel(html="{wrappedSubClassHTML}")
      +if("canRenderTwoPanels && classAdvancementArrayFiltered")
        +if("showLevelPreviewDropdown")
          CollapsibleSectionHeader(
            className="left mt-sm"
            label="{t('Tabs.Classes.LevelPreview')}"
            expanded="{classAdvancementExpanded}"
            on:toggle="{toggleClassAdvancements}"
          )
          +if("!$readOnlyTabs.includes('class') && showLevelPreviewDropdown && classAdvancementExpanded")
            li.flexrow
              .flex2.left
                TJSSelect( options="{levelOptions}" store="{level}" on:change="{levelSelectHandler}" styles="{selectStyles}" )
          +if("classAdvancementExpanded")
            AdvancementIconList(advancements="{classAdvancementArrayFiltered}" components="{classAdvancementComponents}")
    +if("subclasses.length")
      +if("subClassAdvancementArrayFiltered.length")
        +if("canRenderTwoPanels")
          +if("showLevelPreviewDropdown")
            CollapsibleSectionHeader(
              className="left mt-sm"
              label="{`${t('Tabs.Classes.SubClass')} ${t('Advancements')}`}"
              expanded="{subClassAdvancementExpanded}"
              on:toggle="{toggleSubClassAdvancements}"
            )
            +if("subClassAdvancementExpanded")
              AdvancementIconList(advancements="{subClassAdvancementArrayFiltered}" components="{subClassAdvancementComponents}" tooltipLocked="{true}")
  div(slot="right")
    ClassDescriptionPanel(html="{richHTML}")
</template>

<style lang="sass">
  .badge.inset
    display: inline-block
    white-space: nowrap

  :global(.icon-select)
    position: relative
  
  .sub-class
    height: 100px
    overflow-y: auto
    padding: 0.5rem
    border: 1px solid transparent
    border-radius: 5px
    box-shadow: 0 0 5px rgba(0,0,0,0.3) inset
    font-size: smaller

  .class-tab-selects
    flex-shrink: 0

  .description-fill
    overflow-y: auto
    font-size: smaller
    // No height:auto — see #319
    :global(img)
      max-width: 100%

  :global(.class-tab-single-panel .col-a)
    flex: 1 1 100%
    max-width: 100%
    width: 100%

  :global(.class-tab-single-panel .description-fill)
    width: 100%

  // Subclass visibility: show in left column when wide (two-column),
  // and in the single column when narrow.
  :global(.col-a .actor-studio-subclass)
    display: block
  :global(.class-tab-single-panel .col-a .actor-studio-subclass)
    display: block
</style>
