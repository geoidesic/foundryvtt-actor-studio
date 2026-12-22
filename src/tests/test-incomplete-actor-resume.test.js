import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio',
  MODULE_CODE: 'GAS',
}));

vi.mock('~/src/helpers/Utility', () => ({
  getItemsArray: (collection) => {
    if (!collection) return [];
    if (Array.isArray(collection)) return collection;
    if (collection.contents) return collection.contents;
    try { return Array.from(collection); } catch (_) { return []; }
  },
}));

function makeActor({
  id = 'actor1',
  type = 'character',
  items = [],
  flags = {},
  isOwner = true,
} = {}) {
  return {
    id,
    type,
    isOwner,
    items,
    flags,
    getFlag: (moduleId, key) => flags?.[moduleId]?.[key],
  };
}

describe('incomplete Actor Studio character detection (#130)', () => {
  let helpers;

  beforeEach(async () => {
    vi.resetModules();
    globalThis.game = {
      actors: {
        get: (id) => (id === 'actor1' ? { id: 'actor1' } : null),
      },
      user: { isGM: false },
    };
    helpers = await import('~/src/helpers/incompleteActor.js');
  });

  it('treats a character missing race, background, or class as incomplete', () => {
    const actor = makeActor({
      items: [{ type: 'race', name: 'Human' }],
    });
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(true);
  });

  it('treats a hand-built character with race, background, and class as complete', () => {
    const actor = makeActor({
      items: [
        { type: 'race', name: 'Human' },
        { type: 'background', name: 'Acolyte' },
        { type: 'class', name: 'Fighter' },
      ],
    });
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(false);
  });

  it('treats asComplete false as incomplete even when origin items exist', () => {
    const actor = makeActor({
      items: [
        { type: 'race', name: 'Human' },
        { type: 'background', name: 'Acolyte' },
        { type: 'class', name: 'Wizard' },
      ],
      flags: { 'foundryvtt-actor-studio': { asComplete: false } },
    });
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(true);
  });

  it('treats a finished legacy character with origin items and dropped-item flags as complete', () => {
    const actor = makeActor({
      items: [
        { type: 'race', name: 'Human' },
        { type: 'background', name: 'Criminal' },
        { type: 'class', name: 'Fighter' },
      ],
      flags: {
        'foundryvtt-actor-studio': {
          droppedItems: {
            background: [{ name: 'Criminal', uuid: 'Compendium.dnd5e.backgrounds.Item.criminal' }],
          },
        },
      },
    });
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(false);
    expect(helpers.isPostCreateIncomplete(actor)).toBe(false);
  });

  it('treats leftover creation flags as incomplete when origin items are still missing', () => {
    const actor = makeActor({
      items: [{ type: 'race', name: 'Human' }],
      flags: {
        'foundryvtt-actor-studio': {
          droppedItems: {
            race: [{ name: 'Human', uuid: 'Compendium.dnd5e.races.Item.human' }],
          },
        },
      },
    });
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(true);
    expect(helpers.isPostCreateIncomplete(actor)).toBe(true);
  });

  it('treats asComplete true as complete', () => {
    const actor = makeActor({
      items: [],
      flags: { 'foundryvtt-actor-studio': { asComplete: true } },
    });
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(false);
  });

  it('ignores non-character actors', () => {
    const actor = makeActor({ type: 'npc', items: [] });
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(false);
  });

  it('does not queue origin drops for items already on the actor', () => {
    const actor = makeActor({
      items: [
        { type: 'race', name: 'Elf' },
        { type: 'class', name: 'Rogue' },
      ],
    });
    expect(helpers.shouldQueueOriginDrop(actor, 'race')).toBe(false);
    expect(helpers.shouldQueueOriginDrop(actor, 'background')).toBe(true);
    expect(helpers.shouldQueueOriginDrop(actor, 'characterClass')).toBe(false);
    expect(helpers.shouldQueueOriginDrop(actor, 'characterSubClass')).toBe(true);
  });

  it('locks only origin tabs that already have items', () => {
    const actor = makeActor({
      items: [{ type: 'race', name: 'Dwarf' }],
    });
    expect(helpers.getResumeReadOnlyTabs(actor)).toEqual(['race']);
    expect(helpers.getFirstMissingOriginTab(actor)).toBe('background');
  });

  it('resolves world actors only through game.actors', () => {
    const actor = makeActor({ id: 'actor1' });
    expect(helpers.isWorldActor(actor)).toBe(true);
    expect(helpers.isWorldActor(makeActor({ id: null }))).toBe(false);
    expect(helpers.resolveWorldActor(actor)?.id).toBe('actor1');
  });

  it('does not prompt when resume was dismissed', () => {
    const actor = makeActor({
      items: [],
      flags: { 'foundryvtt-actor-studio': { asResumeDismissed: true } },
    });
    expect(helpers.shouldPromptIncompleteActorResume(actor)).toBe(false);
  });

  it('treats a post-create actor as incomplete even before origin items commit', () => {
    const actor = makeActor({
      items: [],
      flags: {
        'foundryvtt-actor-studio': {
          asComplete: false,
          droppedItems: {
            race: [{ name: 'Elf', uuid: 'Compendium.dnd5e.races.Item.elf' }],
          },
          creationSelections: {
            race: 'Compendium.dnd5e.races.Item.elf',
            background: 'Compendium.dnd5e.backgrounds.Item.acolyte',
            class: 'Compendium.dnd5e.classes.Item.wizard',
          },
        },
      },
    });
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(true);
    expect(helpers.isPostCreateIncomplete(actor)).toBe(true);
    expect(helpers.getDroppedOriginRecord(actor, 'race')?.uuid).toBe('Compendium.dnd5e.races.Item.elf');
    expect(helpers.getSavedCreationSelectionUuid(actor, 'class')).toBe('Compendium.dnd5e.classes.Item.wizard');
    expect(helpers.getResumeReadOnlyTabs(actor)).toEqual(['abilities', 'race', 'background', 'class']);
  });

  it('prefers compendium source UUIDs over embedded actor item UUIDs', () => {
    expect(helpers.getOriginSourceUuid({
      uuid: 'Actor.abc.Item.xyz',
      _stats: { compendiumSource: 'Compendium.dnd5e.races.Item.elf' },
    })).toBe('Compendium.dnd5e.races.Item.elf');
  });

  it('detects persisted origin selections for mid-advancement resume', () => {
    const actor = makeActor({
      flags: {
        'foundryvtt-actor-studio': {
          asComplete: false,
          creationSelections: {
            race: 'Compendium.dnd-players-handbook.origins.Item.phbspHalfling000',
            background: 'Compendium.dnd-players-handbook.origins.Item.phbbgCriminal000',
            class: 'Compendium.dnd-players-handbook.classes.Item.phbftrFighter000',
          },
        },
      },
    });
    expect(helpers.hasSavedOriginSelections(actor)).toBe(true);
  });

  it('falls back to pack lookup when fromUuid cannot resolve a compendium UUID', async () => {
    const item = { name: 'Halfling', uuid: 'Compendium.dnd-players-handbook.origins.Item.phbspHalfling000' };
    globalThis.fromUuid = vi.fn(async () => null);
    globalThis.game.packs = {
      get: (key) => (key === 'dnd-players-handbook.origins'
        ? { getDocument: async (id) => (id === 'phbspHalfling000' ? item : null) }
        : null),
    };
    await expect(helpers.resolveItemUuid(item.uuid)).resolves.toEqual(item);
  });

  it('uses an enabled ability method on resume instead of forcing manual entry', () => {
    globalThis.game.settings = {
      get: (moduleId, key) => {
        if (key === 'allowManualInput') return false;
        if (key === 'allowStandardArray') return true;
        return false;
      },
    };
    expect(helpers.getResumeAbilityGenerationMethod()).toBe(4);
  });
});
