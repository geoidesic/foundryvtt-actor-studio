import { get } from 'svelte/store';
import { MODULE_ID } from '~/src/helpers/constants';
import { advancementEntriesToArray, delay, getItemsArray, safeGetSetting } from '~/src/helpers/Utility';
import { actorInGame } from '~/src/stores/storeDefinitions';
import { dropItemRegistry } from '~/src/stores/advancements';
import { findActorItemByType, getActorStudioFlag, resolveWorldActor } from '~/src/helpers/incompleteActor';

export const ADVANCEMENT_PROGRESS_FLAG = 'advancementProgress';

const DROP_ID_TO_ITEM_TYPE = {
  race: 'race',
  subRace: 'race',
  background: 'background',
  characterClass: 'class',
  characterSubClass: 'subclass',
};

function stripModuleFlags(data) {
  if (!data || typeof data !== 'object') return data;
  if (data.flags?.[MODULE_ID]) {
    const flags = { ...data.flags };
    delete flags[MODULE_ID];
    data.flags = flags;
  }
  return data;
}

function cloneToObject(clone) {
  if (!clone) return null;
  const raw = typeof clone.toObject === 'function'
    ? clone.toObject()
    : {
      ...clone,
      items: getItemsArray(clone.items).map((item) => (
        typeof item?.toObject === 'function' ? item.toObject() : item
      )),
      system: clone.system,
    };
  const data = plainValue(raw) || {};
  stripModuleFlags(data);
  data.items = getItemsArray(data.items).map((item) => stripModuleFlags({ ...item }));
  return {
    name: data.name,
    system: {
      abilities: data.system?.abilities,
      attributes: data.system?.attributes,
      traits: data.system?.traits,
      details: data.system?.details,
      skills: data.system?.skills,
    },
    items: data.items,
  };
}

function plainValue(value) {
  if (!value) return value;
  if (typeof value.toObject === 'function') return value.toObject();
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_) {
    return value;
  }
}

export function getAdvancementStepIndex(app) {
  if (!app) return 0;
  if (Number.isInteger(app._stepIndex)) return app._stepIndex;
  const steps = Array.isArray(app.steps) ? app.steps : [];
  const index = steps.indexOf(app.step);
  return index >= 0 ? index : 0;
}

export function collectAdvancementStepValues(app) {
  const values = {};
  const steps = Array.isArray(app?.steps) ? app.steps : [];
  for (const step of steps) {
    const advancement = step?.flow?.advancement;
    const id = advancement?.id ?? advancement?._id;
    if (!id) continue;
    const level = step.flow?.level ?? step.level ?? 0;
    values[`${id}:${level}`] = plainValue(advancement.value);
  }
  return values;
}

export function getCurrentAdvancementApp() {
  try {
    const process = get(dropItemRegistry.currentProcess);
    if (process?.app) return process.app;
  } catch (_) {
    // Store may be unavailable during tests.
  }
  return globalThis.window?.GAS?.advancementManager?.app ?? null;
}

function itemDocumentId(item) {
  return item?.id ?? item?._id ?? null;
}

/**
 * True when this manager is advancing the origin item for the current drop.
 * Level-up managers reuse an item already on the actor, so an empty "new item"
 * set is treated as a match.
 */
export function managerBelongsToDrop(app, dropId) {
  const type = DROP_ID_TO_ITEM_TYPE[dropId];
  if (!type || !app?.clone) return true;
  const worldIds = new Set(getItemsArray(app.actor?.items).map(itemDocumentId).filter(Boolean));
  const added = getItemsArray(app.clone?.items).filter((item) => {
    const id = itemDocumentId(item);
    return Boolean(id && !worldIds.has(id) && ['race', 'background', 'class', 'subclass'].includes(item?.type));
  });
  if (!added.length) return true;
  return added.some((item) => item?.type === type);
}

const DROP_ORDER = ['race', 'subRace', 'background', 'characterClass', 'characterSubClass'];

function previousDropStillOpen(actor, existing, nextDropId) {
  if (!existing?.dropId || !nextDropId || existing.dropId === nextDropId) return false;
  const existingIndex = DROP_ORDER.indexOf(existing.dropId);
  const nextIndex = DROP_ORDER.indexOf(nextDropId);
  // Only an earlier unfinished origin may block a later snapshot.
  if (existingIndex < 0 || nextIndex < 0 || existingIndex >= nextIndex) return false;
  const type = DROP_ID_TO_ITEM_TYPE[existing.dropId];
  if (!type) return false;
  return !findActorItemByType(actor, type);
}

