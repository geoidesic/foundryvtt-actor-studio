import { MODULE_ID } from '~/src/helpers/constants';
import { getActorStudioSelectedSubclass } from '~/src/helpers/advancementSubclassDelegation';
import { resetLevelUpStores } from '~/src/stores';
import PCApplication from '~/src/app/PCApplication.js';
import { bringActorStudioToFront, safeGetSetting, restorePendingActorSheetsAfterLevelUp } from '~/src/helpers/Utility';
import { isIncompleteActorStudioCharacter } from '~/src/helpers/incompleteActor';

let gasCloseSheetRestoreHookRegistered = false;

function resolveSheetIdFromApp(actor, app) {
  try {
    const type = actor?.type ?? 'character';
    const config = CONFIG?.Actor?.sheetClasses?.[type] ?? {};

    for (const [id, cfg] of Object.entries(config)) {
      const SheetClass = cfg?.cls;
      if (SheetClass && app instanceof SheetClass) return id;
    }

    const appName = String(app?.constructor?.name || '').toLowerCase();
    if (appName.includes('tidy5e')) {
      const tidyEntry = Object.entries(config).find(([id]) => /tidy5e/i.test(String(id)));
      if (tidyEntry) return tidyEntry[0];
    }
  } catch (_) {
    // no-op
  }
  return actor?.getFlag?.('core', 'sheetClass') ?? '';
}

async function storeOriginalSheetClassForLevelUp(app) {
  try {
    const actor = app?.actor;
    if (!actor) return;

    const existing = actor.getFlag(MODULE_ID, 'originalSheetClass');
    if (existing !== undefined && existing !== null) return;

    const resolvedSheetId = resolveSheetIdFromApp(actor, app) || '';
    await actor.setFlag(MODULE_ID, 'originalSheetClass', resolvedSheetId);
  } catch (error) {
    window.GAS?.log?.w?.('[GAS] Failed to store original sheet class for level up', error);
  }
}

const pulseKeyframes = `
@keyframes pulse {
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.5;
  }
}
`;

async function openActorStudioLevelUp(app, busyErrorCode) {
  if (document.querySelector('#foundryvtt-actor-studio-pc-sheet')) {
    ui.notifications.error(`${busyErrorCode}. Actor Studio is already open and busy with another task. Please close the existing Actor Studio window before attempting to opening a new one.`);
    return;
  }

  // Check if this is a DDB Importer character
  const { isDDBImportedCharacter, showDDBImporterWarning, isCoreSheetSwitchRequiredForLevelUp } = await import('~/src/helpers/Utility.js');
  if (isDDBImportedCharacter(app.actor)) {
    const proceed = await showDDBImporterWarning(app.actor);
    if (!proceed) {
      return;
    }
  }

  if (isCoreSheetSwitchRequiredForLevelUp()) {
    await storeOriginalSheetClassForLevelUp(app);
  }

  resetLevelUpStores();
  new PCApplication(app.actor, true).render(true, { focus: true });
}

function rerouteNativeTidy5eLevelUpButtons(app, element) {
  const root = $(element);
  const buttonSet = new Set();

  const directSelectors = [
    'button[aria-label="Level Up"]',
    'button[data-action="levelUp"]',
    'button[data-action="level-up"]'
  ];

  for (const selector of directSelectors) {
    root.find(selector).each((_, button) => buttonSet.add(button));
  }

  root.find('i.fa-square-up').each((_, icon) => {
    const button = icon.closest('button');
    if (button) buttonSet.add(button);
  });

  let reroutedCount = 0;
  for (const button of buttonSet) {
    if (!button || button.dataset.gasLevelupIntercepted === 'true') continue;
    button.dataset.gasLevelupIntercepted = 'true';
    button.setAttribute('data-gas-levelup-intercepted', 'true');

    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      await openActorStudioLevelUp(app, 3);
    }, { capture: true });

    reroutedCount += 1;
  }

  return reroutedCount;
}

