# Midi QOL World: architecture (2026-12-11)

Describes the module as the code stands (working tree on 2026-12-11, including the uncommitted `src/drop.ts`). The plan
`~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md` has the history and decisions; where it differs, the
code is right.

## Overview

- Module id `midi-qol-world`, TypeScript, one bundle `dist/midi-qol-world.js` (esbuild, `tools/build.mjs`).
- Requires Foundry 14, dnd5e 6.1.0+, midi-qol 14.20.0+ (midi-next), socketlib, lib-wrapper. Recommends Item Piles.
- Uses only midi's public API (types from `@midi-qol/types`, linked from `../midi-qol-next/packages/types`). Every
  interaction is registered with `MidiQOL.interactions`; reach, sight, cost and listing are midi's.
- GM-side work goes through socketlib (`src/socket.ts`).
- All per-object data is one record on the document: `flags.midi-qol-world.interactable`.
- `module/module.json` declares the region behaviour type `midi-qol-world.rules` (`documentTypes.RegionBehavior.rules`).

Build and checks: `npm run build` (typecheck + bundle + test module), `npm run typecheck`, `npm test` (node unit tests).

## Files

| File | Part |
|---|---|
| `src/midi-qol-world.ts` | Entry point: init/setup order, the api |
| `src/constants.ts` | `MODULE_ID`, service/interaction ids, `t()`, typed `setting()`, `interactionsOn()` (midi's `configSettings().interactions`) |
| `src/settings.ts` | World settings |
| `src/reachSettings.ts` | The Interaction reach settings menu: this module's rows of midi's reach rule, read and set through `MidiQOL.interactions.reach` |
| `src/socket.ts` | socketlib wrapper: `registerGMHandler`, `asGM`, `requester` |
| `src/types.d.ts` | Loot types, dnd5e/Item Piles shapes, `WorldApi`, hook/setting/flag declarations |
| `src/logic.ts` | Pure rules, no Foundry globals (unit tested): lootable items, coins, defeated, trap bands, object states, stored-action check |
| `src/loot.ts` | Loot service definition and the Loot interaction |
| `src/providers/own.ts` | The module's loot provider (window, GM take) |
| `src/providers/itemPiles.ts` | Item Piles loot provider, pile detection, Item Piles click hook |
| `src/transfer.ts` | Moving items (containers with contents) and coins; the take window; the chat report |
| `src/ground.ts` | Items on the ground (tile + world item), Pick up, Take, ground container lock holder |
| `src/carried.ts` | Carried container lock holder; locked-container guards |
| `src/drop.ts` | midi's `itemDrop` provider, `dropPoint`, the `dropItem` GM action |
| `src/send.ts` | Send to… (item context menu) |
| `src/dragMove.ts` | Dragging an item between creatures' sheets moves it (dnd5e's default drop behaviour) |
| `src/interactions/record.ts` | The object record: `RECORD`, `partPath`, `partOf`, `inParts`, `accessOf` |
| `src/interactions/locks.ts` | The lock and trap model shared by every holder |
| `src/interactions/doors.ts` | Doors as a lock holder; door hooks; door defaults |
| `src/interactions/traps.ts` | The traps actor and its starting traps; trap animations |
| `src/interactions/objects.ts` | Object profiles, stand-in tokens, `objectTargets` provider, Breakable part |
| `src/interactions/worldTarget.ts` | Per-user world target, reticles, keybinding, `interactionTarget` provider |
| `src/interactions/controls.ts` | Canvas controls, `useObject`, door control wrappers |
| `src/interactions/hidden.ts` | Search contributor for hidden placeables, `interactionAccess` provider, Hidden and Access parts |
| `src/interactions/behaviour.ts` | Object rules: entry home, events, actions, the use interaction, Behaviour part, region behaviour type |
| `src/interactions/objectBehaviours.ts` | Ready-made behaviours, recipes, the picker |
| `src/interactions/pickpocket.ts` | Pickpocket |
| `src/interactions/shield.ts` | Drop shield |
| `module/lang/en.json`, `module/styles/world.css` | Text; the loot window's styles |

## Init and setup order

`src/midi-qol-world.ts`:

1. `init`
   - `registerSettings()`.
   - `registerObjectBehaviourType()`: `CONFIG.RegionBehavior.dataModels["midi-qol-world.rules"] = RulesBehavior`.
   - `registerObjectHome()`: `MidiQOL.entries.registerHome("midi-qol-world.objects", …)`. Must be before scenes are
     prepared (Foundry 14 prepares world documents before `setup`) so each object registers its responders as it is
     prepared. Called again in setup if midi wasn't there at init.
   - `setupSocket()`: `socketlib.registerModule` now if socketlib is ready, else on `socketlib.ready`. Handlers
     registered later are added to the socket as they come.
   - `registerWorldTargetKeybinding()`.
2. `midi-qol.registerServices` (once): `define(services)` defines the loot service. Also called in setup for a load
   order where midi's init ran first. A flag keeps it to once.
3. `setup`: stops with a console error if `MidiQOL.interactions` or `MidiQOL.services.define` is missing. Otherwise, in
   order: `define`, `registerLockHandlers`, `registerTraps`, `registerHidden`, `registerObjectBehaviour`,
   `registerBehaviours`, `registerDoorInteractions`, `setupWorldTargets`, `setupObjects`, `setupObjectControls`,
   `registerLoot`, `registerGround`, `registerShieldDrop`, `registerItemDrop`, `registerPickpocket`, `registerCarried`,
   `registerSend`; then sets `game.modules.get("midi-qol-world").api`.
