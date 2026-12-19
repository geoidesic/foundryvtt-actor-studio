import '../styles/init.sass';

import { MODULE_ID } from '~/src/helpers/constants';
import { safeGetSetting } from '~/src/helpers/Utility';

import DonationTrackerGameSettings from '~/src/settings/DonationTrackerGameSettings.js';

// Import usage tracking
import UsageTracker from '~/src/usage-tracking.js';


//- import hooks
import { init, ready } from '~/src/hooks/init.js';
import { captureAdvancement } from '~/src/hooks/captureAdvancement.js';
import { renderAdvancementManager } from '~/src/hooks/advancementManager.js';
import { renderCompendium } from '~/src/hooks/renderCompendium.js';
import { renderASButtonInCreateActorApplication, renderActorStudioSidebarButton, cleanupAllEventHandlers, cleanupEventHandlers } from '~/src/hooks/actorStudioStartButtons.js';
import { openActorStudio, openExistingActorStudio, normalizeOpenActorStudioArgs } from '~/src/hooks/actorStudioStartButtons.js';



Hooks.once("init", (app, html, data) => {
  init(app, html, data);
});

// Register Quench tests — dynamic import so test code is never bundled for non-Quench users
Hooks.on("quenchReady", async (quench) => {
  // Expose abort-check function so test helpers can detect Quench abort without
  // depending on Quench internals directly.  The runner reference is set by Quench
  // when a batch run begins and cleared when it ends.
  globalThis._gasQuenchIsAborted = () => Boolean(quench._currentRunner?._abort);

  console.log("Quench ready, registering Actor Studio test batches");
  const testBatchTimeout = Number(safeGetSetting(MODULE_ID, 'testTimeoutActorDataUpdate'));
  if (!Number.isFinite(testBatchTimeout) || testBatchTimeout <= 0) {
    throw new Error(`[TEST TIMEOUT] Missing or invalid setting '${MODULE_ID}.testTimeoutActorDataUpdate'. Expected a positive number.`);
  }

  const [{ registerActorStudioTests }, { registerWizardTests }, { registerClericTests }, { registerFighterTests }, { registerRangerTests }, { registerPaladinTests }, { registerWarlockTests }, { registerBarbarianTests }, { registerBardTests }, { registerSorcererTests }, { registerArtificerTests }] = await Promise.all([
    import('~/src/hooks/tests/actor-studio-tests.js'),
    import('~/src/hooks/tests/wizard-tests.js'),
    import('~/src/hooks/tests/cleric-tests.js'),
    import('~/src/hooks/tests/fighter-tests.js'),
    import('~/src/hooks/tests/ranger-tests.js'),
    import('~/src/hooks/tests/paladin-tests.js'),
    import('~/src/hooks/tests/warlock-tests.js'),
    import('~/src/hooks/tests/barbarian-tests.js'),
    import('~/src/hooks/tests/bard-tests.js'),
    import('~/src/hooks/tests/sorcerer-tests.js'),
    import('~/src/hooks/tests/artificer-tests.js'),
  ]);

  quench.registerBatch("foundryvtt-actor-studio.basic-test", registerActorStudioTests, {
    displayName: "Actor Studio: Basic Test",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.wizard", registerWizardTests, {
    displayName: "Wizard",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.cleric", registerClericTests, {
    displayName: "Cleric",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.fighter", registerFighterTests, {
    displayName: "Fighter",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.ranger", registerRangerTests, {
    displayName: "Ranger",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.paladin", registerPaladinTests, {
    displayName: "Paladin",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.warlock", registerWarlockTests, {
    displayName: "Warlock",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.barbarian", registerBarbarianTests, {
    displayName: "Barbarian",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.bard", registerBardTests, {
    displayName: "Bard",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.sorcerer", registerSorcererTests, {
    displayName: "Sorcerer",
    timeout: testBatchTimeout
  });
  quench.registerBatch("foundryvtt-actor-studio.character-permutation-test.artificer", registerArtificerTests, {
    displayName: "Artificer",
    timeout: testBatchTimeout
  });
  console.log("Registered Actor Studio test batches");
});

Hooks.once("ready", (app, html, data) => {
  ready(app, html, data);

  // Register DT rank settings as soon as Foundry is ready (do not wait solely on membershipReady).
  // membershipReady remains a second pass in case ranks appear later.
  if (game.modules.get('donation-tracker')?.active) {
    window.GAS.log.i('Checking for Donation Tracker module: Found');
    DonationTrackerGameSettings.init();
  }
  
  // Only send the first usage tracking event (module_loaded or session_start)
  if (window.GASUsageTracker && !window.GASUsageTracker._hasTrackedFirstEvent) {
    window.GASUsageTracker.initialize(); // This will send module_loaded
    window.GASUsageTracker._hasTrackedFirstEvent = true;
    // Do NOT call trackSessionStart here, as initialize() already tracks module_loaded
  }
});

// Clean up event handlers when module is disabled
Hooks.once("disableModule", (module) => {
  if (module.id === MODULE_ID) {
    cleanupAllEventHandlers();
  }
});

