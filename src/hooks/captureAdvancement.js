import { get } from 'svelte/store';
import { MODULE_ID } from '~/src/helpers/constants';
import { isAdvancementAutomationEnabled, localize, safeGetSetting } from '~/src/helpers/Utility';
import { applyAppTheme, resolveFoundryTheme } from '~/src/helpers/syncAppThemeFromFoundryBody';
import {
  advancementMandatorySelectionsComplete,
  isPlayerAdvancementSelectionGuardrailsEnabled,
  markAdvancementChoiceControlsSeen
} from '~/src/helpers/advancementChoiceDetection';
import { shouldDelegateSpellItemChoice } from '~/src/helpers/advancementSpellDelegation';
import {
  getSubclassDelegatedNoticeKey,
  shouldDelegateSubclassAdvancement
} from '~/src/helpers/advancementSubclassDelegation';
import { syncEmptyItemChoiceReplacementUi } from '~/src/helpers/itemChoiceReplacementUi';
import {
  getHitPointAdvancementMode,
  HIT_POINT_ADVANCEMENT_MODES,
  isHitPointAdvancementForced
} from '~/src/helpers/hitPointAdvancementMode';
import {  dropItemRegistry, preAdvancementSelections, race, background, characterClass, characterSubClass, newLevelValueForExistingClass } from '~/src/stores/index.js';
import FeatSelector from '~/src/components/molecules/dnd5e/Feats/FeatSelector.svelte';

const ADVANCEMENT_NEXT_BUTTON_SELECTOR = '[data-action="next"], [data-action="complete"]';

const BROWSE_TARGET_SELECTOR = [
  '[data-action="browse"]',
  'button[data-action="choice-browse"]',
  'button[data-action="browse-compendium"]',
  'button[data-action="compendium"]',
  'button.item-choice-browse',
  'a[data-action="browse"]'
].join(', ');

// jQuery/Sizzle does not support CSS `[attr*=value i]` case-insensitive flags.
const FORCE_TAKE_AVERAGE_CHECKBOX_ARIA_LABEL_PATTERNS = [
  /average/i,
  /hit\s*points?/i
];

const HIT_POINT_ADVANCEMENT_SELECTOR_CONFIG = {
  default: {
    checkboxSelectors: [
      'dnd5e-checkbox.average-checkbox',
      'dnd5e-checkbox[name="useAverage"]',
      'dnd5e-checkbox[id$="-useAverage"]',
      'dnd5e-checkbox[id*="useAverage"]',
      'dnd5e-checkbox[data-action*="average"]',
      'dnd5e-checkbox[data-action*="Average"]'
    ],
    rollInputSelectors: [],
    rollButtonSelectors: [
      '[data-action="roll"]',
      '[data-action="roll-hit-points"]',
      '[data-action="rollHitPoints"]',
      'button.rollButton',
      'button.roll-button.dice-button'
    ],
    radioSelectors: [
      'input[type="radio"][value="average"]',
      'input[type="radio"][value="avg"]',
      'input[type="radio"][data-value="average"]',
      'input[type="radio"][name*="hp"][value="average"]',
      'input[type="radio"][name*="hit"][value="average"]'
    ],
    rollRadioSelectors: [
      'input[type="radio"][value="roll"]',
      'input[type="radio"][data-value="roll"]',
      'input[type="radio"][name*="hp"][value="roll"]',
      'input[type="radio"][name*="hit"][value="roll"]'
    ],
    selectSelectors: [
      'select[name*="hp"]',
      'select[name*="hit"]',
      'select[data-action*="hp"]',
      'select[data-action*="hit"]'
    ],
    buttonSelectors: [
      '[data-action="take-average"]',
      'button[value="average"]',
      'button[data-value="average"]'
    ],
    selectValues: ['average', 'avg'],
    rollSelectValues: ['roll', 'rolled']
  },
  // Foundry v12 / dnd5e 3.3.x
  3: {
    checkboxSelectors: [
      'div.rolls input[type="checkbox"].averageCheckbox'
    ],
    rollInputSelectors: [
      'input.rollResult'
    ],
    rollButtonSelectors: [
      'button.rollButton'
    ],
    radioSelectors: [],
    rollRadioSelectors: [],
    selectSelectors: [],
    buttonSelectors: [],
    selectValues: [],
    rollSelectValues: []
  },
  4: {
    checkboxSelectors: [],
    rollInputSelectors: [],
    rollButtonSelectors: [],
    radioSelectors: [],
    rollRadioSelectors: [],
    selectSelectors: [],
    buttonSelectors: [],
    selectValues: [],
    rollSelectValues: []
  },
  5: {
    checkboxSelectors: [],
    rollInputSelectors: [
      'input.roll-result'
    ],
    rollButtonSelectors: [
      'button.roll-button.dice-button',
      'button.roll-button dice-button'
    ],
    radioSelectors: [],
    rollRadioSelectors: [],
    selectSelectors: [],
    buttonSelectors: [],
    selectValues: [],
    rollSelectValues: []
  },
  // Foundry v14 / dnd5e 6.0.x — same control family as 5.x plus rollHitPoints.
  6: {
    checkboxSelectors: [
      'dnd5e-checkbox[name="useAverage"]',
      'dnd5e-checkbox[id$="-useAverage"]'
    ],
    rollInputSelectors: [
      'input.roll-result'
    ],
    rollButtonSelectors: [
      '[data-action="rollHitPoints"]',
      'button.roll-button.dice-button'
    ],
    radioSelectors: [],
    rollRadioSelectors: [],
    selectSelectors: [],
    buttonSelectors: [],
    selectValues: [],
    rollSelectValues: []
  }
};

const isAppElementAppended = (appId) => {
  const panelElement = $(
    '#foundryvtt-actor-studio-pc-sheet .window-content main section.a .tab-content .container .content, #foundryvtt-actor-studio-pc-sheet .window-content main section.a .tab-content .content'
  ).first();
  return panelElement.find(`[gas-appid="${appId}"]`).length > 0;
};

const getLevelProgressionForSubtitle = (currentProcess, subtitleText) => {
  const text = String(subtitleText || '').trim();
  if (!text) return null;

  const classMatch = text.match(/^\s*([^•]+?)\s*•/);
  const className = classMatch?.[1]?.trim();

  const actor = currentProcess?.app?.actor;
  const actorItems = actor?.items;
  const actorClasses = Array.isArray(actorItems)
    ? actorItems.filter((item) => item?.type === 'class')
    : actorItems?.filter?.((item) => item?.type === 'class') ?? [];

  if (className && actorClasses?.length) {
    const classItem = actorClasses.find((item) => String(item?.name || '').trim().toLowerCase() === className.toLowerCase());
    const actorClassLevel = Number(classItem?.system?.levels ?? classItem?.system?.level ?? 0);
    if (Number.isFinite(actorClassLevel) && actorClassLevel >= 1) {
      return {
        currentLevel: actorClassLevel,
        targetLevel: actorClassLevel + 1,
        source: 'actor-class-level'
      };
    }
  }

  const targetLevelFromStore = Number(get(newLevelValueForExistingClass) || 0);
  if (Number.isFinite(targetLevelFromStore) && targetLevelFromStore > 1) {
    return {
      currentLevel: targetLevelFromStore - 1,
      targetLevel: targetLevelFromStore,
      source: 'store-target-level'
    };
  }

  return null;
};

