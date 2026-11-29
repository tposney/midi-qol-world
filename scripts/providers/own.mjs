import { t } from "../constants.mjs";
import { isDefeated, lootableItems } from "../logic.mjs";
import { chooseToTake, moveCurrency, moveItems, reportTaken } from "../transfer.mjs";
import { asGM, registerGMHandler, requester } from "../socket.mjs";

// The module's own loot provider (no Item Piles): a window listing what the body carries (its physical items, a
// container with its contents, its coins); what the looter takes is moved by the GM, containers with their contents.


export const bodyState = actor => ({
  type: actor.type, statuses: [...actor.statuses], hp: actor.system.attributes?.hp?.value
});

/** What can be taken from the body now */
export function lootOf(actor) {
  const items = lootableItems(actor.items.contents.map(item => ({ _id: item.id, type: item.type, system: item.system })))
    .map(data => actor.items.get(data._id));
  return { items, currency: { ...(actor.system.currency ?? {}) } };
}

/** The take, on the GM: the chosen items (containers with their contents) and coins from the body to the looter */
export async function take({ subjectUuid, targetUuid, itemIds, currency }) {
  const subject = fromUuidSync(subjectUuid)?.actor;
  const body = fromUuidSync(targetUuid)?.actor;
  if (!subject || !body || subject === body || !isDefeated(bodyState(body))) return { items: [], currency: {} };
  const offered = new Set(lootOf(body).items.map(item => item.id));
  const items = (itemIds === "all" ? [...offered] : itemIds).filter(id => offered.has(id)).map(id => body.items.get(id));
  await moveItems(items, subject);
  const coins = await moveCurrency(body, subject, currency);
  return { items: items.map(item => item.name), currency: coins };
}

/** socketlib handler: only a user who owns the looter may take for it */
async function takeFromSocket(data) {
  const user = requester(this);
  const subject = fromUuidSync(data.subjectUuid)?.actor;
  if (!subject?.testUserPermission(user, "OWNER")) return { items: [], currency: {} };
  return take(data);
}

export function registerOwnProvider() {
  registerGMHandler("take", takeFromSocket);
}

export const ownProvider = {
  /** options.items: "all" or item ids, options.currency: "all" or amounts: taken without the window (macros, tests) */
  async loot(subject, target, options = {}) {
    const body = target.actor;
    if (!body) return false;
    const { items, currency } = lootOf(body);
    const choice = options.items !== undefined ? { itemIds: options.items, currency: options.currency ?? "all" }
      : await chooseToTake(t("Loot.title", { body: body.name }), items, currency);
    if (!choice) return false;
    const taken = await asGM("take", { subjectUuid: subject.uuid, targetUuid: target.uuid, itemIds: choice.itemIds, currency: choice.currency });
    await reportTaken(subject, body.name, taken);
    return true;
  }
};