// Clean up event handlers when module is unloaded
Hooks.once("unloadModule", (module) => {
  if (module.id === MODULE_ID) {
    cleanupAllEventHandlers();
    
    // Track session end
    if (window.GASUsageTracker) {
      window.GASUsageTracker.trackSessionEnd();
    }
  }
});

Hooks.on('gas.captureAdvancement', (initial = false) => {
  captureAdvancement(initial);
  
  // Track advancement capture
  if (window.GASUsageTracker) {
    window.GASUsageTracker.trackAdvancementCapture(initial);
  }
});

//- donation-tracker integration (second pass once membership ranks are live)
Hooks.on("membershipReady", () => {
  if (game.modules.get('donation-tracker')?.active) {
    DonationTrackerGameSettings.init();
  }
});


Hooks.on('renderAdvancementManager', async (app, html, data) => {
  await renderAdvancementManager(app, html, data);
});

Hooks.on('dnd5e.advancementManagerComplete', async (app) => {
  const { clearAdvancementProgress } = await import('~/src/helpers/advancementProgress.js');
  await clearAdvancementProgress(app?.actor);
});

Hooks.on('renderCompendium', (pack, html, data ) => {
  window.GAS.log.d('renderCompendium', pack);
})
Hooks.on("renderFolderConfig", (app, html, folder) => {
  window.GAS.log.d("folder", folder);
})

Hooks.on("renderItemSheet5e", (app, html, item) => {
  window.GAS.log.d("item", item);
})

Hooks.on("dropActorSheetData", (actor, type, info) => {
  // window.GAS.log.d("dropActorSheetData", actor, type, info);
})


Hooks.on('dnd5e.preAdvancementManagerComplete', (...args) => {
  // window.GAS.log.d(args)
})

Hooks.on('renderSettingsConfig', (app, html, context) => {
  if (game.user.isGM) {
    $(`section[data-tab="${MODULE_ID}"] h2`, html).after(`<h3>${game.i18n.localize('GAS.Setting.World')}</h3>`)
  }
  $(`[data-setting-id="${MODULE_ID}.allowManualInput"]`, html).before(`<h4 class="gas-settings-h4">${game.i18n.localize('GAS.Setting.AbilityScoreEntryOptions')}</h4>`)
  $(`[data-setting-id="${MODULE_ID}.enableLevelUp"]`, html).before(`<h4 class="gas-settings-h4">${game.i18n.localize('GAS.Setting.LevelingOptions')}</h4>`)
  $(`[data-setting-id="${MODULE_ID}.showButtonInSideBar"]`, html).before(`<h4 class="gas-settings-h4">${game.i18n.localize('GAS.Setting.DisplayOptions')}</h4>`)
  $(`[data-setting-id="${MODULE_ID}.debug"]`, html).before(`<h4 class="gas-settings-h4">${game.i18n.localize('GAS.Setting.DebugOptions')}</h4>`)
  $(`[data-setting-id="${MODULE_ID}.dontShowWelcome"]`, html).before(`<h3>${game.i18n.localize('GAS.Setting.User')}</h3>`)
})

Hooks.on('renderCompendium', async (app, html, data) => {
  renderCompendium(app, html, data);
})


/** 
 * Handle rendering the Actor Studio button in the Create New Actor dialog
 */
//- game.version < 13
Hooks.on('renderApplication', (app, html, data) => {
  renderASButtonInCreateActorApplication(app, html, data);
});

//- game.version >= 13
Hooks.on('renderApplicationV2', (app, html, data) => {
  renderASButtonInCreateActorApplication(app, html, data);
});

// Clean up event handlers when dialogs are closed
Hooks.on('closeApplication', (app) => {
  if (app.title === game.i18n.format('DOCUMENT.Create', { type: game.i18n.localize('DOCUMENT.Actor') })) {
    const dialogId = `dialog-${app.id || 'create-actor'}`;
    cleanupEventHandlers(dialogId);
  }
});

/** 
 * Handle rendering the Actor Studio button in the Sidebar Actor Directory
 */
//- Add Actor Studio button to the Actor Directory in game.version >= 13
Hooks.on('activateActorDirectory', async (app) => {
  renderActorStudioSidebarButton(app);
})
//- Add Actor Studio button to the Actor Directory in game.version < 13
Hooks.on('renderActorDirectory', async (app, html) => {
  renderActorStudioSidebarButton(app, html);
})

// Macro-friendly entry point: Hooks.call('gas.openActorStudio', ...) or window.GAS.openActorStudio(...)
window.GAS = window.GAS || {};
window.GAS.openActorStudio = openActorStudio;
window.GAS.openExistingActorStudio = openExistingActorStudio;

Hooks.on('gas.openActorStudio', (actorNameOrOptions, folderName, actorType) => {
  openActorStudio(actorNameOrOptions, folderName, actorType);

  // Track actor studio opened
  if (window.GASUsageTracker) {
    const normalized = normalizeOpenActorStudioArgs(actorNameOrOptions, folderName, actorType);
    window.GASUsageTracker.trackActorStudioOpened(
      normalized.actorName,
      normalized.folderRef,
      normalized.actorType
    );
  }
});
