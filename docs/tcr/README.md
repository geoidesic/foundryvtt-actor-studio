# TCR / Cracked Realms

The Cracked Realms (TCR) funded Actor Studio and run a Foundry stack with custom packs, `tcr-main-module`, and Donation Tracker. This folder tracks those compatibility contracts.

Generic GM and player how-to stays in the [GM Guide](../gm/README.md) and [Player Guide](../player/README.md). Aura branch rules stay in [Aura branch](../architecture/aura_branch.md).

## Contracts

- **[Spell class flags](spell-class-flags.md):** dnd5e 3.x spell filtering via `tcr-main-module`.
- **[Donation Tracker](donation-tracker.md):** Membership-rank folders on Actor Studio sources.
- **[Source labels](source-labels.md):** Display cleanup for tags such as `(TCR)`.
- **[TCR packs](packs.md):** Class, race, subclass, and feature compendia.
- **[TCR players](players.md):** What TCR players see during creation and level-up.

## GM setup checklist

1. Install and enable Actor Studio, `tcr-main-module` (Foundry 12 / dnd5e 3.x), and Donation Tracker if the world uses ranks.
2. Check out `aura` for Foundry 12 dependency pins; shared code still lands on `main`.
3. Assign TCR packs in **Compendium Sources**. Include Classes packs in Subclass sources when subclasses live there.
4. Confirm spell packs contain TCR spells with class flags on dnd5e 3.x.
5. If Donation Tracker is active, map rank folder names and add DT folders on managed packs.
6. For homebrew TCR classes on dnd5e 3.x, set **Subclass** level on the class item and **Spell Lists** / **Spells Known** when the class casts spells. See [Custom content](../gm/custom-content.md).

## Proof in repo

- `src/stores/spellSelection.js`
- `src/helpers/tcrSpellClassUuids.js`
- `src/plugins/donation-tracker/`
- `src/plugins/subclass-level/`
- `src/tests/test-tcr-module-spell-filtering.test.js`
- `src/tests/test-tcr-spell-class-uids.test.js`
- `src/tests/donation-tracker-gm-bypass.test.js`
- `src/tests/test-strip-source-book-labels.test.js`
