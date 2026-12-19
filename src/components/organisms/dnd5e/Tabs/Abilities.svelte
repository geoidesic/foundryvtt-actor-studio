<script>
  import SvelteSelect from "svelte-select";
  import {
    extractMapIteratorObjectProperties,
    getPackFolders,
    getRules
  } from "~/src/helpers/Utility";
  import { getContext, onDestroy, onMount, tick } from "svelte";
  import { get } from "svelte/store";
  import Tabs from "~/src/components/molecules/Tabs.svelte";
  import ManualEntry from "~/src/components/molecules/dnd5e/AbilityEntry/ManualEntry.svelte";
  import PointBuy from "~/src/components/molecules/dnd5e/AbilityEntry/PointBuy.svelte";
  import Roll from "~/src/components/molecules/dnd5e/AbilityEntry/Roll.svelte";
  import StandardArray from "~/src/components/molecules/dnd5e/AbilityEntry/StandardArray.svelte";
  import IconSelect from "~/src/components/molecules/select/IconSelect.svelte";
  import StandardTabLayout from "~/src/components/organisms/StandardTabLayout.svelte";
  import { localize as t, safeGetSetting } from "~/src/helpers/Utility";
  import { MODULE_ID } from "~/src/helpers/constants";
  import { abilityGenerationMethod, abilityRolls } from "~/src/stores/index";

  const isDisabled = getContext('isDisabled') || false;

  const actor = getContext("#doc");
  const ruleConfig = {
    journalId: "0AGfrwZRzSG0vNKb",
    pageId: "yuSwUFIjK31Mr3DI",
  };

  const importAdvancements = async () => {
    // window.GAS.log.d('options',options)
    for (const option of options) {
      try {
        const module = await import(`~/src/components/molecules/dnd5e/AbilityEntry/${option.type}.svelte`);
        advancementComponents[option.type] = module.default;
      } catch (error) {
        log.e(`Failed to load component for ${option.type}:`, error);
      }
    }
  };

  const selectHandler = async (option) => {
    active = option.value ?? option ?? null;
    await importAdvancements();
    tick();
    $abilityGenerationMethod = active;
    // window.GAS.log.d('option', option)
    // window.GAS.log.d('active', active)
    // window.GAS.log.d('abilityGenerationMethod', $abilityGenerationMethod)
  };
  

  let rules = "", active, value, placeHolder = t('Tabs.Abilities.AbilityGenerationMethod')

  $: actorObject = $actor.toObject();
  $: advancementComponents = {};
  $: richHTML = rules?.content || "";
  $: options = [
    {
      value: 1,
      label: t('Tabs.Abilities.ManualEntry'),
      type: "ManualEntry",
      setting: safeGetSetting(MODULE_ID, "allowManualInput", true),
    },
    {
      value: 2,
      label: t('Tabs.Abilities.PointBuy'),
      type: "PointBuy",
      setting: safeGetSetting(MODULE_ID, "allowPointBuy", '4d6kh3'),
    },
    {
      value: 3,
      label: t('Tabs.Abilities.Roll'),
      type: "Roll",
      setting: safeGetSetting(MODULE_ID, "allowRolling", false),
    },
    {
      value: 4,
      label: t('Tabs.Abilities.StandardArray'),
      type: "StandardArray",
      setting: safeGetSetting(MODULE_ID, "allowStandardArray", false),
    },
  ].filter((obj) => obj.setting);

  $: selectedAbilityOption = options.find((option) => option.value === $abilityGenerationMethod) || null;
  $: abilityModule = selectedAbilityOption ? advancementComponents[selectedAbilityOption.type] : null;

  function syncAbilityGenerationMethod() {
    if (!options.length) return;
    const current = get(abilityGenerationMethod);
    if (options.some((option) => option.value === current)) return;
    if (options.length === 1) {
      abilityGenerationMethod.set(options[0].value);
    } else if (current != null) {
      abilityGenerationMethod.set(null);
    }
  }

  onMount(async () => {
    syncAbilityGenerationMethod();
    rules = await getRules(ruleConfig);
    await tick();
    await importAdvancements();
  });

</script>

<template lang="pug">
StandardTabLayout(
  title="{t('Tabs.Abilities.Title')}"
  showTitle="{true}"
  tabName="abilities"
)
  div(slot="left")
    h2.left {t('Tabs.Abilities.HowCalculated')}
    +if("options.length > 1")
      IconSelect.icon-select({options} {active} {placeHolder} handler="{selectHandler}" id="ability-generation-method-select" bind:value="{$abilityGenerationMethod}" disabled="{isDisabled}")
      +else()
        ol.properties-list
          +each("options as option")
            li {option.label}
    +if("$abilityGenerationMethod")
      .relative
        svelte:component(this="{abilityModule}")
  div(slot="right") {@html richHTML}
</template>

<style lang="sass" scoped>
:global(.icon-select)
  position: relative


</style>
