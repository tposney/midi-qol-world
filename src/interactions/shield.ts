import type { InteractionContext } from "@midi-qol/types";
import { MODULE_ID, setting } from "../constants.js";
import { asGM } from "../socket.js";
import { itemPilesDrops } from "../providers/itemPiles.js";

/*
 * Dropping a shield: the creature's equipped shield put on the ground in its space and out of its inventory (an Item
 * Piles pile when Item Piles handles drops, else the module's own ground item); its hand empties with it (midi's hands
 * read only items the creature has). Cost: the Utilize action, as doffing it (2024 rules); with the Drop a shield
 * house rule, the free object interaction.
 */

export const DROP_SHIELD = `${MODULE_ID}.dropShield`;

type ShieldSystem = { type?: { value?: string }, equipped?: boolean };
const isShield = (item: Item.Implementation) => (item.type as string) === "equipment" && (item.system as ShieldSystem).type?.value === "shield";
export const equippedShields = (actor: Actor.Implementation | null | undefined): Item.Implementation[] =>
  (actor?.items.filter(i => isShield(i as Item.Implementation) && !!(i.system as ShieldSystem).equipped) ?? []) as Item.Implementation[];

/** The shield dropped where the creature stands; the ground item's (or pile's) uuid */
export async function dropShield(token: TokenDocument.Implementation, shield: Item.Implementation): Promise<string | undefined> {
  const scene = token.parent;
  if (!scene || shield.parent !== token.actor) return undefined;
  const size = scene.grid.size;
  const centre = { x: token._source.x + (token.width * size) / 2, y: token._source.y + (token.height * size) / 2 };
  await shield.update({ "system.equipped": false } as never);
  if (itemPilesDrops()) {
    const api = (game as unknown as { itempiles: { API: { createItemPile(options: object): Promise<{ tokenUuid?: string } | undefined> } } }).itempiles.API;
    const data = shield.toObject() as { _id?: string };
    delete data._id;
    const pile = await api.createItemPile({ position: scene.grid.getTopLeftPoint(centre), sceneId: scene.id, items: [data] });
    if (!pile?.tokenUuid) return undefined;
    await shield.delete();
    return pile.tokenUuid;
  }
  return asGM<string | undefined>("drop", { itemUuid: shield.uuid, sceneId: scene.id, x: centre.x, y: centre.y });
}

export function registerShieldDrop() {
  const shieldOf = (c: InteractionContext) => equippedShields(c.subject.actor).find(i => i.id === c.options.variant);
  MidiQOL.interactions.register(DROP_SHIELD, {
    label: `${MODULE_ID}.Shield.drop`, icon: "fa-solid fa-shield-halved", targets: "self", priority: 25,
    relevant: c => equippedShields(c.subject.actor).length > 0,
    // One offer per equipped shield ("Drop Shield", "Drop Spellguard Shield")
    variants: c => equippedShields(c.subject.actor).map(s => ({ id: s.id!, label: game.i18n.format(`${MODULE_ID}.Shield.dropNamed`, { name: s.name }) })),
    cost: () => setting("shieldDropFree") === true ? { object: 1 } : { action: 1 },
    run: async c => {
      const shield = shieldOf(c);
      if (!shield) return false;
      const dropped = await dropShield(c.subject, shield);
      if (!dropped) return false;
      await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: c.subject.actor as Actor.Stored }),
        content: `<p>${game.i18n.format(`${MODULE_ID}.Shield.dropped`, { name: c.subject.name ?? "", shield: shield.name })}</p>` });
      return { dropped };
    }
  });
}