4. `ready`: the active GM creates the traps actor if missing (`traps.ts`); the stand-in sweep runs after 3 s
   (`objects.ts`).

Order matters in two places: lock holders are registered by `registerDoorInteractions` (door), `registerGround`
(container) and `registerCarried` (carried container), all after `registerLockHandlers`; `registerObjectBehaviour`
registers the object events and actions before anything raises them.

## The object record

`flags.midi-qol-world.interactable` (`record.ts`) on any document that is an object: a wall, tile, region, light,
sound, drawing, note, token, or a container item (whose lock and trap travel with it).

| Part | Shape | Owner |
|---|---|---|
| `search` | `{ dc, skills?, found?: number[] }` (dispositions that found it) | `hidden.ts` |
| `access` | `{ gmOnly?, range? }` (midi's `ObjectAccess`) | `hidden.ts` (served through `interactionAccess`) |
| `lock` | `LockData`: `lockDC, forceDC, key, broken, spiked, spikedFrom (1/-1/null), jammed, state (open/closed/locked; holders without their own state), tried: { pick/force/findTrap/disarm: actor uuids }` | `locks.ts` |
| `trap` | `Trap`: `findDC, disarmDC, item (uuid), resets, trigger (open/tamper), band (1/5/11/17), found: number[], disarmed, notes` | `locks.ts` |
| `object` | `ObjectProfile`: `name, ac, hp {value,max}, dt, dm, di, dr, dv, onZero (open/unlock/destroy/none), attackable, material, size` | `objects.ts` |
| `entries` | midi entries (rules) | `behaviour.ts` |
| `state` | `{ states?: string[], value? }` | `behaviour.ts` |

Other flags:

| Flag | On | Meaning |
|---|---|---|
| `flags.midi-qol-world.item` | ground Tile | uuid of its world Item |
| `flags.midi-qol-world.groundFolder` | Folder | the ground items folder |
| `flags.midi-qol-world.worldTarget` | User | uuid of the user's world target |
| `flags.midi-qol-world.trapActor` | Actor | the traps actor |
| `flags.midi-qol-world.trapKey` | Item on the traps actor | `dnd5e:<id>` or `own:<id>` |
| `flags.midi-qol-world.trapSource` | Item on the traps actor | `<source uuid>@<modifiedTime>` for a copied trap item |
| `flags.midi-qol-world.objectActor` | Actor | the stand-in base actor |
| `flags.midi-qol.standInFor` | stand-in Token | uuid of the object (midi's flag: midi's targeting reads it) |
| `flags.midi-qol.entryLimits` | object | midi's rule limit counts (shown and reset in the Behaviour part) |

A holder whose record is elsewhere: a lock holder's `source()` (ground container tile → its item), and
`registerProfileHolder` for the object part (ground tile → its item). Config parts for a ground tile return
`document: item` so the form saves to the item.

## Parts

### Loot (`loot.ts`, `providers/own.ts`, `providers/itemPiles.ts`, `transfer.ts`)

- Defines the service `midi-qol-world.loot` (`kind: "single"`; selector: the *Loot with* setting, `auto` → none, so
  priority decides). Providers: `midi-qol-world.own` (priority 0) and `midi-qol-world.itemPiles` (priority 10,
  `available: itemPilesActive`). A provider is `{ loot(subject, targets, options) }`.
- Target kind `midi-qol-world.pile` (priority 5) claims a TokenDocument that Item Piles says is a pile.
- Interaction `midi-qol-world.loot`: targets `creature` and the pile kind, range 5, sight, `{ action: 1 }`. Relevant
  when the setting is on and the target is a pile or a body (`logic.isLootable`: defeated or unconscious). Runs the
  chosen provider with that one target.
- Own provider: `lootOf(actor)` (top-level physical items minus natural ones, and coins), `chooseToTake` window, then
  `asGM("take")`; `take` moves items with `moveItems` (dnd5e `createWithContents`, unequipped and unattuned copies,
  originals deleted with `deleteContents`) and coins with `moveCurrency`; `reportTaken` posts the chat line.
  `options.items` / `options.currency` skip the window (macros, tests).
- Interaction `midi-qol-world.lootInSight` (*Loot everything in sight*): targets `self`, no reach row of its own,
  `{ action: 1 }`. It only chooses the targets: `lootTargets(subject)`, the scene's tokens that Loot is offered on (a
  pile, or a body: `isLootable`, defeated or unconscious), not hidden, with something to take, that pass
  `interactions.reach.reason` under Loot's rule. Both interactions then call the same `loot(subject, targets, options)`,
  which hands the targets to the provider: `provider.loot(subject, targets, options)`. The own provider opens
  `chooseFromSources` (one part per body) and sends one `take` per body; Item Piles opens its window per target.
- Destination: `lootDestinations(looter)` is the looter then the groups it is a member of; the windows ask when there
  is more than one, `options.to` (an actor uuid) names it without the window, and the GM's `take` refuses any other.
- Item Piles provider: `turnTokensIntoItemPiles` on first loot (`deleteWhenEmpty: false, displayOne: false,
  showItemName: false`), then `renderItemPileInterface(pile, { inspectingTarget: subject })`, not awaited.
