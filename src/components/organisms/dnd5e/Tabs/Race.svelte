<script>
  import SvelteSelect from "svelte-select";
  import IconSelect from "~/src/components/molecules/select/IconSelect.svelte";
  import StandardTabLayout from "~/src/components/organisms/StandardTabLayout.svelte";
  import {
    getFoldersFromMultiplePacks,
    extractItemsFromPacksSync,
    getPacksFromSettings,
    getAdvancementValue,
    getAdvancementEntryCount,
    advancementEntriesToArray,
    illuminatedDescription,
    isSelectionAutomationEnabled,
    getSelectionAutomationValue,
    getDndRulesVersion,
    createSelectionRequestGuard,
    canCommitSelectionWrite,
  } from "~/src/helpers/Utility.js";
  import { safeGetSetting } from '~/src/helpers/Utility';
  import { getContext, onDestroy, onMount, tick } from "svelte";
  import { localize as t } from "~/src/helpers/Utility";
  import { race, subRace, tabDisabled, level, readOnlyTabs } from "~/src/stores/index";
  import { TJSSelect } from "@typhonjs-fvtt/standard/component/form";
  import { MODULE_ID } from "~/src/helpers/constants";
  import RichDescription from "~/src/components/atoms/dnd5e/RichDescription.svelte";

  const isDisabled = getContext('isDisabled') || false;
  const showLevelPreviewDropdown = safeGetSetting(
    MODULE_ID,
    "showLevelPreviewDropdown",
    false
  );

  const levelOptions = [];
  for (let i = 1; i <= 20; i++) {
    levelOptions.push({ label: t('Tabs.Classes.Level') + " " + i, value: i });
  }

  const selectStyles = {};

  let active = null,
    value = null,
    richHTML = "";
  // Guards against out-of-order async loads when the user changes selection quickly.
  const raceSelectionGuard = createSelectionRequestGuard();
  let packs = getPacksFromSettings("races");
  let allRaceItems = extractItemsFromPacksSync(packs, [
    "name->label",
    "img",
    "type",
    "folder",
    "uuid->value",
    "_id",
  ]);
  const showPackLabelInSelect = safeGetSetting(MODULE_ID, 'showPackLabelInSelect', true);
  const importPath = "components/molecules/dnd5e/Advancements/";

  // window.GAS.log.d('allRaceItems', allRaceItems)
  let raceDefinitions = allRaceItems
    .filter((x) => x.type == "race")
    .sort((a, b) => a.label.localeCompare(showPackLabelInSelect ? b.compoundLabel : b.label));

  const actor = getContext("#doc");
  let advancementComponents = {};

  const levelSelectHandler = async () => {
    const advancements = getAdvancements($race);
    await importAdvancements(advancements);
  };

  async function importAdvancements(advancements) {
    if (!advancements || !Array.isArray(advancements)) return;
    
    // window.GAS.log.d('advancementArray',advancements)
    for (const advancement of advancements) {
      try {
        const module = await import(`~/src/components/molecules/dnd5e/Advancements/${advancement.type}.svelte`);
        advancementComponents[advancement.type] = module.default;
      } catch (error) {
        window.GAS.log.e(`Failed to load component for ${advancement.type}:`, error);
      }
    }
  };

  async function selectRaceHandler(option) {
    const isCurrent = raceSelectionGuard.begin();
    // Dropdown updates immediately; keep local value in sync for reactive write guards.
    value = option;
    active = option;

    const selectedRace = await fromUuid(option);
    if (!isCurrent()) return;

    $race = selectedRace;
    
    const advancements = getAdvancements(selectedRace);
    await importAdvancements(advancements);
    if (!isCurrent()) return;

    // Use the selected document directly — reactive `html` can still reflect the prior race.
    const descriptionHtml = selectedRace.system?.description?.value || "";
    const nextRichHTML = await illuminatedDescription(descriptionHtml, selectedRace);
    if (!isCurrent()) return;

    richHTML = nextRichHTML;
    Hooks.call('gas.richhtmlReady', richHTML);
  };

  // Get the advancement array safely
  function getAdvancements(race) {
    if (!race || !race.system || !getAdvancementEntryCount(race.system.advancement)) {
      return [];
    }

    return advancementEntriesToArray(race.system.advancement).filter(
      (value) => value.level === $level && !(value.type == "Trait" && value.title == "Dwarven Resilience")
    );
  }

  // Function to update richHTML based on current race
  async function updateRichHTML() {
    if (!$race) return;
    const currentRace = $race;
    const raceUuid = currentRace.uuid;
    // `value` is the pending dropdown selection; skip if user already picked another race.
    if (!canCommitSelectionWrite(raceUuid, value)) return;
    const advancements = getAdvancements(currentRace);
    await importAdvancements(advancements);
    if ($race?.uuid !== raceUuid) return;
    if (!canCommitSelectionWrite(raceUuid, value)) return;
    const nextRichHTML = await illuminatedDescription(
      currentRace.system?.description?.value || "",
      currentRace,
    );
    if ($race?.uuid !== raceUuid) return;
    if (!canCommitSelectionWrite(raceUuid, value)) return;
    richHTML = nextRichHTML;
  }

  $: actorObject = $actor.toObject();
  $: options = raceDefinitions;
  $: html = $race?.system?.description?.value || "";
  $: movement = $race?.system?.movement;
  $: senses = $race?.system?.senses;
  $: units = $race?.system?.movement?.units || "";
  $: type = $race?.system?.type || "";
  $: source = $race?.system?.source || "";
  $: book = source?.book || "";
  $: page = source?.page ? ", p. " + source.page : "";
  
  // Calculate advancements
  $: advancementArray = getAdvancements($race);

  // Match the Class tab: preview mode is a two-panel layout; otherwise the
  // selected race uses the full-width single panel.
  $: canRenderTwoPanels = Boolean(value && showLevelPreviewDropdown);
  $: singlePanel = !canRenderTwoPanels;
  
  // Dynamic title and placeholder based on D&D rules version
  $: tabTitle = (() => {
    try {
      return getDndRulesVersion() === '2024' ? t('Tabs.Races.Title2024') : t('Tabs.Races.Title');
    } catch (e) {
      return 'Race';
    }
  })();
  $: placeHolder = (() => {
    try {
      return getDndRulesVersion() === '2024' ? t('Tabs.Races.Placeholder2024') : t('Tabs.Races.Placeholder');
    } catch (e) {
      return 'Races';
    }
  })();
  
  // Make sure to update active/value when race changes to ensure display in readonly mode
  $: if ($race && (!active || !value)) {
    active = $race.uuid;
    value = $race.uuid;
    updateRichHTML();
  }

  // Also update richHTML when html changes (dependency of illuminatedDescription)
  $: if ($race && html) {
    updateRichHTML();
  }

  $: filteredMovement = movement
    ? Object.keys(movement)
        .filter((key) => key !== "units" && movement[key])
        .map((key) => {
          const value = movement[key];
          if (key === 'ignoredDifficultTerrain' && value instanceof Set && value.size > 0) {
            // Convert non-empty Set to readable list
            const terrains = Array.from(value);
            return {
              label: 'Ignores difficult terrain in',
              value: terrains.join(', '),
              isSpecial: true
            };
          } else if (typeof value === 'number' || (typeof value === 'string' && !isNaN(Number(value)))) {
            // Handle both numbers and numeric strings
            return { label: key, value: Number(value) };
          }
          // Skip other non-numeric properties
          return null;
        })
        .filter(item => item !== null)
    : [];

  $: filteredSenses = (() => {
    if (!senses) return [];
    const ranges = senses.ranges;
    if (ranges && typeof ranges === "object") {
      return Object.keys(ranges)
        .filter((key) => ranges[key])
        .map((key) => ({ label: key, value: ranges[key] }));
    }
    return Object.keys(senses)
      .filter((key) => key !== "units" && key !== "ranges" && senses[key])
      .map((key) => ({ label: key, value: senses[key] }));
  })();

  // Debug logs
  // $: window.GAS.log.d("Race component:", { 
  //   race: $race, 
  //   active, 
  //   value, 
  //   readOnlyTabs: $readOnlyTabs,
  //   richHTML: richHTML ? richHTML.substring(0, 50) + "..." : "", // truncate for logging
  //   advancementArray: advancementArray?.length || 0
  // });

  onMount(async () => {
    // Log mount
    // window.GAS.log.d("Race tab mounted");
    
    let raceUuid = null;
    if (isSelectionAutomationEnabled()) {
      raceUuid = getSelectionAutomationValue('race');
    }
    if (raceUuid) {
      await selectRaceHandler(raceUuid);
    }
    
    // If we have a race in the store but no active selection, set the active selection
    if ($race && (!active || !value)) {
      window.GAS.log.d("Setting active/value from $race:", $race);
      active = $race.uuid;
      value = $race.uuid;
      await updateRichHTML();
    }
  });

