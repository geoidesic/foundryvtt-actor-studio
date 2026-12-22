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

/**
 * #324: Finished characters created in Actor Studio 2.11.0 are treated as
 * unfinished in 2.14.2, which hides Level Up and reopens character creation.
 */
describe('#324 finished characters from older Actor Studio versions', () => {
  let helpers;

  const legacyFinishedCharacter = () => ({
    id: 'legacy-actor',
    type: 'character',
    isOwner: true,
    items: [
      { type: 'race', name: 'Human' },
      { type: 'background', name: 'Acolyte' },
      { type: 'class', name: 'Wizard', system: { levels: 1 } },
    ],
    system: {
      details: {
        xp: { value: 300, max: 300 },
      },
    },
    // 2.11.0 recorded dropped origin items and did not write asComplete.
    flags: {
      'foundryvtt-actor-studio': {
        droppedItems: {
          race: [{ name: 'Human', uuid: 'Compendium.dnd5e.races.Item.human' }],
          background: [{ name: 'Acolyte', uuid: 'Compendium.dnd5e.backgrounds.Item.acolyte' }],
          class: [{ name: 'Wizard', uuid: 'Compendium.dnd5e.classes.Item.wizard' }],
        },
      },
    },
    getFlag(moduleId, key) {
      return this.flags?.[moduleId]?.[key];
    },
  });

  beforeEach(async () => {
    vi.resetModules();
    const actor = legacyFinishedCharacter();
    globalThis.game = {
      actors: { get: (id) => (id === actor.id ? actor : null) },
      user: { isGM: false },
    };
    helpers = await import('~/src/helpers/incompleteActor.js');
  });

  it('treats a finished 2.11.0 character with race, background, class, and dropped-item flags as complete', () => {
    const actor = legacyFinishedCharacter();
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(false);
  });

  it('does not show the Unfinished Character prompt for a finished 2.11.0 character', () => {
    const actor = legacyFinishedCharacter();
    expect(helpers.shouldPromptIncompleteActorResume(actor)).toBe(false);
  });

  it('keeps a truly unfinished character incomplete', () => {
    const actor = legacyFinishedCharacter();
    actor.items = [{ type: 'race', name: 'Human' }];
    actor.flags['foundryvtt-actor-studio'].asComplete = false;
    expect(helpers.isIncompleteActorStudioCharacter(actor)).toBe(true);
  });
});
