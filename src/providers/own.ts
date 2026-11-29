import { t } from "../constants.js";
import { isDefeated, lootableItems } from "../logic.js";
import { chooseToTake, moveCurrency, moveItems, reportTaken } from "../transfer.js";
import { asGM, registerGMHandler, requester, type SocketContext } from "../socket.js";
import type { BodyState } from "../logic.js";
import type { Coins, LootOptions, LootProvider, Taken } from "../types.js";

interface TakeRequest { subjectUuid: string; targetUuid: string; itemIds: string[] | "all"; currency: Coins | "all" }
/** The actor of the token (or whatever has one) a uuid names */
const actorOf = (uuid: string) => (fromUuidSync(uuid) as unknown as { actor?: Actor.Implementation | null } | null)?.actor;

// The module's own loot provider (no Item Piles): a window listing what the body carries (its physical items, a
// container with its contents, its coins); what the looter takes is moved by the GM, containers with their contents.


export const bodyState = (actor: Actor.Implementation): BodyState => ({
  type: actor.type, statuses: [...actor.statuses], hp: (actor.system as unknown as { attributes?: { hp?: { value?: number } } }).attributes?.hp?.value
});

/** What can be taken from the body now */
export function lootOf(actor: Actor.Implementation) {
  const items = lootableItems(actor.items.contents.map(item => ({ _id: item.id, type: item.type, system: item.system })))
    .map(data => actor.items.get(data._id as string) as Item.Implementation);
  return { items, currency: { ...((actor.system as unknown as { currency?: Coins }).currency ?? {}) } };
}

/** The take, on the GM: the chosen items (containers with their contents) and coins from the body to the looter */
export async function take({ subjectUuid, targetUuid, itemIds, currency }: TakeRequest): Promise<Taken> {
  const subject = actorOf(subjectUuid);
  const body = actorOf(targetUuid);
  if (!subject || !body || subject === body || !isDefeated(bodyState(body))) return { items: [], currency: {} };
  const offered = new Set(lootOf(body).items.map(item => item.id));
  const items = (itemIds === "all" ? [...offered] : itemIds).filter(id => offered.has(id)).map(id => body.items.get(id as string) as Item.Implementation);
  await moveItems(items, subject);
  const coins = await moveCurrency(body, subject, currency);
  return { items: items.map(item => item.name), currency: coins };
}

/** socketlib handler: only a user who owns the looter may take for it */
async function takeFromSocket(this: SocketContext, data: TakeRequest): Promise<Taken> {
  const user = requester(this);
  const subject = actorOf(data.subjectUuid);
  if (!subject?.testUserPermission(user, "OWNER")) return { items: [], currency: {} };
  return take(data);
}

export function registerOwnProvider() {
  registerGMHandler("take", takeFromSocket);
}

export const ownProvider: LootProvider = {
  /** options.items: "all" or item ids, options.currency: "all" or amounts: taken without the window (macros, tests) */
  async loot(subject: TokenDocument.Implementation, target: TokenDocument.Implementation, options: LootOptions = {}) {
    const body = target.actor;
    if (!body) return false;
    const { items, currency } = lootOf(body);
    const choice = options.items !== undefined ? { itemIds: options.items, currency: options.currency ?? "all" }
      : await chooseToTake(t("Loot.title", { body: body.name }), items, currency);
    if (!choice) return false;
    const taken = await asGM<Taken>("take", { subjectUuid: subject.uuid, targetUuid: target.uuid, itemIds: choice.itemIds, currency: choice.currency });
    await reportTaken(subject, body.name, taken);
    return true;
  }
};

