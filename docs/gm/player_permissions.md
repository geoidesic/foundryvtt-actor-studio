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

Players do not need **Modify Configuration Settings**. Level-up progress is kept in client state so players can level without that permission.

## Actor Studio access control

Open **Game Settings → [Aardvark Games] Actor Studio → Configure access control**:

- **Disable other Create Actor button:** hides the standard Foundry create path for players so Actor Studio is the only option.
- **Non-GMs can only create PCs:** players can create Player Characters only.
- **Allow custom background creation:** default on. 2024 players can create a custom background. They do not need **Create New Items**. A GM must be connected so the world Item can be created. See [Custom content](custom-content.md).

## How Players Access Actor Studio

After permissions are granted, players can start Actor Studio from:

1. **Actors Directory:** Create Actor, then the Actor Studio option.
2. **Sidebar button:** shown when **Show button in sidebar** is enabled (UI & Window). A refresh is required after changing that setting.
3. **Macros:** see [Macros and hooks](macros.md).

Players can also reopen an unfinished character with **Continue in Actor Studio**. Opening an unfinished sheet asks whether to continue in Actor Studio or open the sheet.
