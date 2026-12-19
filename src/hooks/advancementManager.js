import { get } from 'svelte/store';
import { MODULE_ID } from '~/src/helpers/constants';
import { bringActorStudioToFront, safeGetSetting } from '~/src/helpers/Utility';
import { tabs, activeTab, dropItemRegistry, isLevelUp, levelUpTabs } from '~/src/stores/index.js';
import {
  maybeRestoreAdvancementProgress,
  persistAdvancementProgress,
  bindAdvancementProgressPersistence,
  managerBelongsToDrop,
} from '~/src/helpers/advancementProgress';

// Helper to check if we're on first step based on version
const isFirstAdvancementStep = (app) => {
  const version = window.GAS.dnd5eVersion;
  if (version >= 4) {
    return app.steps?.[0] === app.step;
  }
  return app._stepIndex === 0;
};


export const renderAdvancementManager = async (app, html, data) => {

  // Check if the Actor Studio application is currently open by looking for its specific DOM element
  const currentProcess = get(dropItemRegistry.currentProcess)
  const levelUpMode = get(isLevelUp) === true;
  const isCurrentProcessApp = Boolean(currentProcess?.app?.id && app?.id && currentProcess.app.id === app.id);
  const actorStudioOpen = Boolean(document.querySelector('#foundryvtt-actor-studio-pc-sheet'));
  const shouldCaptureRender = Boolean(currentProcess?.id) && (
    isFirstAdvancementStep(app) || levelUpMode || isCurrentProcessApp || actorStudioOpen
  );
  
  if (shouldCaptureRender) {
    const appElement = $('#foundryvtt-actor-studio-pc-sheet');
    if (appElement.length) {
      const disableAdvancementCapture = safeGetSetting(MODULE_ID, 'disableAdvancementCapture', false);
      if(disableAdvancementCapture) {
        return;
      }
      // A later origin manager can render while the current drop is still open.
      // Do not let that window replace the in-progress process or its saved step.
      if (!managerBelongsToDrop(app, currentProcess.id)) {
        window.GAS?.log?.d?.('[renderAdvancementManager] Ignoring manager that does not belong to current drop', {
          dropId: currentProcess.id,
          appId: app?.id
        });
        return;
      }
      dropItemRegistry.updateCurrentProcess({ app, html, data })
      app._gasDropId = currentProcess.id;
      try {
        await maybeRestoreAdvancementProgress(app);
      } catch (error) {
        window.GAS?.log?.w?.('[renderAdvancementManager] Failed to restore advancement progress', error);
      }
      try {
        await persistAdvancementProgress(app, currentProcess.id);
      } catch (error) {
        window.GAS?.log?.w?.('[renderAdvancementManager] Failed to persist advancement progress', error);
      }
      bindAdvancementProgressPersistence(app);
      
      // Set the global advancement manager for feat selection
      // Try to get flows from various possible locations
      let flows = app.flows || app._flows || app.advancementFlows;
      window.GAS.advancementManager = { app, flows };
      window.GAS.log.d('[renderAdvancementManager] Set global advancementManager with flows:', flows);
      bringActorStudioToFront();
      
      const advancementsTab = get(isLevelUp) ? get(levelUpTabs).find(x => x.id === "advancements") : get(tabs).find(x => x.id === "advancements");
      // Always recapture on each render cycle so per-step UI corrections run for every advancement.
      Hooks.call("gas.captureAdvancement");
      bringActorStudioToFront();

      if (!advancementsTab) {
        window.GAS.log.i('Advancements tab not found, adding it to the tabs')
        // @why,- add the advancements tab to the store, which will trigger it's component to render, which will in turn call gas.captureAdvancement
        if(get(isLevelUp)) {
          await levelUpTabs.update(t => [...t, { label: "Advancements", id: "advancements", component: "Advancements" }]);
        } else {
          await tabs.update(t => [...t, { label: "Advancements", id: "advancements", component: "Advancements" }]);
        }
        activeTab.set('advancements');
        Hooks.call("gas.captureAdvancement");
        bringActorStudioToFront();
      } else if (!document.querySelector('#foundryvtt-actor-studio-pc-sheet .gas-advancements')) {
        Hooks.call("gas.captureAdvancement");
      }
    }
  }
}


  export default {
    renderAdvancementManager
  }