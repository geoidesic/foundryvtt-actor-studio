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
 * dnd5e 5.2.5 ASI flows keep the chosen Item on the flow and apply it in
 * _updateObject. Applying immediately without setting flow.feat leaves the
 * page on "Select Feat" / "2 Points Remaining", so the player can take both
 * the feat and the ability increases.
 */
describe('#327 custom feat selector applies the chosen feat', () => {
  const featUuid = 'Compendium.dnd5e.feats.Item.alert';

  beforeEach(() => {
    global.window = global;
    global.window.GAS = {
      dnd5eVersion: 5,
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
      if (!data?.featUuid) return;
      value.type = 'feat';
      value.feat = { featItem: data.featUuid };
      value.assignments = null;
    });
    return { apply, value };
  }

  async function selectAlert(asiFlow) {
    const { handleFeatSelection } = await import('~/src/hooks/captureAdvancement.js');
    const featItem = {
      uuid: featUuid,
      name: 'Alert',
      type: 'feat',
      system: { validatePrerequisites: () => true },
    };

    global.fromUuid = vi.fn(async () => featItem);

    await handleFeatSelection(
      { uuid: featUuid, name: 'Alert' },
      {
        app: {
          actor: { system: { details: { level: 5 } }, items: [] },
          step: { flow: asiFlow },
          flows: [asiFlow],
          render: vi.fn(),
        },
      }
    );

    return featItem;
  }

  it('stores the feat on the dnd5e 5.x ASI flow so the page can lock ability points', async () => {
    const asi = dnd5eAbilityScoreImprovementApply();
    const asiFlow = {
      level: 6,
      feat: null,
      assignments: {},
      advancement: {
        id: 'asi',
        type: 'AbilityScoreImprovement',
        actor: { items: [] },
        apply: asi.apply,
      },
      value: asi.value,
      render: vi.fn(),
    };

    const featItem = await selectAlert(asiFlow);

    expect(asi.apply).not.toHaveBeenCalled();
    expect(asiFlow.feat).toBe(featItem);
    expect(asiFlow.render).toHaveBeenCalledTimes(1);
  });

  it('applies only the feat when the dnd5e 5.x ASI step is submitted after a custom selection', async () => {
    const asi = dnd5eAbilityScoreImprovementApply();
    const asiFlow = {
      level: 6,
      feat: null,
      assignments: { str: 2 },
      advancement: {
        id: 'asi',
        type: 'AbilityScoreImprovement',
        actor: { items: [] },
        apply: asi.apply,
      },
      value: asi.value,
      retainedData: {},
      render: vi.fn(),
    };

    await selectAlert(asiFlow);

    // Mirrors dnd5e 5.2.5 AbilityScoreImprovementFlow._updateObject.
    await asiFlow.advancement.apply(asiFlow.level, {
      type: (asiFlow.feat && !asiFlow.feat.isASI) ? 'feat' : 'asi',
      assignments: asiFlow.assignments,
      featUuid: asiFlow.feat?.uuid,
      retainedItems: asiFlow.retainedData?.retainedItems,
    });

    expect(asi.value.type).toBe('feat');
    expect(asi.value.feat).toEqual({ featItem: featUuid });
    expect(asi.value.assignments).toBeNull();
  });

  it('applies the feat with uuid on dnd5e 6 Ability Score Improvement flows', async () => {
    window.GAS.dnd5eVersion = 6;
    const apply = vi.fn(async () => {});
    const asiFlow = {
      level: 4,
      advancement: {
        id: 'asi',
        type: 'AbilityScoreImprovement',
        actor: { items: [] },
        apply,
      },
      retainedData: { retainedItems: {} },
      render: vi.fn(),
    };

    await selectAlert(asiFlow);

    expect(apply).toHaveBeenCalledWith(4, {
      retainedItems: asiFlow.retainedData.retainedItems,
      type: 'feat',
      uuid: featUuid,
    });
    expect(asiFlow.render).toHaveBeenCalledTimes(1);
  });
});
