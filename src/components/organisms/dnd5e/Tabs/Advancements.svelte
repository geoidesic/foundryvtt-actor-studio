<script>
  import { onMount } from "svelte";
  import { dropItemOnCharacter, getAdvancementEntryCount } from "~/src/helpers/Utility";
  import { dropItemRegistry, isLevelUp, readOnlyTabs, getCoreCreationReadOnlyTabs } from "~/src/stores/index.js";
  import { getContext } from "svelte";

  const doc = getContext("#doc");

  $: currentDrops = $dropItemRegistry?.currentProcess || [];
  $: itemsWithoutAdvancements = currentDrops.filter(drop =>
    getAdvancementEntryCount(drop.itemData?.advancement) === 0
  );

  // $: console.log('currentDrops', currentDrops);
  // $: console.log('itemsWithoutAdvancements', itemsWithoutAdvancements);
  // $: console.log('$dropItemRegistry', $dropItemRegistry);
  //- for debugging purposes only
  // async function addAdvancement() {
  //   window.GAS.log.d("currentProcess", $dropItemRegistry.currentProcess);
  //   let item = await fromUuid(
  //     "Compendium.dnd5e.subclasses.Item.sprHbe7cRg9osTzf",
  //   );
  //   window.GAS.log.d("item", item);
  //   dropItemOnCharacter({
  //     actor: $doc,
  //     itemData: item,
  //     isLevelUp: $isLevelUp
  //   });
  // }
  
  onMount(() => {
    // window.GAS.log.d("Advancements tab mounted");
    Hooks.call("gas.captureAdvancement", true);

    // Freeze prior tabs: creation cores, or Level Up class/level selection.
    if ($isLevelUp) {
      readOnlyTabs.set(['level-up']);
    } else {
      readOnlyTabs.set(getCoreCreationReadOnlyTabs(true));
    }
  });
</script>

<template lang="pug">
.container
  //- button for debugging only
  //- button.btn.btn-primary.mt-sm(on:click="{addAdvancement}") Add Advancement
  .content
  +if('itemsWithoutAdvancements.length > 0')
    .warnings.p-2
      +each('itemsWithoutAdvancements as item')
        .warning.notification {item.itemData.name} has no advancements at this level.

</template>

<style lang="sass">
@import "../../../../../styles/Mixins.sass"
.content
  padding: 1rem
:global(#foundryvtt-actor-studio-pc-sheet .gas-advancements .window-header .window-title)
  display: none
:global(#foundryvtt-actor-studio-pc-sheet .gas-advancements .window-header .window-icon)
  display: none
:global(#foundryvtt-actor-studio-pc-sheet .gas-advancements .window-header .header-control)
  display: none

:global(.gas-advancements)
  display: inline
  text-align: left

:global(.gas-advancements .gas-advancement-guardrail-blocked),
:global(.gas-advancements button.gas-advancement-guardrail-blocked)
  color: #c23b3b !important
  text-decoration: line-through !important
  cursor: not-allowed !important
  opacity: 0.85

@keyframes gas-auto-skip-pulse
  0%
    transform: scale(1)
    filter: brightness(1)
  35%
    transform: scale(1.08)
    filter: brightness(1.35)
  100%
    transform: scale(1)
    filter: brightness(1)

:global(.gas-advancements button.gas-auto-skip-flash),
:global(.gas-advancements .gas-auto-skip-flash)
  animation: gas-auto-skip-pulse var(--gas-auto-skip-flash-ms, 450ms) ease-out
  outline: 2px solid var(--color-warm-2, #c9a227)
  outline-offset: 2px
  z-index: 2

@keyframes gas-complete-gold-glow
  0%, 100%
    box-shadow: 0 0 0.25rem 0 rgba(181, 158, 84, 0.35), 0 0 0.6rem 0 rgba(181, 158, 84, 0.2)
    filter: brightness(1)
  50%
    box-shadow: 0 0 0.75rem 0.15rem rgba(181, 158, 84, 0.85), 0 0 1.35rem 0.25rem rgba(201, 162, 39, 0.55)
    filter: brightness(1.15)

:global(.gas-advancements button[data-action="complete"]),
:global(.gas-advancements [data-action="complete"])
  animation: gas-complete-gold-glow 1.6s ease-in-out infinite
  outline: 1px solid var(--dnd5e-color-gold, #b59e54)
  outline-offset: 2px
  z-index: 2
  border-color: var(--dnd5e-color-gold, #b59e54)
  
:global(.gas-advancements nav)
  display: flex

:global(.gas-advancements .step h2)
  border: none

:global(.gas-advancements .step h4)
  border: none
  margin: 0

// Styling for trait slots and fighting style selections
:global(.gas-advancements .step ol.trait-slots)
  @include inset
  font-size: 1rem

:global(.gas-advancements .step ol.trait-slots li.trait-slot)
  margin: 2px 0
  align-items: center

:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .step ol.trait-slots),
:global(.theme-dark #foundryvtt-actor-studio-pc-sheet .gas-advancements .step ol.trait-slots)
  border: 1px solid var(--dnd5e-color-gold)

:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .window-content .item-controls)
  align-items: stretch !important
  padding: none

:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .step ul li)
  border: none
:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .dnd5e2 .items-section .items-header h4)
  padding: 0.5rem
:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .dnd5e2 .card)
  background: none
:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .window-content button)
  background: rgba(0,0,0, 9)
  font-size: var(--font-size-16)
  color: var(--dnd5e-color-gold)
:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .window-content)
  background: url("../modules/foundryvtt-actor-studio/assets/black-parchment.webp") repeat