const LEVEL_TOKEN_REGEX = /(\bLevel(?:\s|\u00A0|\u202F)*)(\d+)\b/i;
const LEVEL_PROGRESSION_REGEX = /\bLevel(?:\s|\u00A0|\u202F)*\d+\s*(?:->|→)\s*\d+\b/i;

const normalizeAdvancementSubtitleLevel = (element, currentProcess) => {
  try {
    if (!element?.length) return;

    const subtitleElements = element.find('.window-subtitle');
    if (!subtitleElements.length) return;

    let rewrites = 0;
    subtitleElements.each((_, subtitleNode) => {
      const subtitleElement = $(subtitleNode);
      const originalText = String(subtitleElement.text() || '').trim();
      if (!originalText) return;

      // Preserve future dnd5e formats that already include progression.
      if (LEVEL_PROGRESSION_REGEX.test(originalText)) return;

      const levelMatch = originalText.match(LEVEL_TOKEN_REGEX);
      if (!levelMatch) return;

      const shownLevel = Number(levelMatch[2]);
      if (!Number.isFinite(shownLevel)) return;

      const progression = getLevelProgressionForSubtitle(currentProcess, originalText);
      const currentLevel = Number.isFinite(progression?.currentLevel) ? progression.currentLevel : shownLevel;
      const targetLevel = Number.isFinite(progression?.targetLevel) && progression.targetLevel > currentLevel
        ? progression.targetLevel
        : (currentLevel + 1);
      const source = progression?.source ?? 'subtitle-token-fallback';

      const replacementToken = `${levelMatch[1]}${currentLevel} -> ${targetLevel}`;
      const correctedText = originalText.replace(LEVEL_TOKEN_REGEX, replacementToken);
      if (correctedText === originalText) return;

      subtitleElement.text(correctedText);
      rewrites += 1;
      window.GAS?.log?.d?.('[gas.captureAdvancement] Subtitle level token rewrite', {
        originalText,
        correctedText,
        currentLevel,
        targetLevel,
        source,
        processId: currentProcess?.id
      });
    });

    if (rewrites > 0) {
      window.GAS?.log?.i?.('[gas.captureAdvancement] Subtitle rewrites applied', { rewrites, processId: currentProcess?.id });
    }
  } catch (error) {
    window.GAS?.log?.w?.('[gas.captureAdvancement] Failed to normalize advancement subtitle level:', error);
  }
};

const scheduleAdvancementSubtitleNormalization = (element, currentProcess) => {
  normalizeAdvancementSubtitleLevel(element, currentProcess);
  queueMicrotask(() => normalizeAdvancementSubtitleLevel(element, currentProcess));
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => normalizeAdvancementSubtitleLevel(element, currentProcess));
  }
};

const watchAdvancementSubtitleLevel = (element, currentProcess) => {
  try {
    const root = element?.[0];
    if (!root || typeof MutationObserver !== 'function') return;

    root.gasSubtitleObserver?.disconnect?.();

    root.gasSubtitleObserver = new MutationObserver(() => {
      scheduleAdvancementSubtitleNormalization(element, currentProcess);
    });

    root.gasSubtitleObserver.observe(root, {
      subtree: true,
      childList: true,
      characterData: true
    });
  } catch (error) {
    window.GAS?.log?.w?.('[gas.captureAdvancement] Failed to attach subtitle observer:', error);
  }
};

const getSystemMajorVersion = () => {
  const version = Number(window.GAS?.dnd5eVersion ?? 0);
  return Number.isFinite(version) ? Math.floor(version) : 0;
};

const getHitPointAdvancementSelectorConfig = () => {
  const majorVersion = getSystemMajorVersion();
  const baseConfig = HIT_POINT_ADVANCEMENT_SELECTOR_CONFIG.default;
  const versionConfig = HIT_POINT_ADVANCEMENT_SELECTOR_CONFIG[majorVersion] ?? {};

  return {
    checkboxSelectors: [...(baseConfig.checkboxSelectors ?? []), ...(versionConfig.checkboxSelectors ?? [])],
    rollInputSelectors: [...(baseConfig.rollInputSelectors ?? []), ...(versionConfig.rollInputSelectors ?? [])],
    rollButtonSelectors: [...(baseConfig.rollButtonSelectors ?? []), ...(versionConfig.rollButtonSelectors ?? [])],
    radioSelectors: [...(baseConfig.radioSelectors ?? []), ...(versionConfig.radioSelectors ?? [])],
    rollRadioSelectors: [...(baseConfig.rollRadioSelectors ?? []), ...(versionConfig.rollRadioSelectors ?? [])],
    selectSelectors: [...(baseConfig.selectSelectors ?? []), ...(versionConfig.selectSelectors ?? [])],
    buttonSelectors: [...(baseConfig.buttonSelectors ?? []), ...(versionConfig.buttonSelectors ?? [])],
    selectValues: [...(baseConfig.selectValues ?? []), ...(versionConfig.selectValues ?? [])],
    rollSelectValues: [...(baseConfig.rollSelectValues ?? []), ...(versionConfig.rollSelectValues ?? [])]
  };
};

const findForceTakeAverageCheckboxesByAriaLabel = (element) => {
  if (!element?.find) {
    return $();
  }

  return element.find('dnd5e-checkbox').filter((_, node) => {
    const label = node?.getAttribute?.('aria-label') ?? '';
    return FORCE_TAKE_AVERAGE_CHECKBOX_ARIA_LABEL_PATTERNS.some((pattern) => pattern.test(label));
  });
};

const hasHitPointAdvancementTargets = (element, selectorConfig) => {
  const selectors = [
    ...(selectorConfig.checkboxSelectors ?? []),
    ...(selectorConfig.radioSelectors ?? []),
    ...(selectorConfig.rollRadioSelectors ?? []),
    ...(selectorConfig.selectSelectors ?? []),
    ...(selectorConfig.buttonSelectors ?? []),
    ...(selectorConfig.rollInputSelectors ?? []),
    ...(selectorConfig.rollButtonSelectors ?? [])
  ].filter(Boolean);

  if (selectors.some((selector) => element.find(selector).length > 0)) {
    return true;
  }

  return findForceTakeAverageCheckboxesByAriaLabel(element).length > 0;
};

const includesHitPoints = (value) => {
  if (typeof value !== 'string') {
    return false;
  }

  return /hit\s*points?|hitpoints|hp/i.test(value);
};

const isHitPointAdvancement = (currentProcess, element) => {
  const advancement = currentProcess?.app?.step?.flow?.advancement;
  const advancementMeta = [
    advancement?.type,
    advancement?.title,
    advancement?.hint,
    advancement?.identifier,
    advancement?.slug
  ];

  if (advancementMeta.some((entry) => includesHitPoints(entry))) {
    return true;
  }

  const forms = element?.find?.('form') ?? [];
  for (const form of forms) {
    const markers = [
      form?.dataset?.advancementType,
      form?.dataset?.type,
      form?.dataset?.action,
      form?.getAttribute?.('data-advancement-type'),
      form?.getAttribute?.('data-type'),
      form?.getAttribute?.('data-action')
    ];

    if (markers.some((entry) => includesHitPoints(entry))) {
      return true;
    }
  }

  return false;
};

