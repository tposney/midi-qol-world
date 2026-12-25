import { t } from "../constants.js";
import { isLootable, lootableItems } from "../logic.js";
import { chooseFromSources, moveCurrency, moveItems, reportTaken } from "../transfer.js";
import { membersOf } from "../send.js";
import { asGM, registerGMHandler, requester, type SocketContext } from "../socket.js";
import type { BodyState } from "../logic.js";
import type { Coins, LootOptions, LootProvider, TakeChoice, Taken } from "../types.js";

interface TakeRequest { subjectUuid: string; targetUuid: string; itemIds: string[] | "all"; currency: Coins | "all"; toUuid?: string }
/** The actor of the token (or whatever has one) a uuid names */
const actorOf = (uuid: string) => (fromUuidSync(uuid) as unknown as { actor?: Actor.Implementation | null } | null)?.actor;

// The module's own loot provider (no Item Piles): a window listing what the body carries (its physical items, a
// container with its contents, its coins); what the looter takes is moved by the GM, containers with their contents.


export const bodyState = (actor: Actor.Implementation): BodyState => ({
  type: actor.type, statuses: [...actor.statuses], hp: (actor.system as unknown as { attributes?: { hp?: { value?: number } } }).attributes?.hp?.value
});

/** A body: defeated or unconscious */
export const isBody = (actor: Actor.Implementation) => isLootable(bodyState(actor));

/** Who can get what the looter takes: the looter, then the groups it is a member of (their inventories) */
export function lootDestinations(looter: Actor.Implementation): Actor.Implementation[] {
  const groups = (game.actors.contents as Actor.Implementation[]).filter(a => (a.type as string) === "group" && membersOf(a).some(m => m.id === looter.id));
  return [looter, ...groups.sort((a, b) => a.name.localeCompare(b.name))];
}
/** The destination asked for, when the looter may loot to it; none asked for: the looter */
const destination = (looter: Actor.Implementation, uuid: string | undefined) =>
  uuid ? lootDestinations(looter).find(actor => actor.uuid === uuid) : looter;
/** Its name for the chat line when it isn't the looter */
const forName = (looter: Actor.Implementation, uuid: string | undefined) => { const to = destination(looter, uuid); return to && to !== looter ? to.name : undefined; };

/** What can be taken from the body now */
export function lootOf(actor: Actor.Implementation) {
  const items = lootableItems(actor.items.contents.map(item => ({ _id: item.id, type: item.type, system: item.system })))
    .map(data => actor.items.get(data._id as string) as Item.Implementation);
  return { items, currency: { ...((actor.system as unknown as { currency?: Coins }).currency ?? {}) } };
}

/** The take, on the GM: the chosen items (containers with their contents) and coins from the body to the looter, or to a group it is in */
export async function take({ subjectUuid, targetUuid, itemIds, currency, toUuid }: TakeRequest): Promise<Taken> {
  const subject = actorOf(subjectUuid);
  const body = actorOf(targetUuid);
  const to = subject && destination(subject, toUuid);
  if (!subject || !to || !body || subject === body || !isBody(body)) return { items: [], currency: {} };
  const offered = new Set(lootOf(body).items.map(item => item.id));
  const items = (itemIds === "all" ? [...offered] : itemIds).filter(id => offered.has(id)).map(id => body.items.get(id as string) as Item.Implementation);
  await moveItems(items, to);
  const coins = await moveCurrency(body, to, currency);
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
  registerGMHandler("take", takeFromSocket, { moves: true });
}

export const ownProvider: LootProvider = {
  /**
   * One window with a part for each body. options.items ("all", or item ids looked for on each body), options.currency
   * ("all" or amounts) and options.to: taken without the window (macros, tests)
   */
  async loot(subject: TokenDocument.Implementation, targets: TokenDocument.Implementation[], options: LootOptions = {}) {
    const looter = subject.actor;
    const bodies = targets.filter(target => target.actor);
    if (!looter || !bodies.length) return false;
    const title = bodies.length === 1 ? t("Loot.title", { body: bodies[0].name }) : t("Loot.name");
    let choices: TakeChoice[] | undefined;
    if (options.items !== undefined) choices = bodies.map(() => ({ itemIds: options.items!, currency: options.currency ?? "all", to: options.to }));
    else {
      // The bodies are ringed while the window is open, the one under the pointer brighter
      const rings = globalThis.MidiQOL.highlightTokens(bodies.flatMap(target => target.object ?? []));
      try {
        choices = await chooseFromSources(title, bodies.map(target => ({ name: target.name, ...lootOf(target.actor!), now: () => lootOf(target.actor!) })), lootDestinations(looter),
          index => rings.setActive(index === undefined ? undefined : bodies[index].object ?? undefined));
      } finally {
        rings.remove();
      }
    }
    if (!choices) return false;
    // Nothing chosen from any of them: not done, so no action is spent
    let done = false;
    for (const [index, target] of bodies.entries()) {
      const { itemIds, currency, to } = choices[index];
      if (Array.isArray(itemIds) && !itemIds.length && currency !== "all" && !Object.values(currency).some(n => n > 0)) continue;
      const taken = await asGM<Taken>("take", { subjectUuid: subject.uuid, targetUuid: target.uuid, itemIds, currency, toUuid: to });
      // Someone else took it meanwhile: said, and not done for this body
      if (!taken.items.length && !Object.keys(taken.currency).length) { ui.notifications?.info(`${target.name}: ${t("Loot.nothing")}`); continue; }
      await reportTaken(subject, target.name, taken, forName(looter, to));
      done = true;
    }
    return done;
  }
};
