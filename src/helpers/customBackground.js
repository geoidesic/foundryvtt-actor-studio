import { MODULE_ID } from '~/src/helpers/constants';
import {
  extractItemsFromPacksAsync,
  getDndRulesVersion,
  getPacksFromSettings,
  localize as t,
  safeGetSetting,
} from '~/src/helpers/Utility.js';

export const CUSTOM_BACKGROUND_FLAG = 'customBackground';
export const CUSTOM_BACKGROUND_FOLDER_FLAG = 'customBackgroundFolder';
export const CUSTOM_BACKGROUND_ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const CUSTOM_BACKGROUND_SOCKET = `module.${MODULE_ID}`;
export const CUSTOM_BACKGROUND_SETTING = 'allowCustomBackgroundCreation';

const TOOL_TYPE_KEYS = ['art', 'game', 'music'];
const DEFAULT_BACKGROUND_IMG = 'systems/dnd5e/icons/svg/items/background.svg';

/**
 * Custom 2024 background creation is available when modern rules are active
 * and the GM has left the access-control setting enabled.
 * @returns {boolean}
 */
export function isCustomBackgroundCreationEnabled() {
  if (getDndRulesVersion() !== '2024') return false;
  return Boolean(safeGetSetting(MODULE_ID, CUSTOM_BACKGROUND_SETTING, true));
}

export function slugifyBackgroundIdentifier(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'custom-background';
}

export function lockedAbilitiesForSelection(abilities = []) {
  const selected = new Set(abilities);
  return CUSTOM_BACKGROUND_ABILITIES.filter((ability) => !selected.has(ability));
}

export function toolGrantKey(toolId, toolType = null) {
  const id = String(toolId || '').trim();
  if (!id) return '';
  if (id.startsWith('tool:')) return id;
  if (toolType && TOOL_TYPE_KEYS.includes(toolType)) return `tool:${toolType}:${id}`;
  return `tool:${id}`;
}

function uniqueStrings(values) {
  return [...new Set((values || []).map((value) => String(value || '').trim()).filter(Boolean))];
}

function abilityLabel(ability) {
  const config = globalThis.CONFIG?.DND5E?.abilities?.[ability];
  if (!config) return ability;
  if (typeof config === 'string') return config;
  return config.label || ability;
}

function skillLabel(skill) {
  const config = globalThis.CONFIG?.DND5E?.skills?.[skill];
  if (!config) return skill;
  return config.label || skill;
}

/**
 * @param {object} form
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateCustomBackground(form = {}) {
  const errors = [];
  const name = String(form.name || '').trim();
  const abilities = uniqueStrings(form.abilities);
  const skills = uniqueStrings(form.skills);
  const featUuid = String(form.featUuid || '').trim();
  const tool = String(form.tool || '').trim();

  if (!name) errors.push('name');
  if (abilities.length !== 3 || abilities.some((ability) => !CUSTOM_BACKGROUND_ABILITIES.includes(ability))) {
    errors.push('abilities');
  }
  if (!featUuid) errors.push('feat');
  if (skills.length !== 2) errors.push('skills');
  if (!tool) errors.push('tool');

  return { valid: errors.length === 0, errors };
}

function randomId() {
  if (globalThis.foundry?.utils?.randomID) return foundry.utils.randomID();
  return Math.random().toString(36).slice(2, 18);
}

function buildDescription({ name, abilities, featName, featUuid, skills, toolLabel }) {
  const abilityText = abilities.map(abilityLabel).join(', ');
  const skillText = skills.map(skillLabel).join(' and ');
  const featLink = featUuid ? `@UUID[${featUuid}]{${featName || featUuid}}` : (featName || '');
  return [
    `<p><strong>Ability Scores:</strong> ${abilityText}</p>`,
    `<p><strong>Feat:</strong> ${featLink}</p>`,
    `<p><strong>Skill Proficiencies:</strong> ${skillText}</p>`,
    `<p><strong>Tool Proficiency:</strong> ${toolLabel || ''}</p>`,
    `<p><strong>Equipment:</strong> 50 GP</p>`,
    `<p>${name}</p>`,
  ].join('');
}

/**
 * Build a world Item data object matching PHB 2024 background structure.
 * @param {object} form
 * @param {object} [options]
 * @param {string} [options.userId]
 * @param {string} [options.folderId]
 * @returns {object}
 */
