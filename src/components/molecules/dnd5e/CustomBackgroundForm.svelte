<script>
  import { onMount } from "svelte";
  import { localize as t } from "~/src/helpers/Utility";
  import IconSelect from "~/src/components/molecules/select/IconSelect.svelte";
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

  const featPlaceholder = t("Tabs.Background.Custom.FeatPlaceholder");
  const skillPlaceholder = t("Tabs.Background.Custom.SkillPlaceholder");
  const toolPlaceholder = t("Tabs.Background.Custom.ToolPlaceholder");

  $: selectedFeat = originFeats.find((feat) => feat.value === featUuid) || null;
  $: selectedTool = toolOptions.find((entry) => entry.value === tool) || null;
  $: formDisabled = disabled || creating;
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
  $: createDisabled = !canCreate;
  $: skillAOptions = skillOptions.filter((skill) => skill.value !== skillB);
  $: skillBOptions = skillOptions.filter((skill) => skill.value !== skillA);

  function toggleAbility(ability) {
    if (formDisabled) return;
    if (abilities.includes(ability)) {
      abilities = abilities.filter((entry) => entry !== ability);
      return;
    }
    if (abilities.length >= 3) return;
    abilities = [...abilities, ability];
  }

  function abilityChoiceDisabled(ability, selectedAbilities, locked) {
    return locked || (!selectedAbilities.includes(ability) && selectedAbilities.length >= 3);
  }

  function abilityLabel(ability) {
    const config = CONFIG?.DND5E?.abilities?.[ability];
    if (!config) return ability;
    return typeof config === "string" ? config : (config.label || ability);
  }

  function selectFeat(value) {
    featUuid = value;
    return true;
  }

  function selectSkillA(value) {
    skillA = value;
    return true;
  }

  function selectSkillB(value) {
    skillB = value;
    return true;
  }

  function selectTool(value) {
    tool = value;
    return true;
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
    .flexcol.form-fields
      label.flexcol
        span.field-label {t('Tabs.Background.Custom.Name')}
        input.gas-text-input(type="text" bind:value="{name}" disabled="{formDisabled}")
      .ability-block
        span.field-label {t('Tabs.Background.Custom.Abilities')}
        .flexrow.ability-row
          +each("CUSTOM_BACKGROUND_ABILITIES as ability")
            button.ability-choice(
              type="button"
              class:selected="{abilities.includes(ability)}"
              disabled="{abilityChoiceDisabled(ability, abilities, formDisabled)}"
              on:click!="{() => toggleAbility(ability)}"
            ) {abilityLabel(ability)}
      label.flexcol
        span.field-label {t('Tabs.Background.Custom.Feat')}
        IconSelect.icon-select(
          options="{originFeats}"
          placeHolder="{featPlaceholder}"
          handler="{selectFeat}"
          id="custom-background-feat-select"
          bind:value="{featUuid}"
          disabled="{formDisabled}"
          truncateWidth="{40}"
        )
      .flexrow.skill-row
        label.flexcol.flex1
          span.field-label {t('Tabs.Background.Custom.SkillA')}
          IconSelect.icon-select(
            options="{skillAOptions}"
            placeHolder="{skillPlaceholder}"
            handler="{selectSkillA}"
            id="custom-background-skill-a-select"
            bind:value="{skillA}"
            disabled="{formDisabled}"
            noImg="{true}"
            truncateWidth="{28}"
          )
        label.flexcol.flex1
          span.field-label {t('Tabs.Background.Custom.SkillB')}
          IconSelect.icon-select(
            options="{skillBOptions}"
            placeHolder="{skillPlaceholder}"
            handler="{selectSkillB}"
            id="custom-background-skill-b-select"
            bind:value="{skillB}"
            disabled="{formDisabled}"
            noImg="{true}"
            truncateWidth="{28}"
          )
      label.flexcol
        span.field-label {t('Tabs.Background.Custom.Tool')}
        IconSelect.icon-select(
          options="{toolOptions}"
          placeHolder="{toolPlaceholder}"
          handler="{selectTool}"
          id="custom-background-tool-select"
          bind:value="{tool}"
          disabled="{formDisabled}"
          noImg="{true}"
          truncateWidth="{40}"
        )
      p.hint {t('Tabs.Background.Custom.GoldHint')}
      .flexrow.form-actions
        button.gold-button(type="button" on:click!="{handleCreate}" disabled="{createDisabled}") {t('Tabs.Background.Custom.Create')}
        button.gold-button(type="button" on:click!="{onCancel}" disabled="{creating}") {t('Cancel')}
</template>

<style lang="sass">
  @import "../../../../styles/Mixins.sass"

  .custom-background-form
    margin-top: 0.75rem
    padding: 0.5rem 0

    h3
      margin: 0 0 0.5rem 0

    .form-fields
      gap: 0.55rem

    label.flexcol
      gap: 0.2rem
      min-width: 0

    .field-label
      color: var(--dnd5e-color-gold, #b59e54)
      font-size: 0.85rem

    .gas-text-input
      width: 100%
      min-height: var(--tjs-select-height, 32px)
      padding: 0.35rem 0.5rem
      background-color: var(--gas-input-background, #2e2e2e)
      color: var(--gas-color-text, #fff)
      border: 1px solid var(--gas-input-border, #555)
      border-radius: var(--tjs-select-border-radius, 0.25rem)
      box-sizing: border-box

      &:focus
        outline: none
        border-color: var(--dnd5e-color-gold, #b59e54)

    :global(.icon-select)
      position: relative
      display: block
      width: 100%

    :global(.icon-select .selected-option)
      width: 100%
      box-sizing: border-box

    .ability-row
      display: flex
      flex-wrap: wrap
      align-items: center
      gap: 0.35rem
      margin-top: 0.25rem

    .ability-choice
      @include gold-button(pointer)
      flex: 0 0 auto !important
      width: auto !important
      min-width: 0
      padding: 0.25rem 0.55rem
      margin: 0

      &.selected
        border-color: var(--dnd5e-color-gold, #b59e54)
        color: #fff
        background: #1a1a1a

      &:disabled
        opacity: 0.45
        cursor: not-allowed

    .skill-row
      gap: 0.5rem

    .hint
      font-size: 0.85rem
      opacity: 0.85
      margin: 0.15rem 0 0 0

    .form-actions
      gap: 0.5rem
      margin-top: 0.25rem

    .gold-button
      @include gold-button(pointer)
      flex: 1 1 0
      width: auto
      padding: 0.4rem 0.75rem

      &:disabled
        opacity: 0.45
        cursor: not-allowed

  :global(#foundryvtt-actor-studio-pc-sheet.theme-dark .custom-background-form input.gas-text-input[type="text"])
    background-color: #000 !important
    color: var(--dnd5e-color-gold, #b59e54) !important
    border-color: #000 !important
</style>
