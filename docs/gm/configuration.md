# Configuration Guide (GM)

Actor Studio settings live under the settings sidebar **Game Settings → [Aardvark Games] Actor Studio**. Most options open from submenu buttons rather than that list.

On first load, a welcome window appears. Tick **Don't show this message again** to hide it. Re-enable it later with the user setting of the same name.

If no sources are assigned, GMs get a prompt to auto-assign packs. On dnd5e 6.1 and later, auto-assign ticks the SRD spell pack that matches the world rules version (`dnd5e.spells` for 2014, `dnd5e.spells24` for 2024). Tick the other edition yourself if the campaign uses both ([#335](https://github.com/geoidesic/foundryvtt-actor-studio/issues/335)).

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

If a saved pack id is no longer in the world, Actor Studio removes it and notifies the GM. Use the notification link to review **Compendium Sources**.

Use **Compendium Display** to:

- **Filter Pack Sources Appropriately by Name:** limit each Sources section to packs whose name, id, path, or label matches that type. Race sources also match `species` and `origin`. Subclass sources include packs named `class` as well as `subclass`. Spell sources also include packs whose index contains spell items even when the pack name omits `spell` ([#241](https://github.com/geoidesic/foundryvtt-actor-studio/issues/241), [#297](https://github.com/geoidesic/foundryvtt-actor-studio/issues/297)).
- **Show Compendium Label in Select:** show the pack label next to item names.

Source tags such as `(TCR)` are stripped from dropdown labels. See [Source labels](../tcr/source-labels.md).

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
- Rolling, with a per-stat formula (default `4d6kh3`) and optional reassignment of rolled scores ([#119](https://github.com/geoidesic/foundryvtt-actor-studio/issues/119))

## Equipment & Gold

Open **Equipment & Gold**:

- **Default starting gold roll:** used when a class has no custom gold formula (default `5d4 * 10`).
- **Enable Equipment Selection:** shows the Equipment tab after advancements. Required for the shop.
- **Enable Equipment Purchase:** adds the Shop tab after equipment selection for characters who received starting gold. Ignored if Equipment Selection is off.
- **Filter out unaffordable equipment:** hides shop items the character cannot currently afford. When off, unaffordable items stay visible and adding one shows a warning.

Assign equipment packs under Compendium Sources → Equipment. Shop items need a price. Prices in SP, CP, EP, or PP convert through dnd5e currency conversion ([#252](https://github.com/geoidesic/foundryvtt-actor-studio/issues/252), [#300](https://github.com/geoidesic/foundryvtt-actor-studio/issues/300)).

## Spells

Open **Spells**:

- **Enable Spell Selection:** shows the Spells tab for spellcasters after equipment/shop. Feature spell grants such as Magic Initiate also use this tab, including for non-casters ([#176](https://github.com/geoidesic/foundryvtt-actor-studio/issues/176)).
- **Unassigned spells available to all characters:** when enabled, spells with no class assignment remain visible. When disabled, only spells explicitly assigned to the selected class or subclass appear.
- **Custom Spell Lists:** open **Manage Spell Lists** to build extra lists. Give each list a type (class, subclass, race/species, background, feat) and an identifier, then drag spells or whole spell compendia onto the list. Reload the world after saving so dnd5e registers the lists.

Custom classes and subclasses can also declare which core spell lists they use. See [Custom content](custom-content.md).

TCR worlds on dnd5e 3.x also use `tcr-main-module` spell-class flags. See [TCR spell class flags](../tcr/spell-class-flags.md).

## Progression

Open **Progression**:

- **Character Creation Tab Order:** reorder Ability Scores, Race/Species, Background, and Class.
- **Enable Level Up:** adds the Actor Studio Level Up button on character sheets.
- **Milestone Levelling:** show Level Up without requiring XP. The button pulse is off in this mode ([#82](https://github.com/geoidesic/foundryvtt-actor-studio/issues/82), [#284](https://github.com/geoidesic/foundryvtt-actor-studio/issues/284)).
- **Hit Point Advancement:** Allow Choice, Force Average, Force Roll, or Force Roll (Auto-Roll) ([#197](https://github.com/geoidesic/foundryvtt-actor-studio/issues/197)).
- **Force D&D5e Level Up Automation:** keep system advancement automation on.
- **Disable Advancement Tab:** debug-only; advancements appear as default system dialogs.
- **Auto-Skip Non-Choice Advancements:** clicks Next on informational steps. Choice steps still wait for the player ([#198](https://github.com/geoidesic/foundryvtt-actor-studio/issues/198)).
- **Auto-Skip Next Flash (ms):** how long Next is highlighted before auto-skip clicks it.
- **Player Guardrails:** block Next and Complete until mandatory selections are made ([#244](https://github.com/geoidesic/foundryvtt-actor-studio/issues/244)).
- **Advancement Capture Timer Threshold:** wait time in milliseconds before capture is treated as failed. Raise it if Race, Background, or Class is not captured.
- **Enable Custom Feat Selector:** replace the dnd5e compendium browser with Actor Studio’s feat picker for ItemChoice feat advancements. Feats come from the assigned Feat sources and show prerequisite checks ([#202](https://github.com/geoidesic/foundryvtt-actor-studio/issues/202)).

Subclass choice on the Class or Level Up tab replaces the matching advancement prompt ([#219](https://github.com/geoidesic/foundryvtt-actor-studio/issues/219)).

## Access Control

These checkboxes are not on the Actor Studio settings list. Open **Game Settings → [Aardvark Games] Actor Studio**, then click **Configure access control**. The window title is **Actor Studio - Access Control**. Change the boxes under **Player Restrictions**, then click **Save**.

- **Disable other Create Actor button:** players create characters only through Actor Studio ([#188](https://github.com/geoidesic/foundryvtt-actor-studio/issues/188)).
- **Non-GMs can only create PCs:** blocks other actor types for players.
- **Allow custom background creation:** default on. 2024 tables can build a custom background on the Background tab. The Item is stored in **Actor Studio Custom Backgrounds**. A GM must be connected so the Item can be created. See [Custom content](custom-content.md).

See [Player Permissions](player_permissions.md).

## UI & Window

Open **UI & Window**:

- Window width and height.
- **Show button in sidebar:** Actors directory button. Refresh the browser after changing it.
- **Keep Actor Studio on top:** pin the window above other windows. Turn this off to read spell descriptions during selection.
- **Experimental Character Name Styling:** animated name field. Leave this off unless you are testing it ([#212](https://github.com/geoidesic/foundryvtt-actor-studio/issues/212)).
- **Show Level Preview Dropdown:** two-panel preview on Race, Background, Class, and Level Up. Off by default so the description uses the full panel ([#210](https://github.com/geoidesic/foundryvtt-actor-studio/issues/210), [#277](https://github.com/geoidesic/foundryvtt-actor-studio/issues/277)).
- **Collapse [+] description sections:** `[+]` headers start collapsed; `[-]` headers stay open ([#121](https://github.com/geoidesic/foundryvtt-actor-studio/issues/121)).
- Illuminated description, plus width and height.

## Diagnostics

Open **Diagnostics**:

- **Enable debug mode:** verbose Actor Studio logging. Reload required.
- **Enable extended debugging mode:** Foundry hook logging. Reload required.

When Quench is active, the same app holds the Quench timeout settings used by the [automation harness](../testing/quench/automation-harness.md).

## Usage tracking

**Usage Tracking** is a user setting. It defaults off. When enabled, Actor Studio sends anonymous usage events. No personal information is collected. Disabling it asks for confirmation on the client that changed the setting ([#283](https://github.com/geoidesic/foundryvtt-actor-studio/issues/283)).

## Donation Tracker

When the `donation-tracker` module is active, Actor Studio can restrict pack contents by membership-rank folders. See [Donation Tracker](../tcr/donation-tracker.md).

## Related

- [Custom content](custom-content.md): homebrew classes, spell lists, subclass level, custom backgrounds.
- [Macros and hooks](macros.md): open Actor Studio from macros and listen for creation complete.
