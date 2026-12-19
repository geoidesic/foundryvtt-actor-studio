import { MODULE_ID } from '~/src/helpers/constants';
import { safeGetSetting } from '~/src/helpers/Utility';

export const COLLAPSE_DEFAULT_DESCRIPTION_SECTIONS_SETTING = 'collapseDefaultDescriptionSections';
export const COLLAPSED_SECTION_CLASS = 'rd__ele-toggled-hidden';

const TOGGLE_SELECTOR = '[data-rd-h-toggle-button], [data-rd-h-special-toggle-button]';

/**
 * True when a description header toggle is marked collapsed (`[+]`).
 * @param {Element} toggle
 * @returns {boolean}
 */
export function isCollapsedDescriptionToggle(toggle) {
  return Boolean(toggle?.textContent?.includes('+'));
}

function headerLevel(header) {
  if (!header?.classList) return null;
  for (const className of header.classList) {
    const match = /^rd__h--(\d)$/.exec(className);
    if (match) return Number(match[1]);
  }
  return header.classList.contains('rd__h') ? 99 : null;
}

function isSectionBoundary(element, currentLevel) {
  if (!element?.classList) return false;
  if (element.classList.contains('rd__b-special')) return true;

  const level = headerLevel(element);
  if (level == null) return false;
  // Deeper headers (larger numbers) stay inside the current section.
  return currentLevel == null ? true : level <= currentLevel;
}

/**
 * Hide content under description headers whose toggle is `[+]`.
 * Leaves `[-]` / `[–]` sections open.
 * @param {ParentNode | null | undefined} root
 * @returns {number} Number of collapsed toggles applied
 */
export function collapseDefaultDescriptionSections(root) {
  if (!root?.querySelectorAll) return 0;
  if (!safeGetSetting(MODULE_ID, COLLAPSE_DEFAULT_DESCRIPTION_SECTIONS_SETTING, false)) {
    return 0;
  }

  let collapsed = 0;
  for (const toggle of root.querySelectorAll(TOGGLE_SELECTOR)) {
    if (!isCollapsedDescriptionToggle(toggle)) continue;

    const header = toggle.closest('.rd__h') || toggle.parentElement;
    if (!header) continue;

    const currentLevel = headerLevel(header);
    let sibling = header.nextElementSibling;
    while (sibling) {
      if (sibling.classList?.contains('float-clear')) {
        sibling = sibling.nextElementSibling;
        continue;
      }
      if (isSectionBoundary(sibling, currentLevel)) break;
      sibling.classList.add(COLLAPSED_SECTION_CLASS);
      sibling = sibling.nextElementSibling;
    }
    collapsed += 1;
  }

  return collapsed;
}
