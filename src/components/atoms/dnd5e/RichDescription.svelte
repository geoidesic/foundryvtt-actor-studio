<script>
  import { afterUpdate } from "svelte";
  import { collapseDefaultDescriptionSections } from "~/src/helpers/collapseDefaultDescriptionSections.js";

  export let html = "";
  let root;

  afterUpdate(() => {
    collapseDefaultDescriptionSections(root);
  });
</script>

<template lang="pug">
.description-fill.mt-sm(bind:this="{root}")
  | {@html html}
</template>

<style lang="sass">
  .description-fill
    overflow-y: auto
    font-size: smaller
    :global(img)
      max-width: 100%
      height: auto
</style>