const ensureForcedAverageOverlay = (checkboxElement) => {
  const overlayHost = checkboxElement.closest('label, .rolls, .form-group, .form-fields').first();
  const host = overlayHost.length ? overlayHost : checkboxElement.parent();

  if (!host.length) {
    return;
  }

  host.attr('data-gas-force-locked', 'true');

  const currentPosition = host.css('position');
  if (!currentPosition || currentPosition === 'static') {
    host.css('position', 'relative');
  }

  const existingOverlay = host.find('> .gas-force-lock-overlay');
  if (existingOverlay.length) {
    return;
  }

  const overlay = $('<div class="gas-force-lock-overlay" data-gas-force-locked="true" aria-hidden="false" tabindex="0"></div>');
  overlay.css({
    position: 'absolute',
    inset: '0',
    zIndex: '999',
    background: 'transparent',
    cursor: 'not-allowed',
    pointerEvents: 'auto'
  });

  const notifyLockedChoice = (event) => {
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    ui.notifications?.error('The Game Master has disabled this choice.');
    return false;
  };

  overlay.on('click', notifyLockedChoice);
  overlay.on('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      notifyLockedChoice(event);
    }
  });

  host.append(overlay);
};

const createHitPointLockControl = () => (controlElement, { disable = true } = {}) => {
  if (disable) {
    controlElement.prop('disabled', true);
    controlElement.attr('disabled', 'disabled');
  } else {
    controlElement.prop('disabled', false);
    if (typeof controlElement.removeAttr === 'function') {
      controlElement.removeAttr('disabled');
    }
  }
  controlElement.attr('aria-disabled', 'true');
  controlElement.attr('data-gas-force-locked', 'true');

  const rawControl = controlElement[0];
  if (rawControl instanceof HTMLElement) {
    rawControl.disabled = disable;
    if (!disable && typeof rawControl.removeAttribute === 'function') {
      rawControl.removeAttribute('disabled');
    }
  }

  ensureForcedAverageOverlay(controlElement);
};

const setAverageCheckboxState = (checkboxElement, shouldCheck) => {
  const nestedCheckbox = checkboxElement.find('input[type="checkbox"]').first();
  const rawCheckbox = checkboxElement[0];
  const isChecked = checkboxElement.is(':checked')
    || Boolean(rawCheckbox?.checked)
    || rawCheckbox?.checked === 'true'
    || (nestedCheckbox.length ? nestedCheckbox.is(':checked') : false);

  if (isChecked === shouldCheck) {
    return false;
  }

  if (nestedCheckbox.length) {
    nestedCheckbox.prop('checked', shouldCheck);
    nestedCheckbox.trigger('input');
    nestedCheckbox.trigger('change');
  }

  checkboxElement.prop('checked', shouldCheck);
  if (rawCheckbox && 'checked' in rawCheckbox) {
    rawCheckbox.checked = shouldCheck;
  }

  if (shouldCheck) {
    checkboxElement.attr('checked', 'checked');
    checkboxElement.attr('aria-checked', 'true');
    if (rawCheckbox && typeof rawCheckbox.setAttribute === 'function') {
      rawCheckbox.setAttribute('checked', 'checked');
      rawCheckbox.setAttribute('aria-checked', 'true');
    }
  } else {
    if (typeof checkboxElement.removeAttr === 'function') {
      checkboxElement.removeAttr('checked');
    }
    checkboxElement.attr('aria-checked', 'false');
    if (rawCheckbox && typeof rawCheckbox.removeAttribute === 'function') {
      rawCheckbox.removeAttribute('checked');
      rawCheckbox.setAttribute('aria-checked', 'false');
    }
  }

  checkboxElement.trigger('input');
  checkboxElement.trigger('change');
  return true;
};

const applyAverageHitPointSelection = (element, selectorConfig) => {
  let didApply = false;
  let foundTarget = false;
  let foundSelectionTarget = false;
  const lockControl = createHitPointLockControl();

  const checkboxCollections = [
    ...(selectorConfig.checkboxSelectors ?? []).map((selector) => element.find(selector)),
    findForceTakeAverageCheckboxesByAriaLabel(element)
  ];

  for (const checkboxes of checkboxCollections) {
    if (checkboxes.length) {
      foundTarget = true;
      foundSelectionTarget = true;
    }

    checkboxes.each((_, checkbox) => {
      const checkboxElement = $(checkbox);
      if (setAverageCheckboxState(checkboxElement, true)) {
        didApply = true;
      }

      lockControl(checkboxElement, { disable: false });

      const nestedInputs = checkboxElement.find('input[type="checkbox"]');
      if (nestedInputs.length) {
        nestedInputs.each((__, nestedInput) => {
          lockControl($(nestedInput), { disable: false });
        });
      }
    });
  }

  for (const selector of selectorConfig.rollInputSelectors) {
    const rollInputs = element.find(selector);
    if (rollInputs.length) {
      foundTarget = true;
    }

    rollInputs.each((_, rollInput) => {
      lockControl($(rollInput));
    });
  }

  for (const selector of selectorConfig.rollButtonSelectors) {
    const rollButtons = element.find(selector);
    if (rollButtons.length) {
      foundTarget = true;
    }

    rollButtons.each((_, rollButton) => {
      lockControl($(rollButton));
    });
  }

  for (const selector of selectorConfig.radioSelectors) {
    const radios = element.find(selector);
    if (radios.length) {
      foundTarget = true;
      foundSelectionTarget = true;
    }

    radios.each((_, radio) => {
      if (!radio.checked) {
        radio.checked = true;
        $(radio).trigger('change');
        $(radio).trigger('click');
        didApply = true;
      }

      lockControl($(radio), { disable: false });
    });
  }

  for (const selector of selectorConfig.selectSelectors) {
    const selects = element.find(selector);
    if (selects.length) {
      foundTarget = true;
      foundSelectionTarget = true;
    }

    selects.each((_, selectElement) => {
      const options = Array.from(selectElement.options ?? []);
      const targetValue = options.find((option) => selectorConfig.selectValues.includes(option.value))?.value;
      if (targetValue && selectElement.value !== targetValue) {
        selectElement.value = targetValue;
        $(selectElement).trigger('change');
        didApply = true;
      }

      lockControl($(selectElement), { disable: false });
    });
  }

  for (const selector of selectorConfig.buttonSelectors) {
    const button = element.find(selector).first();
    if (button.length) {
      foundTarget = true;
      foundSelectionTarget = true;
      button.trigger('click');
      didApply = true;
      lockControl(button, { disable: false });
      break;
    }
  }

  return { didApply, foundTarget, foundSelectionTarget };
};

