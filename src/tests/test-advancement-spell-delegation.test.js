/**
 * Spell ItemChoice delegation when enableSpellSelection is on (#306).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio'
}));

const safeGetSetting = vi.fn((module, key, defaultValue) => defaultValue);

vi.mock('~/src/helpers/Utility', () => ({
  safeGetSetting: (...args) => safeGetSetting(...args)
}));

import {
  hasUnresolvedSpellAbilitySelect,
  isSpellItemChoiceAdvancement,
  isSpellItemChoiceFlow,
  isSpellSelectionDelegationEnabled,
  shouldDelegateSpellItemChoice
} from '~/src/helpers/advancementSpellDelegation.js';

describe('advancementSpellDelegation', () => {
  beforeEach(() => {
    safeGetSetting.mockImplementation((module, key, defaultValue) => defaultValue);
  });

  it('detects spell ItemChoice via configuration.type, restriction, or spell block', () => {
    expect(isSpellItemChoiceAdvancement({
      type: 'ItemChoice',
      configuration: { type: 'spell' }
    })).toBe(true);

    expect(isSpellItemChoiceAdvancement({
      type: 'ItemChoice',
      configuration: { restriction: { type: 'spell' } }
    })).toBe(true);

    expect(isSpellItemChoiceAdvancement({
      type: 'ItemChoice',
      configuration: { spell: { ability: ['wis'] } }
    })).toBe(true);

    expect(isSpellItemChoiceAdvancement({
      type: 'ItemChoice',
      configuration: { type: 'feat' }
    })).toBe(false);

    expect(isSpellItemChoiceAdvancement({ type: 'ItemGrant' })).toBe(false);
  });

  it('does not treat dnd5e 3.x feat ItemChoices as spell grants because they include a default spell block', () => {
    expect(isSpellItemChoiceAdvancement({
      type: 'ItemChoice',
      title: 'Metamagic',
      configuration: {
        type: 'feat',
        spell: {
          ability: '',
          preparation: '',
          uses: { max: '', per: '' }
        },
        restriction: { type: 'class', subtype: 'metamagic', level: '' }
      }
    })).toBe(false);

    expect(isSpellItemChoiceAdvancement({
      type: 'ItemChoice',
      title: 'Magical Secrets',
      configuration: {
        type: 'spell',
        spell: {
          ability: '',
          preparation: '',
          uses: { max: '', per: '' }
        }
      }
    })).toBe(true);
  });

  it('reads advancement from flow', () => {
    expect(isSpellItemChoiceFlow({
      advancement: { type: 'ItemChoice', configuration: { type: 'spell' } }
    })).toBe(true);
    expect(isSpellItemChoiceFlow(null)).toBe(false);
  });

  it('delegates only when enableSpellSelection is on', () => {
    const flow = {
      advancement: { type: 'ItemChoice', configuration: { type: 'spell' } }
    };

    expect(isSpellSelectionDelegationEnabled()).toBe(false);
    expect(shouldDelegateSpellItemChoice(flow)).toBe(false);

    safeGetSetting.mockImplementation((module, key, defaultValue) => {
      if (key === 'enableSpellSelection') return true;
      return defaultValue;
    });

    expect(isSpellSelectionDelegationEnabled()).toBe(true);
    expect(shouldDelegateSpellItemChoice(flow)).toBe(true);
    expect(shouldDelegateSpellItemChoice({
      advancement: { type: 'ItemChoice', configuration: { type: 'feat' } }
    })).toBe(false);
  });

  it('detects unresolved ability selects', () => {
    const empty = {
      find: (selector) => {
        if (selector === 'select[name="ability"]') {
          return {
            length: 1,
            toArray: () => [{ value: '', disabled: false, hasAttribute: () => false }]
          };
        }
        return { length: 0, toArray: () => [] };
      }
    };
    expect(hasUnresolvedSpellAbilitySelect(empty)).toBe(true);

    const filled = {
      find: (selector) => {
        if (selector === 'select[name="ability"]') {
          return {
            length: 1,
            toArray: () => [{ value: 'wis', disabled: false, hasAttribute: () => false }]
          };
        }
        return { length: 0, toArray: () => [] };
      }
    };
    expect(hasUnresolvedSpellAbilitySelect(filled)).toBe(false);
    expect(hasUnresolvedSpellAbilitySelect(null)).toBe(false);
  });
});
