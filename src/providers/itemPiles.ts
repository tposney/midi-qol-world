import { LOOT_INTERACTION, MODULE_ID } from "../constants.js";
import { isDefeated } from "../logic.js";
import { bodyState, ownProvider } from "./own.js";
import type { ItemPilesAPI, LootOptions, LootProvider } from "../types.js";

// The loot provider through Item Piles (3.x, with its system support module): a body becomes a lootable pile on its
// first looting and Item Piles' window opens for the looter. Its own clicks on a pile go through midi's interaction, so
// reach, sight and the action cost are the same whichever way a player loots.

const itemPiles = () => (game as unknown as { itempiles?: { API?: ItemPilesAPI } }).itempiles;
export const itemPilesActive = () => !!game.modules.get("item-piles")?.active && !!itemPiles()?.API;
/** Item Piles handles items dropped on the canvas: active, with its Enable dropping items setting on */
export const itemPilesDrops = () => itemPilesActive() && game.settings.get("item-piles" as never, "enableDroppingItems" as never) !== false;
const api = () => itemPiles()!.API!;

/** Token flag: a body this module made a pile, to be a creature again once it is up */
const MADE_PILE = "madePile";

export const isPile = (token: unknown) => itemPilesActive() && !!token && api().isValidItemPile(token);

export const itemPilesProvider: LootProvider = {
  /** Item Piles' window for each pile and defeated creature; the module's own window for the unconscious */
  async loot(subject: TokenDocument.Implementation, targets: TokenDocument.Implementation[], options?: LootOptions) {
    // A pile stays a pile: a creature that is only unconscious isn't made one (it would stay lootable once awake)
    const alive = targets.filter(target => !isPile(target) && target.actor && !isDefeated(bodyState(target.actor)));
    let opened = alive.length > 0 && await ownProvider.loot(subject, alive, options);
    for (const target of targets.filter(target => !alive.includes(target))) {
      let pile: TokenDocument.Implementation | null = target;
      if (!isPile(pile)) {
        // A pile that stays when emptied (a body), shown as the creature still
        await api().turnTokensIntoItemPiles([target], { pileSettings: { deleteWhenEmpty: false, displayOne: false, showItemName: false } });
        pile = fromUuidSync(target.uuid) as TokenDocument.Implementation | null;
        await pile?.setFlag(MODULE_ID as never, MADE_PILE as never, true as never);
      }
      if (!isPile(pile)) continue;
      // Item Piles' window promise resolves when the window closes: the interaction is done once it is open
      void api().renderItemPileInterface(pile as TokenDocument.Implementation, { inspectingTarget: subject });
      opened = true;
    }
    return opened;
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

/** The actor's tokens this module made piles are creatures again when it is no longer defeated (the GM's client) */
async function revertRevived(actor: Actor.Implementation) {
  if (!game.users?.activeGM?.isSelf || !itemPilesActive()) return;
  const tokens = (actor.getActiveTokens(false, true) as TokenDocument.Implementation[]).filter(token => token.getFlag(MODULE_ID as never, MADE_PILE as never));
  if (!tokens.length || isDefeated(bodyState(actor))) return;
  for (const token of tokens) await token.unsetFlag(MODULE_ID as never, MADE_PILE as never);
  await api().revertTokensFromItemPiles(tokens);
}

export function registerItemPilesHooks() {
  Hooks.on("updateActor", actor => void revertRevived(actor));
  Hooks.on("deleteActiveEffect", effect => { if (effect.parent instanceof Actor) void revertRevived(effect.parent); });
  Hooks.on("item-piles-preClickItemPile", (pile, interactingActor) => {
    if (!game.settings.get(MODULE_ID, "loot")) return true;
    return onPreClickPile(pile, interactingActor);
  });
}

