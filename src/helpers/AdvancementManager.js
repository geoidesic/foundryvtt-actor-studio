import { get } from 'svelte/store';
import { tick } from 'svelte';
import { activeTab, tabs, isLevelUp, levelUpTabs, preAdvancementSelections, actorInGame } from '~/src/stores/index';
import { MODULE_ID } from '~/src/helpers/constants';
import { delay, prepareItemForDrop, dropItemOnCharacter, safeGetSetting, isAdvancementAutomationEnabled, getAdvancementAutomationConfig } from '~/src/helpers/Utility';
import {
  markAdvancementChoiceControlsSeen,
  shouldAutoSkipAdvancementStep,
  shouldRunAdvancementAutoAdvance
} from '~/src/helpers/advancementChoiceDetection';
import { compatibleStartingEquipment } from '~/src/stores/startingEquipment';
import { goldRoll } from '~/src/stores/storeDefinitions';
import { getWorkflowFSM, WORKFLOW_EVENTS } from '~/src/helpers/WorkflowStateMachine';
import { getTestTimeouts } from '~/src/helpers/testTimeouts';

const AUTO_SKIP_NEXT_FLASH_MS_DEFAULT = 450;

function isAdvancementManagerApp(app) {
  const id = String(app?.id || '');
  const className = String(app?.constructor?.name || '');
  return id.endsWith('-advancement') || className.includes('AdvancementManager');
}

/**
 * True when a dnd5e Advancement Manager instance is still rendered.
 * Leftover captured `.gas-advancements` DOM does not count: that node can
 * remain after the manager closes, and treating it as open would hang the queue.
 */
export function isLiveAdvancementManagerRendered() {
  const instances = globalThis.foundry?.applications?.instances;
  if (instances && typeof instances.values === 'function') {
    for (const app of instances.values()) {
      if (isAdvancementManagerApp(app) && app.rendered) return true;
    }
  }

  const windows = globalThis.ui?.windows;
  if (windows && typeof windows === 'object') {
    for (const app of Object.values(windows)) {
      if (isAdvancementManagerApp(app) && app.rendered !== false) return true;
    }
  }

  if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
    if (document.querySelector('.application.dnd5e2.advancement.manager, .advancement.manager')) {
      return true;
    }
  }

  return false;
}

export function isAdvancementManagerOpen() {
  if (isLiveAdvancementManagerRendered()) return true;

  if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
    if (document.querySelector('.gas-advancements')) {
      return true;
    }
  }

  return false;
}

function retryAdvancementCapture() {
  try {
    globalThis.Hooks?.call?.('gas.captureAdvancement');
  } catch (_) {
    // Capture retry is best-effort when hooks are unavailable.
  }
}

function actorStudioSheetOpen() {
  return Boolean(
    typeof document !== 'undefined'
    && typeof document.querySelector === 'function'
    && document.querySelector('#foundryvtt-actor-studio-pc-sheet')
  );
}

export async function ensureAdvancementsPanelReady() {
  if (!actorStudioSheetOpen()) return;

  const levelUpMode = get(isLevelUp) === true;
  const tabStore = levelUpMode ? levelUpTabs : tabs;
  const currentTabs = get(tabStore) || [];
  if (!currentTabs.find((tab) => tab.id === 'advancements')) {
    tabStore.update((tabArray) => [...tabArray, { label: 'Advancements', id: 'advancements', component: 'Advancements' }]);
  }
  activeTab.set('advancements');

  const threshold = safeGetSetting(MODULE_ID, 'advancementCaptureTimerThreshold', 300);
  while (actorStudioSheetOpen()) {
    await tick();
    const panel = document.querySelector(
      '#foundryvtt-actor-studio-pc-sheet .window-content main section.a .tab-content .container .content, #foundryvtt-actor-studio-pc-sheet .window-content main section.a .tab-content .content'
    );
    if (panel) return;
    await delay(threshold);
  }
}

/**
 * Highlight Next before auto-skip clicks it (selective mode only).
 * Full Quench/debug automation clicks immediately.
 * @param {JQuery} $button
 * @param {{ animate: boolean }} options
 */
