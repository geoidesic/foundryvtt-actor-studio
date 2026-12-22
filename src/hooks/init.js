import { MODULE_ID } from '~/src/helpers/constants';
import { initLevelup } from '~/src/plugins/level-up';
import { initIncompleteActorResume } from '~/src/plugins/incomplete-actor';
import { registerSettings } from '~/src/settings';
import { initEquipmentPurchase } from '~/src/plugins/equipment-purchase'; 
import { log, getDnd5eVersion, getDndRulesVersion, hasSourcesAssigned, autoAssignSources, safeGetSetting } from '~/src/helpers/Utility' 
import SubclassLevelPlugin from '~/src//plugins/subclass-level';
import SpellListsPlugin from '~/src/plugins/spell-lists';
import SpellsKnownPlugin from '~/src/plugins/spells-known';
import WelcomeApplication from '~/src/app/WelcomeApplication.js';
import CompendiumSourcesButton from '~/src/settings/CompendiumSourcesButton.js';
import { getWorkflowFSM } from '~/src/helpers/WorkflowStateMachine.js';
import { initItemContextOptions } from '~/src/hooks/itemContextOptions.js';
import { registerCustomBackgroundSocket } from '~/src/helpers/customBackground.js';
import packageJson from '../../package.json';
import manifestJson from '../../module.json';


window.GAS = window.GAS || {};

export const init = (app, html, data) => {

  window.GAS.log = log;
  window.GAS.log.level = log.VERBOSE;
  
  
  window.GAS.dnd5eVersion = getDnd5eVersion();
  window.GAS.dnd5eRules = getDndRulesVersion();

  if(game.version > 13) {
    // V12 -> 13 SHIM
    window.MIN_WINDOW_WIDTH = 200;
    window.MIN_WINDOW_HEIGHT = 50;
  }

  //- these settings are for debugging / testing purposes only
  if(packageJson.debug) {
    window.GAS.debug = true;
    window.GAS.race = "Compendium.dnd-players-handbook.origins.Item.phbspOrc00000000"
    // window.GAS.race = "Compendium.dnd-players-handbook.origins.Item.phbspDwarf000000"
    window.GAS.background = "Compendium.dnd-players-handbook.origins.Item.phbbgArtisan0000"
    // window.GAS.background = "Compendium.dnd-players-handbook.origins.Item.phbbgFarmer00000"
    // window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbbrbBarbarian0"
    // window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbbrdBard000000"
    // window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbftrFighter000"
    window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbwzdWizard0000"
    // window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbdrdDruid00000"
    // window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbpdnPaladin000"
    // window.GAS.characterClass = "Compendium.dnd-tashas-cauldron.tcoe-character-options.Item.tcoeArtificer000"
    // window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbrgrRanger0000"
    // window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbscrSorcerer00"
    // window.GAS.characterClass = "Compendium.dnd-tashas-cauldron.tcoe-character-options.Item.tcoeArtificer000"
    // window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbwlkWarlock000"
    // window.GAS.characterClass = "Compendium.dnd-players-handbook.classes.Item.phbclcCleric0000"
    // window.GAS.characterSubClass = "Compendium.dnd-players-handbook.classes.Item.phbftrEldritchKn"
  }
  
  window.GAS.log.i(`Starting System ${MODULE_ID}`);
  window.GAS.log.i('Initialising for foundry version:', game.version);
  window.GAS.log.i('Initialising module manifest version:', manifestJson.version);
  window.GAS.log.i('Initialising module package version:', packageJson.version);
  window.GAS.log.i('Initialising game module version:', game.modules.get(MODULE_ID).version);

  initLevelup();
  initIncompleteActorResume();
  registerSettings(app);
  initEquipmentPurchase(); // Initialize the new feature
  initItemContextOptions(); // Initialize custom item import dialog
  
  // Initialize workflow FSM to ensure it's available on window.GAS for debugging
  try {
    window.GAS.workflowFSM = getWorkflowFSM();
    window.GAS.log.d('Workflow FSM initialized and available on window.GAS');
  } catch (error) {
    window.GAS.log.w('Failed to initialize workflow FSM:', error);
  }
 
 
  if (safeGetSetting(MODULE_ID, 'debug', false)) {
    log.level = log.VERBOSE;
  } else {
    log.level = log.INFO;
  }

  if (safeGetSetting(MODULE_ID, 'debug.hooks', false)) {
    CONFIG.debug.hooks = true;
  }

  window.GAS.log.d('Debug mode is', safeGetSetting(MODULE_ID, 'debug', false) ? 'enabled' : 'disabled');
  window.GAS.log.d('Debug extended mode is', safeGetSetting(MODULE_ID, 'debug.hooks', false) ? 'enabled' : 'disabled');
  window.GAS.log.d('Log level: ',log.level)

  Hooks.call("gas.initIsComplete");

}

