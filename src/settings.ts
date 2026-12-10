import { MODULE_ID, PROVIDERS } from "./constants.js";

export function registerSettings() {
  game.settings.register(MODULE_ID, "loot", {
    name: `${MODULE_ID}.Settings.loot.name`, hint: `${MODULE_ID}.Settings.loot.hint`,
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "lootProvider", {
    name: `${MODULE_ID}.Settings.lootProvider.name`, hint: `${MODULE_ID}.Settings.lootProvider.hint`,
    scope: "world", config: true, type: String, default: "auto",
    choices: {
      auto: `${MODULE_ID}.Settings.lootProvider.auto`,
      [PROVIDERS.itemPiles]: `${MODULE_ID}.Settings.lootProvider.itemPiles`,
      [PROVIDERS.own]: `${MODULE_ID}.Settings.lootProvider.own`
    }
  });
  for (const [key, initial] of [["doors", true], ["doorControls", true], ["attackObjects", true], ["oneAttempt", false], ["jamLocks", false], ["shieldDropFree", false], ["sendItems", true]] as const) {
    game.settings.register(MODULE_ID, key, {
      name: `${MODULE_ID}.Settings.${key}.name`, hint: `${MODULE_ID}.Settings.${key}.hint`,
      scope: "world", config: true, type: Boolean, default: initial
    });
  }
}