function clickAdvancementNavButton($button, { animate }) {
  if (!$button?.length) return;

  if (!animate) {
    $button.click();
    return;
  }

  const flashMs = safeGetSetting(MODULE_ID, 'autoSkipNextButtonFlashMs', AUTO_SKIP_NEXT_FLASH_MS_DEFAULT);
  const raw = $button[0];
  if (raw?.style?.setProperty) {
    raw.style.setProperty('--gas-auto-skip-flash-ms', `${flashMs}ms`);
  }
  $button.addClass('gas-auto-skip-flash');
  $button.attr('aria-busy', 'true');

  setTimeout(() => {
    $button.removeClass('gas-auto-skip-flash');
    $button.removeAttr('aria-busy');
    if ($button.length && !$button.prop('disabled')) {
      $button.click();
    }
  }, flashMs);
}

/**
 * Class responsible for monitoring and managing the advancement process
 */
export class AdvancementManager {
  constructor(store, inProcessStore, getPanel) {
    this.store = store;
    this.inProcessStore = inProcessStore;
    this.monitoringPromise = null;
    this.stopAutoAdvance = false;
    this.clickedLastTime = false; // Flag to prevent consecutive clicks that could trigger errors
    /** True once the advancements panel has had captured DOM; avoids treating pre-capture emptiness as "done" (race on fast hosts e.g. Foundry 14). */
    this._advancementPanelHadContent = false;
    // Allow injection of a custom DOM query function for testability
    this._getPanel = getPanel || (() => {
      if (typeof $ !== 'function') return null;
      // Prefer Advancements.svelte's .container .content; fall back to any .content
      // under tab-content (same target captureAdvancement appends into).
      const withContainer = $(
        '#foundryvtt-actor-studio-pc-sheet .window-content main section.a .tab-content .container .content'
      );
      if (withContainer?.length) return withContainer;
      return $(
        '#foundryvtt-actor-studio-pc-sheet .window-content main section.a .tab-content .content'
      );
    });
  }

  /**
   * Checks if the advancement (or other tab) content is currently empty
   * @returns {boolean} Whether the content is empty
   */
  isTabContentEmpty(tabName = 'advancements') {
    // Guard: activeTab must be a Svelte store
    if (!activeTab || typeof get !== 'function') return false;
    let currentTab;
    try {
      currentTab = get(activeTab);
    } catch (e) {
      return false;
    }
    if (currentTab !== tabName) {
      return false;
    }
    // Use injected or default DOM query function
    const panel = this._getPanel();
    if (!panel || typeof panel.html !== 'function') {
      return false;
    }
    const trimmed = panel.html()?.trim() ?? '';
    if (trimmed) {
      this._advancementPanelHadContent = true;
      return false;
    }
    if (typeof document !== 'undefined' && document.querySelector?.('#foundryvtt-actor-studio-pc-sheet .gas-advancements')) {
      this._advancementPanelHadContent = true;
      return false;
    }
    const proc = get(this.inProcessStore);
    const inFlight = proc && proc !== false;
    if (inFlight && !this._advancementPanelHadContent) {
      return false;
    }
    // Restore re-renders the manager and can briefly empty the captured panel.
    // That gap is not "advancements finished" while the manager is still open.
    if (isLiveAdvancementManagerRendered()) {
      return false;
    }
    return true;
  }

  checkTabContent(resolve, tabName = 'advancements', timeout = 600) {
    if (this.isTabContentEmpty(tabName)) {
      this.clickedLastTime = false; // Reset flag when tab becomes empty
      resolve();
    } else {
      // Automated clicking: full debug/Quench automation, or selective non-choice skip
      if (!this.clickedLastTime && shouldRunAdvancementAutoAdvance(isAdvancementAutomationEnabled())) {
        this.autoAdvanceSteps();
      }
      if (!this.stopAutoAdvance) {
        setTimeout(() => this.checkTabContent(resolve, tabName, timeout), timeout);
      }
    }
  };