const applyRollHitPointSelection = (element, selectorConfig, { autoRoll = false } = {}) => {
  let didApply = false;
  let foundTarget = false;
  let foundSelectionTarget = false;
  const lockControl = createHitPointLockControl();

  const checkboxCollections = [
    ...(selectorConfig.checkboxSelectors ?? []).map((selector) => element.find(selector)),
    findForceTakeAverageCheckboxesByAriaLabel(element)
  ];

  for (const checkboxes of checkboxCollections) {
    if (checkboxes.length) {
      foundTarget = true;
      foundSelectionTarget = true;
    }

    checkboxes.each((_, checkbox) => {
      const checkboxElement = $(checkbox);
      if (setAverageCheckboxState(checkboxElement, false)) {
        didApply = true;
      }

      // Lock average controls so the player cannot switch back.
      lockControl(checkboxElement, { disable: false });

      const nestedInputs = checkboxElement.find('input[type="checkbox"]');
      if (nestedInputs.length) {
        nestedInputs.each((__, nestedInput) => {
          lockControl($(nestedInput), { disable: false });
        });
      }
    });
  }

  for (const selector of selectorConfig.radioSelectors) {
    const radios = element.find(selector);
    if (radios.length) {
      foundTarget = true;
    }

    radios.each((_, radio) => {
      if (radio.checked) {
        radio.checked = false;
        $(radio).trigger('change');
        didApply = true;
      }
      lockControl($(radio), { disable: false });
    });
  }

  for (const selector of selectorConfig.rollRadioSelectors ?? []) {
    const radios = element.find(selector);
    if (radios.length) {
      foundTarget = true;
      foundSelectionTarget = true;
    }

    radios.each((_, radio) => {
      if (!radio.checked) {
        radio.checked = true;
        $(radio).trigger('change');
        $(radio).trigger('click');
        didApply = true;
      }
    });
  }

  for (const selector of selectorConfig.selectSelectors) {
    const selects = element.find(selector);
    if (selects.length) {
      foundTarget = true;
      foundSelectionTarget = true;
    }

    selects.each((_, selectElement) => {
      const options = Array.from(selectElement.options ?? []);
      const rollValues = selectorConfig.rollSelectValues ?? [];
      const targetValue = options.find((option) => rollValues.includes(option.value))?.value;
      if (targetValue && selectElement.value !== targetValue) {
        selectElement.value = targetValue;
        $(selectElement).trigger('change');
        didApply = true;
      }

      lockControl($(selectElement), { disable: false });
    });
  }

  for (const selector of selectorConfig.buttonSelectors) {
    const buttons = element.find(selector);
    if (buttons.length) {
      foundTarget = true;
    }

    buttons.each((_, button) => {
      lockControl($(button), { disable: false });
    });
  }

  if (autoRoll) {
    for (const selector of selectorConfig.rollButtonSelectors) {
      const button = element.find(selector).first();
      if (button.length) {
        foundTarget = true;
        foundSelectionTarget = true;
        button.trigger('click');
        didApply = true;
        break;
      }
    }
  } else {
    for (const selector of selectorConfig.rollButtonSelectors) {
      if (element.find(selector).length) {
        foundTarget = true;
        foundSelectionTarget = true;
      }
    }
  }

  for (const selector of selectorConfig.rollInputSelectors) {
    if (element.find(selector).length) {
      foundTarget = true;
    }
  }

  return { didApply, foundTarget, foundSelectionTarget };
};

const applyHitPointModeSelection = (element, selectorConfig, mode) => {
  if (mode === HIT_POINT_ADVANCEMENT_MODES.AVERAGE) {
    return applyAverageHitPointSelection(element, selectorConfig);
  }
  if (mode === HIT_POINT_ADVANCEMENT_MODES.ROLL) {
    return applyRollHitPointSelection(element, selectorConfig, { autoRoll: false });
  }
  if (mode === HIT_POINT_ADVANCEMENT_MODES.ROLL_AUTO) {
    return applyRollHitPointSelection(element, selectorConfig, { autoRoll: true });
  }
  return { didApply: false, foundTarget: false, foundSelectionTarget: false };
};

const applyHitPointAdvancementMode = (element, currentProcess) => {
  const mode = getHitPointAdvancementMode();
  if (mode === HIT_POINT_ADVANCEMENT_MODES.ALLOW) {
    return;
  }

  if (!element?.length) {
    return;
  }

  const selectorConfig = getHitPointAdvancementSelectorConfig();
  const isHpAdvancement = isHitPointAdvancement(currentProcess, element);
  const hasTargetControls = hasHitPointAdvancementTargets(element, selectorConfig);

  if (!isHpAdvancement && !hasTargetControls) {
    return;
  }

  if (!isHpAdvancement && hasTargetControls) {
    window.GAS.log.d('[hitPointAdvancementMode] proceeding via control-detection fallback', { mode });
  }

  const initialResult = applyHitPointModeSelection(element, selectorConfig, mode);
  const rootElement = element[0];

  if (!initialResult.didApply && !initialResult.foundTarget && rootElement) {
    if (rootElement.gasForceAverageObserver) {
      rootElement.gasForceAverageObserver.disconnect();
      rootElement.gasForceAverageObserver = null;
    }

    if (rootElement.gasForceAverageRetryTimer) {
      clearTimeout(rootElement.gasForceAverageRetryTimer);
      rootElement.gasForceAverageRetryTimer = null;
    }

    let attempts = 0;
    const maxAttempts = 20;

    const finalize = () => {
      if (rootElement.gasForceAverageObserver) {
        rootElement.gasForceAverageObserver.disconnect();
        rootElement.gasForceAverageObserver = null;
      }
      if (rootElement.gasForceAverageRetryTimer) {
        clearTimeout(rootElement.gasForceAverageRetryTimer);
        rootElement.gasForceAverageRetryTimer = null;
      }
    };

    const attemptApply = (reason = 'retry') => {
      attempts += 1;
      const result = applyHitPointModeSelection(element, selectorConfig, mode);
      if (result.didApply || result.foundTarget || attempts >= maxAttempts) {
        window.GAS.log.d('[hitPointAdvancementMode] processed (delayed)', {
          mode,
          didApply: result.didApply,
          foundTarget: result.foundTarget,
          attempts,
          reason,
          majorVersion: getSystemMajorVersion()
        });
        finalize();
        return;
      }

      rootElement.gasForceAverageRetryTimer = setTimeout(() => attemptApply('timer'), 75);
    };

    rootElement.gasForceAverageObserver = new MutationObserver(() => {
      attemptApply('mutation');
    });

    rootElement.gasForceAverageObserver.observe(rootElement, { childList: true, subtree: true });
    rootElement.gasForceAverageRetryTimer = setTimeout(() => attemptApply('initial-timer'), 50);
  }

  const versionConfig = HIT_POINT_ADVANCEMENT_SELECTOR_CONFIG[getSystemMajorVersion()] ?? {};
  window.GAS.log.d('[hitPointAdvancementMode] processed', {
    mode,
    didApply: initialResult.didApply,
    foundTarget: initialResult.foundTarget,
    majorVersion: getSystemMajorVersion(),
    hasVersionSpecificSelectors: (versionConfig.checkboxSelectors?.length ?? 0) > 0
      || (versionConfig.rollInputSelectors?.length ?? 0) > 0
      || (versionConfig.rollButtonSelectors?.length ?? 0) > 0
      || (versionConfig.radioSelectors?.length ?? 0) > 0
      || (versionConfig.selectSelectors?.length ?? 0) > 0
      || (versionConfig.buttonSelectors?.length ?? 0) > 0
  });
};

const getAdvancementFlowFromProcess = (currentProcess) => {
  return currentProcess?.app?.step?.flow
    ?? window.GAS?.advancementManager?.app?.step?.flow
    ?? null;
};