export function getAdvancementProgress(actor) {
  const progress = getActorStudioFlag(actor, ADVANCEMENT_PROGRESS_FLAG);
  if (!progress || typeof progress !== 'object') return null;
  if (!progress.dropId || !progress.clone) return null;
  return progress;
}

export function buildAdvancementProgressSnapshot(app, dropId) {
  if (!app?.clone || !dropId) return null;
  return {
    dropId,
    stepIndex: getAdvancementStepIndex(app),
    clone: cloneToObject(app.clone),
    stepValues: collectAdvancementStepValues(app),
  };
}

function resolvePersistActor(app) {
  return resolveWorldActor(get(actorInGame))
    || resolveWorldActor(app?.actor)
    || app?.actor
    || null;
}

export async function persistAdvancementProgress(app = getCurrentAdvancementApp(), dropId = null) {
  const actor = resolvePersistActor(app);
  if (!actor || typeof actor.setFlag !== 'function') return null;

  let processId = dropId;
  if (!processId) {
    try {
      processId = get(dropItemRegistry.currentProcess)?.id ?? null;
    } catch (_) {
      processId = null;
    }
  }
  if (!processId) {
    processId = app?._gasDropId ?? getAdvancementProgress(actor)?.dropId ?? null;
  }

  const snapshot = buildAdvancementProgressSnapshot(app, processId);
  if (!snapshot) return null;

  const existing = getAdvancementProgress(actor);
  if (previousDropStillOpen(actor, existing, snapshot.dropId)) {
    return existing;
  }
  if (
    existing
    && existing.dropId === snapshot.dropId
    && Number(existing.stepIndex) > Number(snapshot.stepIndex)
    && (!app._gasProgressRestored || app._gasRestoreInProgress)
  ) {
    return existing;
  }

  await actor.setFlag(MODULE_ID, ADVANCEMENT_PROGRESS_FLAG, snapshot);
  return snapshot;
}

export async function persistCurrentAdvancementProgress() {
  const app = getCurrentAdvancementApp();
  if (!app?.clone) return null;
  const actor = resolvePersistActor(app);
  let dropId = null;
  try {
    dropId = get(dropItemRegistry.currentProcess)?.id ?? null;
  } catch (_) {
    dropId = null;
  }
  const snapshot = buildAdvancementProgressSnapshot(app, dropId);
  if (!actor || typeof actor.setFlag !== 'function' || !snapshot) return null;
  const existing = getAdvancementProgress(actor);
  if (previousDropStillOpen(actor, existing, snapshot.dropId)) {
    return existing;
  }
  if (
    existing
    && existing.dropId === snapshot.dropId
    && Number(existing.stepIndex) > Number(snapshot.stepIndex)
    && app._gasRestoreInProgress
  ) {
    return existing;
  }
  await actor.setFlag(MODULE_ID, ADVANCEMENT_PROGRESS_FLAG, snapshot);
  return snapshot;
}

export async function clearAdvancementProgress(actor) {
  const worldActor = resolveWorldActor(actor) || actor;
  if (!worldActor || typeof worldActor.unsetFlag !== 'function') return;
  try {
    await worldActor.unsetFlag(MODULE_ID, ADVANCEMENT_PROGRESS_FLAG);
  } catch (_) {
    if (typeof worldActor.setFlag === 'function') {
      await worldActor.setFlag(MODULE_ID, ADVANCEMENT_PROGRESS_FLAG, null);
    }
  }
}

function itemId(item) {
  return itemDocumentId(item);
}

async function waitForRestoredStep(app, targetIndex) {
  const threshold = safeGetSetting(MODULE_ID, 'advancementCaptureTimerThreshold', 300);
  const maxPasses = Math.max(1, (app?.steps?.length || 1) + 1);
  // dnd5e render() starts automatic #forward without awaiting it.
  for (let pass = 0; pass < maxPasses && app?.step && getAdvancementStepIndex(app) < targetIndex; pass += 1) {
    const before = getAdvancementStepIndex(app);
    await delay(threshold);
    const after = getAdvancementStepIndex(app);
    if (after >= targetIndex || !app.step) break;
    if (after === before && !app.step?.automatic) break;
  }
  if (targetIndex > 0) {
    await delay(threshold);
  }
}