  /**
  * Automatically advance through advancement dialog steps when automation is enabled.
  * Full automation (debug / Quench) clicks every enabled Next/Complete.
  * Selective mode (autoSkipNonChoiceAdvancements) only advances steps with no player choice.
  */
  autoAdvanceSteps() {
    const fullAutomation = isAdvancementAutomationEnabled();
    if (!shouldRunAdvancementAutoAdvance(fullAutomation)) {
      return;
    }
    
    let clickedThisPass = false;
    try {
      const panel = this._getPanel();
      if (!panel || !panel.length) return;

      // Look for advancement dialogs within the captured area
      const advancementDialogs = panel.find('.gas-advancements');
      const automationConfig = getAdvancementAutomationConfig();
      
      advancementDialogs.each((index, dialog) => {
        if (clickedThisPass) return;

        const $dialog = $(dialog);
        // dnd5e 3.3.1 embeds typed <form> flows; 6.x ApplicationV2 stamps data-id/data-type
        // on the flow form root in _onFirstRender. Prefer form[data-*] so enriched
        // content links with unrelated data-type values are not mistaken for the flow.
        const idForm = $dialog.find('form[data-advancement-id], form[data-id]').first();
        const typeForm = $dialog.find('form[data-type]').first();

        const advancementId = (typeof idForm?.attr === 'function')
          ? (idForm.attr('data-advancement-id') || idForm.attr('data-id') || null)
          : null;

        let advancementType = (typeof typeForm?.attr === 'function')
          ? (typeForm.attr('data-type') || null)
          : null;

        if (!advancementType) {
          const knownTypes = [
            'ItemChoice', 'ItemGrant', 'Trait', 'HitPoints', 'ScaleValue',
            'AbilityScoreImprovement', 'Subclass', 'Feat', 'Size', 'ModifyItem'
          ];
          for (const knownType of knownTypes) {
            if ($dialog.find(`[data-type="${knownType}"]`).length) {
              advancementType = knownType;
              break;
            }
          }
        }

        const titleElement = $dialog.find('h3, h4, h2').first();
        const title = (typeof titleElement?.text === 'function')
          ? String(titleElement.text() || '').trim()
          : '';

        // Resolve flow so #306 spell delegation / #219 subclass delegation
        // apply during auto-skip on both creation and Level Up.
        let flow = null;
        try {
          const currentProcess = get(this.inProcessStore);
          const flows = currentProcess?.app?.flows;
          if (advancementId && flows) {
            if (typeof flows.get === 'function') {
              flow = flows.get(advancementId) || null;
            }
            if (!flow && typeof flows.values === 'function') {
              for (const candidate of flows.values()) {
                if (candidate?.advancement?.id === advancementId) {
                  flow = candidate;
                  break;
                }
              }
            }
          }
          if (!flow) {
            flow = currentProcess?.app?.step?.flow ?? null;
          }
        } catch (flowError) {
          window.GAS?.log?.w?.('[AUTO-ADVANCE] Failed to resolve advancement flow:', flowError);
        }

        const context = {
          index,
          dialog,
          advancementId,
          advancementType,
          title,
          flow
        };

        // Selective GM skip: informational Next only — never after a choice step,
        // never auto-Complete (#293 UX).
        markAdvancementChoiceControlsSeen($dialog, context);
        if (!fullAutomation && !shouldAutoSkipAdvancementStep($dialog, context, { allowComplete: false })) {
          window.GAS.log.d('[AUTO-ADVANCE] Not auto-skipping step', context);
          return;
        }

        let overrideAction = null;
        if (typeof automationConfig?.resolveAction === 'function') {
          try {
            overrideAction = automationConfig.resolveAction(context);
          } catch (overrideError) {
            window.GAS?.log?.w?.('[AUTO-ADVANCE] resolveAction override failed:', overrideError);
          }
        }

        if (overrideAction === 'none' || overrideAction === false) {
          window.GAS.log.d('[AUTO-ADVANCE] Skipping dialog due to override', context);
          return;
        }

        const clickFirstEnabled = (selector, { animate = false } = {}) => {
          if (clickedThisPass) return false;
          const candidate = $dialog.find(selector).first();
          if (candidate.length && !candidate.prop('disabled')) {
            // Additional validation: check if the dialog still has valid advancement data
            // Skip clicking if the advancement ID was present but is now missing (indicating processing)
            const currentIdForm = $dialog.find('form[data-advancement-id], form[data-id]').first();
            const currentAdvancementId = (typeof currentIdForm?.attr === 'function')
              ? (currentIdForm.attr('data-advancement-id') || currentIdForm.attr('data-id') || null)
              : null;
            
            // Only skip if we had an advancement ID initially but it's now missing
            if (advancementId && !currentAdvancementId) {
              window.GAS.log.d('[AUTO-ADVANCE] Skipping click - dialog appears to be processing (ID disappeared)', index);
              return false;
            }
            
            clickAdvancementNavButton(candidate, { animate: Boolean(animate && !fullAutomation) });
            clickedThisPass = true;
            return true;
          }
          return false;
        };

        if (overrideAction === 'next') {
          if (clickFirstEnabled('[data-action="next"]', { animate: !fullAutomation })) {
            window.GAS.log.d('[AUTO-ADVANCE] Override clicked next button in dialog', index);
            return;
          }
        }

        if (overrideAction === 'complete') {
          if (!fullAutomation) {
            window.GAS.log.d('[AUTO-ADVANCE] Selective mode will not auto-complete', context);
            return;
          }
          if (clickFirstEnabled('[data-action="complete"]')) {
            window.GAS.log.d('[AUTO-ADVANCE] Override clicked complete button in dialog', index);
            return;
          }
        }

        if (overrideAction && typeof overrideAction === 'object' && overrideAction.selector) {
          if (clickFirstEnabled(overrideAction.selector)) {
            window.GAS.log.d('[AUTO-ADVANCE] Override clicked selector', overrideAction.selector);
            return;
          }
        }

        if (typeof automationConfig?.beforeDefaultAdvance === 'function') {
          try {
            const consumed = automationConfig.beforeDefaultAdvance({ ...context, dialog: $dialog[0] });
            if (consumed === true) {
              return;
            }
          } catch (beforeError) {
            window.GAS?.log?.w?.('[AUTO-ADVANCE] beforeDefaultAdvance hook failed:', beforeError);
          }
        }
        
        // First, try to find and click "next" buttons
        const nextButton = $dialog.find('[data-action="next"]').first();
        if (nextButton.length && !nextButton.prop('disabled')) {
          // Additional validation: check if the dialog still has valid advancement data
          const currentIdForm = $dialog.find('form[data-advancement-id], form[data-id]').first();
          const currentAdvancementId = (typeof currentIdForm?.attr === 'function')
            ? (currentIdForm.attr('data-advancement-id') || currentIdForm.attr('data-id') || null)
            : null;
          
          // Only skip if we had an advancement ID initially but it's now missing
          if (advancementId && !currentAdvancementId) {
            window.GAS.log.d('[AUTO-ADVANCE] Skipping next button click - dialog appears to be processing (ID disappeared)', index);
            return;
          }
          
          window.GAS.log.d('[AUTO-ADVANCE] Clicking next button in dialog', index);
          clickAdvancementNavButton(nextButton, { animate: !fullAutomation });
          clickedThisPass = true;
          return; // Exit early after clicking next
        }
        
        // If no next button, look for "complete" button (full automation only)
        const completeButton = $dialog.find('[data-action="complete"]').first();
        if (completeButton.length && !completeButton.prop('disabled')) {
          if (!fullAutomation) {
            window.GAS.log.d('[AUTO-ADVANCE] Selective mode will not auto-complete', context);
            return;
          }

          // Additional validation: check if the dialog still has valid advancement data
          const currentIdForm = $dialog.find('form[data-advancement-id], form[data-id]').first();
          const currentAdvancementId = (typeof currentIdForm?.attr === 'function')
            ? (currentIdForm.attr('data-advancement-id') || currentIdForm.attr('data-id') || null)
            : null;
          
          // Only skip if we had an advancement ID initially but it's now missing
          if (advancementId && !currentAdvancementId) {
            window.GAS.log.d('[AUTO-ADVANCE] Skipping complete button click - dialog appears to be processing (ID disappeared)', index);
            return;
          }
          
          window.GAS.log.d('[AUTO-ADVANCE] Clicking complete button in dialog', index);
          completeButton.click();
          clickedThisPass = true;
          return; // Exit early after clicking complete
        }
        
        // Fall back to text-based button detection
        const buttons = $dialog.find('button');
        const textButton = buttons.filter((_, btn) => {
          const $btn = $(btn);
          const text = $btn.text().toLowerCase().trim();
          if (text.includes('next') || text.includes('continue')) return true;
          if (!fullAutomation) return false;
          return text.includes('complete') || text.includes('finish');
        }).first();
        
        if (textButton.length && !textButton.prop('disabled')) {
          // Additional validation: check if the dialog still has valid advancement data
          const currentIdForm = $dialog.find('form[data-advancement-id], form[data-id]').first();
          const currentAdvancementId = (typeof currentIdForm?.attr === 'function')
            ? (currentIdForm.attr('data-advancement-id') || currentIdForm.attr('data-id') || null)
            : null;
          
          // Only skip if we had an advancement ID initially but it's now missing
          if (advancementId && !currentAdvancementId) {
            window.GAS.log.d('[AUTO-ADVANCE] Skipping text button click - dialog appears to be processing (ID disappeared)', index);
            return;
          }
          
          window.GAS.log.d('[AUTO-ADVANCE] Clicking text-based button:', textButton.text().trim());
          const text = textButton.text().toLowerCase().trim();
          const isNextLike = text.includes('next') || text.includes('continue');
          clickAdvancementNavButton(textButton, { animate: !fullAutomation && isNextLike });
          clickedThisPass = true;
          return; // Exit early after clicking text button
        }
      });
    } catch (error) {
      window.GAS.log.e('[AUTO-ADVANCE] Error in autoAdvanceSteps:', error);
    }
    // Set flag to prevent consecutive clicks that could cause errors
    if (clickedThisPass) {
      this.clickedLastTime = true;
      // Reset the flag after a delay to allow subsequent clicks for multi-step dialogs
      setTimeout(() => {
        this.clickedLastTime = false;
      }, getTestTimeouts().advancementProcessing); // Allow next click after configured delay
    }
  }