:global(.gas-advancements .step ol.trait-slots li.trait-slot label)
  display: flex
  align-items: center
  position: relative
  padding-left: 30px  /* Make room for the checkbox */

:global(.gas-advancements .step ol.trait-slots li.trait-slot label::before)
  content: url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="20" fill="currentColor" height="20" viewBox="0 0 24 24"><path d="M9 16.17l-3.5-3.5 1.17-1.17L9 13.83l6.33-6.33L16.5 8.5 9 16.17zM5 5v14h14V5H5z"/></svg>') /* SVG icon */
  position: absolute
  left: 0
  top: 50%
  transform: translateY(-35%) scale(1.5)
  margin-right: 5px

// Dark theme override for checkbox visibility
:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .step ol.trait-slots li.trait-slot label::before),
:global(.theme-dark #foundryvtt-actor-studio-pc-sheet .gas-advancements .step ol.trait-slots li.trait-slot label::before)
  content: url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="20" fill="%23ffffff" height="20" viewBox="0 0 24 24"><path d="M9 16.17l-3.5-3.5 1.17-1.17L9 13.83l6.33-6.33L16.5 8.5 9 16.17zM5 5v14h14V5H5z"/></svg>') /* White SVG for dark theme */

:global(.gas-advancements .step ol.trait-slots li.trait-slot a)
  text-align: right

// General styling for all lists in advancements
:global(.gas-advancements .step ul)
  padding: 0

:global(.gas-advancements .step .pill-lg)
  margin: 0.5rem 0
  border: 1px solid var(--dnd5e-color-gold)
  padding: 0.5rem 1rem
  cursor: pointer
  background-color: #000
  border-radius: var(--border-radius)
  color: var(--dnd5e-color-gold)
  display: flex
  justify-content: space-between
  align-items: center
  
:global(.gas-advancements .step .pill-lg img)
  max-height: 30px
:global(.gas-advancements .step .pill-lg[data-action="browse"]:after)
  content: ">"

// Fighting style specific styles
:global(.gas-advancements form[data-type="ItemChoice"] ol),
:global(.gas-advancements .advancement[data-type="ItemChoice"] ul.icon-list)
  @include inset
  font-size: 1rem
  padding: 0
  margin: 0
  list-style-type: none

:global(.gas-advancements form[data-type="ItemChoice"] li),
:global(.gas-advancements .advancement[data-type="ItemChoice"] ul.icon-list li)
  display: flex
  align-items: center
  margin: 2px 0
  padding: 0
  border: 1px solid #ccc
  border-radius: 4px
  height: 30px
  overflow: hidden

:global(.gas-advancements .advancement[data-type="ItemChoice"] ul.icon-list li .flexrow)
  display: flex
  align-items: center
  width: 100%
  height: 100%

:global(.gas-advancements form[data-type="ItemChoice"] li label),
:global(.gas-advancements .advancement[data-type="ItemChoice"] ul.icon-list li .flex2)
  display: flex
  align-items: center
  padding: 0 8px
  flex-grow: 1
  height: 100%
  font-size: 0.9rem

:global(.gas-advancements form[data-type="ItemChoice"] li input[type="radio"]),
:global(.gas-advancements form[data-type="ItemChoice"] li input[type="checkbox"])
  margin-right: 8px

:global(.gas-advancements form[data-type="ItemChoice"] .item-image),
:global(.gas-advancements .advancement[data-type="ItemChoice"] .image img.icon)
  width: 30px
  height: 30px
  margin-right: 8px
  object-fit: cover
  background-size: cover
  background-position: center
  background-repeat: no-repeat

:global(.gas-advancements form[data-type="ItemChoice"] .choice-hint),
:global(.gas-advancements .advancement[data-type="ItemChoice"] .hint)
  font-style: italic
  font-size: 0.9em
  margin: 4px 0
  padding-left: 5px

:global(.gas-advancements .advancement[data-type="ItemChoice"] .flexrow)
  display: flex
  align-items: center
  margin-bottom: 4px

:global(.gas-advancements .advancement[data-type="ItemChoice"] h3)
  margin: 0
  padding: 0
  font-size: 1rem

:global(.gas-advancements .advancement[data-type="ItemChoice"] ul.icon-list)
  margin-top: 4px
  
:global(.gas-advancements .advancement[data-type="ItemChoice"] .flex0.image)
  flex: 0 0 30px
  height: 30px
  display: flex
  align-items: center
  justify-content: center

:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements form[data-type="ItemChoice"] .drop-target .item-name),
:global(.theme-dark #foundryvtt-actor-studio-pc-sheet .gas-advancements form[data-type="ItemChoice"] .drop-target .item-name)
  background: black
  border: 1px solid var(--dnd5e-color-gold)
  margin-bottom: 0.3rem
:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .item-name),
:global(.theme-dark #foundryvtt-actor-studio-pc-sheet .gas-advancements .item-name)
  border: 1px solid var(--dnd5e-color-gold)
  background: black
:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .item-name h4 a),
:global(.theme-dark #foundryvtt-actor-studio-pc-sheet .gas-advancements .item-name h4 a)
  color: var(--dnd5e-color-gold)


:global(.gas-advancements .header-button.control.close)
  display: none

// Ability scores styling
:global(.gas-advancements .step ul.ability-scores li)
  @include inset(var(--color-border-light), 0.2rem)
  display: flex
  gap: 0.5rem
  align-items: center
  font-size: 1rem

:global(.gas-advancements .step ul.ability-scores li label)
  flex-grow: 1

:global(.gas-advancements .step ul.ability-scores li input)
  width: 40px
  text-align: center

:global(.gas-advancements .step ul.ability-scores li a)
  text-align: right

:global(.gas-advancements .step ul.ability-scores li .delta)
  min-width: 35px

:global(.gas-advancements .step ul li)
  border: 1px solid #ccc
  padding: 0
  margin: 0.6rem 0
  list-style-type: none

  :global(.gas-advancements flexrow)
    display: flex
    align-items: center

:global(.gas-advancements form[data-type="ItemGrant"])
  min-height: 20px
  padding: 0

:global(.gas-advancements form[data-type="ItemGrant"] .item-name)
  @include inset
  font-size: 1.5rem
  margin: 0.5rem 0
  border-radius: 4px

:global(.gas-advancements form[data-type="ItemGrant"] .item-name h4)
  padding: 0
  margin: 0

:global(.gas-advancements form[data-type="ItemGrant"] .item-name label)
  padding: 0
  margin: 6px 0 0 0

:global(.gas-advancements form[data-type="ItemGrant"] .item-image)
  height: 40px
  width: 40px
  max-width: 40px
  margin-right: 8px 
  background-size: contain
  background-repeat: no-repeat
  flex: 0
  min-width: 40px

:global(.gas-advancements form[data-type="ItemChoice"] .drop-target .item-name)
  @include inset
  font-size: 1.5rem

:global(.gas-advancements form[data-type="ItemChoice"] .drop-target .item-name label)
  padding: 0
  margin: 6px 0 0 0

:global(.gas-advancements form[data-type="ItemChoice"] .drop-target .item-image)
  height: 40px
  width: 40px
  background-size: contain
  background-repeat: no-repeat
  flex: 0
  min-width: 40px
  
:global(.gas-advancements form[data-type="ItemChoice"] .drop-target input[type="checkbox"])
  text-align: right
  margin-right: 0.5rem

// #306: spell ItemChoice picks move to Spells tab when enableSpellSelection is on
// (creation and Level Up). Keep ability select; empty "No Replacement" uses
// gas-item-choice-no-replace-targets below.
:global(.gas-advancements form.gas-spell-choice-delegated .items-section),
:global(.gas-advancements form.gas-spell-choice-delegated .pill-lg[data-action="browse"]),
:global(.gas-advancements form.gas-spell-choice-delegated [data-action="browse"]),
:global(.gas-advancements form.gas-spell-choice-delegated [data-action="delete"]),
:global(.gas-advancements form.gas-spell-choice-delegated [data-action="deleteItem"]),
:global(.gas-advancements form.gas-spell-choice-delegated .drop-target),
:global(.gas-advancements form.gas-spell-choice-delegated ul.icon-list)
  display: none !important

:global(.gas-advancements form.gas-spell-choice-delegated .gas-spell-choice-delegated-notice)
  margin: 0.75rem 0
  opacity: 0.9
  font-style: italic

// Lone "No Replacement" with no usable prior-item radios (first pick, or #306).
:global(.gas-advancements form.gas-item-choice-no-replace-targets .form-group:has(input[name="replace"])),
:global(.gas-advancements form.gas-item-choice-no-replace-targets .item-name:has(input[name="replace"][value=""])),
:global(.gas-advancements form.gas-item-choice-no-replace-targets fieldset:has(input[name="replace"]):not(:has([name="ability"])))
  display: none !important

// #219: subclass pick moves to Class / Level Up when already selected there.
// Hide browse/delete controls for both ApplicationV1 (5.x) and ApplicationV2 (6.x) SubclassFlow.
:global(.gas-advancements form.gas-subclass-delegated .pill-lg),
:global(.gas-advancements form.gas-subclass-delegated [data-action="browse"]),
:global(.gas-advancements form.gas-subclass-delegated [data-action="delete"]),
:global(.gas-advancements form.gas-subclass-delegated [data-action="deleteItem"]),
:global(.gas-advancements form.gas-subclass-delegated .drop-target)
  display: none !important

:global(.gas-advancements form.gas-subclass-delegated .gas-subclass-delegated-notice)
  margin: 0.75rem 0
  opacity: 0.9
  font-style: italic

:global(.gas-advancements form[data-type="AbilityScoreImprovement"] .ability-scores li)
  display: grid
  grid-template: "label label label" "minus value plus" "minus delta plus"
  align-items: center

:global(.gas-advancements form[data-type="AbilityScoreImprovement"] .ability-scores li input)
  width: unset
  text-align: unset
  padding-left: 0.6rem

:global(.step form[data-type="HitPoints"] .rolls)
    display: grid
    grid-template-columns: 50% 1fr 1fr
    align-items: center
    gap: 2px

:global(.gas-advancements .gas-header)
  border-bottom: 1px solid var(--color-border-light)
  
:global(.gas-advancements .gas-content)
  padding: 0.5rem

:global(.warning.notification)
  background: rgba(var(--color-warning-rgb), 0.1)
  border: 1px solid var(--color-warning)
  border-radius: 4px
  padding: 0.5rem
  margin-bottom: 0.5rem

:global(.gas-advancements .header-control)
  display: none

:global(.gas-advancements .dnd5e.advancement select)
  color: unset

:global(.gas-advancements .window-header h2)
  margin: 0.2rem 0

:global(#foundryvtt-actor-studio-pc-sheet.theme-dark .gas-advancements .content-link),
:global(.theme-dark #foundryvtt-actor-studio-pc-sheet .gas-advancements .content-link)
  color: var(--dnd5e-color-gold)

.warnings
  margin-top: 1rem
</style>