- `item-piles-preClickItemPile`: for a player with a token on the pile's scene, runs midi's Loot and returns false;
  the GM's click, or the setting off, returns true.

### Items on the ground and containers (`ground.ts`)

Only when Item Piles isn't handling drops (`itemPilesDrops()`: Item Piles active and its `enableDroppingItems` not
false).

- `dropCanvasData`: an Item dropped off any token, with midi's `DragDropTarget` off, goes to the GM `drop` action.
  `drop` moves an owned item (or copies a sidebar/compendium item, GM only) into the world's Items, in the ground
  folder, and creates a tile at the grid square's centre with `flags.midi-qol-world.item`.
- Target kind `midi-qol-world.ground` (priority 6) claims ground tiles.
- Interactions `midi-qol-world.pickUp` (range 5, sight, `{ object: 1 }`) and `midi-qol-world.take` (same; relevant
  when the ground container is open). GM actions `pickUp` and `takeFrom`.
- Lock holder `midi-qol-world.container`: kind `midi-qol-world.ground`, `holds: isGroundContainer`, `all`: the scene's
  ground containers, `source`: the tile's item. Its state is the lock part's `state`.
- Config parts: `midi-qol-world.container.lock` / `.trap` on container Items (GM), and `.tileLock` / `.tileTrap` on
  ground container tiles, saved to the item.
- `MidiQOL.entries.restrictEditing("midi-qol-world.containers", …)`: a container's rules and its activities' and
  effects' are not editable by players.
- `registerProfileHolder("midi-qol-world.ground", …)`: a ground tile's Breakable data is its item's.
- `registerObjectDefaults("midi-qol-world.containers", …)`: a ground container with a lock part, no own profile and
  *Chest hit points* > 0 gets `woodenDefaults("containerHP", "containerThreshold", "open")`.
- Cleanup on the active GM: `deleteTile` deletes its unowned item (unless the delete is marked
  `{ "midi-qol-world": { moved: true } }`); `deleteItem` of a world item deletes its tiles.

### Transfer (`transfer.ts`)

`moveItems(items, to | null, { folder })` keeps dnd5e's new ids so contents stay pointed at their container;
`moveCurrency(from, to, asked)`; `chooseToTake(title, items, currency)` (DialogV2); `reportTaken`. Used by loot, ground,
pickpocket and send.

### Carried containers (`carried.ts`)

- Target kind `midi-qol-world.carried` (priority 7): a container Item carried by the subject's own actor; distance 0.
- Lock holder `midi-qol-world.carriedContainer` (`all: () => []`: not offered to Search).
- libWrapper on `CONFIG.Item.dataModels.container.prototype.canViewContents` (WRAPPER) and `canDropContents` (MIXED):
  a locked container hides and refuses contents for non-GMs.
- `preUpdateItem`, `preCreateItem`, `preDeleteItem`: non-GMs can't move items into or out of a locked container (any
  depth) or change its coins.
- `renderDocumentSheetV2`: the locked notice and an *Interactions* button (`useObject(item, token, { ask: true })`).

### Item drop (`drop.ts`)

- Registers midi's `itemDrop` provider `midi-qol-world.ground` (priority 10). With a token on a scene each item goes
  through `dropItem`; with none, `MidiQOL.items.letGo` (unequipped only).
- `dropPoint(token)`: a free adjacent grid square (no visible token, no ground tile, no move-wall between, tested only
  when the scene is on the canvas), sorted by angle from the token's facing (rotation 0 faces down); else the token's
  centre. Gridless: the centre.
- `dropItem` runs on a GM (`asGM("dropItem")`): unequips, then an Item Piles pile (`createItemPile`) when
  `itemPilesDrops()`, else `ground.drop`. Returns the pile's token uuid or the tile's uuid.

### Drop shield (`interactions/shield.ts`)

Interaction `midi-qol-world.dropShield`, target `self`, a variant per equipped shield; cost `{ action: 1 }`, or
`{ object: 1 }` with *shieldDropFree*. Uses `dropItem`.

### Send items (`send.ts`)

`dnd5e.getItemContextOptions` adds *Send to…* for an owned physical actor item outside a compendium, when *sendItems*
is on. `sendItem(item, to?, count?)` asks for recipient and count without them. GM action `sendItem` moves the item
(added to a matching loose stack by type, name and identifier; a split copy; or `moveItems`) and whispers the result.
`recipients(from, user = game.user)`: characters the user owns (a GM: those a non-GM user owns), and every member
(any type but a group) of dnd5e's primary party and of any group `from` is a member of; never `from`.

`dragMove.ts` wraps `BaseActorSheet#_defaultDropBehavior`: with the user setting *dragMovesItems*, dnd5e's `copy`
becomes `move` for a physical item the user owns on another actor (not in a compendium, a type the sheet takes), so
dnd5e's own move runs (create with contents, then delete with `deleteContents`). dnd5e's keys still decide when held.

### Locks and traps (`interactions/locks.ts`)

