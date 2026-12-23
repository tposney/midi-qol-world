import { MODULE_ID, PROVIDERS } from "./constants.js";
import { registerReachSettings } from "./reachSettings.js";

export function registerSettings() {
  registerReachSettings();
  game.settings.register(MODULE_ID, "loot", {
    name: `${MODULE_ID}.Settings.loot.name`, hint: `${MODULE_ID}.Settings.loot.hint`,
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "lootInSight", {
    name: `${MODULE_ID}.Settings.lootInSight.name`, hint: `${MODULE_ID}.Settings.lootInSight.hint`,
    scope: "world", config: true, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "lootProvider", {
    name: `${MODULE_ID}.Settings.lootProvider.name`, hint: `${MODULE_ID}.Settings.lootProvider.hint`,
    scope: "world", config: true, type: String, default: PROVIDERS.own,
    choices: {
      auto: `${MODULE_ID}.Settings.lootProvider.auto`,
      [PROVIDERS.itemPiles]: `${MODULE_ID}.Settings.lootProvider.itemPiles`,
      [PROVIDERS.own]: `${MODULE_ID}.Settings.lootProvider.own`
    }
  });
  // Defaults for what a lock or a door doesn't set itself (0: no default)
  for (const [key, initial] of [["defaultForceDC", 15], ["defaultLockDC", 15], ["doorHP", 15], ["doorThreshold", 5], ["containerHP", 15], ["containerThreshold", 5]] as const) {
    game.settings.register(MODULE_ID, key, {
      name: `${MODULE_ID}.Settings.${key}.name`, hint: `${MODULE_ID}.Settings.${key}.hint`,
      scope: "world", config: true, type: Number, default: initial
    });
  }
  game.settings.register(MODULE_ID, "doorAtZero", {
    name: `${MODULE_ID}.Settings.doorAtZero.name`, hint: `${MODULE_ID}.Settings.doorAtZero.hint`,
    scope: "world", config: true, type: String, default: "destroy",
    choices: { destroy: `${MODULE_ID}.Settings.doorAtZero.destroy`, unlock: `${MODULE_ID}.Settings.doorAtZero.unlock` }
  });
  for (const [key, initial] of [["doors", true], ["doorControls", true], ["attackObjects", true], ["oneAttempt", false], ["jamLocks", false], ["shieldDropFree", false], ["sendItems", true], ["levelFollowsElevation", true], ["groupEncumbrance", true], ["ammoRecovery", true], ["ammoRecoveryMessage", true]] as const) {
    game.settings.register(MODULE_ID, key, {
      name: `${MODULE_ID}.Settings.${key}.name`, hint: `${MODULE_ID}.Settings.${key}.hint`,
      scope: "world", config: true, type: Boolean, default: initial
    });
  }
  game.settings.register(MODULE_ID, "ammoRecoveryShare", {
    name: `${MODULE_ID}.Settings.ammoRecoveryShare.name`, hint: `${MODULE_ID}.Settings.ammoRecoveryShare.hint`,
    scope: "world", config: true, type: Number, default: 0.5, range: { min: 0, max: 1, step: 0.05 }
  });
  // How the player likes to drag: their own choice
  game.settings.register(MODULE_ID, "dragMovesItems", {
    name: `${MODULE_ID}.Settings.dragMovesItems.name`, hint: `${MODULE_ID}.Settings.dragMovesItems.hint`,
    scope: "user", config: true, type: Boolean, default: true
  });
}