export function dnd5eSheet2UI(app, html, data) {
  const actor = data.actor;
  window.GAS.log.d('[GAS] dnd5eSheet2UI: dnd5eVersion', window.GAS.dnd5eVersion);
  window.GAS.log.d('[GAS] dnd5eSheet2UI: actor', actor);
  window.GAS.log.d('[GAS] dnd5eSheet2UI: html', html);

  const sheetheader = html.find('.sheet-header');
  window.GAS.log.d('[GAS] dnd5eSheet2UI: sheetheader', sheetheader.length);
  const buttons = sheetheader.find('.sheet-header-buttons');
  window.GAS.log.d('[GAS] dnd5eSheet2UI: buttons', buttons.length);

  let classes;
  if (window.GAS.dnd5eVersion >= 4) {
    classes = actor.classes;
  } else if (actor.system && actor.system.classes && Object.keys(actor.system.classes).length) {
    classes = actor.system.classes;
  } else if (actor._classes && Object.keys(actor._classes).length) {
    classes = actor._classes;
  } else {
    classes = undefined;
  }
  window.GAS.log.d('[GAS] dnd5eSheet2UI: classes', classes);

  let hasClasses = false;
  if (classes) {
    if (Array.isArray(classes)) {
      hasClasses = classes.length > 0;
    } else if (Array.isArray(classes.items)) {
      hasClasses = classes.items.length > 0;
    } else {
      hasClasses = Object.keys(classes).length > 0;
    }
  }

  const isMilestoneLeveling = safeGetSetting(MODULE_ID, 'milestoneLeveling', false);

  if (isIncompleteActorStudioCharacter(actor)) {
    window.GAS.log.d('[GAS] dnd5eSheet2UI: Actor Studio creation is incomplete; hiding Level Up.');
    return;
  }

  if (!hasClasses || (!isMilestoneLeveling && (actor.system.details.xp.max - actor.system.details.xp.value > 0))) {
    window.GAS.log.d('[GAS] dnd5eSheet2UI: No classes or not eligible for level up.');
    return;
  }

  buttons.css('gap', '0.35rem');
  const levelUpButton = $(
    `<button type="button" class="config-button gold-button level-up" data-action="flags" data-tooltip="GAS.LevelUp.Button" aria-label="GAS.LevelUp.Button" style="animation: ${isMilestoneLeveling ? 'none' : 'pulse 2s infinite'};">
      <img src="modules/foundryvtt-actor-studio/assets/actor-studio-logo-dragon-arrow.png" alt="Level Up Button Actor Studio Logo" style="width: 100%; height: 100%; object-fit: contain; max-width: 24px; max-height: 24px;"></img>
    </button>
  `);

  levelUpButton.on('click', async (event) => {
    await openActorStudioLevelUp(app, 2);
  })

  if (!isMilestoneLeveling) {
    $('<style>')
      .prop('type', 'text/css')
      .html(pulseKeyframes)
      .appendTo('head');
  }

  buttons.append(levelUpButton);
}

