# TCR packs

TCR worlds use custom dnd5e packs for classes, subclasses, races, and features. Actor Studio reads whatever packs the GM assigns in **Compendium Sources**. It does not hard-code TCR pack ids.

## GM setup

1. Enable the TCR content modules or import the world packs.
2. Open Actor Studio **Compendium Sources**.
3. Assign TCR packs to the matching source types: races/species, racial features, classes, subclasses, class features, backgrounds, spells, feats, equipment.
4. If **Filter Pack Sources Appropriately by Name** is on, subclass sources still list packs whose names contain `class`, so a combined Classes pack can supply subclasses ([#297](https://github.com/geoidesic/foundryvtt-actor-studio/issues/297)).
5. Keep core dnd5e packs assigned only if the table still uses that content.

Issue [#135](https://github.com/geoidesic/foundryvtt-actor-studio/issues/135) holds exported TCR class, subclass, race, and feature packs used during earlier compatibility work.

## Custom TCR classes (dnd5e 3.x)

Set the class **Subclass** level with Actor Studio’s Subclass advancement. For custom casters, add **Spell Lists** and **Spells Known**. See [Custom content](../gm/custom-content.md).

## Spells

On dnd5e 3.x, TCR spell packs need `tcr-main-module` class flags. See [Spell class flags](spell-class-flags.md).

If Donation Tracker ranks gate content, put restricted items in the matching rank folders. See [Donation Tracker](donation-tracker.md).
