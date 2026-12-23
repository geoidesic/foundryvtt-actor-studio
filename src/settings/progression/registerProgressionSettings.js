import { MODULE_ID } from '~/src/helpers/constants';
import ProgressionSettingsButton from './ProgressionSettingsButton';
import { DEFAULT_CHARACTER_CREATION_TAB_ORDER } from '~/src/helpers/characterCreationTabOrder';
import { handleReloadRequiredSettingChange } from '../confirmationHelpers';

export function registerProgressionSettings() {
  // Register the menu for the settings app
  game.settings.registerMenu(MODULE_ID, 'progressionSettings', {
    name: game.i18n.localize('GAS.Setting.Progression.Name'),
    hint: game.i18n.localize('GAS.Setting.Progression.Hint'),
    label: game.i18n.localize('GAS.Setting.Progression.Label'),
    icon: 'fas fa-chart-line',
    type: ProgressionSettingsButton,
    restricted: true,
  });

  // Register individual settings
  game.settings.register(MODULE_ID, 'enableLevelUp', {
    name: game.i18n.localize('GAS.Setting.EnableLevelUp.Name'),
    hint: game.i18n.localize('GAS.Setting.EnableLevelUp.Hint'),
    scope: 'world',
    config: false,
    default: true,
    type: Boolean,
  });

  game.settings.register(MODULE_ID, 'milestoneLeveling', {
    name: game.i18n.localize('GAS.Setting.milestoneLeveling.Name'),
    hint: game.i18n.localize('GAS.Setting.milestoneLeveling.Hint'),
    scope: 'world',
    config: false,
    default: false,
    type: Boolean,
  });

  game.settings.register(MODULE_ID, 'forceDnd5eLevelUpAutomation', {
    name: game.i18n.localize('GAS.Setting.forceDnd5eLevelUpAutomation.Name'),
    hint: game.i18n.localize('GAS.Setting.forceDnd5eLevelUpAutomation.Hint'),
    scope: 'world',
    config: false,
    default: true,
    type: Boolean,
    requiresReload: true,
    onChange: handleReloadRequiredSettingChange,
  });

  game.settings.register(MODULE_ID, 'disableAdvancementCapture', {
    name: game.i18n.localize('GAS.Setting.disableAdvancementCapture.Name'),
    hint: game.i18n.localize('GAS.Setting.disableAdvancementCapture.Hint'),
    scope: 'world',
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, 'hitPointAdvancementMode', {
    name: game.i18n.localize('GAS.Setting.hitPointAdvancementMode.Name'),
    hint: game.i18n.localize('GAS.Setting.hitPointAdvancementMode.Hint'),
    scope: 'world',
    config: false,
    type: String,
    choices: {
      allow: game.i18n.localize('GAS.Setting.hitPointAdvancementMode.Choices.allow'),
      average: game.i18n.localize('GAS.Setting.hitPointAdvancementMode.Choices.average'),
      roll: game.i18n.localize('GAS.Setting.hitPointAdvancementMode.Choices.roll'),
      rollAuto: game.i18n.localize('GAS.Setting.hitPointAdvancementMode.Choices.rollAuto')
    },
    default: 'allow'
  });

  // Legacy boolean kept for worlds/tests that still set it; getter maps true → average.
  game.settings.register(MODULE_ID, 'forceTakeAverageHitPoints', {
    name: game.i18n.localize('GAS.Setting.forceTakeAverageHitPoints.Name'),
    hint: game.i18n.localize('GAS.Setting.forceTakeAverageHitPoints.Hint'),
    scope: 'world',
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, 'autoSkipNonChoiceAdvancements', {
    name: game.i18n.localize('GAS.Setting.autoSkipNonChoiceAdvancements.Name'),
    hint: game.i18n.localize('GAS.Setting.autoSkipNonChoiceAdvancements.Hint'),
    scope: 'world',
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, 'autoSkipNextButtonFlashMs', {
    name: game.i18n.localize('GAS.Setting.autoSkipNextButtonFlashMs.Name'),
    hint: game.i18n.localize('GAS.Setting.autoSkipNextButtonFlashMs.Hint'),
    scope: 'world',
    config: false,
    type: Number,
    default: 450
  });

  game.settings.register(MODULE_ID, 'playerAdvancementSelectionGuardrails', {
    name: game.i18n.localize('GAS.Setting.playerAdvancementSelectionGuardrails.Name'),
    hint: game.i18n.localize('GAS.Setting.playerAdvancementSelectionGuardrails.Hint'),
    scope: 'world',
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, 'advancementCaptureTimerThreshold', {
    name: game.i18n.localize('GAS.Setting.AdvancementCaptureTimerThreshold.Name'),
    hint: game.i18n.localize('GAS.Setting.AdvancementCaptureTimerThreshold.Hint'),
    scope: 'world',
    config: false,
    default: 300,
    type: Number,
  });

  game.settings.register(MODULE_ID, 'enableCustomFeatSelector', {
    name: 'Enable Custom Feat Selector',
    hint: 'Replace the default dnd5e compendium browser with a custom feat selector modal for ItemChoice feat advancements.',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, 'characterCreationTabOrder', {
    name: game.i18n.localize('GAS.Setting.CharacterCreationTabOrder.Name'),
    hint: game.i18n.localize('GAS.Setting.CharacterCreationTabOrder.Hint'),
    scope: 'world',
    config: false,
    default: DEFAULT_CHARACTER_CREATION_TAB_ORDER,
    type: Array,
  });
}
