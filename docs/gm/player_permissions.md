# Player Permissions (GM)

Players need Foundry permission to create actors, and Actor Studio access-control settings decide which create path they can use.

## Required Permission: Create New Actors

Without **Create New Actors**, players cannot start character creation in Actor Studio or with Foundry’s default create flow.

## Granting Permissions

1. Log in as Gamemaster.
2. Open **Game Settings → Configure Permissions**.
3. Find the player role you want to allow (Player, Trusted Player, Assistant GM).
4. Set **Create New Actors** for that role.

Granting this to Trusted Player rather than the default Player role is a common table choice.

## Actor Studio access control

In **Module Settings → Actor Studio → Access Control**:

- **Disable other Create Actor button:** hides the standard Foundry create path for players so Actor Studio is the only option.
- **Non-GMs can only create PCs:** players can create Player Characters only.

## How Players Access Actor Studio

After permissions are granted, players can start Actor Studio from:

1. **Actors Directory:** Create Actor, then the Actor Studio option.
2. **Sidebar button:** shown when **Show button in sidebar** is enabled (UI & Window). A refresh is required after changing that setting.

Players can also reopen an unfinished character with **Continue in Actor Studio**.