export function tidy5eSheetUI(app, element, data) {
  // Defensive logging for debugging
  console.log(app, element, data);
  if (safeGetSetting(MODULE_ID, 'enableLevelUp', true) === false) return;

  // Safer tidy5e module/api detection to support older tidy5e versions
  const tidyModule = game.modules.get("tidy5e-sheet") || game.modules.get("tidy5e");
  const tidy5eApi = tidyModule?.api;
  window.GAS.log.g('tidy5eapi', tidy5eApi);

  // Prefer the tidy5e API check when available; fall back to a constructor/name heuristic
  let isTidy = false;
  try {
    if (tidy5eApi && typeof tidy5eApi.isTidy5eCharacterSheet === 'function') {
      isTidy = tidy5eApi.isTidy5eCharacterSheet(app);
    } else {
      // Older versions might not expose an API; detect by class/name as a last resort
      isTidy = /tidy5e/i.test(app?.constructor?.name || '') || /tidy5e/i.test(app?.form?.id || '') || /tidy5e/i.test(String(app?.name || ''));
    }
  } catch (err) {
    window.GAS.log.w('[GAS] tidy5eSheetUI: tidy5e detection threw', err);
    isTidy = false;
  }

  if (!isTidy) {
    return;
  }

  const actor = data.actor;
  window.GAS.log.g('actor', actor);
  window.GAS.log.g(1)

  if (isIncompleteActorStudioCharacter(actor)) return;

  // Determine classes across dnd5e versions (v3 vs v4)
  let classes;
  if (window.GAS?.dnd5eVersion >= 4) {
    classes = actor?.classes;
  } else if (actor?.system?.classes && Object.keys(actor.system.classes).length) {
    classes = actor.system.classes;
  } else if (actor?._classes && Object.keys(actor._classes).length) {
    classes = actor._classes;
  } else {
    classes = undefined;
  }

  let actorHasClasses = false;
  if (classes) {
    if (Array.isArray(classes)) {
      actorHasClasses = classes.length > 0;
    } else if (Array.isArray(classes.items)) {
      actorHasClasses = classes.items.length > 0;
    } else {
      actorHasClasses = Object.keys(classes).length > 0;
    }
  }

  window.GAS.log.g('actorHasClasses', actorHasClasses)
  const isMilestoneLeveling = safeGetSetting(MODULE_ID, 'milestoneLeveling', false)
  window.GAS.log.g('isMilestoneLeveling', isMilestoneLeveling)
  const actorHasLevellingXP = (actor.system.details.xp.max - actor.system.details.xp.value > 0)
  window.GAS.log.g('actorHasLevellingXP', actorHasLevellingXP)

  if (!actorHasClasses || (!isMilestoneLeveling && actorHasLevellingXP)) return;

  const reroutedNativeLevelUpButtons = rerouteNativeTidy5eLevelUpButtons(app, element);
  if (reroutedNativeLevelUpButtons > 0) {
    window.GAS?.log?.d?.('[GAS] tidy5eSheetUI: rerouted native Tidy5e level-up button(s):', reroutedNativeLevelUpButtons);
  }

  // Find the Tidy5e header actions container (modern tidy5e)
  let actionsContainer = $(element).find('.sheet-header-actions');
  window.GAS.log.p('actionsContainer', actionsContainer)

  // Backwards-compatible fallbacks for older tidy5e markups
  if (!actionsContainer || actionsContainer.length === 0) {
    actionsContainer = $(element).find('[data-tidy-sheet-part="sheet-header-actions-container"]');
  }
  if (!actionsContainer || actionsContainer.length === 0) {
    // Older tidy5e or other sheet shapes used .sheet-header-buttons
    actionsContainer = $(element).find('.sheet-header-buttons');
  }
  if (!actionsContainer || actionsContainer.length === 0) {
    actionsContainer = $(element).find('.sheet-header .sheet-header-buttons');
  }

  // Old tidy5e versions inject after the name container
  let nameContainer = $(element).find('.actor-name');
  if (!nameContainer || nameContainer.length === 0) {
    nameContainer = $(element).find('[data-tidy-sheet-part="name-container"]');
  }
  const hasActionsContainer = actionsContainer && actionsContainer.length > 0;
  const hasNameContainer = nameContainer && nameContainer.length > 0;

  if (!hasActionsContainer && !hasNameContainer) {
    window.GAS?.log?.w?.('[GAS] tidy5eSheetUI: header actions container not found; skipping button injection.');
    return;
  }

  // Prevent duplicate injections
  if ($(element).find('#gas-levelup-btn').length > 0) {
    window.GAS?.log?.d?.('[GAS] tidy5eSheetUI: level up button already present.');
    return;
  }

  const levelUpButton = $(`
    <button
      id="gas-levelup-btn"
      type="button"
      class="${hasActionsContainer ? 'button button-icon-only button-gold gas-levelup' : 'inline-transparent-button gas-levelup'}"
      ${hasActionsContainer ? '' : 'data-tidy-render-scheme="handlebars"'}
      data-action="gasLevelUp"
      data-tooltip="GAS.LevelUp.Button"
      aria-label="GAS.LevelUp.Button"
      style="animation: ${isMilestoneLeveling ? 'none' : 'pulse 2s infinite'};"
    >
      <img src="modules/foundryvtt-actor-studio/assets/actor-studio-logo-dragon-arrow.png" alt="Level Up Button Actor Studio Logo" style="width: 100%; height: 100%; object-fit: contain; max-width: 20px; max-height: 20px;">
    </button>
  `);
  window.GAS.log.g(2)

  levelUpButton.on("click", async (event) => {
    await openActorStudioLevelUp(app, 3);
  });
  window.GAS.log.g(3)

  // Inject pulse keyframes only once when XP-based leveling is active
  if (!isMilestoneLeveling && !document.getElementById('gas-levelup-pulse-style')) {
    $('<style id="gas-levelup-pulse-style">')
      .prop('type', 'text/css')
      .html(pulseKeyframes)
      .appendTo('head');
  }

  // Append our button inside the actions container, or after the name container for old tidy5e
  if (hasActionsContainer) {
    actionsContainer.append(levelUpButton);
  } else if (hasNameContainer) {
    nameContainer.after(levelUpButton);
  }
  window.GAS.log.g(3)

}

