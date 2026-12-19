<script>
  import { onDestroy } from "svelte";
  import { tabDisabled } from "~/src/stores/index";
  import { localize as t } from "~/src/helpers/Utility";
  import {
    columnSplitCollapsed,
    columnSplitRatio,
    resetColumnSplit,
  } from "~/src/stores/columnSplit";
  import {
    clampDragLeftWidth,
    defaultLeftWidth,
    leftWidthFromRatio,
    ratioFromLeftWidth,
    shouldCollapseFromDrag,
    snapLeftWidth,
    twoColumnFits,
  } from "~/src/helpers/columnSplit";

  // Props for customizing the layout
  export let title = "";
  export let showTitle = false; // Hide title by default
  export let tabName = ""; // For read-only checking
  export let leftPanelClass = ""; // Additional classes for left panel
  export let rightPanelClass = ""; // Additional classes for right panel
  export let contentClass = ""; // Additional classes for content wrapper
  export let singlePanel = false;

  let containerWidth = 0;
  let dragging = false;
  let dragLeftWidth = null;
  let layoutEl;
  let splitterEl;

  $: measured = containerWidth > 0;
  $: fitsTwoColumns = !measured || twoColumnFits(containerWidth);
  $: userCollapsed = Boolean($columnSplitCollapsed);
  $: stacked = !singlePanel && (userCollapsed || !fitsTwoColumns);
  $: showSplitter = !singlePanel && !stacked;
  $: showReset = !singlePanel && userCollapsed;
  $: resolvedLeftWidth = dragging && dragLeftWidth != null
    ? dragLeftWidth
    : leftWidthFromRatio($columnSplitRatio, containerWidth || 0);
  $: leftStyle = (!singlePanel && !stacked && measured)
    ? `flex: 0 0 ${resolvedLeftWidth}px; width: ${resolvedLeftWidth}px; max-width: ${resolvedLeftWidth}px;`
    : "";

  function stopDragListeners() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    window.removeEventListener("mousemove", onPointerMove);
    window.removeEventListener("mouseup", onPointerUp);
    if (splitterEl) {
      splitterEl.removeEventListener("pointermove", onPointerMove);
      splitterEl.removeEventListener("pointerup", onPointerUp);
      splitterEl.removeEventListener("pointercancel", onPointerUp);
      splitterEl = null;
    }
  }

  function startDrag(event) {
    if (!showSplitter || dragging) return;
    event.preventDefault();
    dragging = true;
    dragLeftWidth = resolvedLeftWidth || defaultLeftWidth(containerWidth);
    splitterEl = event.currentTarget;
    if (event.pointerId != null) splitterEl.setPointerCapture?.(event.pointerId);
    splitterEl.addEventListener("pointermove", onPointerMove);
    splitterEl.addEventListener("pointerup", onPointerUp);
    splitterEl.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("mousemove", onPointerMove);
    window.addEventListener("mouseup", onPointerUp);
  }

  function onPointerMove(event) {
    if (!dragging) return;
    const row = layoutEl;
    if (!row) return;
    const rect = row.getBoundingClientRect();
    const width = rect.width || containerWidth;
    dragLeftWidth = clampDragLeftWidth(event.clientX - rect.left, width);
    if (!containerWidth && width) containerWidth = width;
  }

  function onPointerUp() {
    if (!dragging) return;
    const released = dragLeftWidth;
    const width = containerWidth || layoutEl?.getBoundingClientRect?.().width || 0;
    dragging = false;
    dragLeftWidth = null;
    stopDragListeners();
    if (released == null) return;
    if (shouldCollapseFromDrag(released)) {
      columnSplitCollapsed.set(true);
      return;
    }
    applyLeftWidth(released);
  }

  function onSplitterDoubleClick() {
    resetColumnSplit();
  }

  function applyLeftWidth(nextWidth) {
    const width = containerWidth || layoutEl?.getBoundingClientRect?.().width || 0;
    if (shouldCollapseFromDrag(nextWidth)) {
      columnSplitCollapsed.set(true);
      return;
    }
    const snapped = snapLeftWidth(nextWidth, width);
    columnSplitCollapsed.set(false);
    columnSplitRatio.set(ratioFromLeftWidth(snapped, width));
  }

  function onSplitterKeydown(event) {
    if (!showSplitter) return;
    const width = containerWidth || layoutEl?.getBoundingClientRect?.().width || 0;
    const current = resolvedLeftWidth || defaultLeftWidth(width);
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      applyLeftWidth(current - 24);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      applyLeftWidth(current + 24);
    } else if (event.key === "Home" || event.key === "Enter") {
      event.preventDefault();
      resetColumnSplit();
    }
  }

  onDestroy(() => {
    dragging = false;
    stopDragListeners();
  });
</script>

<template lang="pug">
div.content(class="{contentClass} {singlePanel ? 'single-panel' : ''}")
  +if("showTitle")
    h1.center.mt-none.hide {title}
  +if("showReset")
    button.rowbutton.reset-columns(type="button" on:click="{resetColumnSplit}") {t('Layout.ResetColumns')}
  .flexrow.split-layout(
    bind:this="{layoutEl}"
    bind:clientWidth="{containerWidth}"
    class:stacked="{stacked}"
    class:dragging="{dragging}"
  )
    .col-a.pr-sm(class="{leftPanelClass}" style="{leftStyle}")
      slot(name="left")
    +if("!singlePanel")
      +if("showSplitter")
        .column-splitter(
          role="separator"
          tabindex="0"
          aria-orientation="vertical"
          aria-label="{t('Layout.ResizeColumns')}"
          title="{t('Layout.ResizeColumns')}"
          on:pointerdown="{startDrag}"
          on:mousedown="{startDrag}"
          on:dblclick="{onSplitterDoubleClick}"
          on:keydown="{onSplitterKeydown}"
        )
          .border-right.right-border-gradient-mask
      .col-b.left.pl-md.scroll(class="{rightPanelClass}")
        slot(name="right")

  +if("$tabDisabled")
    .overlay
</template>

<style lang="sass" scoped>
@use "../../../styles/Mixins.sass" as mixins

.content
  +mixins.staticOptions

  .split-layout
    align-items: stretch
    flex-wrap: wrap

    &.stacked
      .col-a,
      .col-b
        flex: 1 1 100%
        width: 100%
        max-width: 100%

    &.dragging
      user-select: none
      cursor: col-resize

  .col-a
    min-width: 0
    flex: 0 0 30%
    width: 30%
    max-width: 30%

  &.single-panel
    .col-a
      flex: 1 1 100%
      width: 100%
      max-width: 100%

  .col-b
    flex: 1 1 0
    min-width: 0

  .column-splitter
    flex: 0 0 12px
    width: 12px
    align-self: stretch
    cursor: col-resize
    touch-action: none
    position: relative
    z-index: 2

    .border-right
      height: 100%
      min-height: 8rem
      pointer-events: none

    &:hover
      background: rgba(0, 0, 0, 0.08)

  .split-layout.dragging
    .column-splitter
      background: rgba(0, 0, 0, 0.12)

  .reset-columns
    margin: 0.35rem 0 0.35rem 0.5rem

  .overlay
    position: absolute
    top: 0
    left: 0
    right: 0
    bottom: 0
    pointer-events: all
    cursor: not-allowed
    z-index: 100
    transition: background-color 0.2s ease
    &:hover
      background-color: rgba(200, 200, 200, 0.1)
</style>
