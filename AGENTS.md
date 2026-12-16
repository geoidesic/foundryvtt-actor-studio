# AI Agent Index

For shared harness documentation, see:
- **[AGENTS](./ai-harness/AGENTS.md)** - Index and navigation
- **[FoundryVTT Coding Guide](./ai-harness/agents/AGENTS.md)** - Foundry-specific API and workflows

## Project-specific: `main` ↔ `aura`

- Shared work lands on **`main`**. `aura` is updated by the **release process** (`main` → `aura`), not by developing on `aura` and cherry-picking back.
- Details and recovery when work did land on `aura`: **[Aura branch](./docs/architecture/aura_branch.md)** (also enforced via `.cursor/rules/aura-main-workflow.mdc`).

## Project Setup

### Repository Structure
- Follow standard project conventions for the framework being used
- Keep configuration files at the root level
- Use `.gitignore` to exclude generated files and dependencies

### Development Environment
- Use Bun as the preferred package manager and runner. Use another package manager only when Bun cannot run the project's declared scripts.
