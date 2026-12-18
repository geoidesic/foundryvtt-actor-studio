/**
 * Hide dnd5e ItemChoice "No Replacement" when it has no usable prior-item targets.
 * Spell-delegated forms (#306) count as no usable targets (prior radios sit in the
 * hidden pick list).
 */

/**
 * @param {Element|null|undefined} formEl
 * @returns {boolean}
 */
export function formHasUsableItemChoiceReplacementTargets(formEl) {
  if (!formEl?.querySelectorAll) return false;
  if (formEl.classList?.contains('gas-spell-choice-delegated')) return false;
  return [...formEl.querySelectorAll('input[name="replace"]')].some((el) => el.value !== '');
}

/**
 * @param {Element|null|undefined} formEl
 * @returns {boolean}
 */
export function shouldHideEmptyItemChoiceReplacement(formEl) {
  if (!formEl?.querySelectorAll) return false;
  const hasNoneOption = [...formEl.querySelectorAll('input[name="replace"]')]
    .some((el) => el.value === '');
  if (!hasNoneOption) return false;
  return !formHasUsableItemChoiceReplacementTargets(formEl);
}

/**
 * Toggle `gas-item-choice-no-replace-targets` on ItemChoice forms in `element`.
 * @param {JQuery|null|undefined} element
 */
export function syncEmptyItemChoiceReplacementUi(element) {
  if (!element?.length) return;

  const rootEl = element[0];
  const forms = element.find('form[data-type="ItemChoice"], form.item-choice');
  const formElements = [];
  forms.each((_, formEl) => formElements.push(formEl));
  if (rootEl?.matches?.('form[data-type="ItemChoice"], form.item-choice')
    && !formElements.includes(rootEl)) {
    formElements.push(rootEl);
  }

  formElements.forEach((formEl) => {
    formEl.classList.toggle(
      'gas-item-choice-no-replace-targets',
      shouldHideEmptyItemChoiceReplacement(formEl)
    );
  });
}
