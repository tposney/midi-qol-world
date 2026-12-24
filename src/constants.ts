export const MODULE_ID = "midi-qol-world";
export const LOOT_SERVICE = `${MODULE_ID}.loot`;
export const LOOT_INTERACTION = `${MODULE_ID}.loot`;
export const LOOT_IN_SIGHT_INTERACTION = `${MODULE_ID}.lootInSight`;
export const PILE_KIND = `${MODULE_ID}.pile`;
export const PROVIDERS = { itemPiles: `${MODULE_ID}.itemPiles`, own: `${MODULE_ID}.own` };

export const t = (key: string, data?: Record<string, string>) => data ? game.i18n.format(`${MODULE_ID}.${key}`, data) : game.i18n.localize(`${MODULE_ID}.${key}`);
export const setting = <K extends "loot" | "lootInSight" | "lootProvider" | "doors" | "doorControls" | "attackObjects" | "oneAttempt" | "jamLocks" | "shieldDropFree" | "sendItems" | "dragMovesItems" | "levelFollowsElevation" | "defaultForceDC" | "defaultLockDC" | "doorHP" | "doorThreshold" | "doorAtZero" | "containerHP" | "containerThreshold">(key: K) => game.settings.get(MODULE_ID, key);
/** In a combat that has started (one only added to the tracker is not yet in a fight) */
export const inStartedCombat = (token: TokenDocument.Implementation) => !!game.combats?.some(combat => combat.started && combat.combatants.some(c => c.tokenId === token.id));
/** midi's master switch for interactions */
export const interactionsOn = () => MidiQOL.configSettings().interactions !== false;
