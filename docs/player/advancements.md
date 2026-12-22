# Advancements (Player)

The **Advancements** tab previews the choices and features you will gain from Race, Background, and Class. After **Create Character**, Actor Studio captures the real advancement prompts into that tab unless your GM disabled capture.

## Previewing Advancements

While using Actor Studio *before* creating the character:

- This tab lists the features, proficiencies, and choices granted by your selections across different levels.
- You can browse by level to see later class and subclass features.
- You do not make skill, language, or feat choices on this preview. Those happen after the character is created.

## The Advancement Workflow (After Creation)

1. Prompts appear for race, background, and class choices at the current level.
2. Complete each required choice: skills, tools, languages, fighting styles, ability score increases, feats, and similar options.
3. Click **Next** or **Complete** when the prompt is filled.

**Important:** Your GM must have the dnd5e system setting **Disable Level Up Automation** unchecked. If Advancements do not trigger, notify your GM.

### Choices Actor Studio handles on other tabs

- **Subclass:** choose the subclass on the Class tab (creation) or Level Up tab. The advancement prompt shows that the choice is made there ([#219](https://github.com/geoidesic/foundryvtt-actor-studio/issues/219)).
- **Spell grants:** Magic Initiate and similar Item Choice spell picks are made on the [Spells](spells.md) tab when spell selection is enabled ([#176](https://github.com/geoidesic/foundryvtt-actor-studio/issues/176), [#306](https://github.com/geoidesic/foundryvtt-actor-studio/issues/306)).
- **Custom backgrounds:** the Background form chooses three abilities, but the 3-point split (max +2) and the two language choices happen in these Advancement prompts. Skills, the tool, Common, and the Origin feat are already stored on the custom background Item.

### Feat selection

When an Ability Score Improvement lets you take a feat:

- By default, the browse button opens the dnd5e compendium browser.
- If your GM enabled **Custom Feat Selector**, Actor Studio opens its own feat list from the assigned Feat packs. You can search, hide or show feats you do not qualify for, then confirm the selection ([#202](https://github.com/geoidesic/foundryvtt-actor-studio/issues/202)).

### Optional table rules

Your GM may turn on:

- **Auto-Skip Non-Choice Advancements:** informational steps advance automatically. Choice steps still wait for you.
- **Player Guardrails:** Next and Complete stay blocked until mandatory selections are made.
- **Hit Point Advancement:** average, roll, or auto-roll may be forced.