export function buildCustomBackgroundItemData(form, { userId = null, folderId = null } = {}) {
  const validation = validateCustomBackground(form);
  if (!validation.valid) {
    throw new Error(`Invalid custom background: ${validation.errors.join(', ')}`);
  }

  const name = String(form.name).trim();
  const abilities = uniqueStrings(form.abilities);
  const skills = uniqueStrings(form.skills);
  const toolKey = toolGrantKey(form.tool, form.toolType);
  const featUuid = String(form.featUuid).trim();
  const featName = String(form.featName || '').trim();
  const toolLabel = String(form.toolLabel || form.tool || '').trim();
  const locked = lockedAbilitiesForSelection(abilities);
  const img = form.featImg || DEFAULT_BACKGROUND_IMG;

  const ownership = { default: 0 };
  if (userId) ownership[userId] = 3;

  return {
    name,
    type: 'background',
    img,
    folder: folderId,
    ownership,
    flags: {
      [MODULE_ID]: {
        [CUSTOM_BACKGROUND_FLAG]: true,
        createdBy: userId,
      },
    },
    system: {
      identifier: slugifyBackgroundIdentifier(name),
      wealth: '50',
      startingEquipment: [],
      description: {
        value: buildDescription({ name, abilities, featName, featUuid, skills, toolLabel }),
        chat: '',
      },
      source: {
        custom: 'Actor Studio',
        rules: '2024',
        book: '',
        page: '',
        license: '',
        revision: 1,
      },
      advancement: [
        {
          _id: randomId(),
          type: 'AbilityScoreImprovement',
          level: 0,
          title: 'Background Ability Score Improvement',
          configuration: {
            cap: 2,
            fixed: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
            locked,
            points: 3,
          },
          value: { type: 'asi' },
        },
        {
          _id: randomId(),
          type: 'Trait',
          level: 0,
          title: 'Background Proficiencies',
          configuration: {
            mode: 'default',
            allowReplacements: false,
            grants: [
              toolKey,
              `skills:${skills[0]}`,
              `skills:${skills[1]}`,
            ],
            choices: [],
          },
          value: { chosen: [] },
        },
        {
          _id: randomId(),
          type: 'ItemGrant',
          level: 0,
          title: 'Background Feat',
          configuration: {
            items: [{ optional: false, uuid: featUuid }],
            optional: false,
            spell: null,
          },
          value: {},
        },
        {
          _id: randomId(),
          type: 'Trait',
          level: 0,
          title: 'Choose Languages',
          configuration: {
            mode: 'default',
            allowReplacements: false,
            grants: ['languages:standard:common'],
            choices: [{ count: 2, pool: ['languages:standard:*'] }],
          },
          value: { chosen: [] },
        },
      ],
    },
  };
}

