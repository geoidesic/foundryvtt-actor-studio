<script>
  import { ApplicationShell }   from '@typhonjs-fvtt/runtime/svelte/component/application';
  import { setContext, getContext, onMount, onDestroy } from "svelte";
  import { characterClass, characterSubClass, resetStores, tabs, isLevelUp, levelUpTabs, activeTab, actorInGame, readOnlyTabs, getCoreCreationReadOnlyTabs, getCharacterCreationTabs } from "~/src/stores/index"
  import { goldRoll, startingWealthChoice } from "~/src/stores/storeDefinitions";
  import Tabs from "~/src/components/molecules/Tabs.svelte";
  import Footer from "~/src/components/molecules/Footer.svelte";
  import dnd5e from "~/config/systems/dnd5e.json"
  import Spells from "~/src/components/organisms/dnd5e/Tabs/Spells.svelte";
  import Equipment from "~/src/components/organisms/dnd5e/Tabs/Equipment.svelte";
  import { log, safeGetSetting } from '~/src/helpers/Utility';
  import { MODULE_ID } from "~/src/helpers/constants";
  import { getWorkflowFSM, resetWorkflowFSM, WORKFLOW_EVENTS } from '~/src/helpers/WorkflowStateMachine';
  import { getLevelUpFSM, levelUpFSMContext, LEVELUP_EVENTS } from '~/src/helpers/LevelUpStateMachine';
  import { observeFoundryBodyTheme } from '~/src/helpers/syncAppThemeFromFoundryBody';
  import { isIncompleteActorStudioCharacter, isWorldActor, resolveWorldActor } from '~/src/helpers/incompleteActor';
  import { resumeIncompleteActorStudio } from '~/src/helpers/resumeActorStudio';
  import { persistCurrentAdvancementProgress } from '~/src/helpers/advancementProgress';

  export let elementRoot; //- passed in by SvelteApplication
  export let documentStore; //- passed in by DocumentSheet.js where it attaches DocumentShell to the DOM body
  export let document; //- passed in by DocumentSheet.js where it attaches DocumentShell to the DOM body
  export let levelUp = false;
  export let resume = false;

  //- register hooks
  // console.log('[PCAPP] Registering gas.close hook (once)');
  console.warn('[GAS_CLOSE_TRACE_CONSOLE] Registering gas.close hook in PCAppShell', {
    levelUp,
    hookType: 'once'
  });
  Hooks.once("gas.close", gasClose);
  // console.log('[PCAPP] Registering gas.equipmentSelection hook (persistent)');
  Hooks.on("gas.equipmentSelection", handleEquipmentSelection);
  Hooks.on("gas.choosingStartingWealth", handleStartingWealthChoice);
  

  setContext("#doc", documentStore);

  const application = getContext('#external').application;
  
  // set initial active tab
  $activeTab = levelUp ? $levelUpTabs[0].id : $tabs[0].id

  $: {
    // console.log('[PCAPP] Reactive filteredTabs changed:', filteredTabs);
    // console.log('[PCAPP] Current activeTab:', $activeTab);
    // console.log('[PCAPP] Tab with id "equipment" exists:', filteredTabs.find(t => t.id === 'equipment'));
  }

  $: filteredTabs = levelUp ? $levelUpTabs : $tabs

  // Get illumination settings
  const _illuminatedHeightRaw = safeGetSetting(MODULE_ID, 'illuminatedHeight', '100px');
  const illuminatedHeight = Number(String(_illuminatedHeightRaw).replace(/[a-zA-Z]/g, '')) + 'px';
  const _illuminatedWidthRaw = safeGetSetting(MODULE_ID, 'illuminatedWidth', '100px');
  const illuminatedWidth = Number(String(_illuminatedWidthRaw).replace(/[a-zA-Z]/g, '')) + 'px';

  $: stylesApp = {
    '--tjs-app-overflow': 'hidden',
    '--illuminated-initial-height': illuminatedHeight,
    '--illuminated-initial-width': illuminatedWidth
  };

  let disconnectFoundryTheme = () => {};

  onMount(async () => {
    console.warn('[GAS_CLOSE_TRACE_CONSOLE] PCAppShell mounted', {
      levelUp,
      hasApplication: !!application,
      actorIdFromDocumentStore: $documentStore?.id || null
    });

    // Mirror Foundry client theme onto app shell (required on TJS 0.2 for v12–v14).
    disconnectFoundryTheme = observeFoundryBodyTheme(elementRoot);

    if(levelUp) {
      // Initialize LevelUp workflow
      $actorInGame = $documentStore
      levelUpFSMContext.actor = $documentStore;
      
      // Initialize characterClass from the actor's class data if in level-up mode
      if ($actorInGame) {
        // Find the first class item in the actor's items
        const classItem = $actorInGame.items.find(item => item.type === "class");
        if (classItem) {
          // Set the characterClass store with the class item
          characterClass.set(classItem);
        }
      }
      
      // Start the LevelUp state machine
      const levelUpFSM = getLevelUpFSM();
      
      // Check current state and reset if needed
      const currentState = levelUpFSM.getCurrentState();
      window.GAS?.log?.d?.('[PCAPP] Current FSM state before starting level-up:', currentState);
      
      // Reset FSM to idle if it's in any state other than 'idle'
      if (currentState !== 'idle') {
        // window.GAS.log.d('[PCAPP] Resetting FSM from state:', currentState, 'to idle');
        levelUpFSM.handle(LEVELUP_EVENTS.RESET);
      }
      
      // Now start the level-up workflow
      levelUpFSM.handle(LEVELUP_EVENTS.START_LEVEL_UP);
      // window.GAS.log.d('[PCAPP] Started LevelUp workflow');
    } else {
      // Character creation workflow
      const characterCreationTabs = getCharacterCreationTabs();
      tabs.set(characterCreationTabs);
      activeTab.set(characterCreationTabs[0]?.id || 'abilities');
      getWorkflowFSM()

      const existingActor = resolveWorldActor($documentStore) || $documentStore;
      if (resume || (isWorldActor(existingActor) && isIncompleteActorStudioCharacter(existingActor))) {
        await resumeIncompleteActorStudio(existingActor);
      }
    }
    
    isLevelUp.set(levelUp);

    window.GAS?.log?.d?.(stylesApp)

    // window.GAS.log.d($isLevelUp)
  });

  onDestroy(() => {
    disconnectFoundryTheme();
    // console.log('[PCAPP] onDestroy called - cleaning up');
    // Don't reset stores here - let gasClose handle it
    // console.log('[PCAPP] Unregistering gas.close hook');
    Hooks.off("gas.close", gasClose);
    Hooks.off("gas.choosingStartingWealth", handleStartingWealthChoice);
    // console.log('[PCAPP] Unregistering gas.equipmentSelection hook');
    Hooks.off("gas.equipmentSelection", handleEquipmentSelection);
    // console.log('[PCAPP] onDestroy complete');
  });

  /**
   * Handle workflow state changes and update tabs accordingly
   */
  function handleWorkflowStateChange(state) {
    // console.log('[PCAPP] ====== handleWorkflowStateChange CALLED ======');
    // console.log('[PCAPP] New workflow state:', state);
    // console.log('[PCAPP] Current tabs:', $tabs);
    // console.log('[PCAPP] Current active tab:', $activeTab);

    // Remove Advancements tab when workflow moves past processing_advancements
    if (state !== 'processing_advancements' && state !== 'creating_character') {
      const hasAdvancementsTab = $tabs.find(x => x.id === "advancements");
      
      if (hasAdvancementsTab) {
        // console.log('[PCAPP] Removing advancements tab - workflow has moved past processing_advancements');
        tabs.update(t => {
          const filteredTabs = t.filter(x => x.id !== "advancements");
          console.log('[PCAPP] Tabs after removing advancements:', filteredTabs);
          return filteredTabs;
        });

        // If the active tab was advancements, switch to the first available tab
        if ($activeTab === "advancements") {
          const remainingTabs = $tabs.filter(x => x.id !== "advancements");
          if (remainingTabs.length > 0) {
            // console.log('[PCAPP] Setting active tab to:', remainingTabs[0].id);
            activeTab.set(remainingTabs[0].id);
          }
        }
      }
    }

    // Don't add tabs here - let the workflow state machine handle it
    // The workflow state machine has its own logic for adding spells/equipment/shop tabs
    // We only handle the removal of advancements tab here

    console.log('[PCAPP] ====== handleWorkflowStateChange COMPLETE ======');
  }

  async function gasClose() {
    // console.log('[PCAPP] ====== gasClose CALLED ======');
    const closeTraceId = `pcapp-close-${Date.now()}`;
    try {
      await persistCurrentAdvancementProgress();
    } catch (error) {
      window.GAS?.log?.w?.('[PCAPP] Failed to persist advancement progress on close', error);
    }
    console.warn(`[GAS_CLOSE_TRACE_CONSOLE] [${closeTraceId}] gasClose entered`, {
      levelUp,
      hasActorInGame: !!$actorInGame,
      actorId: $actorInGame?.id || null,
      hasApplication: !!application
    });
    window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER entered`, {
      hasActorInGame: !!$actorInGame,
      actorId: $actorInGame?.id || null,
      actorName: $actorInGame?.name || null,
      hasApplication: !!application
    });
    window.GAS?.log?.d?.('gas.close')
    window.GAS?.log?.d?.($actorInGame);
    
    // Only try to access actor sheet if actor exists
    if ($actorInGame) {
      // If the actor has a pending originalSheetClass flag, skip the render here and
      // let restorePendingActorSheetsAfterLevelUp() handle the close+_onSheetChange flow
      // (called by the level-up plugin's gas.close hook). This avoids a brief flash of
      // the intermediate dnd5e sheet before the Tidy5e (or other custom) sheet replaces it.
      const pendingRestore = $actorInGame.getFlag(MODULE_ID, 'originalSheetClass');
      if (pendingRestore === undefined || pendingRestore === null) {
        window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER before_sheet_render`, {
          hasSheet: !!$actorInGame?.sheet
        });
        try {
          window.GAS?.log?.d?.($actorInGame.sheet);
          $actorInGame.sheet.render(true);
          window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER after_sheet_render`);
        } catch (error) {
          window.GAS?.log?.e?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER sheet_render_error`, error);
        }
      } else {
        window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER skip_render_pending_restore`, {
          originalSheetClass: pendingRestore
        });
      }
    } else {
      window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER no_actor_skip_sheet_render`);
    }
    
    // console.log('[PCAPP] Resetting stores and workflow state machine');
    resetStores();
    
    // Always reset and recreate workflow FSM to prevent stale mid-workflow sessions.
    try {
      resetWorkflowFSM({ recreate: true });
    } catch (error) {
      console.warn('[PCAPP] Error during workflow reset:', error);
    }
    
    // Set flag to indicate we're closing from the gas hook
    if (application && typeof application.setClosingFromGasHook === 'function') {
      application.setClosingFromGasHook(true);
      window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER setClosingFromGasHook true`);
      // console.log('[PCAPP] setClosingFromGasHook called on application instance');
    } else {
      window.GAS?.log?.w?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER missing setClosingFromGasHook`, {
        hasApplication: !!application,
        hasClose: !!application?.close
      });
      // console.warn('[PCAPP] application.setClosingFromGasHook is not a function or application is undefined:', application);
      // Fallback: try to close directly if possible
      if (application && typeof application.close === 'function') {
        try {
          window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER fallback_before_application_close`);
          application.close();
          window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER fallback_after_application_close`);
        } catch (error) {
          window.GAS?.log?.e?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER fallback_application_close_error`, error);
        }
      }
    }
    try {
      window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER before_application_close`);
      console.warn(`[GAS_CLOSE_TRACE_CONSOLE] [${closeTraceId}] before application.close()`);
      application.close();
      window.GAS?.log?.d?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER after_application_close`);
      console.warn(`[GAS_CLOSE_TRACE_CONSOLE] [${closeTraceId}] after application.close()`);
    } catch (error) {
      window.GAS?.log?.e?.(`[GAS_CLOSE_TRACE] [${closeTraceId}] GAS_CLOSE_HANDLER application_close_error`, error);
      console.error(`[GAS_CLOSE_TRACE_CONSOLE] [${closeTraceId}] application.close() error`, error);
    }
    // console.log('[PCAPP] ====== gasClose COMPLETE ======');
  }

  /**
   * Handle starting wealth choice for 2014 rules
   */
  function handleStartingWealthChoice() {
    window.GAS?.log?.d?.('[PCAPP] handleStartingWealthChoice called');
    
    // Add wealth choice tab
    if(!$tabs.find(x => x.id === "wealth-choice")) {
      tabs.update(t => {
        const newTabs = [...t, { label: "Wealth", id: "wealth-choice", component: "StartingWealthChoice" }];
        window.GAS?.log?.d?.('[PCAPP] Added wealth choice tab:', newTabs);
        return newTabs;
      });
    }

    // Set active tab to wealth choice
    activeTab.set("wealth-choice");
    
    // Set read-only state for other tabs
    readOnlyTabs.set(getCoreCreationReadOnlyTabs());
  }

  /**
   * NB: this is called after advancements because some equipment selection
   * is dependent on the proficiencies selected
   * @todo: logic for those proficiency dependencies are not yet implemented
   */
  function handleEquipmentSelection() {
    // console.log('[PCAPP] ====== handleEquipmentSelection CALLED ======');
    // window.GAS.log.d('[PCAPP] handleEquipmentSelection called');
    // window.GAS.log.d('[PCAPP] Current tabs before update:', $tabs);
    
    // Determine tab label based on 2014 rules wealth choice
    let tabLabel = "Equipment";
    if (window.GAS.dnd5eRules === "2014" && $startingWealthChoice === "gold") {
      tabLabel = "Gold";
    }
    
    // Add Equipment tab
    if(!$tabs.find(x => x.id === "equipment")) {
      // console.log('[PCAPP] Adding equipment tab - tab does not exist');
      // window.GAS.log.d('[PCAPP] adding equipment tab')
      tabs.update(t => {
        const newTabs = [...t, { label: tabLabel, id: "equipment", component: "Equipment" }];
        // console.log('[PCAPP] New tabs after adding equipment:', newTabs);
        return newTabs;
      });
    } else {
      // Update existing tab label if it changed
      tabs.update(t => {
        const equipmentTab = t.find(x => x.id === "equipment");
        if (equipmentTab && equipmentTab.label !== tabLabel) {
          equipmentTab.label = tabLabel;
        }
        return t;
      });
    }

    // Note: Advancements tab removal is handled by handleWorkflowStateChange
    // Don't remove it here to avoid conflicts

    // Set active tab to equipment
    // console.log('[PCAPP] Setting active tab to equipment');
    activeTab.set("equipment");
    // console.log('[PCAPP] Active tab set to:', $activeTab);

    // Set read-only state for other tabs while preserving existing locked tabs (including wealth-choice)
    readOnlyTabs.update(ro => {
      const base = getCoreCreationReadOnlyTabs();
      const preserved = ro.includes("wealth-choice") ? ["wealth-choice"] : [];
      return Array.from(new Set([...base, ...preserved]));
    });
    
    // console.log('[PCAPP] ====== handleEquipmentSelection COMPLETE ======');
  }
  
  /**
   * Handle wealth choice confirmation from user
   */
  function handleWealthChoiceConfirm(event) {
    const { choice } = event.detail;
    window.GAS?.log?.d?.('[PCAPP] Wealth choice confirmed:', choice);
    
    // CRITICAL: Never reset gold roll once it's been rolled
    // Once rolled, the value is immutable for this character
    const hasAlreadyRolled = $goldRoll > 0;
    if (hasAlreadyRolled) {
      window.GAS?.log?.d?.('[PCAPP] Gold already rolled:', $goldRoll, '- preserving value (can only roll once)');
    }
    
    // Store the choice FIRST so that equipment tab setup uses the correct choice
    startingWealthChoice.set(choice);
    
    // Keep the wealth choice tab but make it readonly
    readOnlyTabs.update(ro => {
      if (!ro.includes("wealth-choice")) {
        return [...ro, "wealth-choice"];
      }
      return ro;
    });
    
    // Re-run equipment tab setup so the destination tab reflects the new choice and resets its state
    handleEquipmentSelection();
    
    // Trigger workflow FSM event
    const workflowFSM = getWorkflowFSM();
    workflowFSM.handle(WORKFLOW_EVENTS.WEALTH_CHOICE_MADE);
  }

  /**
   * Handle edit button click from Starting Wealth tab
   */
  function handleWealthChoiceEdit(event) {
    window.GAS?.log?.d?.('[PCAPP] Wealth choice edit requested');
    
    // Remove wealth-choice from readonly tabs
    readOnlyTabs.update(ro => {
      return ro.filter(tab => tab !== "wealth-choice");
    });
    
    // Remove downstream tabs that may no longer be appropriate (equipment/gold, shop, spells)
    tabs.update(t => {
      const filtered = t.filter(tab => tab.id !== 'equipment' && tab.id !== 'shop' && tab.id !== 'spells');
      window.GAS?.log?.d?.('[PCAPP] Removed equipment/gold/shop/spells tabs, remaining:', filtered);
      return filtered;
    });
    
    // Switch to wealth-choice tab
    activeTab.set('wealth-choice');
    
    // Transition state machine back to choosing_starting_wealth
    const workflowFSM = getWorkflowFSM();
    const currentState = workflowFSM.getCurrentState();
    window.GAS?.log?.d?.('[PCAPP] Current FSM state before reset:', currentState);
    
    // Reset the choice in the store
    startingWealthChoice.set(null);
    
    // Note: Don't reset goldRoll here - preserve it if already rolled (can only roll once)
  }

</script>

<!-- This is necessary for Svelte to generate accessors TRL can access for `elementRoot` -->
<svelte:options accessors={true}/>

<!-- ApplicationShell provides the popOut / application shell frame, header bar, content areas -->
<!-- ApplicationShell exports `elementRoot` which is the outer application shell element -->

<template lang="pug">
  ApplicationShell(bind:elementRoot bind:stylesApp)
    //- img(class="break-out" src="/modules/foundryvtt-actor-studio/assets/xmas-hat.webp" alt="icon")
    main
      section.a
        Tabs.gas-tabs( tabs="{filteredTabs}" bind:activeTab="{$activeTab}" on:confirm!="{handleWealthChoiceConfirm}" on:edit!="{handleWealthChoiceEdit}")

      section.b
        Footer

</template>



<style lang="sass">
:global(.application.GAS) 
  contain: unset !important

// ApplicationV2 (Foundry 13+) needs an explicit flex-height chain. The
// legacy Foundry 12 ApplicationWindow path intentionally does not receive
// these rules.
:global(.application.GAS.gas-v13-plus)
  > :global(.window-content)
    display: flex
    flex-direction: column
    height: 100%
    min-height: 0
    padding: 0
    overflow: hidden

main 
  display: flex
  flex-direction: column
  height: 100%
  min-height: 0
  overflow: hidden

section 
  padding: 0.5rem 0.2rem

.a
  flex: 1
  min-width: 200px
  min-height: 0
  overflow: hidden
  display: flex
  flex-direction: column

.b
  flex-shrink: 0

.break-out
  position: absolute
  height: 50px
  top: -27px
  left: -23px
  z-index: 4
  overflow: visible !important
  overflow-clip-margin: 30px
</style>