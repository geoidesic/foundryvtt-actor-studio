import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('svelte/store');

vi.mock('~/src/components/molecules/dnd5e/Feats/FeatSelector.svelte', () => ({
  default: class MockFeatSelector {
    $destroy() {}
  },
}));

/**
 * #327: With the custom feat selector enabled, choosing a feat while leveling
 * a Fighter to 4 closes the selector, but no feat is chosen.
 *
 * dnd5e 5.2.5 AbilityScoreImprovementAdvancement.apply reads data.featUuid.
 */
describe('#327 custom feat selector applies the chosen feat', () => {
  beforeEach(() => {
    global.window = global;
    global.window.GAS = {
      log: { d: vi.fn(), w: vi.fn(), e: vi.fn(), g: vi.fn(), p: vi.fn() },
    };
    global.ui = { notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
    global.game = {
      version: '13.351',
      settings: { get: vi.fn(() => true) },
      i18n: { localize: (key) => key },
    };
    global.Hooks = { on: vi.fn(), once: vi.fn(), call: vi.fn() };
  });

  function dnd5eAbilityScoreImprovementApply() {
    const value = {};
    const apply = vi.fn(async (_level, data) => {
      if (data?.type === 'asi') {
        value.type = 'asi';
        value.assignments = data.assignments;
        return;
      }
      // Mirrors dnd5e 5.2.5: feat selection is ignored unless featUuid is present.
      if (!data?.featUuid) return;
      value.type = 'feat';
      value.feat = { featItem: data.featUuid };
    });
    return { apply, value };
  }

  it('records the feat chosen for a Fighter level 4 ability score improvement', async () => {
    const { handleFeatSelection } = await import('~/src/hooks/captureAdvancement.js');

    const featUuid = 'Compendium.dnd5e.feats.Item.alert';
    const asi = dnd5eAbilityScoreImprovementApply();
    const asiFlow = {
      level: 4,
      advancement: {
        id: 'asi',
        type: 'AbilityScoreImprovement',
        actor: { items: [] },
        apply: asi.apply,
      },
      value: asi.value,
      render: vi.fn(),
    };

    global.fromUuid = vi.fn(async () => ({
      uuid: featUuid,
      name: 'Alert',
      type: 'feat',
      system: { validatePrerequisites: () => true },
    }));

    await handleFeatSelection(
      { uuid: featUuid, name: 'Alert' },
      {
        app: {
          actor: { system: { details: { level: 3 } }, items: [] },
          step: { flow: asiFlow },
          flows: [asiFlow],
          render: vi.fn(),
        },
      }
    );

    expect(asi.apply).toHaveBeenCalledWith(4, expect.objectContaining({
      type: 'feat',
      featUuid,
    }));
    expect(asi.value.feat).toEqual({ featItem: featUuid });
  });
});
