/**
 * #289 / #201: items with no advancement UI must not hang the queue.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('svelte/store', () => ({
  writable: (value) => ({
    set: vi.fn(),
    update: vi.fn(),
    subscribe: vi.fn((fn) => {
      fn(value);
      return () => {};
    })
  }),
  get: vi.fn((store) => store?.value ?? store)
}));

vi.mock('~/src/stores/index', () => ({
  activeTab: { value: 'advancements', set: vi.fn(), update: vi.fn() },
  tabs: {
    update: vi.fn(),
    subscribe: vi.fn()
  },
  isLevelUp: { value: false },
  levelUpTabs: { value: [], update: vi.fn() },
  preAdvancementSelections: { set: vi.fn() },
  actorInGame: { value: null }
}));

vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio'
}));

vi.mock('~/src/helpers/Utility', () => ({
  delay: vi.fn(() => Promise.resolve()),
  prepareItemForDrop: vi.fn(async (next) => next.itemData || next),
  dropItemOnCharacter: vi.fn(async () => true),
  safeGetSetting: vi.fn((module, key, defaultValue) => defaultValue),
  isAdvancementAutomationEnabled: vi.fn(() => false),
  getAdvancementAutomationConfig: vi.fn(() => ({}))
}));

vi.mock('~/src/helpers/advancementChoiceDetection', () => ({
  shouldRunAdvancementAutoAdvance: vi.fn(() => false),
  advancementStepRequiresPlayerChoice: vi.fn(() => true)
}));

vi.mock('~/src/stores/startingEquipment', () => ({
  compatibleStartingEquipment: { subscribe: vi.fn() }
}));

vi.mock('~/src/stores/storeDefinitions', () => ({
  goldRoll: { subscribe: vi.fn() }
}));

vi.mock('~/src/helpers/WorkflowStateMachine', () => ({
  getWorkflowFSM: vi.fn(),
  WORKFLOW_EVENTS: {}
}));

vi.mock('~/src/helpers/testTimeouts', () => ({
  getTestTimeouts: vi.fn(() => ({
    advancementProcessing: 1500
  }))
}));

global.window = {
  GAS: {
    debug: false,
    log: {
      d: vi.fn(),
      e: vi.fn(),
      i: vi.fn(),
      w: vi.fn()
    }
  }
};

describe('empty advancement queue (#289)', () => {
  let AdvancementManager;
  let get;
  let delay;
  let dropItemOnCharacter;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();

    ({ get } = await import('svelte/store'));
    ({ delay, dropItemOnCharacter } = await import('~/src/helpers/Utility'));
    const { AdvancementManager: AM } = await import('~/src/helpers/AdvancementManager.js');
    AdvancementManager = AM;

    get.mockImplementation((store) => {
      if (store && typeof store === 'object' && 'value' in store) return store.value;
      return store;
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('skips waitForEmptyTab when no advancement UI is captured', async () => {
    const emptyPanel = {
      html: () => '',
      length: 1,
      find: () => ({ length: 0, each: () => {} })
    };
    const store = {
      value: [],
      length: 0,
      remove: vi.fn()
    };
    Object.defineProperty(store, 'length', {
      get() {
        return this.value.length;
      }
    });
    get.mockImplementation((s) => {
      if (s === store) return store.value;
      if (s && typeof s === 'object' && 'value' in s) return s.value;
      return s;
    });

    const inProcessStore = { value: false, set: vi.fn((v) => { inProcessStore.value = v; }) };
    const manager = new AdvancementManager(store, inProcessStore, () => emptyPanel);
    const waitSpy = vi.spyOn(manager, 'waitForEmptyTab');

    await manager.watchAdvancementManager();

    expect(delay).toHaveBeenCalled();
    expect(waitSpy).not.toHaveBeenCalled();
  });

  it('advanceQueue completes when dropped item opens no advancement UI', async () => {
    const emptyPanel = {
      html: () => '',
      length: 1,
      find: () => ({ length: 0, each: () => {} })
    };
    const item = {
      id: 'custom-class',
      actor: { id: 'actor-1' },
      itemData: { name: 'Custom Class', type: 'class', system: { advancement: [] } }
    };
    const store = {
      value: [item],
      remove: vi.fn((id) => {
        store.value = store.value.filter((entry) => entry.id !== id);
      })
    };
    Object.defineProperty(store, 'length', {
      get() {
        return this.value.length;
      }
    });

    const inProcessStore = {
      value: false,
      set: vi.fn((v) => { inProcessStore.value = v; })
    };

    get.mockImplementation((s) => {
      if (s === store) return store.value;
      if (s === inProcessStore) return inProcessStore.value;
      if (s && typeof s === 'object' && 'value' in s) return s.value;
      return s;
    });

    const manager = new AdvancementManager(store, inProcessStore, () => emptyPanel);
    const waitSpy = vi.spyOn(manager, 'waitForEmptyTab');

    const result = await manager.advanceQueue();

    expect(result).toBe(true);
    expect(dropItemOnCharacter).toHaveBeenCalled();
    expect(waitSpy).not.toHaveBeenCalled();
    expect(store.value).toHaveLength(0);
    expect(inProcessStore.set).toHaveBeenCalledWith(false);
  });

  it('still waits when advancement UI was captured', async () => {
    const panelWithContent = {
      html: () => '<div class="gas-advancements">step</div>',
      length: 1,
      find: () => ({ length: 0, each: () => {} })
    };
    const store = { value: [], remove: vi.fn() };
    const inProcessStore = { value: false, set: vi.fn() };
    const manager = new AdvancementManager(store, inProcessStore, () => panelWithContent);

    vi.spyOn(manager, 'waitForEmptyTab').mockResolvedValue(undefined);
    vi.spyOn(manager, 'removeAdvancementTab').mockImplementation(() => {});

    await manager.watchAdvancementManager();

    expect(manager.waitForEmptyTab).toHaveBeenCalledWith('advancements');
    expect(manager.removeAdvancementTab).toHaveBeenCalled();
  });

  it('does not skip waiting when an advancement manager is still open', async () => {
    const emptyPanel = {
      html: () => '',
      length: 1,
      find: () => ({ length: 0, each: () => {} })
    };
    const store = { value: [], remove: vi.fn() };
    const inProcessStore = { value: { id: 'background' }, set: vi.fn() };
    const manager = new AdvancementManager(store, inProcessStore, () => emptyPanel);

    const originalQuery = global.document?.querySelector;
    let open = true;
    global.document = global.document || {};
    global.document.querySelector = vi.fn((selector) => {
      const value = String(selector);
      if (value.includes('foundryvtt-actor-studio')) return null;
      if (value.includes('advancement.manager') || value.includes('gas-advancements')) {
        return open ? { id: 'actor-1-advancement' } : null;
      }
      return originalQuery ? originalQuery.call(document, selector) : null;
    });

    vi.spyOn(manager, 'waitForEmptyTab').mockResolvedValue(undefined);
    vi.spyOn(manager, 'removeAdvancementTab').mockImplementation(() => {});
    vi.spyOn(manager, 'waitForCapturedManagerOrClose').mockImplementation(async () => {
      emptyPanel.html = () => '<div class="gas-advancements">step</div>';
      open = false;
    });

    await manager.watchAdvancementManager();

    expect(manager.waitForCapturedManagerOrClose).toHaveBeenCalled();
    expect(manager.waitForEmptyTab).toHaveBeenCalledWith('advancements');

    if (originalQuery) global.document.querySelector = originalQuery;
  });

  it('does not treat a restore re-render gap as a finished advancement tab', async () => {
    const emptyPanel = {
      html: () => '',
      length: 1,
      find: () => ({ length: 0, each: () => {} })
    };
    const inProcessStore = { value: { id: 'background' }, set: vi.fn() };
    const manager = new AdvancementManager({ value: [], remove: vi.fn() }, inProcessStore, () => emptyPanel);
    manager._advancementPanelHadContent = true;

    const originalQuery = global.document?.querySelector;
    global.document = global.document || {};
    global.document.querySelector = vi.fn((selector) => {
      const value = String(selector);
      if (value.includes('advancement.manager')) return { id: 'actor-1-advancement' };
      return originalQuery ? originalQuery.call(document, selector) : null;
    });
    globalThis.foundry = {
      applications: {
        instances: {
          values: () => [{ id: 'actor-1-advancement', rendered: true, constructor: { name: 'AdvancementManager' } }]
        }
      }
    };

    expect(manager.isTabContentEmpty('advancements')).toBe(false);

    if (originalQuery) global.document.querySelector = originalQuery;
    delete globalThis.foundry;
  });
});