export function initLevelup() {

  if (!gasCloseSheetRestoreHookRegistered) {
    Hooks.on('gas.close', async () => {
      await restorePendingActorSheetsAfterLevelUp();
    });
    gasCloseSheetRestoreHookRegistered = true;
  }

  Hooks.on("renderActorSheetV2", (app, html, data) => {
   
    window.GAS.log.d(app.constructor.name)
    window.GAS.log.d(data)
    if (safeGetSetting(MODULE_ID, 'enableLevelUp', true) === false) return;

    if(app.constructor.name === "CharacterActorSheet") {
      dnd5eSheet2UI(app, $(app.element), data)
    }

  });

  Hooks.on("renderActorSheet5e", (app, html, data) => {
    // window.GAS.log.d(app.constructor.name)
    if (safeGetSetting(MODULE_ID, 'enableLevelUp', true) === false) return;

    if(app.constructor.name === "ActorSheet5eCharacter") {
      window.GAS?.log?.e?.("Level Up not implemented for old dnd5e character sheet")
    }
    if(app.constructor.name === "ActorSheet5eCharacter2") {
      dnd5eSheet2UI(app, html, data)
    }

  })

  Hooks.on("renderTidy5eCharacterSheetQuadrone", (app, element, data) => {
    tidy5eSheetUI(app, element, data);
  });

  // Backwards-compatible hook for older tidy5e versions
  Hooks.on("tidy5e-sheet.renderActorSheet", (app, element, data) => {
    tidy5eSheetUI(app, element, data);
  });

  Hooks.on("renderTidy5eCharacterSheet", (app, element, data) => {
    tidy5eSheetUI(app, element, data);
  });

  //- Subclass advancement flow (dnd5e 5.x ApplicationV1 / 6.x ApplicationV2).
  //- Disable native browse when AS Class/Level Up already selected.
  //- Full hide + notice is handled in captureAdvancement (#219). No-op on dnd5e 3.3.1.
  //- Do not set app.subclass: AS embeds via dropItemRegistry (avoids double-embed on Next).
  Hooks.on("renderSubclassFlow", (app, html) => {
    const $html = html && typeof html.find === 'function' ? html : $(html);
    const sub = getActorStudioSelectedSubclass();
    const name = sub?.name ?? '';

    if (name) {
      $html.find('.pill-lg').text(name);
    }
    //- remove drop listener
    $html.find('.pill-lg').off('drop');
    $html.find('.pill-lg').off('dragover');
    $html.find('.pill-lg').off('dragleave');
    $html.find('.pill-lg').off('dragenter');
    $html.find('.pill-lg').off('dragend');
    $html.find('.pill-lg').off('dragstart');
    //- remove the click listener
    $html.find('div.pill-lg.roboto-upper.empty').off('click');

    // Remove the handler via the element's onclick property
    const pillElement = $html.find('.pill-lg')[0];
    if (pillElement) {
      pillElement.onclick = null;
      pillElement.removeAttribute('data-action');
    }
  });


}