  /**
   * Waits for the advancement panel to become empty
   * @returns {Promise} A promise that resolves when the panel is empty
   */
  waitForEmptyTab(tabName = 'advancements') {
    // Return existing promise if already monitoring
    if (this.monitoringPromise) {
      return this.monitoringPromise;
    }

    // Reset auto-advance flag when starting monitoring
    this.stopAutoAdvance = false;
    this.clickedLastTime = false;
    this._advancementPanelHadContent = false;

    // Create new monitoring promise
    this.monitoringPromise = new Promise(resolve => {
      this.checkTabContent(() => {
        resolve();
        // Reset promise after a brief delay to ensure all concurrent calls complete
        setTimeout(() => {
          this.monitoringPromise = null;
        }, 10);
      }, tabName);
    });

    return this.monitoringPromise;
  }

  /**
   * Monitors the queue for advancements and closes the advancement manager when the queue is empty
   * Also starts the equipment selection process when the queue is empty if that's enabled, passing 
   * off the close responsibility to the equipment selection process
   * @returns {Promise<void>}
   */
  panelHasCapturedContent() {
    const panel = this._getPanel();
    const capturedHtml = typeof panel?.html === 'function' ? (panel.html()?.trim() ?? '') : '';
    if (capturedHtml) return true;
    return Boolean(
      typeof document !== 'undefined'
      && document.querySelector?.('#foundryvtt-actor-studio-pc-sheet .gas-advancements')
    );
  }

