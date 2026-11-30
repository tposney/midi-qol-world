import { LOOT_INTERACTION, MODULE_ID } from "../constants.js";
import type { ItemPilesAPI, LootProvider } from "../types.js";

// The loot provider through Item Piles (3.x, with its system support module): a body becomes a lootable pile on its
// first looting and Item Piles' window opens for the looter. Its own clicks on a pile go through midi's interaction, so
// reach, sight and the action cost are the same whichever way a player loots.

const itemPiles = () => (game as unknown as { itempiles?: { API?: ItemPilesAPI } }).itempiles;
export const itemPilesActive = () => !!game.modules.get("item-piles")?.active && !!itemPiles()?.API;
/** Item Piles handles items dropped on the canvas: active, with its Enable dropping items setting on */
export const itemPilesDrops = () => itemPilesActive() && game.settings.get("item-piles" as never, "enableDroppingItems" as never) !== false;
const api = () => itemPiles()!.API!;

export const isPile = (token: unknown) => itemPilesActive() && !!token && api().isValidItemPile(token);

export const itemPilesProvider: LootProvider = {
  async loot(subject: TokenDocument.Implementation, target: TokenDocument.Implementation) {
    let pile: TokenDocument.Implementation | null = target;
    if (!isPile(pile)) {
      // A pile that stays when emptied (a body), shown as the creature still
      await api().turnTokensIntoItemPiles([target], { pileSettings: { deleteWhenEmpty: false, displayOne: false, showItemName: false } });
      pile = fromUuidSync(target.uuid) as TokenDocument.Implementation | null;
    }
    if (!isPile(pile)) return false;
    // Item Piles' window promise resolves when the window closes: the interaction is done once it is open
    void api().renderItemPileInterface(pile as TokenDocument.Implementation, { inspectingTarget: subject });
    return true;
  }
};

/**
 * Item Piles' own click on a pile (item-piles-preClickItemPile): for a player, run midi's Loot instead (reach, sight,
 * cost) and refuse Item Piles' own opening; the GM's clicks are Item Piles' own. Returns false to refuse.
 */
export function onPreClickPile(pile: TokenDocument.Implementation, interactingActor: Actor.Implementation | null | undefined, user: { isGM: boolean } = game.user) {
  if (user.isGM || !globalThis.MidiQOL?.interactions) return true;
  const subject = (interactingActor?.getActiveTokens?.(false, true) as TokenDocument.Implementation[] | undefined)?.find(token => token.parent === pile.parent);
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

