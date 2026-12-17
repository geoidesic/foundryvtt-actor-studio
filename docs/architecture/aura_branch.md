# Aura branch (Foundry v11–v12 / dnd5e 3.x)

The `aura` branch is a **thin overlay** on `main` for older Foundry / dnd5e stacks. Shared application code lives on `main`. `aura` should be **at most one commit ahead of `main`**: that commit holds dependency pins (`package.json` / `bun.lock`) only.

## Why it exists

- **Foundry v12 + dnd5e 3.3.x** (and v11) need a checkout that installs older toolchain pins (historically Vite 5.x / TJS 0.2.x) while `main` tracks current Foundry and newer build deps.
- Shipping both stacks from one branch would force lowest-common-denominator dependencies or constant feature flags.

## Branch ↔ dependency matrix

| Branch | Typical Foundry | Typical dnd5e | Role |
|--------|-----------------|---------------|------|
| `main` | 13–14 | 4.x–5.x | Canonical shared code + current deps |
| `aura` | 11–12 | 3.x | `main` + **one** dep-pin commit |

Exact pins live in the tip `package.json` / `bun.lock` on each branch (not duplicated here).

## Invariant

```
git rev-list --count main..aura   # must be 0 or 1
```

If it is greater than 1, something was committed on `aura` that should have been promoted to `main`, or an old merge-based sync was used. Fix before releasing.

## Day-to-day workflow

1. **Checkout:** Foundry 12 testing/dev may use the `aura` branch (or a branch off it) so `bun i` gets the right pins.
2. **Commit:** lasting home for shared work is **`main`**. Do not leave feature commits on `aura`.
3. **Promote:** open PRs against `main` (cherry-pick/replay from an aura-based working branch if needed).

| Kind of change | Develop / verify | Lasting git home |
|----------------|------------------|------------------|
| Current Foundry only | `main` | `main` |
| Needs Foundry 12 / aura deps | `aura` checkout OK | **`main`** (then aura release rebuilds) |
| Dep pin change for v12 only | `aura` tip commit | the single `chore(aura): … pins` commit |

There is **no** intentional long-lived aura-only application code. If a change cannot ship on `main`, gate it with runtime/version checks on `main` instead of a second history on `aura`.

## Release workflow

### `main` (`bun run release` / `node release.js patch|minor|major`)

1. Switches to `main`.
2. Detects commits on `aura` that are not on `main` and touch files other than `package.json` / `bun.lock`.
3. Cherry-picks them onto `main` (skips empty; **fails on conflict** — fix manually and re-run).
4. Continues with the normal version bump / tag / GitHub release.

### `aura` (`bun run release:aura` / `:force`)

1. Promotes any stray non-dep aura commits onto `main` (same as above).
2. Pushes `main`.
3. **Hard-resets `aura` to `main`.**
4. Restores the previous aura `package.json` / `bun.lock` as a single commit (`chore(aura): Foundry 12 dependency pins`), aligning `package.json` version with `main`.
5. Force-pushes `aura` (`--force-with-lease`).
6. Tags `{module.json version}-aura` (no semver bump), replaces prior suffix tag/release as today.

After a successful aura release, `aura` is again **0 or 1** commit ahead of `main`. Old `*-aura` tags remain immutable snapshots of past tips.

```bash
# From a clean tree on main or aura:
bun run release:aura
# or: bun run release:aura:force
```

## What we stopped doing

- **`git merge main` into `aura`** every release (merge-commit spine that made the graph unreadable).
- **`.gitattributes` `merge=ours`** for `package.json` / `bun.lock` (unnecessary when aura is reset instead of merged).
- Leaving parallel copies of the same fix on both branches (duplicate SHAs).

## Related documentation

- [Foundry v12 theming and dark UI](./foundry_v12_theming.md)
- Release script: `release.js` (`rebuildAuraFromMain`, `promoteAuraNonDepCommitsOntoMain`)
