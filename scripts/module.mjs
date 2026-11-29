import { LOOT_SERVICE, MODULE_ID } from "./constants.mjs";
import * as logic from "./logic.mjs";
import { defineLootService, registerLoot } from "./loot.mjs";
import { CONTAINER_LOCK, drop, groundItem, isGround, onDropCanvasData, registerGround } from "./ground.mjs";
import { lootOf, take } from "./providers/own.mjs";
import { isPile, onPreClickPile } from "./providers/itemPiles.mjs";
import { registerSettings } from "./settings.mjs";
import { setupSocket } from "./socket.mjs";

/*
 * Midi QOL World: world interactions built on midi-qol's public API only (interactions, services, reach, economy), so
 * it also shows what another module can do. Stage 2: loot. Plan: ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md
 */

let defined = false;
const define = services => { if (!defined && services?.define) { defineLootService(services); defined = true; } };

Hooks.once("init", () => {
  registerSettings();
  setupSocket();
});
// midi fires this at its init with its service registry; setup covers a load order where midi's init came first
Hooks.once("midi-qol.registerServices", define);

Hooks.once("setup", () => {
  if (!globalThis.MidiQOL?.interactions || !MidiQOL.services?.define) {
    console.error(`${MODULE_ID} | needs midi-qol 15 (MidiQOL.interactions and MidiQOL.services.define): not active`);
    return;
  }
  define(MidiQOL.services);
  registerLoot();
  registerGround();
  game.modules.get(MODULE_ID).api = { logic, loot: { service: () => MidiQOL.services.get(LOOT_SERVICE), lootOf, take }, itemPiles: { isPile, onPreClickPile }, ground: { drop, onDropCanvasData, groundItem, isGround, CONTAINER_LOCK } };
});
