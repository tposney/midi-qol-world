import { LOOT_SERVICE, MODULE_ID } from "./constants.js";
import * as logic from "./logic.js";
import { defineLootService, lootTargets, registerLoot } from "./loot.js";
import { CONTAINER_LOCK, drop, groundItem, isGround, onDropCanvasData, registerGround } from "./ground.js";
import { lootDestinations, lootOf, take } from "./providers/own.js";
import { isPile, onPreClickPile } from "./providers/itemPiles.js";
import { registerSettings } from "./settings.js";
import { locksApi, registerLockHandlers } from "./interactions/locks.js";
import { registerDoorInteractions } from "./interactions/doors.js";
import { registerWorldTargetKeybinding, setupWorldTargets, worldTargetApi } from "./interactions/worldTarget.js";
import { objectsApi, setupObjects } from "./interactions/objects.js";
import { drawObjectControls, objectControls, setupObjectControls, useObject } from "./interactions/controls.js";
import { registerHidden } from "./interactions/hidden.js";
import { behaviourApi, registerObjectBehaviour, registerObjectBehaviourType, registerObjectHome } from "./interactions/behaviour.js";
import { addBehaviour, OBJECT_BEHAVIOURS, registerBehaviours } from "./interactions/objectBehaviours.js";
import { registerShieldDrop } from "./interactions/shield.js";
import { registerItemDrop } from "./drop.js";
import { registerPickpocket } from "./interactions/pickpocket.js";
import { registerCarried } from "./carried.js";
import { groupEncumbrance, registerGroupEncumbrance, registerGroupLoadCards } from "./groupEncumbrance.js";
import { registerAmmoProperty, registerAmmoRecovery } from "./ammoRecovery.js";
import { registerKeyProperty, registerKeySettings, registerMasterKeys } from "./interactions/keys.js";
import { defineSearching, registerSearching, registerThoroughSearch } from "./searching.js";
import { recipients, registerSend, sendItem } from "./send.js";
import { registerDragMove } from "./dragMove.js";
import { registerTraps, trapActor, trapAnimationFlags } from "./interactions/traps.js";
import { partPath, RECORD } from "./interactions/record.js";
import { setupSocket } from "./socket.js";
import { registerLevelFollow } from "./levels.js";
import type { LootProvider } from "./types.js";

/*
 * Midi QOL World: world interactions built on midi-qol's public API only (interactions, services, reach, economy), so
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
  if (!globalThis.MidiQOL?.interactions || !MidiQOL.services?.define) {
    console.error(`${MODULE_ID} | needs midi-qol 15 (MidiQOL.interactions and MidiQOL.services.define): not active`);
    return;
  }
  define(MidiQOL.services);
  registerLockHandlers();
  registerTraps();
  registerHidden();
  registerObjectBehaviour();
  registerBehaviours();
  registerDoorInteractions();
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
