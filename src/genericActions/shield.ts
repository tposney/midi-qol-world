import type { GenericActionContext } from "@midi-qol/types";
import { MODULE_ID, setting } from "../constants.js";
import { dropItem } from "../drop.js";

/*
 * Dropping a shield: the creature's equipped shield put on the ground beside it (drop.ts dropPoint) and out of its inventory (an Item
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
  return shield.parent === token.actor ? dropItem(token, shield) : undefined;
}

export function registerShieldDrop() {
  const shieldOf = (c: GenericActionContext) => equippedShields(c.subject.actor).find(i => i.id === c.options.variant);
  MidiQOL.genericActions.register(DROP_SHIELD, {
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
