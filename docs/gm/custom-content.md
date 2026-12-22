# Custom content (GM)

Homebrew classes, subclasses, feats, and 2024 custom backgrounds need a few Actor Studio-specific setup steps on top of normal dnd5e items.

## Custom backgrounds (2024)

2024 character creation can author a PHB-shaped custom background on the Background tab. The feature is on by default. It is unavailable on 2014 rules, including dnd5e 3.x.

### Turn it on or off

The checkbox is not on the Actor Studio settings list.

1. Open the settings sidebar **Game Settings**.
2. Select **[Aardvark Games] Actor Studio**.
3. Click **Configure access control**.
4. Under **Player Restrictions**, set **Allow custom background creation**.
5. Click **Save**.

Default is on. Turning it off hides **Create Custom Background**. Existing custom backgrounds stay in the Background list.

### What players fill in

The form requires a name, three ability scores, one Origin feat, two different skills, and one tool. Ability-point split and languages are chosen later in Advancement prompts.

Origin feats come from the Feat packs assigned under Compendium Sources, plus Origin feats stored as world Items. Duplicate feat names from more than one pack are listed once. If no Origin feats are available, the form cannot be completed.

### What Actor Studio stores

Create writes a world Item into the Items folder **Actor Studio Custom Backgrounds**. The Background dropdown lists those Items under **Custom Backgrounds**.

The Item matches a 2024 background:

- Ability Score Improvement: 3 points, cap +2, unchosen abilities locked
- Trait grants: the two chosen skills and the chosen tool
- Item Grant: the chosen Origin feat
- Languages: Common, plus a choice of two standard languages
- Wealth 50 GP, no starting equipment
- Source rules 2024, custom source Actor Studio

The creating user is Owner. Default permission is None, so other players do not see the Item in the Items directory. Actor Studio still lists loaded world custom backgrounds on the Background tab. Raise the Item’s default permission if players should open it from the sidebar.

GMs can edit or delete these Items like any other world background. Deleting the Item removes it from the Background list.

### Player create and permissions

Players need **Create New Actors** to open Actor Studio. They do not need **Create New Items**. A player create request goes to the connected GM over the module socket; the GM client creates the Item. If no GM is connected, create fails with **A GM must be connected to create a custom background.**

See [Race & Background](../player/race_and_background.md) for the player steps and [Player Permissions](player_permissions.md).

## Spell Lists advancement

Standard classes already know their spell lists. Custom spellcasters need an explicit list assignment ([#205](https://github.com/geoidesic/foundryvtt-actor-studio/issues/205)).

1. Open the class or subclass item sheet.
2. Open the Advancement tab and add an advancement.
3. Choose **Spell Lists**.
4. Set the level and tick every core list the class or subclass can use (Artificer, Bard, Cleric, Druid, Paladin, Ranger, Sorcerer, Warlock, Wizard).

The assignment is stored on the item as `flags.foundryvtt-actor-studio.spellLists`.

## Spells Known advancement

Custom casters also need a spell-count progression ([#240](https://github.com/geoidesic/foundryvtt-actor-studio/issues/240)).

1. On the class or subclass Advancement tab, add **Spells Known**.
2. Set the class level and the number of spells known at that level.

Actor Studio writes a Scale Value advancement titled **Spells Known**. Repeat for each level that changes the count.

## Custom Spell Lists

Use **Spells → Manage Spell Lists** for extra lists that are not one of the core class lists:

1. Create a list.
2. Set type and identifier so it can match a class, subclass, race, background, or feat.
3. Drag spell items or a spell compendium onto the list.
4. Save, then reload the world.

dnd5e 4+ registers these lists through a hidden journal named **Actor Studio - Custom Spell Lists**.

## Subclass level (dnd5e 3.x)

dnd5e 4+ stores subclass level on the class. On dnd5e 3.x, Actor Studio adds a **Subclass** advancement so each class can choose its subclass level ([#120](https://github.com/geoidesic/foundryvtt-actor-studio/issues/120)).

1. Open the class item.
2. Add a **Subclass** advancement.
3. Pick the level (1–20).

Players then see subclass selection at that level during creation or level-up.

## Feat sources

Assign Feat packs under Compendium Sources. Origin feats for custom backgrounds and the optional custom feat selector both read those packs.

## JSON import

Actor Studio replaces Foundry’s **Import Data** dialog so you can import from a file or paste JSON text.
