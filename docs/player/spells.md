# Spells (Player)

If your GM enabled spell selection, the Spells tab appears during creation and again on level-up.

## When it appears

The Spells tab appears when **Enable Spell Selection** is on and either:

- The character has spellcasting, or
- A feature or feat grants spell Item Choice picks that Actor Studio moved onto this tab (for example Magic Initiate on a Fighter).

Non-spellcasters with no spell grants skip this tab.

## Selecting spells

1. Review expected cantrip and spell counts for your class and level.
2. Expand spell-level groups if they start collapsed.
3. Add spells from the available list until the counters are filled.
4. Complete any **feature spell grants** shown on the tab. Magic Initiate typically offers Cleric, Druid, and Wizard lists unless the feat names a list.
5. Click **Finalize Spells**, or **Skip Spells** if your GM allows finishing without a full list.

Available spells come from the GM’s Spell compendium sources and are filtered to your class and subclass. Unassigned spells may appear for every class, depending on the GM’s spell-list setting.

Custom classes use the spell lists and Spells Known progression your GM configured. See the GM [custom content](../gm/custom-content.md) notes if a homebrew caster shows no spells.

On dnd5e 3.x, class labels may come from spell-list journals. TCR worlds use `tcr-main-module` class flags instead. Your GM handles that setup.

Warlock spells are added as Pact Magic. Multiclass Warlocks use Warlock class level for spell level ([#325](https://github.com/geoidesic/foundryvtt-actor-studio/issues/325), [#326](https://github.com/geoidesic/foundryvtt-actor-studio/issues/326)).

When you multiclass, the Spells tab offers spells for the class you are creating or leveling. The highest spell level you can learn is that class’s level, not the combined caster slots from every class ([#333](https://github.com/geoidesic/foundryvtt-actor-studio/issues/333)). A Wizard 2 / Cleric 1 still learns only 1st-level Wizard spells, even though the character has 2nd-level slots.

Creating a new character after leveling another one uses the new character’s class and level. A Warlock 1 still asks for 2 cantrips and 2 first-level spells, even if the previous session leveled an Eldritch Knight or a Warlock 3 ([#332](https://github.com/geoidesic/foundryvtt-actor-studio/issues/332)).

## Level up

When you level a spellcasting class, Actor Studio can reopen the Spells tab for newly gained cantrips or spells. Complete the same selection steps, then finish any remaining advancements.

Artificers prepare from the full Artificer list and gain a new spell level at 1, 5, 9, 13, and 17 ([#331](https://github.com/geoidesic/foundryvtt-actor-studio/issues/331)).

Spells added by Actor Studio keep their source book and class tags on the character sheet ([#329](https://github.com/geoidesic/foundryvtt-actor-studio/issues/329)).