function findCloneOriginItem(clone, worldActor, dropId) {
  const type = DROP_ID_TO_ITEM_TYPE[dropId];
  if (!type) return null;
  const worldIds = new Set(getItemsArray(worldActor?.items).map(itemId).filter(Boolean));
  const cloneItems = getItemsArray(clone?.items);
  return cloneItems.find((item) => item?.type === type && !worldIds.has(itemId(item)))
    || cloneItems.find((item) => item?.type === type)
    || null;
}

function setAdvancementValue(item, id, value) {
  const source = item?._source?.system?.advancement;
  const live = item?.system?.advancement;
  const array = Array.isArray(source) ? source : (Array.isArray(live) ? live : null);

  if (array) {
    const target = array.find((adv) => (adv?._id ?? adv?.id) === id);
    if (target) target.value = value;
    const liveTarget = Array.isArray(live)
      ? live.find((adv) => (adv?._id ?? adv?.id) === id)
      : null;
    if (liveTarget && liveTarget !== target) liveTarget.value = value;
    return;
  }

  if (typeof item.updateSource === 'function') {
    item.updateSource({ [`system.advancement.${id}.value`]: value });
    return;
  }

  const target = advancementEntriesToArray(live).find((adv) => (adv?._id ?? adv?.id) === id)
    ?? live?.[id]
    ?? live?.get?.(id);
  if (target) target.value = value;
}

function applySavedStepValues(liveClone, stepValues) {
  if (!liveClone || !stepValues || typeof stepValues !== 'object') return;
  for (const item of getItemsArray(liveClone.items)) {
    for (const entry of advancementEntriesToArray(item?.system?.advancement)) {
      const id = entry?._id ?? entry?.id;
      if (!id) continue;
      const match = Object.entries(stepValues).find(([key]) => key.startsWith(`${id}:`));
      if (!match || match[1] == null) continue;
      const value = plainValue(match[1]);
      setAdvancementValue(item, id, value);
    }
  }
}

function copySystemAdvancementValues(fromItem, toItem) {
  if (!fromItem || !toItem) return;
  const fromEntries = advancementEntriesToArray(fromItem.system?.advancement);
  for (const entry of fromEntries) {
    const id = entry?._id ?? entry?.id;
    if (!id || entry.value == null) continue;
    const value = plainValue(entry.value);
    setAdvancementValue(toItem, id, value);
  }
}

function copyActorAdvancementState(savedClone, liveClone) {
  if (!savedClone?.system || !liveClone) return;
  const patch = {};
  for (const key of ['abilities', 'attributes', 'traits', 'details', 'skills']) {
    if (savedClone.system[key] != null) {
      patch[`system.${key}`] = plainValue(savedClone.system[key]);
    }
  }
  if (!Object.keys(patch).length) return;
  if (typeof liveClone.updateSource === 'function') {
    liveClone.updateSource(patch);
  } else {
    liveClone.system = { ...(liveClone.system || {}), ...plainValue(savedClone.system) };
  }
}

function addMissingCloneItems(savedClone, liveClone, worldActor, originIds) {
  const worldIds = new Set(getItemsArray(worldActor?.items).map(itemId).filter(Boolean));
  const liveIds = new Set(getItemsArray(liveClone?.items).map(itemId).filter(Boolean));
  const missing = getItemsArray(savedClone?.items).filter((item) => {
    const id = itemId(item);
    if (!id || originIds.has(id) || worldIds.has(id) || liveIds.has(id)) return false;
    return true;
  });
  if (!missing.length) return;
  if (typeof liveClone.updateSource === 'function') {
    liveClone.updateSource({ items: missing });
  } else if (Array.isArray(liveClone.items)) {
    liveClone.items.push(...missing);
  }
}

