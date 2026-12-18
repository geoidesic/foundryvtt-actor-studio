/**
 * Hide inert ItemChoice "No Replacement" when there are no usable prior targets.
 */

import { describe, expect, it } from 'vitest';
import {
  formHasUsableItemChoiceReplacementTargets,
  shouldHideEmptyItemChoiceReplacement,
  syncEmptyItemChoiceReplacementUi
} from '~/src/helpers/itemChoiceReplacementUi.js';

function makeClassList(initial = []) {
  const classes = new Set(initial);
  return {
    contains: (name) => classes.has(name),
    add: (name) => { classes.add(name); },
    remove: (name) => { classes.delete(name); },
    toggle: (name, force) => {
      if (force) classes.add(name);
      else classes.delete(name);
      return force;
    },
    _classes: classes
  };
}

function makeForm({ replaceValues = [], delegated = false } = {}) {
  const classList = makeClassList(delegated ? ['gas-spell-choice-delegated', 'item-choice'] : ['item-choice']);
  return {
    dataset: { type: 'ItemChoice' },
    classList,
    className: [...classList._classes].join(' '),
    matches: (sel) => sel.includes('ItemChoice') || sel.includes('item-choice'),
    querySelectorAll: (sel) => {
      if (sel !== 'input[name="replace"]') return [];
      return replaceValues.map((value) => ({ value }));
    }
  };
}

describe('itemChoiceReplacementUi', () => {
  it('keeps replacement UI when prior-item radios exist', () => {
    const form = makeForm({ replaceValues: ['', 'abc123'] });
    expect(formHasUsableItemChoiceReplacementTargets(form)).toBe(true);
    expect(shouldHideEmptyItemChoiceReplacement(form)).toBe(false);
  });

  it('hides when only No Replacement exists (first pick)', () => {
    const form = makeForm({ replaceValues: [''] });
    expect(formHasUsableItemChoiceReplacementTargets(form)).toBe(false);
    expect(shouldHideEmptyItemChoiceReplacement(form)).toBe(true);
  });

  it('hides under spell delegation even if prior radios are present', () => {
    const form = makeForm({ replaceValues: ['', 'prior1'], delegated: true });
    expect(formHasUsableItemChoiceReplacementTargets(form)).toBe(false);
    expect(shouldHideEmptyItemChoiceReplacement(form)).toBe(true);
  });

  it('does not hide when there is no replacement control', () => {
    const form = makeForm({ replaceValues: [] });
    expect(shouldHideEmptyItemChoiceReplacement(form)).toBe(false);
  });

  it('toggles gas-item-choice-no-replace-targets on sync', () => {
    const form = makeForm({ replaceValues: [''] });
    const jq = Object.assign([form], {
      length: 1,
      find() {
        return { each() {} };
      }
    });

    syncEmptyItemChoiceReplacementUi(jq);
    expect(form.classList.contains('gas-item-choice-no-replace-targets')).toBe(true);

    form.querySelectorAll = () => [{ value: '' }, { value: 'old' }];
    syncEmptyItemChoiceReplacementUi(jq);
    expect(form.classList.contains('gas-item-choice-no-replace-targets')).toBe(false);
  });
});
