import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';

vi.mock('~/src/helpers/constants', () => ({
  MODULE_ID: 'foundryvtt-actor-studio',
}));

const settingState = vi.hoisted(() => ({ enabled: true }));

vi.mock('~/src/helpers/Utility', () => ({
  safeGetSetting: vi.fn((module, key, fallback) => {
    if (module === 'foundryvtt-actor-studio' && key === 'collapseDefaultDescriptionSections') {
      return settingState.enabled;
    }
    return fallback;
  }),
}));

import {
  COLLAPSED_SECTION_CLASS,
  collapseDefaultDescriptionSections,
  isCollapsedDescriptionToggle,
} from '~/src/helpers/collapseDefaultDescriptionSections.js';

function sectionHtml({ statsToggle = '[+]', traitsToggle = '[\u2013]' } = {}) {
  return `
    <div id="root">
      <h2 class="rd__h rd__h--1">
        <span class="entry-title-inner">Stats</span>
        <span class="rd__h-toggle" data-rd-h-toggle-button="true">${statsToggle}</span>
      </h2>
      <p class="stats-body">Hidden when collapsed</p>
      <h3 class="rd__h rd__h--3">
        <span>Nested</span>
        <span class="rd__h-toggle" data-rd-h-toggle-button="true">${statsToggle}</span>
      </h3>
      <p class="nested-body">Nested body</p>
      <h2 class="rd__h rd__h--1">
        <span class="entry-title-inner">Traits</span>
        <span class="rd__h-toggle" data-rd-h-toggle-button="true">${traitsToggle}</span>
      </h2>
      <p class="traits-body">Traits stay visible</p>
    </div>
  `;
}

describe('collapseDefaultDescriptionSections (#121)', () => {
  /** @type {import('jsdom').JSDOM} */
  let dom;

  beforeEach(() => {
    settingState.enabled = true;
    dom = new JSDOM(`<!DOCTYPE html><html><body>${sectionHtml()}</body></html>`);
    global.document = dom.window.document;
    global.window = dom.window;
  });

  afterEach(() => {
    dom?.window?.close();
  });

  it('detects [+] toggles as collapsed defaults', () => {
    const toggle = document.querySelector('[data-rd-h-toggle-button]');
    expect(isCollapsedDescriptionToggle(toggle)).toBe(true);
    toggle.textContent = '[\u2013]';
    expect(isCollapsedDescriptionToggle(toggle)).toBe(false);
  });

  it('hides content under [+] headers and leaves open sections visible', () => {
    const root = document.getElementById('root');
    expect(collapseDefaultDescriptionSections(root)).toBe(2);

    expect(document.querySelector('.stats-body').classList.contains(COLLAPSED_SECTION_CLASS)).toBe(true);
    expect(document.querySelector('.nested-body').classList.contains(COLLAPSED_SECTION_CLASS)).toBe(true);
    expect(document.querySelector('.traits-body').classList.contains(COLLAPSED_SECTION_CLASS)).toBe(false);
  });

  it('does nothing when the setting is off', () => {
    settingState.enabled = false;
    const root = document.getElementById('root');
    expect(collapseDefaultDescriptionSections(root)).toBe(0);
    expect(document.querySelector('.stats-body').classList.contains(COLLAPSED_SECTION_CLASS)).toBe(false);
  });

  it('returns 0 for a missing root', () => {
    expect(collapseDefaultDescriptionSections(null)).toBe(0);
  });
});
