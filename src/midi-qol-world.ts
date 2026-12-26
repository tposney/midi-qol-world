import { LOOT_SERVICE, MODULE_ID } from "./constants.js";
import * as logic from "./logic.js";
import { defineLootService, lootTargets, registerLoot } from "./loot.js";
import { CONTAINER_LOCK, drop, groundItem, isGround, onDropCanvasData, registerGround } from "./ground.js";
import { lootDestinations, lootOf, take } from "./providers/own.js";
import { isPile, onPreClickPile } from "./providers/itemPiles.js";
import { registerSettings } from "./settings.js";
import { locksApi, registerLockHandlers } from "./genericActions/locks.js";
import { registerDoorGenericActions } from "./genericActions/doors.js";
import { registerWorldTargetKeybinding, setupWorldTargets, worldTargetApi } from "./genericActions/worldTarget.js";
import { objectsApi, setupObjects } from "./genericActions/objects.js";
import { drawObjectControls, objectControls, setupObjectControls, useObject } from "./genericActions/controls.js";
import { registerHidden } from "./genericActions/hidden.js";
import { behaviourApi, registerObjectBehaviour, registerObjectBehaviourType, registerObjectHome } from "./genericActions/behaviour.js";
import { addBehaviour, OBJECT_BEHAVIOURS, registerBehaviours } from "./genericActions/objectBehaviours.js";
import { registerShieldDrop } from "./genericActions/shield.js";
import { registerItemDrop } from "./drop.js";
import { registerPickpocket } from "./genericActions/pickpocket.js";
import { registerCarried } from "./carried.js";
import { groupEncumbrance, registerGroupEncumbrance, registerGroupLoadCards } from "./groupEncumbrance.js";
import { registerAmmoProperty, registerAmmoRecovery } from "./ammoRecovery.js";
import { registerKeyProperty, registerKeySettings, registerMasterKeys } from "./genericActions/keys.js";
import { defineSearching, registerSearching, registerThoroughSearch } from "./searching.js";
import { recipients, registerSend, sendItem } from "./send.js";
import { registerDragMove } from "./dragMove.js";
import { registerTraps, trapActor, trapAnimationFlags } from "./genericActions/traps.js";
import { partPath, RECORD } from "./genericActions/record.js";
import { setupSocket } from "./socket.js";
import { registerLevelFollow } from "./levels.js";
import type { LootProvider } from "./types.js";

/*
 * Midi QOL World: world generic actions built on midi-qol's public API only (generic actions, services, reach, economy), so
 * it also shows what another module can do. Loot, items on the ground, and object interactions (doors, locks and traps,
 * attackable objects, world targets, canvas controls, hidden things). Plan: ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md
 */

let defined = false;
const define = (services: typeof MidiQOL.services | undefined) => { if (!defined && services?.define) { defineLootService(services); defined = true; } };

Hooks.once("init", () => {
  registerSettings();
  registerObjectBehaviourType();
  registerObjectHome();
  setupSocket();
  registerWorldTargetKeybinding();
  registerGroupEncumbrance();
  registerGroupLoadCards();
  registerAmmoProperty();
  registerKeyProperty();
  registerKeySettings();
  registerSearching();
});
// midi fires this at its init with its service registry; setup covers a load order where midi's init came first
Hooks.once("midi-qol.registerServices", define);

Hooks.once("setup", () => {
  if (!globalThis.MidiQOL?.genericActions || !MidiQOL.services?.define) {
    console.error(`${MODULE_ID} | needs midi-qol 14.20.0 or later (MidiQOL.genericActions and MidiQOL.services.define): not active`);
    return;
  }
  define(MidiQOL.services);
  registerLockHandlers();
  registerTraps();
  registerHidden();
  registerObjectBehaviour();
  registerBehaviours();
  registerDoorGenericActions();
  setupWorldTargets();
  setupObjects();
  setupObjectControls();
  registerLoot();
  registerGround();
  registerShieldDrop();
  registerItemDrop();
  registerPickpocket();
  registerCarried();
  registerSend();
  registerDragMove();
  registerLevelFollow();
  registerAmmoRecovery();
  registerMasterKeys();
  defineSearching();
  registerThoroughSearch();
  game.modules.get(MODULE_ID)!.api = {
    locks: locksApi, traps: { actor: trapActor, animationFlags: trapAnimationFlags }, behaviour: { ...behaviourApi, behaviours: OBJECT_BEHAVIOURS, add: addBehaviour }, objects: objectsApi, targets: { world: worldTargetApi },
    use: (ref: unknown, options?: { ask?: boolean }) => useObject(ref, undefined, options),
    controls: { draw: drawObjectControls, list: objectControls }, record: { RECORD, partPath }, send: { item: sendItem, recipients }, groupEncumbrance,
    logic, loot: { service: () => MidiQOL.services.get<LootProvider>(LOOT_SERVICE), lootOf, take, targetsInReach: lootTargets, destinations: lootDestinations }, itemPiles: { isPile, onPreClickPile }, ground: { drop, onDropCanvasData, groundItem, isGround, CONTAINER_LOCK }
  };
});
