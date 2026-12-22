# TCR spell class flags

On dnd5e 3.x, spell items usually have no class list. `tcr-main-module` stores allowed classes on each spell as `flags["tcr-main-module"].spellClasses`. Actor Studio uses that flag when the module is active and `window.GAS.dnd5eVersion` is below 4.

## Detection

```js
game.modules.get('tcr-main-module')?.active
```

On this path Actor Studio skips journal/registry spell-list filtering. dnd5e 4+ uses system class labels and spell-list journals instead.

## Flag shape

`spellClasses` may be:

- an **array** of class/subclass UUID strings (the live TCR format)
- an **object** whose keys are those UUIDs

Empty array, empty object, missing flag: the spell is unassigned.

## Unassigned spells

Controlled by Actor Studio setting `enableCustomSpellListFiltering` (default true):

- enabled: unassigned spells are available to every class
- disabled: unassigned spells are hidden; only explicit class/subclass matches appear

## UUID matching

`collectTcrSpellClassUuids()` gathers aliases for the current class and subclass from:

- selected class/subclass documents
- level-up class/subclass UUIDs
- actor-owned class and subclass items
- `flags.core.sourceId`, `flags.dnd5e.sourceId`, `_stats.compendiumSource`, `system.sourceId`
- Actor Studio `droppedItems` flags

A spell matches when any collected UUID is present on `spellClasses`. If no class UUID is found, restricted spells stay hidden.

Actor-owned embedded UUIDs alone do not match TCR flags that store the compendium source UUID. Source aliases are required.

## Load path

Flags are not in the pack index. Actor Studio loads full spell documents, applies Donation Tracker folder filtering, then filters by TCR flags and spell level.

## Tests

- `src/tests/test-tcr-module-spell-filtering.test.js`
- `src/tests/test-tcr-spell-class-uids.test.js`

## Related issues

- [#226](https://github.com/geoidesic/foundryvtt-actor-studio/issues/226) compatibility with `tcr-main-module` flags
- [#180](https://github.com/geoidesic/foundryvtt-actor-studio/issues/180) earlier UUID-in-description request, superseded by flags
