<script>
  import { localize as t } from '~/src/helpers/Utility';
  import {
    getSpellActivationDisplay,
    getSpellComponentsDisplay
  } from '~/src/helpers/spellLoading';
  import {
    pendingSpellItemChoiceGrants,
    spellItemChoiceGrantSelections,
    addSpellToItemChoiceGrant,
    removeSpellFromItemChoiceGrant
  } from '~/src/stores/spellItemChoiceGrants';

  export let availableSpells = [];
  export let isDisabled = false;
  export let loading = false;
  export let filterSpellForGrant = (_spell, _grant) => true;
  /** When true, fill the spells-tab flex row like class spell picks. */
  export let fillLayout = false;

  let keywordFilter = '';
  let expandedLevels = {};
  /** Active grant for the available-spells panel (grant-only layout). */
  let activeGrantKey = '';

  $: grants = $pendingSpellItemChoiceGrants || [];
  // Read the store in reactive decls so Map updates invalidate the template.
  $: selections = $spellItemChoiceGrantSelections;
  // Fingerprint Map contents — Svelte often misses Map.get mutations otherwise.
  $: selectionEpoch = (() => {
    let n = 0;
    for (const spells of selections.values()) n += (spells?.length || 0);
    return `${selections.size}:${n}`;
  })();

  function selectedFor(grant, map = selections) {
    if (!grant) return [];
    return map.get(grant.key) || [];
  }

  function spellIdentity(spell) {
    return spell?.uuid || spell?.flags?.dnd5e?.sourceId || spell?.id || '';
  }

  function isSelectedIn(grant, spell, map = selections) {
    const uuid = spellIdentity(spell);
    if (!uuid) return false;
    return selectedFor(grant, map).some((s) => spellIdentity(s) === uuid);
  }

  function atLimit(grant, map = selections) {
    return selectedFor(grant, map).length >= (grant.remaining || 0);
  }

  $: incompleteGrants = (() => {
    void selectionEpoch;
    return grants.filter((g) => selectedFor(g).length < (g.remaining || 0));
  })();

  // Resolve tab without writing back into activeGrantKey (avoids Svelte cycle).
  $: activeGrant = (
    grants.find((g) => g.key === activeGrantKey)
    || incompleteGrants[0]
    || grants[0]
    || null
  );

  $: selectedRows = (() => {
    void selectionEpoch;
    const rows = [];
    for (const grant of grants) {
      for (const spell of selectedFor(grant)) {
        rows.push({ grant, spell });
      }
    }
    return rows;
  })();

  $: grantCounts = (() => {
    void selectionEpoch;
    const counts = {};
    for (const grant of grants) {
      counts[grant.key] = selectedFor(grant).length;
    }
    return counts;
  })();

  $: activeCandidates = (() => {
    void selectionEpoch;
    void keywordFilter;
    void availableSpells;
    if (!activeGrant) return [];
    const keyword = keywordFilter.trim().toLowerCase();
    return (availableSpells || []).filter((spell) => {
      if (!filterSpellForGrant(spell, activeGrant)) return false;
      if (isSelectedIn(activeGrant, spell)) return false;
      if (!keyword) return true;
      return String(spell?.name || '').toLowerCase().includes(keyword);
    });
  })();

  $: activeSpellsByLevel = (() => {
    const grouped = {};
    for (const spell of activeCandidates) {
      const level = spell.system?.level || 0;
      const label = level === 0 ? t('Spells.Cantrips') : `${t('Spells.Level')} ${level}`;
      if (!grouped[label]) grouped[label] = [];
      grouped[label].push(spell);
    }
    return grouped;
  })();

  $: activeLevelKeys = Object.keys(activeSpellsByLevel);
  $: activeAtLimit = activeGrant ? atLimit(activeGrant) : true;

  function toggleLevel(spellLevel) {
    expandedLevels = { ...expandedLevels, [spellLevel]: !expandedLevels[spellLevel] };
  }

  function isExpanded(spellLevel) {
    return expandedLevels[spellLevel] !== false;
  }

  function listLabel(grant) {
    const lists = grant?.spellLists || [];
    if (!lists.length) return '';
    return lists.map((id) => id.charAt(0).toUpperCase() + id.slice(1)).join(' / ');
  }

  function getSchoolName(spell) {
    const school = spell?.system?.school;
    if (!school || String(school).toLowerCase() === 'unknown') return '';
    return school;
  }

  function selectGrantTab(grant) {
    activeGrantKey = grant.key;
  }
</script>