  async waitForCapturedManagerOrClose() {
    const threshold = safeGetSetting(MODULE_ID, 'advancementCaptureTimerThreshold', 300);
    while (isAdvancementManagerOpen() && !this.panelHasCapturedContent()) {
      retryAdvancementCapture();
      await delay(threshold);
    }
  }

  async waitForLiveAdvancementManagerClose() {
    const threshold = safeGetSetting(MODULE_ID, 'advancementCaptureTimerThreshold', 300);
    while (isLiveAdvancementManagerRendered()) {
      retryAdvancementCapture();
      await delay(threshold);
    }
  }

  async watchAdvancementManager() {
    await delay(safeGetSetting(MODULE_ID, 'advancementCaptureTimerThreshold', 300)); //- delay to allow for the items to be dropped

    //- if advancements are enabled handle advancement capture
    if (!safeGetSetting(MODULE_ID, 'disableAdvancementCapture', false)) {
      retryAdvancementCapture();
      if (!this.panelHasCapturedContent() && isAdvancementManagerOpen()) {
        window.GAS.log.d('[ADVANCEMENT MANAGER] manager open without capture; retrying');
        await this.waitForCapturedManagerOrClose();
      }

      // Items with no advancements (or grants that never open a manager) never populate
      // the panel. Without this early exit, isTabContentEmpty waits forever for
      // _advancementPanelHadContent (#289 / #201).
      if (!this.panelHasCapturedContent()) {
        window.GAS.log.d('[ADVANCEMENT MANAGER] no advancement UI after capture window; continuing');
        this.monitoringPromise = null;
        return;
      }

      window.GAS.log.d('[ADVANCEMENT MANAGER] waiting for advancements tab to be empty');
      await this.waitForEmptyTab('advancements');
      window.GAS.log.d('[ADVANCEMENT MANAGER] advancements tab is empty');
      
      // Stop auto-advance to prevent clicking on closing dialogs
      this.stopAutoAdvance = true;
      
      // Add a delay before removing the tab to allow dialogs to properly close
      await delay(500);
      
      // Remove the advancement tab after it becomes empty
      this.removeAdvancementTab();
      
      this.monitoringPromise = null;
    }
    // Just return after monitoring - the advanceQueue loop will handle the next item
    return;
  }

