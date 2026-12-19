import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio',
  MODULE_CODE: 'GAS',
}));

vi.mock('~/src/stores/storeDefinitions', async () => {
  const { writable } = await import('svelte/store');
  return { actorInGame: writable(null) };
});

vi.mock('~/src/stores/advancements', async () => {
  const { writable } = await import('svelte/store');
  return {
    dropItemRegistry: {
      currentProcess: writable({ id: 'background' }),
    },
  };
});

vi.mock('~/src/helpers/Utility', () => ({
  getItemsArray: (collection) => {
    if (!collection) return [];
    if (Array.isArray(collection)) return collection;
    if (collection.contents) return collection.contents;
    try { return Array.from(collection); } catch (_) { return []; }
  },
  advancementEntriesToArray: (advancement) => {
    if (!advancement) return [];
    if (Array.isArray(advancement)) return advancement;
    if (typeof advancement.values === 'function') return Array.from(advancement.values());
    return Object.values(advancement);
  },
  delay: vi.fn(() => Promise.resolve()),
  safeGetSetting: vi.fn((module, key, defaultValue) => defaultValue),
}));

describe('advancement progress persistence (#130)', () => {
  let helpers;

  beforeEach(async () => {
    vi.resetModules();
    helpers = await import('~/src/helpers/advancementProgress.js');
  });

  it('builds a snapshot from the live advancement clone and step index', () => {
    const app = {
      step: { id: 'asi' },
      steps: [{ id: 'grant' }, { id: 'asi' }],
      clone: {
        toObject: () => ({
          name: 'Gamemaster',
          system: { abilities: { dex: { value: 16 } } },
          items: [{ _id: 'bg1', type: 'background', name: 'Criminal' }],
        }),
      },
    };
    app.steps[1] = app.step;
    app.step.flow = {
      level: 0,
      advancement: {
        id: 'asi-adv',
        value: { type: 'asi', assignments: { dex: 2 } },
      },
    };

    const snapshot = helpers.buildAdvancementProgressSnapshot(app, 'background');
    expect(snapshot.dropId).toBe('background');
    expect(snapshot.stepIndex).toBe(1);
    expect(snapshot.clone.system.abilities.dex.value).toBe(16);
    expect(snapshot.stepValues['asi-adv:0']).toEqual({ type: 'asi', assignments: { dex: 2 } });
  });

  it('copies saved advancement values onto a newly dropped clone item', () => {
    const liveOrigin = {
      id: 'new-bg',
      type: 'background',
      name: 'Criminal',
      system: {
        advancement: [{ _id: 'asi-adv', value: { type: 'asi' } }],
      },
      updateSource(patch) {
        const value = patch['system.advancement.asi-adv.value'];
        if (value) this.system.advancement[0].value = value;
      },
    };
    const liveClone = {
      items: [liveOrigin],
      system: { abilities: { dex: { value: 14 } } },
      updateSource(patch) {
        if (patch['system.abilities']) this.system.abilities = patch['system.abilities'];
      },
      reset: vi.fn(),
    };
    const app = {
      actor: { items: [] },
      clone: liveClone,
    };
    const snapshot = {
      dropId: 'background',
      stepIndex: 1,
      clone: {
        system: { abilities: { dex: { value: 16 } } },
        items: [{
          _id: 'old-bg',
          type: 'background',
          name: 'Criminal',
          system: {
            advancement: [{ _id: 'asi-adv', value: { type: 'asi', assignments: { dex: 2 } } }],
          },
        }],
      },
    };

    expect(helpers.applyAdvancementSnapshotToClone(app, snapshot)).toBe(true);
    expect(liveClone.system.abilities.dex.value).toBe(16);
    expect(liveOrigin.system.advancement[0].value.assignments.dex).toBe(2);
  });

  it('omits nested Actor Studio flags from the persisted clone snapshot', () => {
    const snapshot = helpers.buildAdvancementProgressSnapshot({
      step: { id: 'asi' },
      steps: [{ id: 'asi' }],
      clone: {
        toObject: () => ({
          name: 'Gamemaster',
          flags: {
            'foundryvtt-actor-studio': {
              advancementProgress: { dropId: 'background', clone: { name: 'nested' } },
            },
          },
          system: { abilities: { dex: { value: 16 } } },
          items: [{
            _id: 'bg1',
            type: 'background',
            name: 'Criminal',
            flags: { 'foundryvtt-actor-studio': { sourceUuid: 'Compendium.x' } },
          }],
        }),
      },
    }, 'background');

    expect(snapshot.clone.flags?.['foundryvtt-actor-studio']).toBeUndefined();
    expect(snapshot.clone.items[0].flags?.['foundryvtt-actor-studio']).toBeUndefined();
    expect(snapshot.clone.system.abilities.dex.value).toBe(16);
  });

  it('skips completed steps without re-submitting them', async () => {
    const originalSubmit = vi.fn();
    const firstFlow = { submit: originalSubmit, _updateObject: vi.fn(), render: vi.fn() };
    const secondFlow = { submit: vi.fn(), render: vi.fn() };
    const steps = [
      { flow: firstFlow, automatic: false },
      { flow: secondFlow, automatic: false },
    ];
    const app = {
      actor: { items: [] },
      steps,
      step: steps[0],
      clone: {
        items: [{
          id: 'bg1',
          type: 'background',
          name: 'Criminal',
          system: { advancement: [] },
        }],
        system: { abilities: {} },
        updateSource: vi.fn(),
        reset: vi.fn(),
      },
      render: vi.fn(async () => {
        app.step = steps[1];
      }),
    };

    await helpers.restoreAdvancementProgress(app, {
      dropId: 'background',
      stepIndex: 1,
      clone: {
        system: { abilities: { dex: { value: 16 } } },
        items: app.clone.items,
      },
    });

    expect(steps[0].automatic).toBe(true);
    expect(steps[0].flow.submit).not.toBe(originalSubmit);
    await expect(steps[0].flow.submit()).resolves.toBeUndefined();
    expect(originalSubmit).not.toHaveBeenCalled();
    expect(app.render).toHaveBeenCalled();
    expect(app._gasProgressRestored).toBe(true);
  });

  it('does not rewind a manager that has already advanced past the saved step', async () => {
    const steps = [{ id: 'asi' }, { id: 'trait' }];
    const app = {
      actor: {
        flags: {
          'foundryvtt-actor-studio': {
            advancementProgress: {
              dropId: 'background',
              stepIndex: 0,
              clone: { name: 'Gamemaster', items: [] },
            },
          },
        },
        items: [],
      },
      steps,
      step: steps[1],
      clone: { items: [], system: { abilities: {} } },
      render: vi.fn(),
    };

    expect(helpers.shouldRestoreAdvancementProgress(app, app.actor.flags['foundryvtt-actor-studio'].advancementProgress)).toBe(false);
    await expect(helpers.maybeRestoreAdvancementProgress(app)).resolves.toBe(false);
    expect(app.render).not.toHaveBeenCalled();
    expect(app._gasProgressRestored).toBeUndefined();
  });

  it('persists advancement progress after a mid-step flow submit', async () => {
    const setFlag = vi.fn(async () => {});
    const actor = {
      id: 'actor1',
      flags: { 'foundryvtt-actor-studio': {} },
      setFlag,
      items: [],
    };
    const flow = {
      submit: vi.fn(async () => 'ok'),
      level: 0,
      advancement: { id: 'asi-adv', value: { type: 'asi', assignments: { dex: 2, con: 1 } } },
    };
    const step = { flow, level: 0 };
    const app = {
      actor,
      _gasDropId: 'background',
      clone: {
        toObject: () => ({
          name: 'Gamemaster',
          system: { abilities: { dex: { value: 16 }, con: { value: 13 } } },
          items: [],
        }),
      },
      steps: [step],
      step,
    };

    globalThis.game = { actors: { get: (id) => (id === actor.id ? actor : null) } };
    helpers.bindAdvancementProgressPersistence(app);
    await expect(flow.submit()).resolves.toBe('ok');
    expect(setFlag).toHaveBeenCalledTimes(1);
    const snapshot = setFlag.mock.calls[0][2];
    expect(snapshot.stepIndex).toBe(0);
    expect(snapshot.stepValues['asi-adv:0'].assignments.dex).toBe(2);
    expect(snapshot.clone.system.abilities.dex.value).toBe(16);
  });

  it('waits until skipped steps have advanced before finishing restore', async () => {
    const { delay } = await import('~/src/helpers/Utility');
    const steps = [
      { flow: { submit: vi.fn(), _updateObject: vi.fn(), render: vi.fn() }, automatic: false },
      { flow: { submit: vi.fn(), render: vi.fn() }, automatic: false },
    ];
    const app = {
      actor: { items: [] },
      steps,
      step: steps[0],
      clone: {
        items: [{ id: 'bg1', type: 'background', name: 'Criminal', system: { advancement: [] } }],
        system: { abilities: {} },
        updateSource: vi.fn(),
        reset: vi.fn(),
      },
      render: vi.fn(async () => {
        // dnd5e returns from render before automatic #forward updates the step.
      }),
    };
    delay.mockImplementation(async () => {
      app.step = steps[1];
    });

    await helpers.restoreAdvancementProgress(app, {
      dropId: 'background',
      stepIndex: 1,
      clone: { system: { abilities: { dex: { value: 16 } } }, items: app.clone.items },
    });

    expect(app.step).toBe(steps[1]);
    expect(app._gasRestoreInProgress).toBe(false);
  });

  it('does not treat a class manager as the background drop', () => {
    const app = {
      actor: { items: [{ id: 'race1', type: 'race' }] },
      clone: {
        items: [
          { id: 'race1', type: 'race' },
          { id: 'class-new', type: 'class', name: 'Fighter' },
        ],
      },
    };
    expect(helpers.managerBelongsToDrop(app, 'background')).toBe(false);
    expect(helpers.managerBelongsToDrop(app, 'characterClass')).toBe(true);
  });

  it('does not overwrite unfinished background progress with a later class snapshot', async () => {
    const setFlag = vi.fn(async () => {});
    const actor = {
      id: 'actor1',
      items: [{ id: 'race1', type: 'race' }],
      flags: {
        'foundryvtt-actor-studio': {
          advancementProgress: {
            dropId: 'background',
            stepIndex: 1,
            clone: { name: 'Gamemaster', items: [] },
          },
        },
      },
      setFlag,
    };
    const app = {
      actor,
      _gasDropId: 'characterClass',
      clone: {
        toObject: () => ({ name: 'Gamemaster', system: { abilities: {} }, items: [] }),
      },
      steps: [{ id: 'hp' }],
      step: { id: 'hp' },
    };
    globalThis.game = { actors: { get: (id) => (id === actor.id ? actor : null) } };

    const kept = await helpers.persistAdvancementProgress(app, 'characterClass');
    expect(kept.dropId).toBe('background');
    expect(setFlag).not.toHaveBeenCalled();
  });

  it('lets an earlier unfinished drop replace a later snapshot left by a queue race', async () => {
    const setFlag = vi.fn(async () => {});
    const actor = {
      id: 'actor1',
      items: [{ id: 'race1', type: 'race' }],
      flags: {
        'foundryvtt-actor-studio': {
          advancementProgress: {
            dropId: 'characterClass',
            stepIndex: 1,
            clone: { name: 'Gamemaster', items: [] },
          },
        },
      },
      setFlag,
    };
    const app = {
      actor,
      _gasDropId: 'background',
      clone: {
        toObject: () => ({
          name: 'Gamemaster',
          system: { abilities: { dex: { value: 16 } } },
          items: [],
        }),
      },
      steps: [{ id: 'asi' }],
      step: { id: 'asi' },
    };
    globalThis.game = { actors: { get: (id) => (id === actor.id ? actor : null) } };

    const saved = await helpers.persistAdvancementProgress(app, 'background');
    expect(saved.dropId).toBe('background');
    expect(setFlag).toHaveBeenCalledTimes(1);
  });
});
