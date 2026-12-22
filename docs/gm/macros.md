# Macros and hooks (GM)

Actor Studio can be opened from macros, Monk’s Active Tiles, and similar tools ([#150](https://github.com/geoidesic/foundryvtt-actor-studio/issues/150)).

The calling user still needs **Create New Actors**. Only one Actor Studio window can be open at a time.

## Open a new character

```js
// Positional arguments: name, folder, actor type
window.GAS.openActorStudio("Aelar", "Players", "character");

// Options object
window.GAS.openActorStudio({
  name: "[T]",
  folder: game.user.name,
  type: "character",
});
```

`folder` may be a folder id or an Actor-directory folder name. If the folder is missing, the actor is created in the root.

The same call is available as a hook:

```js
Hooks.call("gas.openActorStudio", { name: game.user.name, folder: game.user.name });
```

## Resume an existing actor

```js
const actor = game.actors.getName("Aelar");
window.GAS.openExistingActorStudio(actor);
```

## Creation-complete hook

`gas.actorCreated` fires once after level-1 creation and advancements finish. It does not fire for Foundry `createActor` or for level-up ([#317](https://github.com/geoidesic/foundryvtt-actor-studio/issues/317)).

Payload: `{ actor, actorName, ownerName, actorId }`.

```js
Hooks.on("gas.actorCreated", ({ actor, actorName, ownerName, actorId }) => {
  // Move the actor, assign a token image, etc.
});
```

## Other hooks

- `gas.openActorStudio` — request a new Actor Studio window
- `gas.close` — Actor Studio closed
- `gas.captureAdvancement` — advancement capture pass
- `gas.initIsComplete` / `gas.readyIsComplete` — module startup
