import { writable } from 'svelte/store';

/** User-chosen left column ratio, or null to use the 40% default. */
export const columnSplitRatio = writable(null);

/** True when the left column was collapsed by dragging past the minimum. */
export const columnSplitCollapsed = writable(false);

export function resetColumnSplit() {
  columnSplitRatio.set(null);
  columnSplitCollapsed.set(false);
}