The shared model. `registerLockable(prefix, def)` registers, for the holder kind `def.kind`, the interactions
`<prefix>.open/close/unlock/lock/pick/force/spike/unspike/findTrap/disarm` and a `searchables` contributor
`<prefix>.traps` (armed traps with a find DC not yet found by the searcher's disposition). Returns an unregister
function.

`LockableDefinition`: `kind`, `holds(doc)`, `all(scene)`, optional `source`, `state`, `stateChanges`, `stateFields`
(top-level fields a player change may set through the GM, `["ds"]` for doors), `triggersOnOpen`, `spikes`, `side`,
`enabled`, `text` (lang keys), `priority`.

- Every action has a `reachGroup` (`midi-qol-world.lock.<openClose|key|pick|force|findTrap|disarm|spike>`), so all
  holders share one reach row per action.
- Tracked actions (`pick`, `force`, `findTrap`, `disarm`) record the actor uuid under `lock.tried`; with *oneAttempt*
  a second try is refused.
- Rolls: `rollSkill("ath")` for force; thieves' tools via `rollToolCheck` (the carried tool item, else proficiency
  with disadvantage); find trap rolls the better of `inv`/`prc` (tools when `options.useTools`).
- DCs: `forceDC` = own or *defaultForceDC*, + 5 when spiked; `lockDC` = own or *defaultLockDC*; disarm = own or 15.
- Changes go through `updateLockable(prefix, target, changes, options)`: applied by this user when
  `canUserModify` allows (state fields on the target, record parts on the source), else the GM action
  `updateLockable`. Interaction changes carry `{ midiOpener, midiEvents: true }`.
- `triggerTrap(prefix, target, token)`: whispers notes, marks disarmed unless `resets`, raises `object.trapTriggered`,
  then runs the item through the GM (`gmRunTrapItem`) or posts a message. A missing non-compendium item is reported to
  the GM and the trap stays armed.
- `gmRunTrapItem`: the traps actor uses its own item directly, or a stamped copy of any other item; picks the
  activity with `logic.trapActivityFor` and runs `new MidiQOL.TrapWorkflow(actor, activity, [token])`; plays the
  Automated Animations entry with the creature as source when the traps actor has no token on the scene.
- Each run that changes something raises the holder's events (`stateEvents`, trap found/disarmed) through
  `runObjectEvent` for the acting creature.
