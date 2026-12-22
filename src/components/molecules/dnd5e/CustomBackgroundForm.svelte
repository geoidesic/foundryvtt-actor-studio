<script>
  import { onMount } from "svelte";
  import { localize as t } from "~/src/helpers/Utility";
  import {
    CUSTOM_BACKGROUND_ABILITIES,
    createCustomBackground,
    getOriginFeatOptions,
    getSkillOptions,
    getToolOptions,
    validateCustomBackground,
  } from "~/src/helpers/customBackground.js";

  export let disabled = false;
  export let onCreated = async () => {};
  export let onCancel = () => {};

  let name = "";
  let abilities = [];
  let featUuid = "";
  let skillA = "";
  let skillB = "";
  let tool = "";
  let originFeats = [];
  let skillOptions = [];
  let toolOptions = [];
  let loading = true;
  let creating = false;
  let loadError = "";

  $: selectedFeat = originFeats.find((feat) => feat.value === featUuid) || null;
  $: selectedTool = toolOptions.find((entry) => entry.value === tool) || null;
  $: form = {
    name,
    abilities,
    featUuid,
    featName: selectedFeat?.label || "",
    featImg: selectedFeat?.img || "",
    skills: [skillA, skillB].filter(Boolean),
    tool,
    toolLabel: selectedTool?.label || tool,
  };
  $: validation = validateCustomBackground(form);
  $: canCreate = validation.valid && !creating && !disabled && !loading;

  function toggleAbility(ability) {
    if (disabled || creating) return;
    if (abilities.includes(ability)) {
      abilities = abilities.filter((entry) => entry !== ability);
      return;
    }
    if (abilities.length >= 3) return;
    abilities = [...abilities, ability];
  }

  function abilityChoiceDisabled(ability) {
    return disabled || creating || (!abilities.includes(ability) && abilities.length >= 3);
  }

  function skillTaken(skillValue, otherSkill) {
    return skillValue === otherSkill;
  }

  function abilityLabel(ability) {
    const config = CONFIG?.DND5E?.abilities?.[ability];
    if (!config) return ability;
    return typeof config === "string" ? config : (config.label || ability);
  }

  async function handleCreate() {
    if (!canCreate) return;
    creating = true;
    try {
      const created = await createCustomBackground(form);
      await onCreated(created);
    } catch (error) {
      ui.notifications?.error(error?.message || t("Tabs.Background.Custom.CreateFailed"));
    } finally {
      creating = false;
    }
  }

  onMount(async () => {
    try {
      skillOptions = getSkillOptions();
      const [feats, tools] = await Promise.all([getOriginFeatOptions(), getToolOptions()]);
      originFeats = feats;
      toolOptions = tools;
      if (!originFeats.length) loadError = t("Tabs.Background.Custom.NoOriginFeats");
      if (!toolOptions.length) loadError = t("Tabs.Background.Custom.NoTools");
    } catch (error) {
      loadError = error?.message || t("Tabs.Background.Custom.LoadFailed");
    } finally {
      loading = false;
    }
  });
</script>

<template lang="pug">
.custom-background-form
  h3.left {t('Tabs.Background.Custom.FormTitle')}
  +if("loadError")
    p.hint {loadError}
  +if("loading")
    p.hint {t('Tabs.Background.Custom.Loading')}
  +if("!loading")
    .flexcol
      label.flexcol
        span {t('Tabs.Background.Custom.Name')}
        input(type="text" bind:value="{name}" disabled="{disabled || creating}")
      .ability-block
        span {t('Tabs.Background.Custom.Abilities')}
        .flexrow.ability-row
          +each("CUSTOM_BACKGROUND_ABILITIES as ability")
            label.flexrow.ability-choice
              input(
                type="checkbox"
                checked="{abilities.includes(ability)}"
                disabled="{abilityChoiceDisabled(ability)}"
                on:change!="{() => toggleAbility(ability)}"
              )
              span {abilityLabel(ability)}
      label.flexcol
        span {t('Tabs.Background.Custom.Feat')}
        select(bind:value="{featUuid}" disabled="{disabled || creating}")
          option(value="") {t('Tabs.Background.Custom.FeatPlaceholder')}
          +each("originFeats as feat")
            option(value="{feat.value}") {feat.label}
      .flexrow
        label.flexcol.flex1
          span {t('Tabs.Background.Custom.SkillA')}
          select(bind:value="{skillA}" disabled="{disabled || creating}")
            option(value="") {t('Tabs.Background.Custom.SkillPlaceholder')}
            +each("skillOptions as skill")
              option(value="{skill.value}" disabled="{skillTaken(skill.value, skillB)}") {skill.label}
        label.flexcol.flex1
          span {t('Tabs.Background.Custom.SkillB')}
          select(bind:value="{skillB}" disabled="{disabled || creating}")
            option(value="") {t('Tabs.Background.Custom.SkillPlaceholder')}
            +each("skillOptions as skill")
              option(value="{skill.value}" disabled="{skillTaken(skill.value, skillA)}") {skill.label}
      label.flexcol
        span {t('Tabs.Background.Custom.Tool')}
        select(bind:value="{tool}" disabled="{disabled || creating}")
          option(value="") {t('Tabs.Background.Custom.ToolPlaceholder')}
          +each("toolOptions as toolOption")
            option(value="{toolOption.value}") {toolOption.label}
      p.hint {t('Tabs.Background.Custom.GoldHint')}
      .flexrow
        button(type="button" on:click!="{handleCreate}" disabled="{!canCreate}") {t('Tabs.Background.Custom.Create')}
        button(type="button" on:click!="{onCancel}" disabled="{creating}") {t('Cancel')}
</template>

<style lang="sass">
  .custom-background-form
    margin-top: 0.75rem
    padding: 0.5rem 0

    h3
      margin: 0 0 0.5rem 0

    label.flexcol
      gap: 0.2rem
      min-width: 0

    .ability-row
      flex-wrap: wrap
      gap: 0.4rem
      margin-top: 0.25rem

    .ability-choice
      align-items: center
      gap: 0.25rem
      min-width: 0
      flex: 0 0 auto

    .hint
      font-size: 0.85rem
      opacity: 0.85

    button
      cursor: pointer
</style>