const getAdvancementTypeFromElement = (element) => {
  if (!element?.find) return null;
  const typeForm = element.find('form[data-type]').first();
  if (typeForm?.length && typeof typeForm.attr === 'function') {
    return typeForm.attr('data-type') || null;
  }
  return null;
};

const setAdvancementNextButtonsGuardState = (element, incomplete) => {
  const buttons = element.find(ADVANCEMENT_NEXT_BUTTON_SELECTOR);
  buttons.each((_, button) => {
    const $button = $(button);
    if (incomplete) {
      $button.addClass('gas-advancement-guardrail-blocked');
      $button.attr('aria-disabled', 'true');
      $button.prop('disabled', true);
      $button.attr('disabled', 'disabled');
      $button.attr(
        'title',
        localize('Setting.playerAdvancementSelectionGuardrails.BlockedTooltip')
      );
    } else {
      $button.removeClass('gas-advancement-guardrail-blocked');
      $button.removeAttr('aria-disabled');
      $button.prop('disabled', false);
      if (typeof $button.removeAttr === 'function') {
        $button.removeAttr('disabled');
        $button.removeAttr('title');
      }
    }
  });
};

const evaluatePlayerAdvancementGuardrails = (element, currentProcess) => {
  if (!element?.length) return true;
  if (element[0]?.gasGuardrailEvaluating) return !element[0].gasGuardrailIncomplete;

  element[0].gasGuardrailEvaluating = true;
  try {
    const flow = getAdvancementFlowFromProcess(currentProcess);
    const advancementType = getAdvancementTypeFromElement(element);
    const complete = advancementMandatorySelectionsComplete(element, {
      advancementType,
      flow,
      title: element.find('h3, h4, h2').first()?.text?.()?.trim?.() || ''
    });

    element[0].gasGuardrailIncomplete = !complete;
    setAdvancementNextButtonsGuardState(element, !complete);
    return complete;
  } finally {
    element[0].gasGuardrailEvaluating = false;
  }
};

/**
 * When Player Guardrails are on, strike through / disable Next & Complete
 * until mandatory advancement selections are finished (#244).
 * Skipped during Quench/debug advancement automation.
 */
const clearPlayerAdvancementGuardrails = (element) => {
  if (!element?.length) return;
  if (element.find('.gas-advancement-guardrail-blocked').length) {
    setAdvancementNextButtonsGuardState(element, false);
  }
  const root = element[0];
  if (root?.gasGuardrailClickHandler) {
    root.removeEventListener('click', root.gasGuardrailClickHandler, true);
    root.gasGuardrailClickHandler = null;
  }
  if (root?.gasGuardrailChangeHandler) {
    root.removeEventListener('change', root.gasGuardrailChangeHandler, true);
    root.removeEventListener('input', root.gasGuardrailChangeHandler, true);
    root.gasGuardrailChangeHandler = null;
  }
  if (root?.gasGuardrailObserver) {
    root.gasGuardrailObserver.disconnect();
    root.gasGuardrailObserver = null;
  }
};

/**
 * When enableSpellSelection is on, hide spell ItemChoice pick UI on Advancements
 * (picks happen on the Spells tab — creation and Level Up). Keep ability select.
 * Empty / unusable "No Replacement" is handled by syncEmptyItemChoiceReplacementUi.
 *
 * Covers dnd5e 3.3.1 / 5.x ApplicationV1 and 6.x ApplicationV2 form shells.
 */
const syncDelegatedSpellItemChoiceUi = (element, currentProcess) => {
  if (!element?.length) return;

  const flow = getAdvancementFlowFromProcess(currentProcess);
  const forms = element.find('form[data-type="ItemChoice"], form.item-choice');

  const rootEl = element[0];
  const rootIsItemChoiceForm = rootEl?.matches?.(
    'form[data-type="ItemChoice"], form.item-choice'
  );
  const formElements = [];
  forms.each((_, formEl) => formElements.push(formEl));
  if (rootIsItemChoiceForm && !formElements.includes(rootEl)) {
    formElements.push(rootEl);
  }

  formElements.forEach((formEl) => {
    const $form = $(formEl);
    const formFlow = findAdvancementFlow(currentProcess, formEl.dataset?.id || $form.attr?.('data-id'))
      || flow;

    if (!shouldDelegateSpellItemChoice(formFlow)) {
      $form.removeClass('gas-spell-choice-delegated');
      $form.find('.gas-spell-choice-delegated-notice').remove();
      return;
    }

    $form.addClass('gas-spell-choice-delegated');

    if (!$form.find('.gas-spell-choice-delegated-notice').length) {
      const notice = document.createElement('p');
      notice.className = 'gas-spell-choice-delegated-notice hint';
      notice.textContent = localize('AdvancementTab.SpellChoiceDelegatedNotice');
      const options = formEl.querySelector('.options, fieldset.options, .form-group');
      if (options?.parentNode) {
        options.parentNode.insertBefore(notice, options.nextSibling);
      } else {
        formEl.prepend(notice);
      }
    }
  });
};

const syncItemChoiceAdvancementChrome = (element, currentProcess) => {
  syncDelegatedSpellItemChoiceUi(element, currentProcess);
  syncEmptyItemChoiceReplacementUi(element);
};

const applyDelegatedSpellItemChoiceUi = (element, currentProcess) => {
  if (!element?.length || !element[0]) return;

  syncItemChoiceAdvancementChrome(element, currentProcess);

  const root = element[0];
  if (root.gasSpellDelegationObserver) {
    root.gasSpellDelegationObserver.disconnect();
    root.gasSpellDelegationObserver = null;
  }

  root.gasSpellDelegationObserver = new MutationObserver(() => {
    syncItemChoiceAdvancementChrome(element, currentProcess);
  });
  root.gasSpellDelegationObserver.observe(root, { childList: true, subtree: true });
};

/**
 * When Class / Level Up already selected a subclass, hide Subclass browse UI
 * on Advancements and show a notice (#219).
 *
 * Covers dnd5e 5.x ApplicationV1 (`form[data-type=Subclass]`) and 6.x
 * ApplicationV2 (`form.subclass`). No-op on 3.3.1 (no Subclass advancement).
 */
const syncDelegatedSubclassAdvancementUi = (element, currentProcess) => {
  if (!element?.length) return;

  const flow = getAdvancementFlowFromProcess(currentProcess);
  const forms = element.find('form[data-type="Subclass"], form.subclass');

  // Captured root may itself be the Subclass form.
  const rootEl = element[0];
  const rootIsSubclassForm = rootEl?.matches?.(
    'form[data-type="Subclass"], form.subclass'
  );
  const formElements = [];
  forms.each((_, formEl) => formElements.push(formEl));
  if (rootIsSubclassForm && !formElements.includes(rootEl)) {
    formElements.push(rootEl);
  }

  formElements.forEach((formEl) => {
    const $form = $(formEl);
    const formFlow = findAdvancementFlow(currentProcess, formEl.dataset?.id || $form.attr?.('data-id'))
      || flow;

    if (!shouldDelegateSubclassAdvancement(formFlow, 'Subclass', $form)) {
      $form.removeClass('gas-subclass-delegated');
      $form.find('.gas-subclass-delegated-notice').remove();
      return;
    }

    $form.addClass('gas-subclass-delegated');

    // Do not seed flow.subclass / call advancement.apply here: AS embeds the subclass
    // via dropItemRegistry (creation + Level Up) on 3.3.1 through 6.x. Seeding would
    // double-embed on 5.x when Next runs ApplicationV1 _updateObject.

    if (!$form.find('.gas-subclass-delegated-notice').length) {
      const notice = document.createElement('p');
      notice.className = 'gas-subclass-delegated-notice hint';
      notice.textContent = localize(getSubclassDelegatedNoticeKey());
      const pill = formEl.querySelector('.pill-lg, .drop-target, .form-group');
      if (pill?.parentNode) {
        pill.parentNode.insertBefore(notice, pill.nextSibling);
      } else {
        formEl.prepend(notice);
      }
    }
  });
};

