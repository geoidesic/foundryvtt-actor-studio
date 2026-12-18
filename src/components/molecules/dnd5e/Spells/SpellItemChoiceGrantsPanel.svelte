<script>
  import { localize as t } from '~/src/helpers/Utility';
  import {
    pendingSpellItemChoiceGrants,
    spellItemChoiceGrantSelections,
    addSpellToItemChoiceGrant,
    removeSpellFromItemChoiceGrant
  } from '~/src/stores/spellItemChoiceGrants';

  export let availableSpells = [];
  export let isDisabled = false;
  export let filterSpellForGrant = (_spell, _grant) => true;

  $: grants = $pendingSpellItemChoiceGrants || [];
  $: selections = $spellItemChoiceGrantSelections;

  function selectedFor(grant) {
    return selections.get(grant.key) || [];
  }

  function atLimit(grant) {
    return selectedFor(grant).length >= (grant.remaining || 0);
  }

  function candidates(grant) {
    return (availableSpells || []).filter((spell) => filterSpellForGrant(spell, grant));
  }

  function isSelected(grant, spell) {
    const uuid = spell?.uuid || spell?.flags?.dnd5e?.sourceId;
    return selectedFor(grant).some((s) => (s?.uuid || s?.flags?.dnd5e?.sourceId) === uuid);
  }
</script>

{#if grants.length}
  <div class="spell-item-choice-grants">
    <h3>{t('Spells.FeatureSpellGrants')}</h3>
    <p class="hint">{t('Spells.FeatureSpellGrantsHint')}</p>

    {#each grants as grant (grant.key)}
      <section class="grant-block">
        <header class="grant-header">
          <h4>{grant.itemName}: {grant.title}</h4>
          <span class="count" class:complete={atLimit(grant)}>
            {selectedFor(grant).length}/{grant.remaining}
          </span>
        </header>

        {#if selectedFor(grant).length}
          <ul class="blank selected-rows">
            {#each selectedFor(grant) as spell (spell.uuid || spell.id)}
              <li class="flexrow spell-row">
                <div class="flex1">{spell.name}</div>
                <button
                  type="button"
                  class="flex0"
                  disabled={isDisabled}
                  on:click={() => removeSpellFromItemChoiceGrant(grant.key, spell)}
                >
                  {t('Spells.Remove')}
                </button>
              </li>
            {/each}
          </ul>
        {/if}

        {#if !atLimit(grant)}
          <ul class="blank available-rows">
            {#each candidates(grant) as spell (spell.uuid || spell._id)}
              {#if !isSelected(grant, spell)}
                <li class="flexrow spell-row">
                  <img class="spell-icon" src={spell.img} alt="" />
                  <div class="flex1 spell-name">{spell.name}</div>
                  <button
                    type="button"
                    class="flex0 add-btn"
                    disabled={isDisabled || atLimit(grant)}
                    on:click={() => addSpellToItemChoiceGrant(grant.key, spell, grant.remaining)}
                  >
                    +
                  </button>
                </li>
              {/if}
            {/each}
          </ul>
          {#if candidates(grant).length === 0}
            <p class="empty-state">{t('Spells.NoSpells')}</p>
          {/if}
        {/if}
      </section>
    {/each}
  </div>
{/if}

<style lang="sass">
  .spell-item-choice-grants
    margin: 0 0 1rem 0
    padding: 0.75rem
    background: rgba(0, 0, 0, 0.04)
    border-radius: var(--border-radius)

    h3
      margin: 0 0 0.25rem 0

    .hint
      margin: 0 0 0.75rem 0
      font-size: 0.85em
      opacity: 0.85

  .grant-block
    margin-bottom: 0.75rem
    padding-bottom: 0.75rem
    border-bottom: 1px solid rgba(0, 0, 0, 0.08)

    &:last-child
      border-bottom: none
      margin-bottom: 0
      padding-bottom: 0

  .grant-header
    display: flex
    align-items: baseline
    justify-content: space-between
    gap: 0.5rem
    margin-bottom: 0.35rem

    h4
      margin: 0

    .count.complete
      color: #2e7d32

  .spell-row
    align-items: center
    gap: 0.35rem
    margin: 0.15rem 0

  .spell-icon
    width: 24px
    height: 24px
    object-fit: cover
    border: none

  .empty-state
    font-style: italic
    opacity: 0.8
</style>