  /**
   * Removes the advancement tab from the UI after advancement processing is complete
   */
  removeAdvancementTab() {
    try {
      const currentTabs = get(tabs);
      const advancementTabIndex = currentTabs.findIndex(tab => tab.id === 'advancements');
      
      if (advancementTabIndex !== -1) {
        window.GAS.log.d('[ADVANCEMENT MANAGER] removing advancement tab');
        
        // Remove the advancement tab
        tabs.update(tabArray => tabArray.filter(tab => tab.id !== 'advancements'));
        
        // Don't change the active tab - let the workflow state machine handle it
        // The workflow will transition to the next appropriate state and set the correct active tab
      }
    } catch (error) {
      window.GAS.log.e('[ADVANCEMENT MANAGER] error removing advancement tab:', error);
    }
  }


  /**
   * Handles the case when the queue is empty
   */
  handleEmptyQueue() {
    window.GAS.log.d('[ADVANCEMENT MANAGER] handleEmptyQueue')
    const inGameActor = get(actorInGame);
    const currentActor = inGameActor ? inGameActor : get(this.inProcessStore)?.actor;
    this.inProcessStore.set(false);
  }

  /**
   * Handles processing the next item in the queue
   * @param {Object} next - The next item to process
   * @returns {Promise<Object>} The result of processing the item
   */
  async handleNextItem(next) {
    this.inProcessStore.set(next);
    this.store.remove(next.id);
    const item = await prepareItemForDrop(next);
    if (!item) {
      throw new Error(`[ADVANCEMENT MANAGER] prepareItemForDrop returned no item for ${next?.id || 'unknown-id'}`);
    }
    const currentActor = get(this.inProcessStore)?.actor;
    if (!currentActor) {
      throw new Error('[ADVANCEMENT MANAGER] No actor available while processing queue item');
    }
    // window.GAS.log.d('[ADVANCEMENT MANAGER] handling next item', next);
    // window.GAS.log.d('[ADVANCEMENT MANAGER] currentActor', currentActor);

    await this.waitForLiveAdvancementManagerClose();
    await ensureAdvancementsPanelReady();
    
    //- Drop Item on Actor
    const result = await dropItemOnCharacter(currentActor, item);
    // Some Foundry drop handlers complete successfully without returning a truthy value.
    if (result === false) {
      throw new Error(`[ADVANCEMENT MANAGER] dropItemOnCharacter failed for ${next?.id || 'unknown-id'}`);
    }
    return result;
  }

