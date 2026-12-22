# Configuration Guide (GM)

Actor Studio settings live under **Game Settings → Configure Settings → Module Settings → Actor Studio**. Most options open from submenu buttons rather than the flat settings list.

## Compendium Sources

This is the required first step. Actor Studio only lists content from the packs you assign.

Open **Compendium Sources** and assign packs for:

- Races / Species
- Racial / Species features
- Classes
- Subclasses
- Class features
- Backgrounds
- Spells
- Feats
- Equipment

Default sources are the core dnd5e packs (`dnd5e.races`, `dnd5e.classes`, `dnd5e.backgrounds`, `dnd5e.spells`, `dnd5e.items`, and related packs). Add module or world packs when the campaign uses homebrew or TCR content.

If no sources are assigned, Actor Studio can offer to auto-assign defaults.

Use **Compendium Display** to:

- **Filter Pack Sources Appropriately by Name:** limit each Sources section to packs whose name matches that type.
- **Show Compendium Label in Select:** show the pack label next to item names.

## dnd5e system settings

Actor Studio applies race, background, class, and level-up changes through dnd5e advancements.

- Leave **Disable Level Up Automation** unchecked.
- Actor Studio’s **Force D&D5e Level Up Automation** setting (Progression) keeps that system automation available.

If advancements never appear, check both settings.

## Ability Scores

Open **Ability Scores** and enable the methods your table uses:

- Manual input (default on)
- Standard array, with optional custom values (default `15, 14, 13, 12, 10, 8`)
- Point buy, with a point limit (default 27)
- Rolling, with a per-stat formula (default `4d6kh3`) and optional reassignment of rolled scores

## Equipment & Gold

Open **Equipment & Gold**:

- **Default starting gold roll:** used when a class has no custom gold formula (default `5d4 * 10`).
- **Enable Equipment Selection:** shows the Equipment tab after advancements. Required for the shop.
- **Enable Equipment Purchase:** adds the Shop tab after equipment selection for characters who received starting gold. Ignored if Equipment Selection is off.
- **Filter out unaffordable equipment:** hides shop items the character cannot currently afford.

Assign equipment packs under Compendium Sources → Equipment. Shop items need a price.

## Spells

Open **Spells**:

- **Enable Spell Selection:** shows the Spells tab for spellcasters after equipment/shop.
- **Unassigned spells available to all characters:** when enabled, spells with no class assignment remain visible. When disabled, only spells explicitly assigned to the selected class or subclass appear.
- **Custom Spell Lists:** manage extra spell lists used for filtering.

TCR worlds on dnd5e 3.x also use `tcr-main-module` spell-class flags. See [TCR spell class flags](../tcr/spell-class-flags.md).

## Progression

Open **Progression**:

- **Enable Level Up:** adds the Actor Studio Level Up button on character sheets.
- **Milestone Levelling:** show Level Up without requiring XP.
- **Force D&D5e Level Up Automation:** keep system advancement automation on.
- **Hit Point Advancement:** Allow Choice, Force Average, Force Roll, or Force Roll (Auto-Roll).
- **Disable Advancement Tab:** debug-only; advancements appear as default system dialogs.
- **Auto-Skip Non-Choice Advancements**, **Player Guardrails**, feat selector, capture timer, and **Character Creation Tab Order**.

## Access Control

Open **Access Control**:

- **Disable other Create Actor button:** players create characters only through Actor Studio.
- **Non-GMs can only create PCs:** blocks other actor types for players.

See [Player Permissions](player_permissions.md).

## UI & Window

Open **UI & Window** for window size, keep-on-top, sidebar button, illuminated descriptions, level preview dropdown, and collapsed `[+]` description sections.

## Optional tabs

- **Enable Biography Tab:** shows Biography after Create Character.
- **Enable LLM Name Generation:** name generation on Biography, with provider and API key settings.

## Donation Tracker

When the `donation-tracker` module is active, Actor Studio can restrict pack contents by membership-rank folders. See [Donation Tracker](../tcr/donation-tracker.md).
