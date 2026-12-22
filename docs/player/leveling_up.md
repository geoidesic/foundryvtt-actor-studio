# Leveling Up (Player)

Actor Studio also assists with the level-up process.

## Gaining a Level

Your GM will tell you when your character has gained enough experience or reached a milestone to advance to the next level.

The Level Up button appears only after creation is finished. Unfinished characters show **Continue in Actor Studio** instead.

## Initiating the Level Up

1. **Open Character Sheet:** Open your character sheet in Foundry VTT.
2. **Find Level Up Button:** Look for the Actor Studio **Level Up** button near the sheet header. Tidy5e sheets use the same Actor Studio button. When leveling uses XP, the button pulses. Milestone leveling shows a steady button.
3. **Click the Button:** Click **Level Up**.

On Foundry 14, Actor Studio may switch the actor to the core dnd5e sheet for the level-up workflow, then restore the previous sheet.

## The Level Up Workflow

1. **Class Selection:**
   - Click the existing class you are leveling.
   - **Multiclassing:** use **Add Multiclass** to take the first level in a new class. Spell selection then uses the class you are leveling ([#214](https://github.com/geoidesic/foundryvtt-actor-studio/issues/214), [#303](https://github.com/geoidesic/foundryvtt-actor-studio/issues/303)).
2. **Subclass:** if this class gains its subclass at the new level, choose it on the Level Up tab.
3. **HP Increase:** Hit Points increase by the table’s HP rule (choice, average, roll, or auto-roll).
4. **Advancement Prompts:** complete new features, ASI or feat choices, and similar options. If spell selection is enabled, Actor Studio may open the [Spells](spells.md) tab for newly gained spells or feature grants.
5. **Complete Prompts:** finish every advancement for the new level.

**Important:** Your GM must have the dnd5e system setting **Disable Level Up Automation** **unchecked** for the level-up advancements to work correctly.

Once you have completed all the prompts, your character sheet updates to the new level.

## D&D Beyond imports

Characters imported with the Beyond D&D importer (`ddb-importer`) are not fully compatible with Actor Studio advancements. Clicking Level Up shows a warning. Use the importer’s own level-up flow unless you choose to proceed anyway ([#211](https://github.com/geoidesic/foundryvtt-actor-studio/issues/211)).
