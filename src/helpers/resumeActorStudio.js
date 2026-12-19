import {
  abilityGenerationMethod,
  actorInGame,
  background,
  characterClass,
  characterSubClass,
  isActorCreated,
  isLevelUp,
  isNewMultiClass,
  preAdvancementSelections,
  race,
  readOnlyTabs,
  subRace,
  tabs,
  activeTab,
  dropItemRegistry,
} from '~/src/stores/index';
import { getWorkflowFSM, WORKFLOW_EVENTS, workflowFSMContext } from '~/src/helpers/WorkflowStateMachine';
import { createActorInGameAndEmbedItems } from '~/src/lib/workflow';
import {
  findActorItemByType,
  getDroppedOriginRecord,
  getFirstMissingOriginTab,
  getOriginSourceUuid,
  getResumeReadOnlyTabs,
  getSavedCreationSelectionUuid,
  getResumeAbilityGenerationMethod,
  hasSavedOriginSelections,
  isIncompleteActorStudioCharacter,
  isPostCreateIncomplete,
  isWorldActor,
  ORIGIN_ITEM_TYPES,
  resolveItemUuid,
  resolveWorldActor,
} from '~/src/helpers/incompleteActor';
import { getCharacterCreationTabs } from '~/src/stores/index';
import { get } from 'svelte/store';
import { destroyAdvancementManagers } from '~/src/helpers/AdvancementManager';

export { getResumeAbilityGenerationMethod };

/**
 * Resolve the original selectable document for an origin type.
 * Mid-advancement, dnd5e has not committed the item yet, so fall back to
 * droppedItems / creationSelections UUIDs.
 * @param {object} actor
 * @param {string} type
 * @returns {Promise<object|null>}
 */
export async function resolveOriginSelection(actor, type) {
  const embedded = findActorItemByType(actor, type);
  if (embedded) {
    const sourceUuid = getOriginSourceUuid(embedded);
    const sourceDoc = await resolveItemUuid(sourceUuid);
    return sourceDoc || embedded;
  }

  const droppedUuid = getDroppedOriginRecord(actor, type)?.uuid;
  const droppedDoc = await resolveItemUuid(droppedUuid);
  if (droppedDoc) return droppedDoc;

  const savedUuid = getSavedCreationSelectionUuid(actor, type === 'class' ? 'class' : type);
  return resolveItemUuid(savedUuid);
}

/**
 * Copy existing origin items and identity from a world actor into creation stores.
 * Does not delete or replace items already on the actor.
 * @param {object} actor
 * @returns {Promise<void>}
 */
export async function hydrateCreationStoresFromActor(actor) {
  if (!actor) return;

  const raceItem = await resolveOriginSelection(actor, ORIGIN_ITEM_TYPES.race);
  const backgroundItem = await resolveOriginSelection(actor, ORIGIN_ITEM_TYPES.background);
  const classItem = await resolveOriginSelection(actor, ORIGIN_ITEM_TYPES.class);
  const subclassItem = await resolveOriginSelection(actor, ORIGIN_ITEM_TYPES.subclass);

  race.set(raceItem);
  subRace.set(null);
  background.set(backgroundItem);
  characterClass.set(classItem);
  characterSubClass.set(subclassItem);
  actorInGame.set(actor);
  abilityGenerationMethod.set(getResumeAbilityGenerationMethod());

  preAdvancementSelections.set({
    race: raceItem || undefined,
    background: backgroundItem || undefined,
    class: classItem || undefined,
    subclass: subclassItem || undefined,
  });
}

function hasHydratedOriginSelections() {
  return Boolean(get(race) && get(background) && get(characterClass));
}

async function continuePostCreateWorkflow() {
  readOnlyTabs.set(['abilities', 'race', 'background', 'class']);
  isActorCreated.set(true);

  const fsm = getWorkflowFSM();
  const currentState = fsm.getCurrentState?.();
  if (currentState === 'idle' || currentState === 'creating_character') {
    fsm.handle(WORKFLOW_EVENTS.START_CHARACTER_CREATION);
  }

  await createActorInGameAndEmbedItems({
    actor: actorInGame,
    stores: {
      race,
      subRace,
      background,
      characterClass,
      characterSubClass,
      isLevelUp,
      preAdvancementSelections,
      actorInGame,
      tabs,
      activeTab,
      isNewMultiClass,
    },
    dropItemRegistry,
  });

  isActorCreated.set(true);
  fsm.handle(WORKFLOW_EVENTS.CHARACTER_CREATED);
}

/**
 * Resume Actor Studio for an existing incomplete world actor.
 * Mid-advancement closes restore saved selections and re-queue missing drops.
 * @param {object} actor
 * @returns {Promise<void>}
 */
export async function resumeIncompleteActorStudio(actor) {
  const worldActor = resolveWorldActor(actor) || actor;
  if (!isWorldActor(worldActor) || !isIncompleteActorStudioCharacter(worldActor)) return;

  try {
    destroyAdvancementManagers();
  } catch (_) {
    // Resume should still continue if leftover manager DOM is already gone.
  }

  await hydrateCreationStoresFromActor(worldActor);
  workflowFSMContext.actor = worldActor;

  const creationTabs = getCharacterCreationTabs();
  tabs.set(creationTabs);

  const canContinuePostCreate = isPostCreateIncomplete(worldActor)
    && (hasHydratedOriginSelections() || hasSavedOriginSelections(worldActor));
  if (canContinuePostCreate) {
    if (!hasHydratedOriginSelections()) {
      await hydrateCreationStoresFromActor(worldActor);
    }
    if (hasHydratedOriginSelections()) {
      await continuePostCreateWorkflow();
      return;
    }
  }

  isActorCreated.set(false);
  readOnlyTabs.set(getResumeReadOnlyTabs(worldActor));
  const tabOrder = creationTabs.map((tab) => tab.id);
  activeTab.set(getFirstMissingOriginTab(worldActor, tabOrder));
}
