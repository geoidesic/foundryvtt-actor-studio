# AI Agent Index

For shared harness documentation, see:
- **[AGENTS](./ai-harness/AGENTS.md)** - Index and navigation
- **[FoundryVTT Coding Guide](./ai-harness/agents/AGENTS.md)** - Foundry-specific API and workflows

## Project-specific: `main` ↔ `aura`

- **Integration:** lasting home for shared commits is **`main`**; `aura` gets them via release (`main` → `aura`).
- **Checkout:** Foundry v11–v12 needs aura’s deps — developing on `aura` for those tickets is expected. Promote shared work to `main`, then drop parallel aura commits (do not leave cherry-picked duplicates).
- Details: **[Aura branch](./docs/architecture/aura_branch.md)** (also `.cursor/rules/aura-main-workflow.mdc`).

## Project Setup

### Repository Structure
- Follow standard project conventions for the framework being used
- Keep configuration files at the root level
- Use `.gitignore` to exclude generated files and dependencies

### Development Environment
- Use Bun as the preferred package manager and runner. Use another package manager only when Bun cannot run the project's declared scripts.