const applyDelegatedSubclassAdvancementUi = (element, currentProcess) => {
  if (!element?.length || !element[0]) return;

  syncDelegatedSubclassAdvancementUi(element, currentProcess);

  const root = element[0];
  if (root.gasSubclassDelegationObserver) {
    root.gasSubclassDelegationObserver.disconnect();
    root.gasSubclassDelegationObserver = null;
  }

  root.gasSubclassDelegationObserver = new MutationObserver(() => {
    syncDelegatedSubclassAdvancementUi(element, currentProcess);
  });
  root.gasSubclassDelegationObserver.observe(root, { childList: true, subtree: true });
};

const applyPlayerAdvancementSelectionGuardrails = (element, currentProcess) => {
  if (!isPlayerAdvancementSelectionGuardrailsEnabled() || isAdvancementAutomationEnabled()) {
    clearPlayerAdvancementGuardrails(element);
    return;
  }

  if (!element?.length || !element[0]) {
    return;
  }

  evaluatePlayerAdvancementGuardrails(element, currentProcess);

  const root = element[0];

  if (root.gasGuardrailClickHandler) {
    root.removeEventListener('click', root.gasGuardrailClickHandler, true);
  }

  root.gasGuardrailClickHandler = (event) => {
    const targetButton = event.target?.closest?.(ADVANCEMENT_NEXT_BUTTON_SELECTOR);
    if (!targetButton || !element[0]?.contains?.(targetButton)) {
      return;
    }

    const complete = evaluatePlayerAdvancementGuardrails(element, currentProcess);
    if (complete) return;

    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    ui.notifications?.warn(
      localize('Setting.playerAdvancementSelectionGuardrails.BlockedNotification')
    );
  };

  root.addEventListener('click', root.gasGuardrailClickHandler, true);

  if (root.gasGuardrailChangeHandler) {
    root.removeEventListener('change', root.gasGuardrailChangeHandler, true);
    root.removeEventListener('input', root.gasGuardrailChangeHandler, true);
  }

  root.gasGuardrailChangeHandler = () => {
    evaluatePlayerAdvancementGuardrails(element, currentProcess);
  };

  root.addEventListener('change', root.gasGuardrailChangeHandler, true);
  root.addEventListener('input', root.gasGuardrailChangeHandler, true);

  if (root.gasGuardrailObserver) {
    root.gasGuardrailObserver.disconnect();
    root.gasGuardrailObserver = null;
  }

  root.gasGuardrailObserver = new MutationObserver((mutations) => {
    const relevant = mutations.some((mutation) => {
      if (mutation.type === 'childList') return true;
      if (mutation.type !== 'attributes') return false;
      const target = mutation.target;
      if (target?.classList?.contains?.('gas-advancement-guardrail-blocked')) return false;
      if (target?.matches?.(ADVANCEMENT_NEXT_BUTTON_SELECTOR)) return false;
      return ['data-current', 'data-max', 'class', 'checked', 'value', 'disabled'].includes(
        mutation.attributeName
      );
    });
    if (!relevant) return;
    evaluatePlayerAdvancementGuardrails(element, currentProcess);
  });
  root.gasGuardrailObserver.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-current', 'data-max', 'class', 'checked', 'value', 'disabled']
  });
};

const interceptForcedAverageClicks = (element) => {
  if (!isHitPointAdvancementForced()) {
    return;
  }

  if (!element?.length || !element[0]) {
    return;
  }

  if (element[0].gasForceAverageClickHandler) {
    element[0].removeEventListener('click', element[0].gasForceAverageClickHandler, true);
  }

  element[0].gasForceAverageClickHandler = (event) => {
    if ($(event.target).closest('.gas-force-lock-overlay').length) {
      return;
    }

    const lockedControl = $(event.target).closest('[data-gas-force-locked="true"]');
    if (!lockedControl.length) {
      return;
    }

    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();

    ui.notifications?.error('The Game Master has disabled this choice.');
    return false;
  };

  element[0].addEventListener('click', element[0].gasForceAverageClickHandler, true);
};

// Helper to see if the module is configured to skip moving DOM during advancement capture
const skipDomMove = () => safeGetSetting(MODULE_ID, 'disableAdvancementCapture', false);

// Helper to get the DOM/jQuery element for the advancement app across DnD5e versions
const getAdvancementElement = (currentProcess) => {
  const version = window.GAS?.dnd5eVersion || 0;
  const rawElement = currentProcess?.app?.element;
  if (version >= 4) {
    // v4 passes raw DOM element
    return $(rawElement);
  }
  // v3 already provides jQuery element
  return rawElement;
};

const containsFeat = (value, depth = 0) => {
  if (!value || depth > 4) return false;
  if (typeof value === 'string') {
    return value.toLowerCase().includes('feat');
  }
  if (Array.isArray(value)) {
    return value.some((entry) => containsFeat(entry, depth + 1));
  }
  if (typeof value === 'object') {
    return Object.values(value).some((entry) => containsFeat(entry, depth + 1));
  }
  return false;
};

const readPath = (source, path) => {
  let current = source;
  for (const key of path) {
    if (current == null) return undefined;
    current = current[key];
  }
  return current;
};

const findAdvancementFlow = (currentProcess, advancementId) => {
  if (!advancementId) return null;
  const flows = currentProcess?.app?.flows;
  if (!flows) return null;

  if (typeof flows.get === 'function') {
    const direct = flows.get(advancementId);
    if (direct) return direct;
  }

  if (typeof flows.values === 'function') {
    for (const flow of flows.values()) {
      if (flow?.advancement?.id === advancementId) {
        return flow;
      }
    }
  }

  return null;
};