{#if grants.length}
  <div class="spell-item-choice-grants" class:fill-layout={fillLayout}>
    <div class="grants-banner">
      <h3>{t('Spells.FeatureSpellGrants')}</h3>
      <p class="hint">{t('Spells.FeatureSpellGrantsHint')}</p>
      <div class="grant-tabs">
        {#each grants as grant (grant.key)}
          <button
            type="button"
            class="grant-tab"
            class:active={activeGrant?.key === grant.key}
            class:complete={(grantCounts[grant.key] || 0) >= grant.remaining}
            disabled={isDisabled}
            on:click={() => selectGrantTab(grant)}
          >
            <span class="tab-title">{grant.title}</span>
            <span class="tab-count">{grantCounts[grant.key] || 0}/{grant.remaining}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="grant-panels">
      <div class="left-panel selected-spells">
        <h3>{t('Spells.SelectedSpells')}</h3>
        {#if selectedRows.length === 0}
          <p class="empty-state">{t('Spells.NoSpellsSelected')}</p>
        {:else}
          <ul class="blank selected-rows">
            {#each selectedRows as row (spellIdentity(row.spell) || row.spell.name)}
              <li class="flexrow spell-row">
                <img class="spell-icon cover" src={row.spell.img} alt="" />
                <div class="flex1 spell-info">
                  <div class="spell-name gold">{row.spell.name}</div>
                  <div class="spell-meta">{row.grant.title}</div>
                </div>
                <div class="flex0 spell-actions">
                  <button
                    type="button"
                    class="remove-btn"
                    disabled={isDisabled}
                    on:click={() => removeSpellFromItemChoiceGrant(row.grant.key, row.spell)}
                  >
                    <i class="fas fa-minus"></i>
                  </button>
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      <div class="right-panel spell-list">
        {#if activeGrant}
          <h3>
            {t('Spells.AvailableSpells')}
            {#if listLabel(activeGrant)}
              | {listLabel(activeGrant)}
            {/if}
          </h3>
          <p class="active-grant-label">{activeGrant.itemName}: {activeGrant.title}</p>

          {#if !loading && !activeAtLimit}
            <div class="filter-container mb-sm">
              <input
                class="keyword-filter"
                type="text"
                bind:value={keywordFilter}
                placeholder={t('Spells.FilterPlaceholder')}
                disabled={isDisabled}
              />
            </div>
          {/if}

          {#if activeAtLimit}
            <p class="empty-state">{t('Spells.GrantSelectionComplete')}</p>
          {:else if loading}
            <p class="loading">{t('Spells.Loading')}</p>
          {:else if activeCandidates.length === 0}
            <p class="empty-state">{t('Spells.NoSpells')}</p>
          {:else}
            {#each activeLevelKeys as spellLevel}
              <div class="spell-level-group">
                <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
                <h4 class="left mt-sm flexrow spell-level-header pointer" on:click={() => toggleLevel(spellLevel)}>
                  <span class="flex0 mr-xs">{isExpanded(spellLevel) ? '[-]' : '[+]'}</span>
                  <span class="flex1">{spellLevel} ({activeSpellsByLevel[spellLevel].length})</span>
                </h4>
                {#if isExpanded(spellLevel)}
                  <ul class="blank spell-rows">
                    {#each activeSpellsByLevel[spellLevel] as spell (spell.uuid || spell._id || spell.name)}
                      <li class="flexrow spell-row">
                        <div class="flex0 spell-details">
                          <img class="spell-icon cover" src={spell.img} alt={spell.name} />
                        </div>
                        <div class="flex1 spell-info">
                          <div class="flexrow">
                            <div class="flex1 left spell-name gold">{spell.name}</div>
                          </div>
                          <div class="spell-meta">
                            <div class="flexrow">
                              {#if getSchoolName(spell)}
                                <div class="label">{t('Spells.School')}:</div>
                                <div class="badge">{getSchoolName(spell)}</div>
                              {/if}
                              <div class="label">{t('Spells.Activation')}:</div>
                              <div class="badge">{getSpellActivationDisplay(spell)}</div>
                              {#if getSpellComponentsDisplay(spell)}
                                <div class="label">{t('Spells.Components')}:</div>
                                <div class="badge">{getSpellComponentsDisplay(spell)}</div>
                              {/if}
                            </div>
                          </div>
                        </div>
                        <div class="flex0 spell-actions">
                          <button
                            type="button"
                            class="add-btn"
                            disabled={isDisabled || activeAtLimit}
                            on:click={() => addSpellToItemChoiceGrant(activeGrant.key, spell, activeGrant.remaining)}
                          >
                            <i class="fas fa-plus"></i>
                          </button>
                        </div>
                      </li>
                    {/each}
                  </ul>
                {/if}
              </div>
            {/each}
          {/if}
        {/if}
      </div>
    </div>
  </div>
{/if}

<style lang="sass">
  @import "../../../../../styles/Mixins.sass"

  .spell-item-choice-grants
    display: flex
    flex-direction: column
    width: 100%
    min-height: 12rem
    min-width: 0

    &:not(.fill-layout)
      flex: 0 0 auto
      width: 100%
      max-height: none
      min-height: 18rem
      overflow: visible

      .grant-panels
        min-height: 14rem

      .left-panel, .right-panel
        max-height: 28rem

    &.fill-layout
      flex: 1
      min-height: 0
      height: 100%

  .grants-banner
    flex: 0 0 auto
    padding: 0.75rem 1rem 0.5rem

    h3
      margin: 0 0 0.25rem 0
      color: var(--dnd5e-color-gold, #b59e54)

    .hint
      margin: 0 0 0.5rem 0
      font-size: 0.85em
      opacity: 0.85

  .grant-tabs
    display: flex
    flex-wrap: wrap
    gap: 0.35rem

  .grant-tab
    display: inline-flex
    align-items: center
    gap: 0.5rem
    padding: 0.35rem 0.65rem
    border: 1px solid var(--color-border-light-tertiary)
    border-radius: 4px
    background: var(--color-bg-btn)
    color: inherit
    cursor: pointer

    &.active
      border-color: var(--dnd5e-color-gold, #b59e54)
      box-shadow: inset 0 0 0 1px var(--dnd5e-color-gold, #b59e54)

    &.complete .tab-count
      color: #2e7d32

    .tab-title
      font-weight: 600

    .tab-count
      font-variant-numeric: tabular-nums
      opacity: 0.9

  .grant-panels
    display: flex
    flex: 1
    min-height: 0
    width: 100%

  .left-panel, .right-panel
    padding: 1rem
    overflow-y: auto
    min-height: 0

  .left-panel
    flex: 1
    border-right: 1px solid var(--color-border-light-tertiary)

  .right-panel
    flex: 2

  ul.blank
    padding: 0
    list-style: none
    margin: 0

  .active-grant-label
    margin: 0 0 0.75rem
    font-size: 0.85em
    opacity: 0.8

  .filter-container
    margin-bottom: 1rem

    .keyword-filter
      width: 100%
      padding: 0.5rem
      border: 1px solid var(--color-border-light-tertiary)
      border-radius: 4px
      background: var(--color-bg)
      color: var(--color-text)

  .loading, .empty-state
    text-align: center
    color: #666
    font-style: italic
    padding: 2rem

  .spell-level-group
    margin-bottom: 1rem

  .spell-level-header
    background: var(--color-bg-btn)
    padding: 0.5rem
    border-radius: 4px
    cursor: pointer
    font-weight: bold
    border: 1px solid var(--color-border-light-tertiary)
    margin: 0.5rem 0 0.25rem

    &:hover
      background: var(--color-bg-btn-hover)

  .spell-row
    position: relative
    display: flex
    border: 1px solid var(--color-border-light-tertiary)
    margin-bottom: 0.25rem
    border-radius: 4px
    background: var(--color-bg)
    min-height: 40px
    align-items: center
    gap: 0.35rem
    padding: 0.25rem 0.5rem 0.25rem 0.35rem

    &:hover
      background: var(--color-bg-btn)

  .spell-details
    flex: 0 0 auto

  .spell-info
    flex: 1 1 auto
    min-width: 0

  .spell-icon.cover
    width: 40px
    height: 40px
    object-fit: cover
    border-radius: 4px
    border: 1px solid var(--dnd5e-color-gold, #b59e54)
    flex-shrink: 0

  .spell-name
    font-weight: bold

  .spell-meta
    font-size: 0.75em
    color: #999
    display: flex
    align-items: center
    flex-wrap: wrap
    margin-top: 0.15rem

    .label
      font-weight: 500
      color: var(--dnd5e-color-gold)
      white-space: nowrap
      margin-right: 0.35rem

  .spell-actions
    flex: 0 0 auto
    margin-left: auto

  .badge
    +badge(var(--color-cool-3), 0.5rem)
    margin-top: -2px
    white-space: nowrap
    margin-right: 0.75rem

  .add-btn, .remove-btn
    background: var(--dnd5e-color-gold, #b59e54)
    border: none
    width: 24px
    height: 24px
    border-radius: 3px
    color: black
    display: flex
    align-items: center
    justify-content: center
    cursor: pointer

    i.fas
      margin: 0

    &:disabled
      opacity: 0.5
      cursor: not-allowed

  .remove-btn
    background: transparent
    border: 1px solid var(--color-border-light-tertiary)
    color: inherit
</style>
