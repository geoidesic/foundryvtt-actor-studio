# Custom content (GM)

Homebrew classes, subclasses, feats, and 2024 custom backgrounds need a few Actor Studio-specific setup steps on top of normal dnd5e items.

## Custom backgrounds (2024)

When **Allow custom background creation** is on and the world uses 2024 rules, players can click **Create Custom Background** on the Background tab.

The form requires:

- Name
- Three ability scores
- One Origin feat from the assigned Feat sources
- Two skills
- One tool proficiency

Actor Studio creates a world Item with 50 GP and no starting gear. Players buy equipment from gold after creation. Custom backgrounds appear in the Background list under **Custom Backgrounds**.

A GM client must be connected. Players send the create request over the module socket.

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