- `lockConfigParts(prefix, target)` builds the Lock and Trap fieldsets (midi's `config.row/number/text/check/status`).

### Doors (`interactions/doors.ts`)

- Lock holder `midi-qol-world.door`: kind `door`, `holds`: walls with `door > 0`, state from `ds`, `stateFields: ["ds"]`,
  `triggersOnOpen`, `spikes`, `side` (cross product of the token centre against the wall line), `enabled`: the *doors*
  setting, door-specific lang keys.
- `preUpdateWall`: records `options.midiPriorDs`; unspiking clears `spikedFrom`; a spiked door's open is refused
  unless the update came from an interaction (`midiOpener`) or the GM holds Alt.
- `updateWall`: raises lock events for changes midi didn't make (on the changing user's client, for the opener:
  `midiOpener`, else that user's nearest token within 10 ft); on the active GM, an opened door with an armed trap
  triggers it.
- `registerObjectDefaults("midi-qol-world.doors", …)`: a door with no own profile, *doorHP* > 0 gets
  `woodenDefaults("doorHP", "doorThreshold", doorAtZero === "unlock" ? "unlock" : "destroy")`.
- Config parts `midi-qol-world.door.lock` / `.trap` (GM, setting on, door walls).

### Traps actor (`interactions/traps.ts`)

`ensureTrapActor()` creates the NPC "Midi-QOL: traps" (`keepId`) with dnd5e's SRD traps from `dnd5e.equipment24`
(8 ids in `SRD_TRAPS`) and five own traps built by `ownTrapData` (16-character ids `mqwTrap…`, one activity per band
"Trigger (1-4)"…"Trigger (17-20)", save or attack, Gas Cloud adds Poisoned for 60 s). `trapAnimationFlags` validates
an Automated Animations entry per starting trap. `registerTraps`: on `ready` the active GM ensures the actor; on
`deleteItem` the active GM deletes the item's copies on the traps actor.

### Attackable objects and stand-ins (`interactions/objects.ts`)

- `objectProfile(doc)`: for a world-targetable document (wall, tile, region on a scene); the stored `object` part
  (empty fields dropped, material/size presets applied) merged over the first registered default that applies; none
  when `attackable === false` or without AC and HP max. Defaults to poison/psychic immunity; `dm` normalised to an
  amount per damage type.
- `registerObjectDefaults(id, { applies, profile })`, `registerProfileHolder(id, fn)`, `hasOwnProfile`,
  `woodenDefaults`.
- `objectTargets` provider `midi-qol-world.objects`: `applies` = *attackObjects* on and an `attack` activity;
  `standIns` = `useStandIn`: the user's world target's stand-in on the subject's scene, made by the GM action
  `objectStandIn`. The stand-in is a hidden, neutral, unlinked token of the "Midi-QOL: object stand-in" NPC at the
  object (a wall's middle, 2 px toward the attacker), its delta holding AC (flat), HP, `dt`, traits and `dm`, flagged
  `flags.midi-qol.standInFor`. Waits up to 2 s for the canvas token.
- `updateActor` on the active GM: a stand-in's HP is written to the profile holder's `object.hp.value`; at 0 the token
  is deleted and `breakObject` runs `object.broken` for the stand-in's actor, then deletes, opens (lock broken) or
  unlocks (lock broken, spikes pulled) per `onZero`, then calls `midi-qol-world.objectBroken`.
- `sweepStandIns`: the active GM removes stand-ins whose object no active user targets (on world target change,
  `userConnected`, `ready`).
- Config part `midi-qol-world.object` (Breakable) on walls, tiles and container items.
- `useTargetsObjects(activity)`: target affects `object`/`creatureOrObject`/`any`, or a provider's `applies`.

### World targets (`interactions/worldTarget.ts`)

- Stored as `flags.midi-qol-world.worldTarget` on the User. `worldTarget(user)`, `setWorldTarget(ref,
  { releaseOthers })`, `clearWorldTarget`, `toggleWorldTarget`, `placeableAt(point)` (hovered door, else top visible
  tile by elevation and sort, else a visible region containing the point), `tileBox` (anchor-aware).
- `interactionTarget` provider `midi-qol-world.worldTarget`: the user's world target on the subject's scene.
- Reticles: a `PIXI.Container` "midiWorldTargets" on `canvas.interface`, brackets per active user in their colour.
- `updateUser` with the flag changed: redraw, `midi-qol-world.worldTargetChanged`, `midi-qol.interactionTargetChanged`.
- `targetToken`: a user-initiated token target (`MidiQOL.targets.userInitiated()`) without Shift clears it; stand-ins
  are ignored. Deleting the target clears it.
- Keybinding `worldTarget` (KeyT, Shift reserved, PRIORITY precedence) on the token layer.

### Canvas controls (`interactions/controls.ts`)

- `drawObjectControls()`: layer "midiObjectControls" on `canvas.interface`; a lever control on each tile, region,
  light, sound, drawing and note the acting token has an interaction with (`MidiQOL.interactions.has`) and may know
  about (not hidden, found if it has a find DC), plus every ground item for the GM. Visibility follows
  `canvas.visibility.testVisibility` (refreshed on `sightRefresh`). Redrawn (debounced 50 ms) on `canvasReady`,
  `controlToken`, `activateCanvasLayer`, and create/update/delete of those documents.
- `useObject(ref, subject, { ask })`: one offer and doable → run it; else a DialogV2 list with refused reasons, Target
  / Stop targeting, and Edit for the GM's ground items.
- GM drag of a ground item control: moves the tile to the grid centre where released.
- libWrapper on `foundry.canvas.containers.DoorControl.prototype._onMouseDown` (MIXED) and `_onRightDown` (WRAPPER):
  with *doorControls* a player's left click on an unlocked door runs `<door>.open`/`close`; a left click on a locked
  door and any right click also open the list (`ask: true`).

### Hidden placeables, Search and access (`interactions/hidden.ts`)

- `searchables` contributor `midi-qol-world.hiddenPlaceables`: every token, tile, drawing, light, sound, note, region
  and wall with `search.dc` that is still hidden from the searcher's disposition (`stillHidden`: a secret door; core
  `hidden`; else not in `search.found`). `found` applies `revealChanges` (record the side, `hidden: false`, secret door
  → door) directly when owner, else the GM action `revealSearchFind`, then calls `midi-qol-world.searchFound`.
- `preUpdate*` / `preCreate*` for Tile, Token, Drawing, Note, AmbientLight, AmbientSound: a newly given find DC sets
  `hidden: true` unless the change sets `hidden` itself.
- `interactionAccess` provider `midi-qol-world.record`: the record's `access` part.
- Config parts `midi-qol-world.search` (Hidden) on placeables, `midi-qol-world.access` (Access) on placeables except
  tokens; GM and midi's interactions on.

### Object rules (`interactions/behaviour.ts`)

- Entry home `midi-qol-world.objects` (`claims`: a scene Wall, Tile, Region, AmbientLight, AmbientSound, Drawing or
  Note; `path`: the `entries` part; `typeOf`: door, wall, tile, region, light, sound, drawing, note).
- Triggers offered in the editor: `object` → `object.used`, `object.state`; `object.door` → the lock events and
  `attacked`/`hit`/`missed`/`damaged`; `object.wall`, `object.tile` → the attack events; `object.region` → the region
  events.
- Events registered with `MidiQOL.entries.registerEvent`, each with `collect: collectFor(id)` (the object named in
  `event.object.uuid`; `event.entry` limits to one entry) and a sentence: `object.used`, `object.state`,
  `object.entered/left/turnStart/turnEnd`, `object.opened/closed/locked/unlocked/picked/forced/trapFound/
  trapTriggered/trapDisarmed/broken`.
- `runObjectEvent(eventId, doc, actor, extra)` → `MidiQOL.entries.run(eventId, { actor, event: { object: { uuid,
  name, state }, ...extra } })`.
- Actions registered with `MidiQOL.entries.registerAction` (data models from `actionModels()`, templates
  `midi-qol-world.Template.<key>`): `objectState`, `door`, `texture` (scene actions: the GM action `objectAction`,
  applied by `appliers`), `show` (registered over midi's `show`, so its model and words replace midi's: with
  `documents` or `hidden: "follow"` a scene action, otherwise `run.base`, midi's handler, for a creature's token),
  `examine` (rolls on the actor's client, then `objectAction` reveals results), `trap` (`objectAction` →
  `gmRunTrapItem`), `sound` (`AudioHelper.play` on the acting client). Scene actions only run with
  `found.home === "object"`. A changed state calls `midi-qol-world.objectState` and runs `object.state`. Text and
  journal pages are midi's `tell`, which speaks as the object in an object's rule (the `read` behaviour uses it).
- Interaction `midi-qol-world.object.use`: targets `door`, `wall`, `tile`, `placeable`; range 5; a variant per
  `object.used` entry (label, description as hint); cost from `takes`; returns false (nothing spent) when no entry ran.
- `preUpdate<Placeable>`: `parseRules` turns a string `entries` field into data (invalid JSON or a non-list refuses
  the update) and a string `state.states` into a list.
- Config part `midi-qol-world.rules` (tab "Behaviour"): the behaviour picker, States and Current state (not doors),
  limit counts with Reset. The rules themselves are in midi's Rules part (`openRulesEditor` opens
  `midi-qol.rules`).