</script>

<template lang="pug">
StandardTabLayout(title="{tabTitle}" showTitle="{true}" tabName="race" singlePanel="{singlePanel}" contentClass="{singlePanel ? 'class-tab-single-panel' : ''}")
  div(slot="left")
    .flexrow
      .flex0.required(class="{$race ? '' : 'active'}") *
      .flex3
        IconSelect.mb-md.icon-select({options} {active} {placeHolder} groupBy="{['sourceBook','packLabel']}" handler="{selectRaceHandler}" id="race-select" bind:value)
    +if("value")
      +if("source && canRenderTwoPanels")
        //- h3.left {t('Source')}
        ol.properties-list
          li {book} {page} {type.value ? ', ' + type.value : ''} 

      +if("filteredMovement.length && canRenderTwoPanels")
        h2.left {t('Tabs.Races.Movement')}
        ol.properties-list
          +each("filteredMovement as movement")
            li.left {movement.label} : {movement.value} {movement.isSpecial ? '' : units}
      +if("filteredSenses.length && canRenderTwoPanels")
        h2.left {t('Tabs.Races.Senses')}
        ol.properties-list
          +each("filteredSenses as senses")
            li.left {senses.label} : {senses.value} {units}
      +if("advancementArray.length && canRenderTwoPanels")
        +if("!$readOnlyTabs.includes('race')")
          .flexrow.mb-xs
            .flex2.left
              TJSSelect(options="{levelOptions}" store="{level}" on:change="{levelSelectHandler}" styles="{selectStyles}")
        h2.left {t('Advancements')}
        ul.icon-list
          +if("!advancementArray.length")
            li.left {t('NoAdvancements')}
          +each("advancementArray as advancement")
            //- @todo: this should be broken out into components for each advancement.type
            li.left
              .flexrow(data-tooltip="{getAdvancementValue(advancement, 'hint')}" data-tooltip-class="gas-tooltip dnd5e2 dnd5e-tooltip item-tooltip")
                .flex0.relative.image
                  img.icon(src="{advancement.icon}" alt="{advancement.title}")
                .flex2 {advancement.title}
              .flexrow
                svelte:component(this="{advancementComponents[advancement.type]}" advancement="{advancement}")
      +if("singlePanel && value")
        RichDescription(html="{richHTML}")
  
  div(slot="right")
    RichDescription(html="{richHTML}")
</template>

<style lang="sass">
  :global(.icon-select)
    position: relative

  .description-fill
    overflow-y: auto
    font-size: smaller
    :global(img)
      max-width: 100%
      height: auto

  :global(.class-tab-single-panel .col-a)
    flex: 1 1 100%
    max-width: 100%
    width: 100%

  :global(.class-tab-single-panel .description-fill)
    width: 100%
</style>
