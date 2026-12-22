# Data Flow

## Character creation

1. **Sources.** `compendiumSources` selects packs. Helpers in `src/helpers/Utility.js` index those packs. Donation Tracker may filter pack entries for non-GM users.
2. **Selections.** Core tabs write ability scores, race/species, background, class, and subclass into Svelte stores. On 2024 tables, **Create Custom Background** can write a world Item first (`src/helpers/customBackground.js`); player creates hop to the GM over `module.foundryvtt-actor-studio`.
3. **Create.** Footer **Create Character** calls `createActorInGameAndEmbedItems()` in `src/lib/workflow.js`. `WorkflowStateMachine` moves to `creating_character`, then `Actor.create`.
4. **Biography.** If `EnableBiographyTab` is on, the Biography tab runs before advancements.
5. **Advancements.** Selected items enter `dropItemRegistry`. `AdvancementManager` drops them onto the actor so dnd5e opens advancement dialogs. Capture moves those dialogs into the Advancements tab. See [Advancement capture](advancement_capture.md).
6. **Equipment.** If `enableEquipmentSelection` is on and the class/background has gear or wealth, the Equipment tab runs. **Add Equipment** embeds chosen items.
7. **Shop.** If `enableEquipmentPurchase` is on, the Shop tab spends starting gold through `src/stores/equipmentShop.js`. If the shop is off, gold is written to `system.currency`.
8. **Spells.** If `enableSpellSelection` is on and the actor needs spells, `src/stores/spellSelection.js` loads and filters spells, then embeds the chosen set.
9. **Complete.** Actor Studio closes and the actor sheet opens.

The mermaid diagram is in [character creation](../sequence_diagrams/character_creation.md). Equipment and gold branching is in [equipment and gold](../sequence_diagrams/equipment_and_gold.md).

## Level up

The sheet **Level Up** button opens Actor Studio in level-up mode. `LevelUpStateMachine` handles class choice, HP, advancements, and spells when those settings require them.

## Spell filtering

- dnd5e 4+: class labels and spell-list journals (`src/helpers/spellListJournalFilter.js`).
- dnd5e 3.x without TCR: journal/registry lists when present.
- dnd5e 3.x with `tcr-main-module`: `flags["tcr-main-module"].spellClasses`. See [TCR spell class flags](../tcr/spell-class-flags.md).