- `RulesBehavior` (region behaviour type `midi-qol-world.rules`): on TOKEN_MOVE_IN/OUT and TOKEN_TURN_START/END, on the
  event's user's client, when the region has a matching entry: pauses movement, waits for the animation, runs the
  event with `{ token }`.

### Ready-made behaviours (`interactions/objectBehaviours.ts`)

`OBJECT_BEHAVIOURS`: `toggle`, `doorFollows`, `showFollows`, `examine`, `read`, `trapWhenEntered`, each with the
document kinds it suits, states it needs, its rule, and `regionBehavior` / `notDoors`. `addBehaviour(doc, id)` appends
the rule (suffixing a taken id), sets states when the object has none, and adds the *Run its rules* region behaviour
when needed. `entryRecipes` provider `midi-qol-world.objects` offers them as recipes for the `object` home.

### Pickpocket (`interactions/pickpocket.ts`)

Interaction `midi-qol-world.pickpocket`: target `creature`, range 5, `{ action: 1 }`, variants `coins` / `item`;
relevant for another creature with HP > 0. The client rolls `slt` (roll mode `gm`) and sends the total to the GM
action `pickpocket`, which compares with passive Perception and moves coins (one random kind, `(1 + floor(margin/5))d10`,
capped) or one random pocket item (`pocketItems`: loose, unequipped, unattuned, ≤ 1 lb). On failure the GM calls
`MidiQOL.reactions.offerOpportunity(target, subject, PICKPOCKET)` without waiting. The client whispers the outcome and
calls `midi-qol-world.pickpocket`.

## midi services

Defined by this module:

| Service | Kind | Providers |
|---|---|---|
| `midi-qol-world.loot` | single | `midi-qol-world.own` (0), `midi-qol-world.itemPiles` (10, when Item Piles is active) |

Provided to midi's services:

| Service | Provider id | File |
|---|---|---|
| `itemDrop` | `midi-qol-world.ground` (priority 10) | `drop.ts` |
| `searchables` | `midi-qol-world.hiddenPlaceables` | `hidden.ts` |
| `searchables` | `<prefix>.traps` per lock holder (`midi-qol-world.door.traps`, `.container.traps`, `.carriedContainer.traps`) | `locks.ts` |
| `interactionAccess` | `midi-qol-world.record` | `hidden.ts` |
| `interactionTarget` | `midi-qol-world.worldTarget` | `worldTarget.ts` |
| `objectTargets` | `midi-qol-world.objects` | `objects.ts` |
| `entryRecipes` | `midi-qol-world.objects` | `objectBehaviours.ts` |

Other midi API used: `interactions.register/unregister/registerTargetKind/available/has/run/targetKind/searchSkills`,
`interactions.config.registerPart/open/parts/row/number/text/check/status/isOwnSheet`, `entries.registerHome/
registerTriggers/registerEvent/registerAction/run/restrictEditing/fields`, `items.letGo`, `items.drop` (tests),
`reactions.offerOpportunity`, `TrapWorkflow`, `tokenFor`, `targets.userInitiated`, `configSettings()`.

Target kinds registered: `midi-qol-world.pile` (5), `midi-qol-world.ground` (6), `midi-qol-world.carried` (7). midi's
own kinds used: `creature`, `door`, `wall`, `tile`, `placeable`, `self`.

## GM socket actions

