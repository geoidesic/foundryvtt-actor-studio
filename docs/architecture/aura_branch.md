# Aura branch (Foundry v11–v12 / dnd5e 3.x)

The `aura` branch is a long-lived integration line for **older Foundry and dnd5e stacks** while `main` tracks current Foundry (v13+) and TyphonJS Svelte (TJS) 0.3.x. Most application code is shared; dependency pins and release mechanics are not.

## Why it exists

- **Foundry v12 + dnd5e 3.3.x** (and v11) need fixes and testing that differ from v14 + dnd5e 5.x on `main` (for example level-up, advancement shape, enrichment).
- **TJS 0.2.x** on `aura` vs **TJS 0.3.0-next.x** on `main` — different application shells, theme handling, and APIs.
- Shipping both stacks from one branch would force lowest-common-denominator dependencies or constant feature flags.

## Branch ↔ dependency matrix

| Branch | Typical Foundry | Typical dnd5e | `@typhonjs-fvtt/runtime` | `@typhonjs-fvtt/standard` |
|--------|-----------------|---------------|--------------------------|---------------------------|
| `main` | 13–14 | 4.x–5.x | `0.3.0-next.4` | `0.3.0-next.4` |
| `aura` | 11–12 | 3.x | `0.2.0` | `0.2.0` |

`module.json` compatibility ranges are currently the same on both branches; the **meaningful split is `package.json` / lockfile pins**, not separate module manifests.

## Keeping manifests distinct during merges

Commit `9bcaf21f` (`chore(aura): keep aura dependency manifests during merges`) added:

```gitattributes
package.json merge=ours
bun.lock merge=ours
```

When merging `main` **into** `aura`, Git keeps **this branch’s** `package.json` and `bun.lock` on conflict (`merge=ours` is from the checked-out branch’s point of view). Code and docs merge from `main`; TyphonJS pins stay on 0.2.0.

After a merge into `aura`, run `bun i` so `node_modules` matches the lockfile (release.js does this for suffix releases).

## Release workflow

`release.js` supports suffix pre-releases (see `d63d98a2`):

```bash
# From main or aura, clean tree:
node release.js --suffix aura
# or: bun run release:aura
```

When started from `main`, the script checks out `aura` and re-runs itself from that branch's `release.js` so release tooling matches the suffix branch.

```bash
# --force is optional; suffix releases auto-replace an existing tag/release
node release.js --suffix aura --force
# or: bun run release:aura:force
```

Behavior:

- Target branch name equals the suffix (`aura`).
- Merges latest `main` into `aura` before tagging (when not `--dry-run`).
- Tag form: `{module.json version}-{suffix}` (e.g. `2.12.0-aura`) — **no semver bump**. Uses `module.json` (merged from `main`), not `package.json` (`merge=ours` keeps aura dependency pins / a stale version field).
- Skips build/commit steps used for normal releases (suffix flow is tag-oriented).
- Reinstalls dependencies on the suffix branch after merge.
- Re-publishing the same suffix tag automatically deletes the old GitHub release, replaces the tag (force push), and recreates the pre-release so CI runs again.
- GitHub Actions uploads `module.zip` for suffix tags and **does not** update the `next` branch (that channel is for `-beta.` pre-releases only).

Normal `main` releases (`patch` / `minor` / `major`) stay on `main` and use TJS 0.3.x.

## Day-to-day workflow

**Integration is one-way:** the lasting home for shared commits is `main`; `aura` receives them via release (`main` → `aura`). That is about **git ancestry**, not about which checkout you use to write and test code.

`aura` pins older deps (TJS 0.2.x, etc.). **Running Foundry v11–v12 requires that checkout.** So developing *on* `aura` (or a branch off it) is normal and often required for v12 tickets — including shared UX that must also ship on `main`.

| Kind of change | Develop / verify | Lasting git home |
|----------------|------------------|------------------|
| Current Foundry only, or easy to verify on `main` | `main` | `main` → release → `aura` |
| Needs Foundry 12 / aura deps (incl. shared code) | `aura` or branch off `aura` | Promote to `main`, then let `aura` take it back via `main` → `aura` |
| Truly aura-only (must not ship on `main`) | `aura` | Stay on `aura` only |

### Promoting shared work that was developed on `aura`

Do **not** leave the same patch as independent commits on both branches. That is what breaks the next `main` → `aura` merge (duplicate SHAs; seen with #244/#293 / release tagging).

**Preferred loop when aura deps are required:**

1. Branch from `aura`, implement and verify on Foundry 12.
2. Replay those commits onto a branch from `main` (`cherry-pick` / `format-patch` — fine as a **vehicle onto `main`**).
3. Land on `main` (adjust for TJS 0.3 / v13+ if needed).
4. **Drop the parallel commits from `aura`** (rebase onto the tip before that work, or onto the last clean `main` merge point). Do **not** also keep the feature merged into `aura` as a second path.
5. Merge `main` → `aura` (or re-run `bun run release:aura`) so aura gets **main’s** SHAs.

If rewriting `aura` is not viable (tag already published / others depend on the tip):

1. Merge `main` → `aura` once.
2. For duplicated hunks, **prefer `main`** (plus any real main-only follow-ups).
3. Do not re-promote the same logical change again.

### Aura release

1. Aura release merges `main` → `aura` (`bun run release:aura` / `:force`). Resolve conflicts in source, not in `package.json` / `bun.lock` (`.gitattributes` `merge=ours`).
2. Re-verify on Foundry v12 + dnd5e 3.3.x on `aura` before shipping the suffix tag.

## Related documentation

- [Foundry v12 theming and dark UI](./foundry_v12_theming.md) — why recent dark-mode CSS/JS changes may not help on `aura`.
- [#254 / v12 level-up](../../) — functional fixes on this branch (separate from theming).

## Git history (reference)

| Commit | Summary |
|--------|---------|
| `d63d98a2` | `release.js` `--suffix` for branch-specific tags |
| `9bcaf21f` | `.gitattributes` `merge=ours` for `package.json` / `bun.lock` |
| `bce257bd` | #254 level-up fixes for Foundry v12 |
