<script>
  export let html = "";
</script>

<template lang="pug">
.description-fill.mt-sm
  | {@html html}
</template>

<style lang="sass">
  .description-fill
    overflow-y: auto
    font-size: smaller
    // No height:auto — breaks side-by-side art using max-height:100% in fixed-height flex wrappers (#319)
    :global(img)
      max-width: 100%
</style>
