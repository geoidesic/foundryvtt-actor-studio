import { MODULE_ID } from '~/src/helpers/constants';
import { localize } from '~/src/helpers/Utility';
import {
  isIncompleteActorStudioCharacter,
  shouldPromptIncompleteActorResume,
} from '~/src/helpers/incompleteActor';
import { openExistingActorStudio } from '~/src/hooks/actorStudioStartButtons.js';

const promptInFlight = new Set();
const dismissedUntilClose = new Set();
const promptedThisOpen = new Set();

function actorStudioIsOpen() {
  return Boolean(document.querySelector('#foundryvtt-actor-studio-pc-sheet'));
}

function sheetRoot(app, htmlOrElement) {
  if (htmlOrElement?.jquery) return htmlOrElement;
  if (htmlOrElement instanceof HTMLElement) return $(htmlOrElement);
  if (app?.element?.jquery) return app.element;
  if (app?.element instanceof HTMLElement) return $(app.element);
  if (app?._element) return app._element;
  return $();
}

function findButtonHost(root) {
  const selectors = [
    '.sheet-header-actions',
    '[data-tidy-sheet-part="sheet-header-actions-container"]',
    '.sheet-header-buttons',
    '.sheet-header .sheet-header-buttons',
    '.window-header',
  ];
  for (const selector of selectors) {
    const host = root.find(selector);
    if (host?.length) return host;
  }
  return root;
}

function addContinueButton(app, htmlOrElement) {
  const actor = app?.actor ?? app?.document;
  if (!isIncompleteActorStudioCharacter(actor)) return;
  if (actor.isOwner === false && game.user?.isGM !== true) return;

  const root = sheetRoot(app, htmlOrElement);
  if (!root?.length) return;
  if (root.find('#gas-resume-btn').length) return;

  const button = $(
    `<button type="button" id="gas-resume-btn" class="gas-resume" data-tooltip="${localize('Resume.Button')}" aria-label="${localize('Resume.Button')}">
      <img src="modules/${MODULE_ID}/assets/actor-studio-blue.png" alt="" style="height: 18px; width: auto; vertical-align: middle;">
    </button>`
  );
  button.on('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    await openExistingActorStudio(actor, { sheet: app });
  });
  findButtonHost(root).append(button);
}

async function promptResume(app) {
  const actor = app?.actor ?? app?.document;
  if (!shouldPromptIncompleteActorResume(actor)) return;
  if (actorStudioIsOpen()) return;
  if (dismissedUntilClose.has(actor.id) || promptInFlight.has(actor.id) || promptedThisOpen.has(actor.id)) return;

  promptInFlight.add(actor.id);
  promptedThisOpen.add(actor.id);
  try {
    const continueInStudio = await new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      new Dialog({
        title: localize('Resume.Title'),
        content: `<p>${localize('Resume.Content')}</p>`,
        buttons: {
          continue: {
            icon: '<i class="fas fa-play"></i>',
            label: localize('Resume.Continue'),
            callback: () => finish(true),
          },
          sheet: {
            icon: '<i class="fas fa-user"></i>',
            label: localize('Resume.OpenSheet'),
            callback: () => finish(false),
          },
        },
        default: 'continue',
        close: () => finish(false),
      }).render(true);
    });

    if (continueInStudio) {
      await openExistingActorStudio(actor, { sheet: app });
    } else {
      dismissedUntilClose.add(actor.id);
    }
  } finally {
    promptInFlight.delete(actor.id);
  }
}

function handleSheetRender(app, htmlOrElement) {
  const actor = app?.actor ?? app?.document;
  if (!actor || actor.type !== 'character') return;
  addContinueButton(app, htmlOrElement);
  promptResume(app);
}

export function initIncompleteActorResume() {
  Hooks.on('renderActorSheetV2', (app, html) => handleSheetRender(app, html));
  Hooks.on('renderActorSheet5e', (app, html) => handleSheetRender(app, html));
  Hooks.on('renderActorSheet', (app, html) => handleSheetRender(app, html));
  Hooks.on('tidy5e-sheet.renderActorSheet', (app, element) => handleSheetRender(app, element));
  Hooks.on('renderTidy5eCharacterSheet', (app, element) => handleSheetRender(app, element));
  Hooks.on('renderTidy5eCharacterSheetQuadrone', (app, element) => handleSheetRender(app, element));

  const clearOpenState = (app) => {
    const id = app?.actor?.id ?? app?.document?.id;
    if (!id) return;
    dismissedUntilClose.delete(id);
    promptedThisOpen.delete(id);
  };
  Hooks.on('closeActorSheet', clearOpenState);
  Hooks.on('closeApplicationV2', clearOpenState);
}
