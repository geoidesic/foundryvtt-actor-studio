import { MODULE_ID } from '~/src/helpers/constants';
import { localize } from '~/src/helpers/Utility';

let reloadBatchDepth = 0;
let reloadBatchSnapshot = null;

/**
 * Foundry v13+ forces ApplicationV1 to `theme-light` (parchment) unless `theme-dark`
 * is in options.classes. Prefer DialogV2 which follows Foundry application colorScheme.
 */
function getDialogThemeClasses() {
  const applications = game.settings.get('core', 'uiConfig')?.colorScheme?.applications;
  const scheme = applications
    || (document.body.classList.contains('theme-dark') ? 'dark' : null)
    || (document.body.classList.contains('theme-light') ? 'light' : null)
    || 'dark';

  return ['themed', `theme-${scheme}`];
}

async function confirmDialog({ title, content, defaultYes = true }) {
  const DialogV2 = foundry.applications?.api?.DialogV2;

  if (DialogV2?.confirm) {
    return DialogV2.confirm({
      id: 'gas-settings-confirm',
      modal: true,
      window: { title },
      content,
      // DialogV2's built-in default focuses No; mirror classic defaultYes behavior.
      yes: { default: defaultYes },
      no: { default: !defaultYes }
    });
  }

  const { TJSDialog } = await import('#runtime/svelte/application');
  return TJSDialog.confirm({
    modal: true,
    draggable: false,
    title,
    content,
    default: defaultYes ? 'yes' : 'no'
  }, {
    classes: getDialogThemeClasses()
  });
}

function cloneSettingValue(value) {
  if (foundry?.utils?.deepClone) return foundry.utils.deepClone(value);
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function settingValuesEqual(left, right) {
  if (foundry?.utils?.equals) return foundry.utils.equals(left, right);
  if (left === right) return true;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch (_) {
    return false;
  }
}

function forEachRegisteredSetting(callback) {
  const registry = game.settings?.settings;
  if (!registry) return;

  if (typeof registry.forEach === 'function') {
    registry.forEach((config, fullKey) => callback(fullKey, config));
    return;
  }

  if (typeof registry.entries === 'function') {
    for (const [fullKey, config] of registry.entries()) {
      callback(fullKey, config);
    }
  }
}

function getRequiresReloadKeys() {
  const keys = [];
  const prefix = `${MODULE_ID}.`;

  forEachRegisteredSetting((fullKey, config) => {
    if (typeof fullKey !== 'string' || !fullKey.startsWith(prefix)) return;
    if (!config?.requiresReload) return;
    keys.push(fullKey.slice(prefix.length));
  });

  return keys;
}

function snapshotRequiresReloadSettings() {
  const snapshot = {};
  for (const key of getRequiresReloadKeys()) {
    snapshot[key] = cloneSettingValue(game.settings.get(MODULE_ID, key));
  }
  return snapshot;
}

function requiresReloadSettingsChanged(snapshot) {
  if (!snapshot) return false;

  for (const [key, previous] of Object.entries(snapshot)) {
    if (!settingValuesEqual(previous, game.settings.get(MODULE_ID, key))) {
      return true;
    }
  }

  return false;
}

export async function showReloadRequiredConfirm({ world = true } = {}) {
  const confirmed = await confirmDialog({
    title: localize('Dialog.ReloadRequiredTitle'),
    content: `<p>${localize('Dialog.ReloadRequiredContent')}</p>`,
    defaultYes: true
  });

  if (!confirmed) return false;

  if (world && game.user.can?.('SETTINGS_MODIFY')) {
    game.socket.emit('reload');
  }
  window.location.reload();
  return true;
}

/**
 * Shared onChange for settings registered with `requiresReload: true`.
 * Menu saves wrap writes in `withSettingsReloadBatch` so this prompt runs once
 * after the whole save, including multi-key writes.
 */
export function handleReloadRequiredSettingChange(_value, _options, userId) {
  if (reloadBatchDepth > 0) return;
  // World settings sync to every client. Only the user who saved should see the prompt;
  // confirming reload already broadcasts `reload` to the rest of the world.
  if (userId && userId !== game.userId) return;
  return showReloadRequiredConfirm({ world: true });
}

/**
 * Persist a group of settings, then prompt once if any `requiresReload` value changed.
 * @param {() => (void|Promise<void>)} writeFn
 * @returns {Promise<boolean>} true when the user confirmed reload
 */
export async function withSettingsReloadBatch(writeFn) {
  const isRootBatch = reloadBatchDepth === 0;
  if (isRootBatch) {
    reloadBatchSnapshot = snapshotRequiresReloadSettings();
  }

  reloadBatchDepth += 1;
  try {
    await writeFn();
  } catch (error) {
    if (isRootBatch) reloadBatchSnapshot = null;
    throw error;
  } finally {
    reloadBatchDepth -= 1;
  }

  if (!isRootBatch) return false;

  const snapshot = reloadBatchSnapshot;
  reloadBatchSnapshot = null;

  if (!requiresReloadSettingsChanged(snapshot)) return false;
  return showReloadRequiredConfirm({ world: true });
}

export function showSettingsConfirm({ title, content, yes, no, defaultYes = false }) {
  return confirmDialog({ title, content, defaultYes }).then((confirmed) => {
    if (confirmed) {
      return typeof yes === 'function' ? yes() : true;
    }
    return typeof no === 'function' ? no() : false;
  });
}