  /**
   * Advances the queue to process all items
   * Will open the Advancements tab if it's required and not already open
   * @returns {Promise<boolean>}
   */
  async advanceQueue() {
    window.GAS.log.d('[ADVANCEMENT MANAGER] advancing queue of length', get(this.store).length);
    try {
      // Process all items in the queue
      while (get(this.store).length > 0) {
        const currentStore = get(this.store);
        const next = currentStore[0];
        
        if (!next) {
          break;
        }
  
        //- handle next item
        window.GAS.log.d('[ADVANCEMENT MANAGER] handling next item', next);
        const result = await this.handleNextItem(next);
  
        //- set the advancement manager watcher for this item
        window.GAS.log.d('[ADVANCEMENT MANAGER] setting advancement manager watcher');
        await this.watchAdvancementManager();
      }
  
      //- handle empty queue after processing all items
      window.GAS.log.d('[ADVANCEMENT MANAGER] queue is empty, handling empty queue');
      this.handleEmptyQueue();
      return true;
    } catch (error) {
      window.GAS.log.e('[ADVANCEMENT MANAGER] advanceQueue failed:', error);
      console.error('[GAS_LEVELUP_FSM_TRACE] advanceQueue_failed', {
        message: error?.message || String(error),
        stack: error?.stack || null
      });
      return false
    }
  }
} 


function closeAdvancementManagerApp(app) {
  if (!app) return;
  const id = String(app?.id || '');
  const className = String(app?.constructor?.name || '');
  if (!id.endsWith('-advancement') && !className.includes('AdvancementManager')) return;
  try {
    if (typeof app.close === 'function') {
      app.close({ skipConfirmation: true });
    }
  } catch (_) {
    // Closing is best-effort; DOM cleanup still runs below.
  }
}

// Function to remove all elements with the specified class
export const destroyAdvancementManagers = () => {
    const instances = globalThis.foundry?.applications?.instances;
    if (instances && typeof instances.values === 'function') {
      for (const app of instances.values()) {
        closeAdvancementManagerApp(app);
      }
    }
    const windows = globalThis.ui?.windows;
    if (windows && typeof windows === 'object') {
      for (const app of Object.values(windows)) {
        closeAdvancementManagerApp(app);
      }
    }

    // Select all elements with the class 'application dnd5e2 advancement manager'
    const elements = document.querySelectorAll('.application.dnd5e2.advancement.manager');
    console.log('destroyAdvancementManagers advancement managers', elements);
    // Iterate over the NodeList and remove each element
    elements.forEach(element => {
        element.remove(); // Remove the element from the DOM
    });
}

// Patch for test: always use injected getPanel if present, else fallback to global.$
// This ensures test mocks are always respected
export function createTestAdvancementManager(store, inProcessStore, panelHtml = '', customGetPanel = null) {
  if (customGetPanel) {
    // Use the custom getPanel function directly
    return new AdvancementManager(store, inProcessStore, customGetPanel);
  }
  
  // Mock panel object with static content
  const mockPanel = { html: () => panelHtml };
  // Return AdvancementManager with injected getPanel
  return new AdvancementManager(store, inProcessStore, () => mockPanel);
}

export default {
  AdvancementManager,
  destroyAdvancementManagers,
  isAdvancementManagerOpen,
  isLiveAdvancementManagerRendered,
  ensureAdvancementsPanelReady
};