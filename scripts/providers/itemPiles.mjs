import { LOOT_INTERACTION, MODULE_ID } from "../constants.mjs";

// The loot provider through Item Piles (3.x, with its system support module): a body becomes a lootable pile on its
// first looting and Item Piles' window opens for the looter. Its own clicks on a pile go through midi's interaction, so
// reach, sight and the action cost are the same whichever way a player loots.

export const itemPilesActive = () => !!game.modules.get("item-piles")?.active && !!game.itempiles?.API;
const api = () => game.itempiles.API;

export const isPile = token => itemPilesActive() && !!token && api().isValidItemPile(token);

export const itemPilesProvider = {
  async loot(subject, target) {
    let pile = target;
    if (!isPile(pile)) {
      // A pile that stays when emptied (a body), shown as the creature still
      await api().turnTokensIntoItemPiles([target], { pileSettings: { deleteWhenEmpty: false, displayOne: false, showItemName: false } });
      pile = fromUuidSync(target.uuid);
    }
    if (!isPile(pile)) return false;
    // Item Piles' window promise resolves when the window closes: the interaction is done once it is open
    void api().renderItemPileInterface(pile, { inspectingTarget: subject });
    return true;
  }
};

/**
 * Item Piles' own click on a pile (item-piles-preClickItemPile): for a player, run midi's Loot instead (reach, sight,
 * cost) and refuse Item Piles' own opening; the GM's clicks are Item Piles' own. Returns false to refuse.
 */
export function onPreClickPile(pile, interactingActor, user = game.user) {
  if (user.isGM || !globalThis.MidiQOL?.interactions) return true;
  const subject = interactingActor?.getActiveTokens?.(false, true)?.find(token => token.parent === pile.parent);
  if (!subject) return true;
  void MidiQOL.interactions.run(LOOT_INTERACTION, subject, pile).then(result => {
    if (!result.done && result.reason) ui.notifications.warn(result.reason);
  });
  return false;
}

export function registerItemPilesHooks() {
  Hooks.on("item-piles-preClickItemPile", (pile, interactingActor) => {
    if (!game.settings.get(MODULE_ID, "loot")) return true;
    return onPreClickPile(pile, interactingActor);
  });
}

