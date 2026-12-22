# Race & Background (Player)

After ability scores, choose Race (2024 rules: Species) and Background. Tab order may differ if your GM reordered the core tabs.

## Race / Species Tab

1. **Browse:** Available races or species come from the packs your GM assigned.
2. **Preview:** Click a name to read the description, traits, speed, senses, and ability score modifiers when the rules grant them.
3. **Select:** Confirm the race or species, and a subrace/lineage when the list offers one.

Lineage names stay distinct, so **Elf, High** and **Elf, Wood** remain separate entries ([#320](https://github.com/geoidesic/foundryvtt-actor-studio/issues/320)).

Traits and modifiers apply after creation, often through Advancement prompts.

## Background Tab

1. **Browse:** Available backgrounds come from the packs your GM assigned.
2. **Preview:** Click a background to read skills, tools, languages, equipment, and the background feature.
3. **Select:** Confirm the background.

Background benefits apply during creation, often through Advancement prompts.

## Custom backgrounds (2024)

On 2024 tables, the Background tab shows **Create Custom Background** when your GM left that option on. The button is hidden on 2014 rules, when the GM turned the option off, and after **Create Character** locks the Background tab.

### Create a background

1. Click **Create Custom Background**.
2. Fill every field on the **Custom Background** form:
   - **Name**
   - **Ability Scores (choose 3):** click three abilities. The other three stay locked.
   - **Origin Feat:** pick one Origin feat from the Feat sources your GM assigned, plus any Origin feats stored in the world.
   - **Skill Proficiency** and **Second Skill Proficiency:** the two skills must be different.
   - **Tool Proficiency**
3. Click **Create Background**. **Cancel** closes the form without saving.

**Create Background** stays disabled until every field is filled. The form notes that the background grants 50 GP and no starting gear.

After a successful create, Actor Studio selects the new background. It appears in the Background list under **Custom Backgrounds** and can be chosen again on later characters.

### What you choose later

The form does not split ability points or pick languages.

After **Create Character**, Advancement applies the Origin feat, skills, and tool already stored on the background. You still:

- split 3 ability-score points among the three chosen abilities, with a maximum of +2 on any one score
- choose two standard languages; Common is already granted

Class and background gold still follow [Starting Equipment](starting_equipment.md). Custom backgrounds contribute 50 GP.

### If create fails

A GM must be connected. Players send the create request to the GM; they do not need permission to create Items themselves.

If the Origin feat list is empty, ask the GM to assign Feat packs that contain Origin feats.

See [Custom content](../gm/custom-content.md) for where the world Item is stored and how the GM turns the feature on.