`socket.ts`: `registerGMHandler(name, fn)`; `asGM(name, …)` runs locally on a GM, else `executeAsGM` (throws when no
GM is connected); `requester(this)` is the sending user (socketlib's `socketdata.userId`) or the local user.

| Action | File | What it does | Checks |
|---|---|---|---|
| `take` | `providers/own.ts` | Moves chosen items and coins from a body to the looter | requester owns the looter; body defeated; only lootable items |
| `drop` | `ground.ts` | Puts an item on the ground | physical item; requester owns its actor, or is GM for an unowned item |
| `pickUp` | `ground.ts` | Ground item onto the creature | requester owns the creature |
| `takeFrom` | `ground.ts` | Contents/coins from an open ground container | requester owns the creature; container open |
| `dropItem` | `drop.ts` | A creature's item dropped beside it | item belongs to the token's actor; no requester check (rules make any creature drop) |
| `updateLockable` | `locks.ts` | A holder's state or record change | target is a scene placeable the holder `holds`; only its state fields and lock/trap parts; no requester check |
| `runTrapItem` | `locks.ts` | Runs a trap item on a token | none beyond the item and token existing |
| `revealSearchFind` | `hidden.ts` | Reveals a found placeable | scene placeable with a find DC; only the reveal changes |
| `objectStandIn` | `objects.ts` | Finds or makes the stand-in | the placeable has an object profile |
| `objectAction` | `behaviour.ts` | Applies an object rule action | scene placeable; the action is stored on it (`logic.actionStored`); requester used for reveal whispers |
| `pickpocket` | `pickpocket.ts` | Resolves a pickpocket attempt | requester owns the thief; same scene; within the interaction's configured range (`MidiQOL.interactions.reach.rule`, else 5 ft) |
| `sendItem` | `send.ts` | Moves an item to another character | requester owns the item; recipient in `recipients(from, requester)`; 1 ≤ count ≤ quantity |

## Hooks

Fired:

| Hook | Args |
|---|---|
| `midi-qol-world.worldTargetChanged` | `(user, target)` |
| `midi-qol-world.objectBroken` | `(doc, profile)` |
| `midi-qol-world.searchFound` | `(doc, finder, total)` |
| `midi-qol-world.objectState` | `({ object, from, to, actor })` |
| `midi-qol-world.pickpocket` | `({ subject, target, what, success, taken })` |
| `midi-qol.interactionTargetChanged` | `(user)` (midi's) |

Listened: `item-piles-preClickItemPile`, `dropCanvasData`, `deleteTile`, `deleteItem`, `preUpdateItem`,
`preCreateItem`, `renderDocumentSheetV2`, `dnd5e.getItemContextOptions`, `preUpdateWall`, `updateWall`, `updateUser`,
`userConnected`, `canvasReady`, `targetToken`, `update/delete` Wall/Tile/Region, `controlToken`,
`activateCanvasLayer`, `sightRefresh`, create/update/delete of the control documents, `preUpdate`/`preCreate` of the
hideable kinds, `preUpdate` of the rule-bearing placeables, `updateActor`, `ready`.

libWrapper: `DoorControl#_onMouseDown` (MIXED), `DoorControl#_onRightDown` (WRAPPER), container model
`canViewContents` (WRAPPER), `canDropContents` (MIXED).

## API (`game.modules.get("midi-qol-world").api`)

Set at the end of setup; typed as `WorldApi` in `types.d.ts`.

| Key | Contents |
|---|---|
| `locks` | `register`, `clearTried`, `data`, `state`, `update`, `trigger`, `configParts` |
| `traps` | `actor()`, `animationFlags(key, name)` |
| `behaviour` | `entries`, `state`, `run`, `nextState`, `edit`, `RECORD`, `behaviours` (`OBJECT_BEHAVIOURS`), `add` |
| `objects` | `profile`, `registerDefaults`, `isStandIn`, `standInObject`, `targetsObjects` |
| `targets.world` | `get`, `set`, `clear`, `toggle`, `at`, `draw` |
| `use(ref, { ask })` | `useObject` as a control click |
| `controls` | `draw`, `list` |
| `record` | `RECORD`, `partPath` |
| `send` | `item` (`sendItem`), `recipients` |
| `logic` | all of `logic.ts` |
| `loot` | `service()`, `lootOf`, `take` |
| `itemPiles` | `isPile`, `onPreClickPile` |
| `ground` | `drop`, `onDropCanvasData`, `groundItem`, `isGround`, `CONTAINER_LOCK` |

## Settings

Registered in `settings.ts`, `scope: "world"` unless noted, `config: true`: `loot` (true), `lootProvider` (`auto` /
`midi-qol-world.itemPiles` / `midi-qol-world.own`, the default), `defaultForceDC` (15), `defaultLockDC` (15), `doorHP` (15),
`doorThreshold` (5), `containerHP` (15), `containerThreshold` (5), `doorAtZero` (`destroy` / `unlock`), `doors` (true),
`doorControls` (true), `attackObjects` (true), `oneAttempt` (false), `jamLocks` (false), `shieldDropFree` (false),
`sendItems` (true); `dragMovesItems` (true) is `scope: "user"`. Read through `constants.setting()`. Names and hints are in `module/lang/en.json`; the README has
the table.

## Item Piles

- `itemPilesActive()`: module active and `game.itempiles.API` present. `itemPilesDrops()`: also its
  `enableDroppingItems` setting not false.
- Loot: the Item Piles provider wins by priority under Automatic; piles are a target kind; player clicks on piles are
  routed through Loot.
- Drops: with `itemPilesDrops()`, `onDropCanvasData` leaves drops to Item Piles, and `dropItem` makes a pile with
  `createItemPile` at the top-left of `dropPoint`.
- Ground containers, their locks and traps exist only for the module's own ground items.

## Documents the module creates

Actors "Midi-QOL: traps" (active GM at ready) and "Midi-QOL: object stand-in" (first stand-in); the Items folder
"Midi QOL World: on the ground"; ground world items and tiles; stand-in tokens; trap item copies on the traps actor;
`RegionBehavior` documents of type `midi-qol-world.rules` (added by *Trap when entered*).

## Tests

Node unit tests (`npm test`, `tests/*.test.ts`):

| File | Covers |
|---|---|
| `logic.test.ts` | lootable items, coin amounts and updates, defeated |
| `traps.test.ts` | trap activity by band, unbanded traps, a fixed band |
| `behaviour.test.ts` | `nextState`, `actionStored` |
| `lang.test.ts` | no lang key is both a text and a group |

Quench module `dev/midi-qol-world-tests` (`midi-qol-world-tests`, built by `tools/build.mjs` to `scripts/main.js`;
runs on "test scene" of the quench test world):

| Batch | File | Covers |
|---|---|---|
| 1. Loot | `01-loot.ts` | offered only for defeated creatures, reach refusal; own looting and window; Item Piles pile and window; player pile clicks through Loot (1.1–1.5) |
| 2. Items on the Ground | `02-ground.ts` | drops from sidebar and character, pick up; locked chest on the ground; drop handler gating and cleanup; container settings button; drop shield and its cost; carried container locks (incl. Player2 view); GM ground control; chest tile parts saved to the item; chest breakable from its item; container rules GM-only; chest as world target; chest defaults; the itemDrop provider and `dropPoint` (2.1–2.16) |
| 3. Door, Lock and Trap | `03-doors.ts` | open/close, pick, key, force, traps found/disarmed/triggered, traps actor and its traps, bands, animations, trap item copies, missing items, tamper trigger, combat costs, the settings window and parts, spikes, find trap on any door, one attempt, jam locks, door as world target, default DCs, door defaults, GM Alt-click, picking without tools |
| 4. World Target | `04-world-targets.ts` | set/toggle/clear, `placeableAt`, reticle and turn model, clear on delete, Target in the list (4.1–4.5) |
| 5. Object Attack | `05-object-attacks.ts` | profiles and defaults, attack through the stand-in, threshold/reduction/immunity, break at 0 HP, object-targeting uses, spell attacks, presets, stand-in left out of scans, config fields, door rules on attack events (5.1–5.10) |
| 6. Hidden Things, Access and Canvas Control | `06-hidden.ts` | Search finds hidden tiles and secret doors, reach and skills, a module's chest holder, find DC hides, Player2 miss shows nothing, Hidden and Access parts, canvas controls, midi's Search item (6.1–6.10) |
| 7. Object Rules | `07-object-rules.ts` | lever rules, rule limits on the object, conditions, JSON rules, examine, checks, floor trap region, combined behaviours, rules in midi's Rules part (needs midi-qol-editor for some), Trap when entered, recipes, door lock events, events from non-midi changes, door controls as interactions (Player2), the responder registry |
| 8. Pickpocket | `08-pickpocket.ts` | offers and reach, coins, items, failure and reaction (8.1–8.4) |
| 9. Send Item | `09-send.ts` | menu entry, recipients, whole/partial/stacked sends, containers, refusals (9.1–9.7) |

Batches 2.9, 6.9 and 7.13 drive a second client (Player2).

## How to add things

### An interaction

As `pickpocket.ts` or `shield.ts`:

1. A file under `src/interactions/` exporting `register<Name>()`; call it from setup in `midi-qol-world.ts`.
2. `MidiQOL.interactions.register("midi-qol-world.<name>", { label, icon, targets, range, sight?, cost, priority,
   relevant, available?, variants?, run })`. `relevant` decides whether it is listed; `available` returns a refusal
   reason; `run` returns `false` when nothing was done (nothing is spent).
3. A new kind of target: `MidiQOL.interactions.registerTargetKind(id, { label?, priority, claim, points?, distance? })`.
4. Work a player's client can't do: `registerGMHandler(name, fn)` and `asGM(name, data)`. In the handler, check
   `requester(this)` permissions and accept only the change the action needs.
5. A setting: add it to `settings.ts`, `SettingConfig` in `types.d.ts`, the `setting()` key union in `constants.ts`,
   and `module/lang/en.json`.
6. Text in `module/lang/en.json` (`midi-qol-world.<Part>.<key>`; no key both a text and a group: `lang.test.ts`).
7. A Quench batch `dev/midi-qol-world-tests/src/batches/NN-<name>.ts`, registered in `main.ts`; pure rules go in
   `logic.ts` with a node test.

### A lock holder

`api.locks.register(prefix, { kind, holds, all, source?, state?, stateChanges?, stateFields?, triggersOnOpen?, spikes?,
side?, enabled?, text?, priority? })`, as `ground.ts` and `carried.ts` do. Add its config parts with
`MidiQOL.interactions.config.registerPart(…, { order: parts.lock / parts.trap, applies, build: doc =>
lockConfigParts(prefix, doc)?.lock })`.

### An object default

`registerObjectDefaults(id, { applies, profile })` (doors, containers); `registerProfileHolder(id, fn)` when the
record lives on another document.

### An object behaviour

1. Add an entry to `OBJECT_BEHAVIOURS` in `objectBehaviours.ts`: `id`, `documents`, `states?`, `rule(doc)`,
   `regionBehavior?`, `notDoors?`. It appears in the Behaviour part's picker and as a recipe.
2. Add `midi-qol-world.Behaviour.<id>.Label` and `.Hint` to the lang file.
3. If it needs a new action: add its model to `actionModels()` in `behaviour.ts` and either an applier (a scene
   change made by the GM, checked against the stored action) or a handler in `handlers`; add
   `midi-qol-world.Template.<key>.*` wording.
4. If it needs a new event: `MidiQOL.entries.registerEvent(id, { collect: collectFor(id), wording })`, list it in
   `registerTriggers` for the object types that raise it, raise it with `runObjectEvent`, and add
   `midi-qol-world.Object.Event.<key>`.

## To do

Open work is in [TODO.md](../TODO.md).
