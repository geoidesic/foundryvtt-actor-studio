# Donation Tracker

Actor Studio integrates with the `donation-tracker` module so TCR membership ranks can hide or show compendium folders.

## When it runs

Integration settings register when Donation Tracker is active, on Foundry `ready` and again on `membershipReady`. Rank folder settings use live `game.membership.RANKS`, then Donation Tracker world config, then developer defaults `member`, `benefactor`, `benefactorOfKnowledge`.

## Settings

| Key | Purpose |
| --- | --- |
| `enable-donation-tracker` | Turn the integration on (default true when registered) |
| `enable-donation-tracker-unregistered-access` | Unregistered users can see items outside DT folders in DT-managed packs |
| `donation-tracker-rank-<rank>` | Folder name for that membership rank |

GMs configure these from **Donation Tracker settings** in Actor Studio module settings.

## Folder setup

On an unlocked, non-system pack that is assigned as an Actor Studio source, Actor Studio adds **Add DT folders**. That creates Item folders named after the configured rank folders.

Packs with none of those folders are treated as unmanaged: every item stays visible.

## Filtering

`filterPackForDTPackItems()` and spell loading (`filterDocumentsByDT`) apply the same rules:

- GMs see every item.
- If the pack has no DT folders, every item stays visible.
- Items in an allowed rank folder tree are visible when `game.membership.hasPermission(rank)` is true.
- Unregistered membership (`membershipLevel == -1`) is treated as `member` for folder access.
- Items with no folder are visible only when unregistered access is on.
- Items in deleted/missing folders are hidden.

Spell loading applies this filter before class filtering, including the TCR flag path.

## Tests

- `src/tests/donation-tracker-gm-bypass.test.js`
- `src/tests/donation-tracker-settings-registration.test.js`

## Related issues

- [#47](https://github.com/geoidesic/foundryvtt-actor-studio/issues/47) Donation Tracker init on the TCR server
- [#180](https://github.com/geoidesic/foundryvtt-actor-studio/issues/180) spell selection with Donation Tracker on Foundry 12 / dnd5e 3.3.1
