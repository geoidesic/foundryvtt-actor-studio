import { vi, beforeEach, afterEach, describe, it, expect } from 'vitest';

const mockWritable = (value) => ({
  set: vi.fn(),
  update: vi.fn(),
  subscribe: vi.fn((fn) => {
    if (typeof fn === 'function') fn(value);
    return () => {};
  }),
  toString: () => `writable(${JSON.stringify(value)})`
});

const mockGet = vi.fn();

vi.mock('svelte/store', () => ({
  writable: mockWritable,
  derived: (stores, fn) => mockWritable(typeof fn === 'function' ? fn([]) : null),
  get: (...args) => mockGet(...args)
}));

vi.mock('~/src/helpers/spellItemChoiceGrants', () => ({
  hasPendingSpellItemChoiceGrants: vi.fn(() => false)
}));

vi.mock('~/src/helpers/Utility', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    safeGetSetting: vi.fn((module, key, fallback) => {
      if (key === 'enableSpellSelection') return true;
      return fallback;
    }),
    bringActorStudioToFront: vi.fn(),
    resolveDefaultActorSheetId: vi.fn()
  };
});

vi.mock('~/src/helpers/constants', () => ({ MODULE_ID: 'foundryvtt-actor-studio' }));
vi.mock('~/src/lib/workflow.js', () => ({ handleAdvancementCompletion: vi.fn() }));
vi.mock('~/src/helpers/AdvancementManager', () => ({ destroyAdvancementManagers: vi.fn() }));
vi.mock('~/src/stores/startingEquipment', () => ({
  compatibleStartingEquipment: mockWritable([])
}));

describe('Debug Shopping Spell Selection Condition', () => {
  let mockActor;
  let mockBardClass;
  let actorInGameStore;

  beforeEach(() => {
    global.game = {
      settings: {
        get: vi.fn((module, key) => {
          if (key === 'enableSpellSelection') return true;
          return false;
        })
      }
    };

    global.window = global;
    global.window.GAS = { log: { d: vi.fn() } };

    mockBardClass = {
      name: 'Bard',
      system: {
        spellcasting: {
          progression: 'full'
        }
      }
    };

    mockActor = {
      name: 'Test Bard Character',
      id: 'actor-123',
      type: 'character',
      classes: {
        bard: mockBardClass
      },
      items: [],
      sheet: { render: vi.fn() }
    };

    actorInGameStore = mockWritable(mockActor);
    mockGet.mockImplementation((store) => {
      if (store === actorInGameStore) return mockActor;
      return mockActor;
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should debug exactly what happens in the _shouldShowSpellSelection function', async () => {
    vi.doMock('~/src/stores/storeDefinitions', () => ({
      actorInGame: actorInGameStore,
      startingWealthChoice: mockWritable(null)
    }));
    vi.doMock('~/src/stores/index', () => ({
      preAdvancementSelections: mockWritable({}),
      dropItemRegistry: { advanceQueue: vi.fn(() => Promise.resolve()) },
      tabs: mockWritable([]),
      readOnlyTabs: mockWritable([]),
      activeTab: mockWritable('shop'),
      getCoreCreationReadOnlyTabs: vi.fn(() => ['race', 'class', 'background', 'abilities'])
    }));

    const { workflowFSMContext } = await import('~/src/helpers/WorkflowStateMachine.js');
    const { get } = await import('svelte/store');

    const enableSpellSelection = global.game.settings.get('foundryvtt-actor-studio', 'enableSpellSelection');
    expect(enableSpellSelection).toBe(true);

    const currentActor = get(actorInGameStore);
    expect(currentActor).toBeDefined();
    expect(currentActor.id).toBe('actor-123');

    const shouldShow = workflowFSMContext._shouldShowSpellSelection(currentActor);
    expect(shouldShow).toBe(true);
  });

  it('should test the exact condition as used in the shopping state', async () => {
    vi.doMock('~/src/stores/storeDefinitions', () => ({
      actorInGame: actorInGameStore,
      startingWealthChoice: mockWritable(null)
    }));
    vi.doMock('~/src/stores/index', () => ({
      preAdvancementSelections: mockWritable({}),
      dropItemRegistry: { advanceQueue: vi.fn(() => Promise.resolve()) },
      tabs: mockWritable([]),
      readOnlyTabs: mockWritable([]),
      activeTab: mockWritable('shop'),
      getCoreCreationReadOnlyTabs: vi.fn(() => ['race', 'class', 'background', 'abilities'])
    }));

    const { workflowFSMContext } = await import('~/src/helpers/WorkflowStateMachine.js');
    const { get } = await import('svelte/store');

    const currentActor = get(actorInGameStore);
    const shouldShow = workflowFSMContext._shouldShowSpellSelection(currentActor);

    expect(mockGet).toHaveBeenCalled();
    expect(shouldShow).toBe(true);
  });
});