export const ready = async (app, html, data) => {
  // Show welcome by default unless the setting explicitly disables it
  if (!safeGetSetting(MODULE_ID, 'dontShowWelcome', false)) {
    new WelcomeApplication().render(true, { focus: true });
  }

  // Show auto-assign sources dialog for GM if no sources are configured
  if (game.user.isGM && !hasSourcesAssigned()) {
    Dialog.confirm({
      title: game.i18n.localize('GAS.Dialog.AutoAssignSources.Title'),
      content: `<p>${game.i18n.localize('GAS.Dialog.AutoAssignSources.Content')}</p>`,
      yes: () => {
        const autoAssigned = autoAssignSources();
        game.settings.set(MODULE_ID, 'compendiumSources', autoAssigned);
        ui.notifications.info(game.i18n.localize('GAS.Dialog.AutoAssignSources.Success'));
      },
      no: () => {
        ui.notifications.warn(game.i18n.localize('GAS.Dialog.AutoAssignSources.Skipped'));
      },
      defaultYes: true
    });
  }

  if (safeGetSetting(MODULE_ID, 'forceDnd5eLevelUpAutomation', false)) {
    game.settings.set("dnd5e", "disableAdvancements", false);
  }

  registerCustomBackgroundSocket();

  Hooks.call("gas.readyIsComplete");

  // Notify GM when invalid compendium pack IDs are cleaned from Sources
  Hooks.on('gas.compendiumSources.cleaned', ({ type, persisted = false } = {}) => {
    try {
      if (!game.user?.isGM) return; // only GMs need to be prompted
      const key = persisted
        ? 'GAS.Notification.CompendiumSourcesCleanedPersisted'
        : 'GAS.Notification.CompendiumSourcesCleaned';
      const msg = game.i18n.format(key, { type });
      ui.notifications.info(msg, { permanent: !persisted });
      // One-time click handler for the notification link
      $(document).one('click', '.gas-open-sources', (e) => {
        e.preventDefault();
        CompendiumSourcesButton.showSettings();
      });
    } catch (err) {
      window.GAS.log.w('[hooks] Error handling compendiumSources.cleaned hook:', err);
    }
  });

  // Register custom spell lists with dnd5e registry via JournalEntryPages
  if (game.system.id === 'dnd5e' && window.GAS?.dnd5eVersion >= 4) {
    try {
      await registerCustomSpellLists();
    } catch (error) {
      window.GAS.log.w('[SPELL LISTS] Failed to register custom spell lists:', error);
    }
  }

  // Initialize plugins
  SubclassLevelPlugin.init();
  SpellListsPlugin.init();
  SpellsKnownPlugin.init();
}

/**
 * Register custom spell lists with the dnd5e SpellListRegistry.
 * Creates/updates a hidden JournalEntry with JournalEntryPages of type "spells",
 * then calls dnd5e.registry.spellLists.register() for each page.
 */
async function registerCustomSpellLists() {
  const customLists = game.settings.get(MODULE_ID, 'customSpellLists') || [];
  if (customLists.length === 0) return;

  const JOURNAL_NAME = 'Actor Studio - Custom Spell Lists';

  // Find or create the hidden journal entry
  let journal = game.journal.find(j => j.name === JOURNAL_NAME && j.getFlag(MODULE_ID, 'customSpellListJournal'));
  if (!journal) {
    journal = await JournalEntry.create({
      name: JOURNAL_NAME,
      ownership: { default: 0 },
      flags: { [MODULE_ID]: { customSpellListJournal: true } }
    });
    window.GAS.log.d('[SPELL LISTS] Created journal entry:', journal.id);
  }

  // Build a map of existing pages by their GAS list id
  const existingPages = new Map();
  for (const page of journal.pages) {
    const gasId = page.getFlag(MODULE_ID, 'customSpellListId');
    if (gasId) existingPages.set(gasId, page);
  }

  // Track which list IDs are still in settings (for cleanup)
  const activeIds = new Set(customLists.map(l => l.id));

  // Delete pages for lists that no longer exist in settings
  const pagesToDelete = [];
  for (const [gasId, page] of existingPages) {
    if (!activeIds.has(gasId)) {
      pagesToDelete.push(page.id);
    }
  }
  if (pagesToDelete.length > 0) {
    await journal.deleteEmbeddedDocuments('JournalEntryPage', pagesToDelete);
    window.GAS.log.d(`[SPELL LISTS] Deleted ${pagesToDelete.length} orphaned pages`);
  }

  // Create or update pages for each custom list
  for (const listData of customLists) {
    try {
      const existingPage = existingPages.get(listData.id);
      const spellSet = new Set(listData.spells || []);

      if (existingPage) {
        // Update existing page if data changed
        const currentSpells = existingPage.system?.spells;
        const spellsMatch = currentSpells instanceof Set
          ? currentSpells.size === spellSet.size && [...spellSet].every(s => currentSpells.has(s))
          : false;

        if (!spellsMatch ||
            existingPage.name !== listData.name ||
            existingPage.system?.type !== listData.type ||
            existingPage.system?.identifier !== listData.identifier) {
          await existingPage.update({
            name: listData.name,
            'system.type': listData.type,
            'system.identifier': listData.identifier,
            'system.spells': Array.from(spellSet)
          });
          window.GAS.log.d(`[SPELL LISTS] Updated page: ${listData.name}`);
        }
      } else {
        // Create new page
        const created = await journal.createEmbeddedDocuments('JournalEntryPage', [{
          name: listData.name,
          type: 'spells',
          'system.type': listData.type,
          'system.identifier': listData.identifier,
          'system.spells': Array.from(spellSet),
          flags: { [MODULE_ID]: { customSpellListId: listData.id } }
        }]);
        window.GAS.log.d(`[SPELL LISTS] Created page: ${listData.name} (${created[0]?.id})`);
      }
    } catch (error) {
      window.GAS.log.w(`[SPELL LISTS] Failed to sync page for ${listData.name}:`, error);
    }
  }

  // Re-fetch journal to get updated pages
  journal = game.journal.get(journal.id);

  // Register all pages with the dnd5e registry
  for (const page of journal.pages) {
    try {
      await dnd5e.registry.spellLists.register(page.uuid);
      window.GAS.log.d(`[SPELL LISTS] Registered with dnd5e registry: ${page.name} (${page.uuid})`);
    } catch (error) {
      window.GAS.log.w(`[SPELL LISTS] Failed to register page ${page.name}:`, error);
    }
  }
}

export default {
  init,
  ready
}