export function getCustomBackgroundWorldOptions() {
  const items = globalThis.game?.items;
  if (!items) return [];
  const list = typeof items.filter === 'function' ? items.filter((item) => item?.type === 'background') : [];
  return list
    .filter((item) => item.getFlag?.(MODULE_ID, CUSTOM_BACKGROUND_FLAG) || item.flags?.[MODULE_ID]?.[CUSTOM_BACKGROUND_FLAG])
    .map((item) => ({
      label: item.name,
      value: item.uuid,
      uuid: item.uuid,
      img: item.img,
      type: 'background',
      packLabel: t('Tabs.Background.Custom.WorldGroup'),
      sourceBook: null,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function featSubtype(item) {
  return item?.system?.type?.subtype || item?.system?.type?.value || item?.['system.type.subtype'] || null;
}

export async function getOriginFeatOptions() {
  const packs = getPacksFromSettings('feats') || [];
  const options = [];

  if (packs.length) {
    const items = await extractItemsFromPacksAsync(
      packs,
      ['name', 'img', 'type', 'uuid'],
      ['system.type.subtype', 'system.type.value'],
    );
    for (const item of items) {
      if (item.type !== 'feat') continue;
      let subtype = featSubtype(item);
      if (!subtype && item.uuid) {
        const doc = await fromUuid(item.uuid);
        subtype = featSubtype(doc);
        if (!item.name && doc?.name) item.name = doc.name;
        if (!item.img && doc?.img) item.img = doc.img;
      }
      if (subtype !== 'origin') continue;
      options.push({
        label: item.name,
        value: item.uuid,
        img: item.img,
      });
    }
  }

  const worldItems = globalThis.game?.items;
  if (worldItems && typeof worldItems.filter === 'function') {
    for (const item of worldItems.filter((entry) => entry?.type === 'feat')) {
      if (featSubtype(item) !== 'origin') continue;
      options.push({
        label: item.name,
        value: item.uuid,
        img: item.img,
      });
    }
  }

  const seenUuid = new Set();
  const seenLabel = new Set();
  return options
    .filter((option) => {
      if (!option.value || seenUuid.has(option.value)) return false;
      const labelKey = String(option.label || '').trim().toLowerCase();
      if (!labelKey || seenLabel.has(labelKey)) return false;
      seenUuid.add(option.value);
      seenLabel.add(labelKey);
      return true;
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function getSkillOptions() {
  const skills = globalThis.CONFIG?.DND5E?.skills || {};
  return Object.entries(skills)
    .map(([value, data]) => ({
      value,
      label: typeof data === 'string' ? data : (data?.label || value),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function flattenToolChoices(choices, results = []) {
  if (!choices) return results;

  if (typeof choices.asSet === 'function') {
    for (const key of choices.asSet()) {
      if (!key || key.endsWith(':*') || key.endsWith(':ALL')) continue;
      const match = typeof choices.find === 'function' ? choices.find(key) : null;
      const data = match?.[1];
      results.push({
        value: key,
        label: data?.label || key,
      });
    }
    return results;
  }

  const entries = typeof choices.entries === 'function'
    ? [...choices.entries()]
    : Object.entries(choices);

  for (const [key, data] of entries) {
    if (!key || key.endsWith(':*') || key.endsWith(':ALL')) continue;
    if (data?.children) {
      flattenToolChoices(data.children, results);
      continue;
    }
    if (data?.selectable === false) continue;
    results.push({
      value: key,
      label: data?.label || key,
    });
  }
  return results;
}

export async function getToolOptions() {
  const Trait = globalThis.dnd5e?.documents?.Trait || globalThis.game?.dnd5e?.documents?.Trait;
  if (Trait?.choices) {
    const choices = await Trait.choices('tool', { prefixed: true });
    return flattenToolChoices(choices).sort((a, b) => a.label.localeCompare(b.label));
  }

  const tools = globalThis.CONFIG?.DND5E?.tools || {};
  return Object.entries(tools)
    .map(([value, data]) => ({
      value: toolGrantKey(value),
      label: data?.label || value,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

async function getOrCreateCustomBackgroundFolder() {
  const folders = globalThis.game?.folders;
  const existing = folders?.find?.((folder) => (
    folder.type === 'Item' && folder.getFlag?.(MODULE_ID, CUSTOM_BACKGROUND_FOLDER_FLAG)
  ));
  if (existing) return existing.id;

  const folder = await Folder.create({
    name: t('Tabs.Background.Custom.FolderName'),
    type: 'Item',
    flags: { [MODULE_ID]: { [CUSTOM_BACKGROUND_FOLDER_FLAG]: true } },
  });
  return folder?.id || null;
}

/**
 * Create the custom background Item. Call on a GM client.
 * @param {object} form
 * @param {string} userId
 * @returns {Promise<Item>}
 */
export async function createCustomBackgroundAsGm(form, userId) {
  if (!isCustomBackgroundCreationEnabled()) {
    throw new Error(t('Tabs.Background.Custom.Disabled'));
  }
  const validation = validateCustomBackground(form);
  if (!validation.valid) {
    throw new Error(t('Tabs.Background.Custom.Invalid'));
  }

  const folderId = await getOrCreateCustomBackgroundFolder();
  const data = buildCustomBackgroundItemData(form, { userId, folderId });
  const item = await Item.create(data);
  if (!item) throw new Error(t('Tabs.Background.Custom.CreateFailed'));
  return item;
}

function activeGmUser() {
  return globalThis.game?.users?.activeGM || null;
}

async function waitForItemUuid(uuid) {
  const existing = await fromUuid(uuid);
  if (existing) return existing;

  return await new Promise((resolve) => {
    const hookId = Hooks.on('createItem', (document) => {
      if (document?.uuid !== uuid) return;
      Hooks.off('createItem', hookId);
      resolve(document);
    });

    fromUuid(uuid).then((document) => {
      if (!document) return;
      Hooks.off('createItem', hookId);
      resolve(document);
    });
  });
}

/**
 * Create a custom background, using a GM socket hop when the current user is not a GM.
 * @param {object} form
 * @returns {Promise<{ uuid: string, name: string }>}
 */
export async function createCustomBackground(form) {
  const validation = validateCustomBackground(form);
  if (!validation.valid) {
    throw new Error(t('Tabs.Background.Custom.Invalid'));
  }
  if (!isCustomBackgroundCreationEnabled()) {
    throw new Error(t('Tabs.Background.Custom.Disabled'));
  }

  const userId = game.user?.id;
  if (game.user?.isGM) {
    const item = await createCustomBackgroundAsGm(form, userId);
    return { uuid: item.uuid, name: item.name };
  }

  const gm = activeGmUser();
  if (!gm) {
    throw new Error(t('Tabs.Background.Custom.NoGm'));
  }

  const requestId = randomId();
  return await new Promise((resolve, reject) => {
    const handler = (message) => {
      if (message?.type !== 'customBackground') return;
      if (message.requestId !== requestId) return;
      game.socket.off(CUSTOM_BACKGROUND_SOCKET, handler);
      if (message.action === 'created' && message.uuid) {
        waitForItemUuid(message.uuid)
          .then(() => resolve({ uuid: message.uuid, name: message.name }))
          .catch(reject);
        return;
      }
      reject(new Error(message.error || t('Tabs.Background.Custom.CreateFailed')));
    };

    game.socket.on(CUSTOM_BACKGROUND_SOCKET, handler);
    game.socket.emit(CUSTOM_BACKGROUND_SOCKET, {
      type: 'customBackground',
      action: 'create',
      requestId,
      userId,
      form,
    });
  });
}

export function registerCustomBackgroundSocket() {
  if (!globalThis.game?.socket) return;

  game.socket.on(CUSTOM_BACKGROUND_SOCKET, async (message) => {
    if (message?.type !== 'customBackground') return;
    if (message.action !== 'create') return;
    if (!game.user?.isGM) return;
    if (game.users?.activeGM && game.users.activeGM.id !== game.user.id) return;

    try {
      const item = await createCustomBackgroundAsGm(message.form, message.userId);
      game.socket.emit(CUSTOM_BACKGROUND_SOCKET, {
        type: 'customBackground',
        action: 'created',
        requestId: message.requestId,
        uuid: item.uuid,
        name: item.name,
      });
    } catch (error) {
      window.GAS?.log?.e?.('[CustomBackground] GM create failed', error);
      game.socket.emit(CUSTOM_BACKGROUND_SOCKET, {
        type: 'customBackground',
        action: 'error',
        requestId: message.requestId,
        error: error?.message || t('Tabs.Background.Custom.CreateFailed'),
      });
    }
  });
}