const isFeatAdvancementFlow = (flow) => {
  if (!flow) return false;

  const advancement = flow.advancement ?? {};
  
  // Primary check: AbilityScoreImprovement is the main feat advancement type
  if (advancement.type === 'AbilityScoreImprovement') {
    window.GAS.log.d('[isFeatAdvancementFlow] Detected AbilityScoreImprovement (ASI/Feat choice)');
    return true;
  }
  
  // Secondary check: ItemChoice that is SPECIFICALLY restricted to feats only
  // This is different from ItemChoice for Fighting Styles, Spells, etc.
  if (advancement.type === 'ItemChoice') {
    // Check if the restriction explicitly specifies feat type
    const restrictionType = advancement.configuration?.restriction?.type 
                         || advancement.restriction?.type;
    
    const isFeatRestriction = restrictionType === 'feat';
    
    window.GAS.log.d('[isFeatAdvancementFlow] ItemChoice advancement:', {
      restrictionType,
      isFeatRestriction,
      title: advancement.title,
      hint: advancement.hint
    });
    
    return isFeatRestriction;
  }
  
  // For backwards compatibility, check if "feat" appears in specific paths
  // but only for non-ItemChoice types to avoid false positives
  if (advancement.type !== 'ItemChoice' && advancement.type !== 'ItemGrant') {
    const ADVANCEMENT_FEAT_PATHS = [
      ['type'],
      ['slug'],
      ['identifier']
    ];
    
    const hasFeaInPath = ADVANCEMENT_FEAT_PATHS.some((path) => containsFeat(readPath(advancement, path)));
    
    if (hasFeaInPath) {
      window.GAS.log.d('[isFeatAdvancementFlow] Detected feat in advancement path (legacy check)');
    }
    
    return hasFeaInPath;
  }
  
  return false;
};

const isFeatChoiceForm = (formElement, currentProcess) => {
  if (!formElement) return false;

  const datasetType = formElement.dataset?.advancementType ?? formElement.dataset?.type;
  if (containsFeat(datasetType)) {
    return true;
  }

  const browseLabel = formElement.querySelector?.('[data-action="browse"]')?.textContent;
  if (containsFeat(browseLabel)) {
    return true;
  }

  const advancementId = formElement.dataset?.id ?? formElement.getAttribute?.('data-id');
  if (!advancementId) {
    return false;
  }

  const flow = findAdvancementFlow(currentProcess, advancementId);
  return isFeatAdvancementFlow(flow);
};

// Intercept browse buttons for feat selections in captured advancement forms
export const interceptFeatBrowseButtons = (element, currentProcess) => {
  try {
    if (!element?.length) {
      return;
    }

    // Check if custom feat selector is enabled
    const customFeatSelectorEnabled = safeGetSetting(MODULE_ID, 'enableCustomFeatSelector', false);
    window.GAS.log.d('[interceptFeatBrowseButtons] Setting enabled:', customFeatSelectorEnabled);
    
    if (!customFeatSelectorEnabled) {
      return;
    }
    // Remove any existing handler
    if (element[0].gasFeatInterceptHandler) {
      element[0].removeEventListener('click', element[0].gasFeatInterceptHandler, true);
    }

    // Add new handler in capture phase
    element[0].gasFeatInterceptHandler = (event) => {
    const target = $(event.target).closest(BROWSE_TARGET_SELECTOR);
    if (!target.length) {
      return;
    }

    const formElement = target.closest('form')[0];
    if (!formElement) {
      return;
    }

    const isFeat = isFeatChoiceForm(formElement, currentProcess);
    window.GAS.log.d('[interceptFeatBrowseButtons] Browse button clicked, isFeat:', isFeat, 'formElement:', formElement);
    
    if (!isFeat) {
      return;
    }

    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();

    window.GAS.log.d('[interceptFeatBrowseButtons] Intercepted feat browse action, opening selector');

    const $form = $(formElement);
    showFeatSelector($form, currentProcess);

    return false;
  };

  element[0].addEventListener('click', element[0].gasFeatInterceptHandler, true);
  } catch (error) {
    window.GAS.log.e('[interceptFeatBrowseButtons] Error setting up feat interception:', error);
  }
};

// Show the custom feat selector overlay
export const showFeatSelector = async (formElement, currentProcess) => {
  try {
    window.GAS.log.d('[showFeatSelector] Starting feat selector...');

    // Get the advancement flow instance from the form
    const advancementId = formElement.attr('data-advancement-id') || formElement.attr('data-id');
    const level = parseInt(formElement.attr('data-level')) || 1;

    // Try to get the flow to check current selections (optional validation)
    const flow = findAdvancementFlow(currentProcess, advancementId);
    
    if (flow) {
      // Only validate if we successfully found the flow
      const advancement = flow.advancement;
      const choices = advancement?.configuration?.choices;
      window.GAS.log.d('[showFeatSelector] Advancement choices config:', choices);

      // Get the maximum number of selections allowed
      let maxSelections = 1; // Default to 1
      if (choices && Array.isArray(choices) && choices.length > 0) {
        const firstChoice = choices[0];
        maxSelections = typeof firstChoice === 'object' ? (firstChoice.count || 1) : firstChoice;
      }

      // Count current selections
      const currentSelections = flow.selected?.size || 0;
      
      window.GAS.log.d('[showFeatSelector] Selection validation:', {
        maxSelections,
        currentSelections,
        canSelect: currentSelections < maxSelections
      });

      // Validate that we can add more selections
      if (currentSelections >= maxSelections) {
        ui.notifications.warn('No additional items can be selected, uncheck items before selecting more.');
        window.GAS.log.w('[showFeatSelector] Maximum selections reached', {
          max: maxSelections,
          current: currentSelections
        });
        return;
      }
    } else {
      // If we can't find the flow, log a warning but continue anyway
      window.GAS.log.w('[showFeatSelector] Could not find advancement flow for validation, proceeding without validation');
    }

    // Create a temporary container for the Svelte component
    const container = document.createElement('div');
    container.id = 'gas-feat-selector-container';
    document.body.appendChild(container);
    if (game.version < 13) {
      applyAppTheme(container, resolveFoundryTheme());
    }

    // Get the actor from the advancement manager
    const actor = currentProcess?.app?.actor;
    const currentActorLevel = actor?.system?.details?.level ?? 1;
    
    // During level-up, the character is advancing TO the next level
    // so they should be able to select feats for that target level
    const targetLevel = currentActorLevel + 1;

    // Create the feat selector instance
    const featSelector = new FeatSelector({
      target: container,
      props: {
        actor: actor,
        characterLevel: targetLevel,
        onSelect: (selectedFeat) => {
          handleFeatSelection(selectedFeat, currentProcess);
        },
        onClose: () => {
          featSelector.$destroy();
          document.body.removeChild(container);
        }
      }
    });

  } catch (error) {
    window.GAS.log.e('[showFeatSelector] Error showing feat selector:', error);
    // Fallback: show error notification
    ui.notifications.error('Failed to load feat selector. Please check your compendium sources.');
  }
};