export function applyAdvancementSnapshotToClone(app, snapshot) {
  if (!app?.clone || !snapshot?.clone) return false;
  const liveClone = app.clone;
  const savedClone = snapshot.clone;
  const worldActor = app.actor;
  const savedOrigin = findCloneOriginItem(savedClone, worldActor, snapshot.dropId);
  const liveOrigin = findCloneOriginItem(liveClone, worldActor, snapshot.dropId);

  copyActorAdvancementState(savedClone, liveClone);

  if (savedOrigin && liveOrigin) {
    copySystemAdvancementValues(savedOrigin, liveOrigin);
  }

  applySavedStepValues(liveClone, snapshot.stepValues);

  const originIds = new Set([itemId(savedOrigin), itemId(liveOrigin)].filter(Boolean));
  addMissingCloneItems(savedClone, liveClone, worldActor, originIds);

  for (const savedItem of getItemsArray(savedClone.items)) {
    const liveItem = getItemsArray(liveClone.items).find((item) => (
      itemId(item) === itemId(savedItem)
      || (item?.type === savedItem?.type && item?.name === savedItem?.name)
    ));
    if (liveItem && liveItem !== liveOrigin) {
      copySystemAdvancementValues(savedItem, liveItem);
    }
  }

  if (typeof liveClone.reset === 'function') liveClone.reset();
  return true;
}

function markStepsAutomaticUntil(app, targetIndex) {
  const steps = Array.isArray(app?.steps) ? app.steps : [];
  for (let i = 0; i < targetIndex && i < steps.length; i += 1) {
    const step = steps[i];
    if (!step) continue;
    step.automatic = true;
    if (step.flow) {
      step.flow.submit = async () => {};
      step.flow._updateObject = async () => {};
    }
  }
}

/**
 * Restore a saved advancement clone onto a freshly opened manager and skip
 * steps the player already completed.
 * @param {object} app
 * @param {object} snapshot
 * @returns {Promise<boolean>}
 */
export async function restoreAdvancementProgress(app, snapshot) {
  if (!app || !snapshot?.clone) return false;
  if (app._gasProgressRestored) return false;

  app._gasProgressRestored = true;
  app._gasRestoreInProgress = true;
  app._gasProgressSnapshot = snapshot;
  applyAdvancementSnapshotToClone(app, snapshot);

  const targetIndex = Number(snapshot.stepIndex) || 0;
  const currentIndex = getAdvancementStepIndex(app);
  if (targetIndex > currentIndex) {
    markStepsAutomaticUntil(app, targetIndex);
  }
  try {
    if (typeof app.render === 'function') {
      await app.render(true);
    }
    if (targetIndex > currentIndex) {
      await waitForRestoredStep(app, targetIndex);
    }
    // dnd5e ASI apply({ initial: true }) rewrites advancement.value on every render
    // and drops restored assignments unless they are copied back afterwards.
    applyAdvancementSnapshotToClone(app, snapshot);
    if (typeof app.step?.flow?.render === 'function') {
      await app.step.flow.render({ force: true });
    }
  } finally {
    app._gasRestoreInProgress = false;
  }

  return true;
}

export function shouldRestoreAdvancementProgress(app, snapshot) {
  if (!app || !snapshot?.clone) return false;
  if (app._gasProgressRestored) return false;
  const currentIndex = getAdvancementStepIndex(app);
  const savedIndex = Number(snapshot.stepIndex) || 0;
  // A later render of the same manager (Next / Previous) must not rewind to the
  // snapshot written when this drop first opened.
  if (currentIndex > savedIndex) return false;
  return true;
}

export function bindAdvancementProgressPersistence(app) {
  const flow = app?.step?.flow;
  if (!flow || flow._gasProgressPersistBound || typeof flow.submit !== 'function') return;
  const originalSubmit = flow.submit.bind(flow);
  flow._gasProgressPersistBound = true;
  flow.submit = async (...args) => {
    const result = await originalSubmit(...args);
    try {
      await persistAdvancementProgress(app);
    } catch (_) {
      // Mid-step persistence is best-effort; close/render still persist.
    }
    return result;
  };
}

export async function maybeRestoreAdvancementProgress(app) {
  if (!app || app._gasProgressRestored) return false;
  const actor = resolveWorldActor(app.actor) || app.actor;
  const snapshot = getAdvancementProgress(actor);
  if (!snapshot) return false;

  let dropId = null;
  try {
    dropId = get(dropItemRegistry.currentProcess)?.id ?? null;
  } catch (_) {
    dropId = null;
  }
  if (dropId && snapshot.dropId !== dropId) return false;
  if (!managerBelongsToDrop(app, snapshot.dropId)) return false;
  if (!shouldRestoreAdvancementProgress(app, snapshot)) return false;

  return restoreAdvancementProgress(app, snapshot);
}
