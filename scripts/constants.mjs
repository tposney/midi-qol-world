export const MODULE_ID = "midi-qol-world";
export const LOOT_SERVICE = `${MODULE_ID}.loot`;
export const LOOT_INTERACTION = `${MODULE_ID}.loot`;
export const PILE_KIND = `${MODULE_ID}.pile`;
export const PROVIDERS = { itemPiles: `${MODULE_ID}.itemPiles`, own: `${MODULE_ID}.own` };

export const t = (key, data) => data ? game.i18n.format(`${MODULE_ID}.${key}`, data) : game.i18n.localize(`${MODULE_ID}.${key}`);
export const setting = key => game.settings.get(MODULE_ID, key);
