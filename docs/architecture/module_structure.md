# Module Structure

Actor Studio is a Foundry VTT module. Source lives in `src/`. `dist/` is generated output.

## Documentation

- `docs/gm/` — GM setup
- `docs/player/` — player how-to
- `docs/tcr/` — Cracked Realms compatibility
- `docs/architecture/` — engineering notes
- `docs/sequence_diagrams/` — workflow diagrams
- `docs/testing/` — Quench harness
- `docs/scripts/` — release tooling
- `docs/investigations/` — historical debug notes
- `docs/plans/` — implementation plans

## Source layout

- `src/index.js` — hooks, settings registration, module startup
- `src/app/` — `PCApplication`, welcome app, Svelte shells
- `src/components/` — Svelte UI (`atoms`, `molecules`, `organisms`)
- `src/helpers/` — workflow FSM, advancements, spells, utilities
- `src/hooks/` — Foundry hook handlers
- `src/lib/workflow.js` — actor creation, equipment, shop, spells completion
- `src/plugins/` — level-up, donation tracker, LLM, incomplete-actor resume
- `src/settings/` — module settings apps and registration
- `src/stores/` — Svelte stores for creation state, spells, shop, equipment
- `src/tests/` — unit tests
- `lang/` — localization
- `styles/` — module CSS/SASS

## Runtime path

1. GM assigns compendium sources and feature settings.
2. Player opens Actor Studio (`PCApplication`).
3. Core tabs write selections into stores.
4. Create Character runs `WorkflowStateMachine` and `src/lib/workflow.js`.
5. Advancements are captured into the Advancements tab unless capture is disabled.
6. Optional Equipment, Shop, and Spells tabs run from settings.
7. Level-up uses `LevelUpStateMachine` from the character sheet button.

See [Data flow](data_flow.md) and [Advancement capture](advancement_capture.md).
