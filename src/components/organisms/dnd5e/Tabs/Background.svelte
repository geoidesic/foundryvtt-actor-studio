<script>
  import IconSelect from "~/src/components/molecules/select/IconSelect.svelte";
  import StandardTabLayout from "~/src/components/organisms/StandardTabLayout.svelte";
  import {
    extractItemsFromPacksSync,
    getPacksFromSettings,
    getAdvancementEntryCount,
    advancementEntriesToArray,
    illuminatedDescription,
    safeGetSetting,
    isSelectionAutomationEnabled,
    getSelectionAutomationValue,
    createSelectionRequestGuard,
  } from "~/src/helpers/Utility.js";
  import { getContext, onMount, tick } from "svelte";
  import { localize as t } from "~/src/helpers/Utility";
  import { background, readOnlyTabs, level } from "~/src/stores/index";
  import { TJSSelect } from "@typhonjs-fvtt/standard/component/form";
  import { MODULE_ID } from "~/src/helpers/constants";
  import AdvancementIconList from "~/src/components/molecules/dnd5e/AdvancementIconList.svelte";
  import RichDescription from "~/src/components/atoms/dnd5e/RichDescription.svelte";
  import CustomBackgroundForm from "~/src/components/molecules/dnd5e/CustomBackgroundForm.svelte";
  import {
    getCustomBackgroundWorldOptions,
    isCustomBackgroundCreationEnabled,
  } from "~/src/helpers/customBackground.js";

  const isDisabled = getContext('isDisabled') || false;
  const tabTitle = t('Tabs.Background.Title');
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

  // $: console.log('[BG] $background changed:', $background);

  let active = null,
    value = null,
    placeHolder = t('Tabs.Background.Placeholder');
  let packs = getPacksFromSettings("backgrounds");
  let allItems = [];
  let itemDefinitions = [];
  let customFormOpen = false;
  const customBackgroundEnabled = isCustomBackgroundCreationEnabled();

  const loadBackgroundDefinitions = () => {
    packs = getPacksFromSettings("backgrounds");
    allItems = extractItemsFromPacksSync(packs, [
      "name->label",
      "img",
      "type",
      "folder",
      "uuid->value",
      "_id",
    ]);
    const packBackgrounds = allItems.filter((x) => x.type == "background");
    itemDefinitions = [...packBackgrounds, ...getCustomBackgroundWorldOptions()]
      .sort((a, b) => a.label.localeCompare(b.label));
  };

  loadBackgroundDefinitions();
  const actor = getContext("#doc");

  $: options = itemDefinitions;
  $: canCreateCustomBackground = customBackgroundEnabled && !isDisabled && !$readOnlyTabs.includes('background');
  $: advancementComponents = {};
  $: html = $background?.system?.description.value || "";
  $: backgrounds = allItems.filter((x) => x.type == "background");
  $: advancementArray = getAdvancementEntryCount($background?.system?.advancement)
    ? advancementEntriesToArray($background.system.advancement).filter((value) => value.level === $level || value.level === 0)
    : [];

  // Match the Class tab: preview mode is a two-panel layout; otherwise the
  // selected background uses the full-width single panel.
  $: canRenderTwoPanels = Boolean(value && showLevelPreviewDropdown);
  $: singlePanel = !canRenderTwoPanels;


  let richHTML = "";
  // Guards against out-of-order async loads when the user changes selection quickly.
  const backgroundSelectionGuard = createSelectionRequestGuard();

  // isDisabled now handled by StandardTabLayout

  const importAdvancements = async () => {
    for (const advancement of advancementArray) {
      try {
        const module = await import(`~/src/components/molecules/dnd5e/Advancements/${advancement.type}.svelte`);
        advancementComponents[advancement.type] = module.default;
      } catch (error) {
        log.e(`Failed to load component for ${advancement.type}:`, error);
      }
    }
  };

  const selectBackgroundHandler = async (option) => {
    const isCurrent = backgroundSelectionGuard.begin();
    // Dropdown updates immediately; keep local value in sync for pending-selection guards.
    value = option;
    active = option;
    // console.log('[BG] selectBackgroundHandler called with:', option);
    const selectedBackground = await fromUuid(option);
    if (!isCurrent()) return;
    // console.log('[BG] selectBackgroundHandler selectedBackground:', selectedBackground);
    $background = selectedBackground;
    await tick();
    if (!isCurrent()) return;
    await importAdvancements();
    if (!isCurrent()) return;

    // Use the selected document directly — reactive `html` can still reflect the prior background.
    const descriptionHtml = selectedBackground?.system?.description?.value || "";
    const nextRichHTML = await illuminatedDescription(descriptionHtml, selectedBackground);
    if (!isCurrent()) return;

    richHTML = nextRichHTML;
    Hooks.call('gas.richhtmlReady', richHTML);
  };


  const openCustomBackgroundForm = () => {
    customFormOpen = true;
  };

  const closeCustomBackgroundForm = () => {
    customFormOpen = false;
  };

  const handleCustomBackgroundCreated = async (created) => {
    loadBackgroundDefinitions();
    customFormOpen = false;
    if (created?.uuid) await selectBackgroundHandler(created.uuid);
  };

  onMount(async () => {
    loadBackgroundDefinitions();
    // console.log('[BG] onMount, $background:', $background);
    let backgroundUuid = null;
    if (isSelectionAutomationEnabled()) {
      backgroundUuid = getSelectionAutomationValue('background');
    } else {
      backgroundUuid = $background?.uuid;
    }
    // console.log('[BG] onMount, backgroundUuid:', backgroundUuid);
    if (backgroundUuid) {
      await selectBackgroundHandler(backgroundUuid);
    }
  });

  $: if (advancementArray.length) {
    importAdvancements();
  }

</script>

<template lang="pug">
StandardTabLayout(title="{tabTitle}" showTitle="{true}" tabName="background" singlePanel="{singlePanel}" contentClass="{singlePanel ? 'class-tab-single-panel' : ''}")
  div(slot="left")
    .flexrow
      .flex0.required(class="{$background ? '' : 'active'}") *
      .flex3
        IconSelect.icon-select({options} {active} {placeHolder} groupBy="{['sourceBook','packLabel']}" handler="{selectBackgroundHandler}" id="background-select" bind:value disabled="{isDisabled}")
    +if("canCreateCustomBackground && !customFormOpen")
      .flexrow.mt-xs
        button.gold-button(type="button" on:click!="{openCustomBackgroundForm}") {t('Tabs.Background.Custom.Open')}
    +if("canCreateCustomBackground && customFormOpen")
      CustomBackgroundForm(disabled="{isDisabled}" onCreated="{handleCustomBackgroundCreated}" onCancel="{closeCustomBackgroundForm}")
    +if("canRenderTwoPanels")
      +if("!$readOnlyTabs.includes('background')")
        .flexrow.mb-xs
          .flex2.left
            TJSSelect(options="{levelOptions}" store="{level}" on:change="{importAdvancements}" styles="{selectStyles}")
      h2.left {t('Advancements')}
      AdvancementIconList(advancements="{advancementArray}" components="{advancementComponents}")
    +if("singlePanel && value")
      RichDescription(html="{richHTML}")
  div(slot="right")
    RichDescription(html="{richHTML}")
</template>

<style lang="sass">
  @import "../../../../../styles/Mixins.sass"

  :global(.icon-select)
    position: relative

  .gold-button
    @include gold-button(pointer)
    width: 100%
    padding: 0.4rem 0.75rem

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
