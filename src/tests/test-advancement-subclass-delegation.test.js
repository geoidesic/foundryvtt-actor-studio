/**
 * Subclass advancement delegation when Class / Level Up already selected (#219).
 * Covers creation + Level Up stores; SubclassFlow is dnd5e 5.x/6.x only (no-op on 3.3.1).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// setup.js stubs svelte/store; use the real implementation for these store-backed helpers.
vi.mock('svelte/store', async () => await vi.importActual('svelte/store'));

const stores = vi.hoisted(() => ({
  characterSubClass: null,
  levelUpSubClassObject: null,
  subClassUuidForLevelUp: null,
  isLevelUp: null
}));

vi.mock('~/src/stores/storeDefinitions', async () => {
  const { writable: createWritable } = await vi.importActual('svelte/store');
  stores.characterSubClass = createWritable(false);
  stores.levelUpSubClassObject = createWritable(null);
  stores.subClassUuidForLevelUp = createWritable(null);
  stores.isLevelUp = createWritable(false);
  return {
    get characterSubClass() { return stores.characterSubClass; },
    get levelUpSubClassObject() { return stores.levelUpSubClassObject; },
    get subClassUuidForLevelUp() { return stores.subClassUuidForLevelUp; },
    get isLevelUp() { return stores.isLevelUp; }
  };
});

import {
  getActorStudioSelectedSubclass,
  getSubclassDelegatedNoticeKey,
  isActorStudioLevelUpJourney,
  isSubclassAdvancement,
  isSubclassAdvancementDialog,
  isSubclassAdvancementFlow,
  shouldDelegateSubclassAdvancement
} from '~/src/helpers/advancementSubclassDelegation.js';

describe('advancementSubclassDelegation', () => {
  beforeEach(() => {
    stores.characterSubClass.set(false);
    stores.levelUpSubClassObject.set(null);
    stores.subClassUuidForLevelUp.set(null);
    stores.isLevelUp.set(false);
  });

  it('detects Subclass advancement type', () => {
    expect(isSubclassAdvancement({ type: 'Subclass' })).toBe(true);
    expect(isSubclassAdvancement({ type: 'ItemChoice' })).toBe(false);
    expect(isSubclassAdvancement(null)).toBe(false);
  });

  it('reads advancement from flow', () => {
    expect(isSubclassAdvancementFlow({
      advancement: { type: 'Subclass' }
    })).toBe(true);
    expect(isSubclassAdvancementFlow(null)).toBe(false);
  });

  it('detects Subclass dialogs via data-type or subclass class (5.x/6.x)', () => {
    const typed = {
      find: (selector) => ({
        length: selector === 'form[data-type="Subclass"]' ? 1 : 0
      })
    };
    expect(isSubclassAdvancementDialog(typed)).toBe(true);
    expect(isSubclassAdvancementDialog(null, 'Subclass')).toBe(true);
    expect(isSubclassAdvancementDialog({ find: () => ({ length: 0 }) }, 'Feat')).toBe(false);
  });

  it('reads selected subclass from creation store', () => {
    expect(getActorStudioSelectedSubclass()).toBe(null);

    stores.characterSubClass.set({ uuid: 'Compendium.demo.Item.abc', name: 'Champion' });
    expect(getActorStudioSelectedSubclass()?.name).toBe('Champion');
    expect(isActorStudioLevelUpJourney()).toBe(false);
    expect(getSubclassDelegatedNoticeKey()).toBe('AdvancementTab.SubclassDelegatedNoticeClass');
  });

  it('reads selected subclass from Level Up object or uuid store', () => {
    stores.isLevelUp.set(true);
    stores.levelUpSubClassObject.set({ uuid: 'Compendium.demo.Item.def', name: 'Battle Master' });
    expect(getActorStudioSelectedSubclass()?.name).toBe('Battle Master');
    expect(getSubclassDelegatedNoticeKey()).toBe('AdvancementTab.SubclassDelegatedNoticeLevelUp');

    stores.levelUpSubClassObject.set(null);
    stores.subClassUuidForLevelUp.set('Compendium.demo.Item.ghi');
    expect(getActorStudioSelectedSubclass()?.uuid).toBe('Compendium.demo.Item.ghi');
  });

  it('prefers Level Up selection over stale creation selection during level-up', () => {
    stores.characterSubClass.set({ uuid: 'Compendium.demo.Item.old', name: 'Old' });
    stores.isLevelUp.set(true);
    stores.levelUpSubClassObject.set({ uuid: 'Compendium.demo.Item.new', name: 'New' });
    expect(getActorStudioSelectedSubclass()?.name).toBe('New');
  });

  it('delegates only for Subclass steps when AS already selected a subclass', () => {
    const flow = { advancement: { type: 'Subclass' } };

    expect(shouldDelegateSubclassAdvancement(flow)).toBe(false);
    expect(shouldDelegateSubclassAdvancement(null, 'Subclass')).toBe(false);

    stores.characterSubClass.set({ uuid: 'Compendium.demo.Item.abc', name: 'Champion' });
    expect(shouldDelegateSubclassAdvancement(flow)).toBe(true);
    expect(shouldDelegateSubclassAdvancement(null, 'Subclass')).toBe(true);

    // Feat must not inherit Subclass delegation via a hardcoded type alone when flow is Feat.
    expect(shouldDelegateSubclassAdvancement({
      advancement: { type: 'Feat' }
    })).toBe(false);
    expect(shouldDelegateSubclassAdvancement({
      advancement: { type: 'Feat' }
    }, null, {
      find: (selector) => ({
        length: selector.includes('Feat') ? 1 : 0
      }),
      attr: () => 'Feat'
    })).toBe(false);
  });

  it('delegates Level Up Subclass steps', () => {
    stores.isLevelUp.set(true);
    stores.subClassUuidForLevelUp.set('Compendium.demo.Item.def');
    expect(shouldDelegateSubclassAdvancement({
      advancement: { type: 'Subclass' }
    })).toBe(true);
  });
});
