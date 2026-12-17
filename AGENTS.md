# AI Agent Index

For shared harness documentation, see:
- **[AGENTS](./ai-harness/AGENTS.md)** - Index and navigation
- **[FoundryVTT Coding Guide](./ai-harness/agents/AGENTS.md)** - Foundry-specific API and workflows

## Project-specific: `main` ↔ `aura`

- **Invariant:** `aura` is at most **one** commit ahead of `main` (dependency pins only).
- **Commit home:** shared code lands on **`main`**. Checkout `aura` for Foundry 12 deps when needed; do not leave feature commits there.
- **Aura release:** hard-reset onto `main` + restore pins (force-push). No merge spine.
- Details: **[Aura branch](./docs/architecture/aura_branch.md)** (also `.cursor/rules/aura-main-workflow.mdc`).

## Project Setup

### Repository Structure
- Follow standard project conventions for the framework being used
- Keep configuration files at the root level
- Use `.gitignore` to exclude generated files and dependencies

### Development Environment
- Use Bun as the preferred package manager and runner. Use another package manager only when Bun cannot run the project's declared scripts.
