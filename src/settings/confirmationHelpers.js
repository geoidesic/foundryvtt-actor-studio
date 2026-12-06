import { TJSDialog } from '#runtime/svelte/application';
import { localize } from '~/src/helpers/Utility';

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

export function showSettingsConfirm({ title, content, yes, no, defaultYes = false }) {
  return confirmDialog({ title, content, defaultYes }).then((confirmed) => {
    if (confirmed) {
      return typeof yes === 'function' ? yes() : true;
    }
    return typeof no === 'function' ? no() : false;
  });
}