// Handle feat selection from our custom selector
export const handleFeatSelection = async (selectedFeat, currentProcess) => {
  try {
    window.GAS.log.d('[handleFeatSelection] Selected feat:', selectedFeat.name, 'UUID:', selectedFeat.uuid);
    window.GAS.log.d('[handleFeatSelection] currentProcess:', currentProcess);

    if (!currentProcess?.app) {
      window.GAS.log.w('[handleFeatSelection] No advancement manager available');
      ui.notifications.warn('Failed to find advancement manager. Please try again.');
      return;
    }

    const advancementManager = currentProcess.app;
    const flow = advancementManager.step?.flow;
    if (!flow) {
      window.GAS.log.w('[handleFeatSelection] No current flow available on advancement manager');
      ui.notifications.warn('Failed to find current advancement flow. Please try again.');
      return;
    }

    const item = await fromUuid(selectedFeat.uuid);
    const isValid = item?.system?.validatePrerequisites?.(flow.advancement?.actor, { showMessage: true });
    if ((isValid !== undefined) && (isValid !== true)) {
      window.GAS.log.w('[handleFeatSelection] Feat prerequisites not met for selection:', selectedFeat.uuid);
      return;
    }

    const renderSelectedFeat = async () => {
      if (typeof flow.render === 'function') {
        await flow.render();
        window.GAS.log.d('[handleFeatSelection] Re-rendered advancement flow to show selection');
      } else {
        await advancementManager.render();
        window.GAS.log.d('[handleFeatSelection] Re-rendered advancement manager to show selection');
      }
    };

    // Mirror the native dnd5e flow so the ASI page shows the feat and locks ability points.
    // dnd5e 3.x–5.x: store the Item on the flow; apply runs later in _updateObject.
    // dnd5e 6.x: apply immediately with uuid, matching the native browse/drop handlers.
    if (flow.advancement?.type === 'AbilityScoreImprovement') {
      if (getSystemMajorVersion() >= 6) {
        await flow.advancement.apply(flow.level, {
          retainedItems: flow.retainedData?.retainedItems,
          type: 'feat',
          uuid: selectedFeat.uuid
        });
        window.GAS.log.d('[handleFeatSelection] Applied feat via advancement.apply() for dnd5e 6 ASI advancement');
      } else {
        flow.feat = item;
        window.GAS.log.d('[handleFeatSelection] Stored feat on ASI flow for dnd5e 3.x–5.x');
      }
      await renderSelectedFeat();
      return;
    }

    if (typeof flow.advancement?.apply === 'function') {
      await flow.advancement.apply(flow.level, {
        selected: [selectedFeat.uuid]
      });
      window.GAS.log.d('[handleFeatSelection] Applied feat selection via advancement.apply() for ItemChoice advancement');
      await renderSelectedFeat();
      return;
    }

    // Legacy fallback for older flows without advancement.apply().
    flow.selected ??= new Set();
    flow.selected.add(selectedFeat.uuid);
    window.GAS.log.d('[handleFeatSelection] Added feat to selected set:', Array.from(flow.selected));

    if (flow.pool && !flow.pool.find(i => i.uuid === selectedFeat.uuid)) {
      flow.dropped ??= [];
      flow.dropped.push(item);
      item.dropped = true;
      window.GAS.log.d('[handleFeatSelection] Added feat to dropped items');
    }

    await advancementManager.render();
    window.GAS.log.d('[handleFeatSelection] Re-rendered advancement manager to show selection');

  } catch (error) {
    window.GAS.log.e('[handleFeatSelection] Error handling feat selection:', error);
    ui.notifications.error('Failed to select feat. Please try again.');
  }
};

export const captureAdvancement = (initial = false) => {
  window.GAS.log.d('[gas.captureAdvancement] initial', initial)
  const skipDomMove = safeGetSetting(MODULE_ID, 'disableAdvancementCapture', false);
  if (skipDomMove) {
    window.GAS.log.d('[gas.captureAdvancement] Dev setting: Skipping advancement DOM movement');
    return;
  }


  const currentProcess = get(dropItemRegistry.currentProcess);
  window.GAS.log.d('[gas.captureAdvancement] currentProcess in gas.captureAdvancement:', {
    id: currentProcess?.id,
    app: currentProcess?.app,
    element: currentProcess?.app?.element
  });

  // Cache initial state if this is the first capture
  if (initial) {
    preAdvancementSelections.set({
      race: get(race),
      background: get(background),
      class: get(characterClass),
      subclass: get(characterSubClass)
    });
    window.GAS.log.d('[gas.captureAdvancement] Caching initial advancement state', get(preAdvancementSelections));
  }

  if (currentProcess) {
    const panelElement = $(
      '#foundryvtt-actor-studio-pc-sheet .window-content main section.a .tab-content .container .content, #foundryvtt-actor-studio-pc-sheet .window-content main section.a .tab-content .content'
    ).first();
    if (!panelElement?.length) {
      window.GAS.log.d('[gas.captureAdvancement] Advancements panel is not mounted yet');
      return;
    }

    const liveElement = getAdvancementElement(currentProcess);
    const liveNode = liveElement?.[0] ?? currentProcess?.app?.element ?? null;
    const appended = panelElement.find(`[gas-appid="${currentProcess.id}"]`);
    const appendedNode = appended?.[0] ?? null;
    const staleCapture = Boolean(
      appendedNode
      && liveNode
      && appendedNode !== liveNode
      && !(typeof appendedNode.contains === 'function' && appendedNode.contains(liveNode))
    );
    if (staleCapture) {
      window.GAS.log.d('[gas.captureAdvancement] Replacing stale captured manager element', currentProcess.id);
      appended.remove();
    }

    if (!isAppElementAppended(currentProcess.id)) {
      window.GAS.log.d(currentProcess);
      const element = liveElement;
      if(element) {
        window.GAS.log.d('[gas.captureAdvancement] Got element, appending to panel');
        element.removeClass(); // Remove all classes from the root element itself
        element.addClass('gas-advancements')
        element.attr('gas-appid', currentProcess.id);
        element.appendTo(panelElement);
        scheduleAdvancementSubtitleNormalization(element, currentProcess);
        watchAdvancementSubtitleLevel(element, currentProcess);
        window.GAS.log.d('[gas.captureAdvancement] Element appended successfully');

        // Intercept browse buttons for feat selections
        interceptFeatBrowseButtons(element, currentProcess);
        window.GAS.log.d('[gas.captureAdvancement] interceptFeatBrowseButtons completed');

        interceptForcedAverageClicks(element);

        applyHitPointAdvancementMode(element, currentProcess);
        applyDelegatedSpellItemChoiceUi(element, currentProcess);
        applyDelegatedSubclassAdvancementUi(element, currentProcess);
        markAdvancementChoiceControlsSeen(element, {
          advancementType: getAdvancementTypeFromElement(element),
          flow: getAdvancementFlowFromProcess(currentProcess)
        });
        applyPlayerAdvancementSelectionGuardrails(element, currentProcess);
      } else {
        window.GAS.log.w('[gas.captureAdvancement] No element found from getAdvancementElement');
      }
    } else {
      window.GAS.log.d('[gas.captureAdvancement] Element already appended for', currentProcess.id);
      const existingElement = panelElement.find(`[gas-appid="${currentProcess.id}"]`);
      scheduleAdvancementSubtitleNormalization(existingElement, currentProcess);
      watchAdvancementSubtitleLevel(existingElement, currentProcess);
      interceptForcedAverageClicks(existingElement);
      applyHitPointAdvancementMode(existingElement, currentProcess);
      applyDelegatedSpellItemChoiceUi(existingElement, currentProcess);
      applyDelegatedSubclassAdvancementUi(existingElement, currentProcess);
      markAdvancementChoiceControlsSeen(existingElement, {
        advancementType: getAdvancementTypeFromElement(existingElement),
        flow: getAdvancementFlowFromProcess(currentProcess)
      });
      applyPlayerAdvancementSelectionGuardrails(existingElement, currentProcess);
    }
  } else {
    window.GAS.log.w('[gas.captureAdvancement] No currentProcess available');
  }
}

export default {
  captureAdvancement,
  interceptFeatBrowseButtons,
  showFeatSelector,
  handleFeatSelection
};