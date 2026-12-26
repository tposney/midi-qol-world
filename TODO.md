# Midi QOL World to-do

What is open on Midi QOL World. Tick an item (`- [x]`) when done and move it out at the next release; add new ones
under their heading with where they came from. midi-qol's own list is midi-qol's `TODO.md`.

## Security: GM socket actions trust their requests

A player's client runs an interaction's roll, then asks the GM over the module's socket to apply the result.
`updateLockable` applies a change to any scene lock holder's state and lock/trap parts without checking who sent it;
`runTrapItem` runs a trap item against any token. A player running code (console, macro) could unlock or open any door
or chest, or set a trap off on anyone; core Foundry doesn't let players open locked doors. A GM's own request is
always applied. Proposed checks on the GM's side (about 40 lines in `locks.ts`; batch 3 tests a forged request):

- [ ] Who and where: the requester owns the acting creature, which is on the holder's scene and within that
  interaction's reach (`MidiQOL.interactions.reach`, the test the player's client used).
- [ ] Earned changes need their roll: unlock by picking, force open and disarm carry the roll's chat message id; the GM
  checks it is that user's, for that creature, recent, and beats the DC. Open and close of an unlocked holder need only
  the first check.
- [ ] Traps: `runTrapItem` runs only against a creature the requester owns (the one that set it off).

## Bugs and gaps (review of 2026-12-11)

- [ ] With midi's Drag and Drop Targeting on, `onDropCanvasData` leaves every map drop to midi, so no item can be
  dropped on the ground, even off any token.
- [x] The setup error says "needs midi-qol 15"; `module.json` requires 14.20.0.
- [x] `module.json`'s description and `CHANGELOG.md` mention only looting (description rewritten 2026-12-26; the changelog is one first-release entry, entries start after the release).
- [ ] The disarm DC defaults to a fixed 15; pick and force defaults are settings.
- [ ] Rule action and field labels in `behaviour.ts` `actionModels()` are English, not in the lang file.
- [ ] Duplicate test numbers: batch 3 has 3.10 and 3.11 twice; batch 7 has 7.14 twice and no 7.7 or 7.15.
- [ ] Stale comments: `locks.ts` ("spikedForceDC setting", "Doors and object interactions setting"), `behaviour.ts`
  ("rules, as JSON for now"), `objects.ts` (onZero list without `unlock`), `world.css` (`scripts/providers/own.mjs`).
- [ ] Items dropped and picked up come back equipped (seen 2026-12-11 with Sidecull II); check whether pick-up or the
  hand set re-equips them.

## Levels follow elevation (built 2026-12-14, `src/levels.ts`)

- [ ] Tried only as the GM (Flotsam Canal Market, tp-game-v5); a player moving their own token is not yet tried.
- [ ] No Quench test: the test world has no scene with levels. Unit test of the rule only (`tests/logic.test.ts`).
- [ ] "Open" is only the other level's Define Surface regions. A level whose map has floor without a surface (Flotsam's
  outdoor streets) offers the change from underneath it; core's level textures could say where there is floor.

## Planned (from the M9 plan, not built)

- [ ] Interacting from afar (Tim, 2026-12-11): Mage Hand (and similar) picks locks, opens and closes, takes items and
  uses objects within its range of the hand, not the caster's reach; Utilize/Magic action as the spell says. Today every
  interaction needs the creature within its reach (5 ft) and attacks the weapon's range.

- [ ] The traps actor's ready-made traps (poison dart, gas cloud, electric shock, lightning bolt, arrow, scything blade).
- [ ] Region traps and mechanisms, and the Item Piles provider: not verified against the plan.
- [ ] Stand-in gaps (plan 3f).

## Foundry 15: core Interactable Objects

Interactable Objects won the V15 Patreon feature vote (closed 2026-11-30; Tim, 2026-12-14). As described on the ballot:
interactivity attached to Scene objects such as Tiles and Regions, used by players from the canvas, the GM deciding what
can be discovered, who can use each object and what happens; core interactions without scripting, custom ones in
JavaScript; possibly system-defined rules (a skill check to pick a lock, an action cost), shared loot for containers,
and door controls rebuilt on it. Prototyped in Ember (`EmberInteractable`). Tracker: foundryvtt/foundryvtt#227
(once "Placeable Items": a new embedded document and layer; which shape core takes is not yet public).

- [ ] Watch #227 and the V15 prototypes; when the API is visible, plan the module's objects (ground items, containers,
  doors, locks, traps, levers) on core's interactables, not beside them.
- [ ] Until then, no new placeable of our own (a custom layer over scene flags): ground items stay a tile and its item.
