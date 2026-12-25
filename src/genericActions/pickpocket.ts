import type { GenericActionContext } from "@midi-qol/types";
import { MODULE_ID } from "../constants.js";
import { asGM, registerGMHandler, requester, type SocketContext } from "../socket.js";
import { moveCurrency, moveItems } from "../transfer.js";
import type { Coins } from "../types.js";

/*
 * M9 stage 5: picking a pocket. Sleight of Hand against the target's passive Perception (the DC isn't shown). Coins:
 * a handful of one kind it carries (chosen at random), 1d10 and 1d10 more for each 5 the check beat the DC by, no more
 * than it has; an item: a random one it isn't wearing or wielding, light enough for a pocket (1 lb or
 * less). Success: the thief's player and the GM are told what was lifted (or that there was nothing). Failure: the
 * target catches the thief, and the GM, the thief's player and the target's players are told; the target is offered
 * its reaction against the thief (MidiQOL.reactions.offerOpportunity: its melee attacks, an opportunity reaction); Hook
 * `midi-qol-world.pickpocket` ({ subject, target, what, success, taken }) lets the GM or a module make it react.
 * The action in combat (Sleight of Hand is the Utilize action's). The GM moves what is taken, checking the requester
 * owns the thief and that it is beside the target.
 */

export const PICKPOCKET = `${MODULE_ID}.pickpocket`;
type What = "coins" | "item";
const WHATS: readonly What[] = ["coins", "item"];
const POCKET_WEIGHT = 1;

interface PickRequest { subjectUuid: string, targetUuid: string, what: What, total: number }
export interface PickResult { success: boolean, taken: string[], currency: Coins }

const say = (key: string, data?: Record<string, string>) => data ? game.i18n.format(`${MODULE_ID}.Pickpocket.${key}`, data) : game.i18n.localize(`${MODULE_ID}.Pickpocket.${key}`);
type Physical = { quantity?: number, equipped?: boolean, attuned?: boolean, weight?: { value?: number } | number, container?: string | null };
const physical = (item: Item.Implementation) => item.system as Physical;
const weightOf = (item: Item.Implementation) => { const w = physical(item).weight; return typeof w === "number" ? w : w?.value ?? 0; };

/** What a pocket can give: items carried loose (not equipped, attuned or in a container), 1 lb or less */
export function pocketItems(actor: Actor.Implementation): Item.Implementation[] {
  return actor.items.filter(i => {
    const item = i as Item.Implementation;
    const sys = physical(item);
    return "quantity" in (item.system as object) && !sys.equipped && !sys.attuned && !sys.container && weightOf(item) <= POCKET_WEIGHT;
  }) as Item.Implementation[];
}

/** The target's passive Perception */
export const passivePerception = (actor: Actor.Implementation | null | undefined) =>
  Number((actor?.system as { skills?: { prc?: { passive?: number } } } | undefined)?.skills?.prc?.passive ?? 10);

const distanceFeet = (a: TokenDocument.Implementation, b: TokenDocument.Implementation) => {
  const scene = a.parent!;
  const size = scene.grid.size;
  const centre = (t: TokenDocument.Implementation) => ({ x: t._source.x + (t.width * size) / 2, y: t._source.y + (t.height * size) / 2 });
  const edge = ((a.width + b.width) / 2 - 1) * scene.grid.distance;
  const [p, q] = [centre(a), centre(b)];
  return Math.max(0, Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) / size * scene.grid.distance - edge);
};

/** The GM's side: the roll against the target's passive Perception; on a success what was lifted moved to the thief */
async function gmPickpocket(this: SocketContext, data: PickRequest): Promise<PickResult | undefined> {
  const user = requester(this);
  const subject = fromUuidSync(data.subjectUuid) as TokenDocument.Implementation | null;
  const target = fromUuidSync(data.targetUuid) as TokenDocument.Implementation | null;
  if (!subject?.actor || !target?.actor || subject === target || subject.parent !== target.parent || !WHATS.includes(data.what)) return undefined;
  if (!subject.actor.testUserPermission(user, "OWNER") || distanceFeet(subject, target) > (Number(MidiQOL.genericActions.reach.rule(PICKPOCKET).range) || 5)) return undefined;
  const dc = passivePerception(target.actor);
  const success = Number(data.total) >= dc;
  const result: PickResult = { success, taken: [], currency: {} };
  if (!success) {
    // Caught: the target may react against the thief (not waited for: the thief is told at once)
    void MidiQOL.reactions.offerOpportunity(target, subject, PICKPOCKET).catch(err => console.warn(`${MODULE_ID} | pickpocket reaction`, err));
    return result;
  }
  if (data.what === "coins") {
    const held = ((target.actor.system as { currency?: Coins }).currency ?? {}) as Coins;
    const kinds = Object.entries(held).filter(([, v]) => Number(v ?? 0) > 0);
    const [kind, count] = kinds[Math.floor(Math.random() * kinds.length)] ?? [];
    if (kind) {
      const handful = await new Roll(`${1 + Math.floor((Number(data.total) - dc) / 5)}d10`).evaluate();
      result.currency = await moveCurrency(target.actor, subject.actor, { [kind]: Math.min(handful.total ?? 0, Number(count)) } as Coins);
    }
  } else {
    const items = pocketItems(target.actor);
    const item = items[Math.floor(Math.random() * items.length)];
    if (item) {
      await moveItems([item], subject.actor);
      result.taken = [item.name];
    }
  }
  return result;
}

const coinText = (coins: Coins) => Object.entries(coins).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${v} ${k}`).join(", ");
/** The users who own the target and aren't the GM (its players) */
const playersOf = (actor: Actor.Implementation) => game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")).map(u => u.id!);

async function pickpocket(c: GenericActionContext) {
  const what = c.options.variant as What;
  const target = c.target as TokenDocument.Implementation;
  const thief = c.subject.actor as unknown as { rollSkill(config: object, dialog?: object, message?: object): Promise<{ total?: number }[] | null> };
  // A whispered roll: the target doesn't see it
  const rolls = await thief.rollSkill({ skill: "slt" }, {}, { rollMode: "gm" });
  const total = rolls?.[0]?.total;
  if (total === undefined) return false;
  const result = await asGM<PickResult | undefined>("pickpocket", { subjectUuid: c.subject.uuid, targetUuid: target.uuid, what, total });
  if (!result) return false;
  const names = { name: c.subject.name ?? "", target: target.name ?? "" };
  const gms = game.users.filter(u => u.isGM).map(u => u.id!);
  const lifted = [...result.taken, coinText(result.currency)].filter(Boolean).join(", ");
  const content = result.success
    ? lifted ? say("lifted", { ...names, what: lifted }) : say("nothing", names)
    : say("caught", names);
  const whisper = [...new Set([game.user.id!, ...gms, ...(result.success ? [] : playersOf(target.actor!))])];
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: c.subject.actor as Actor.Stored }), content: `<p>${content}</p>`, whisper });
  Hooks.callAll("midi-qol-world.pickpocket", { subject: c.subject, target, what, success: result.success, taken: result });
  return { ...result };
}

export function registerPickpocket() {
  registerGMHandler("pickpocket", gmPickpocket, { moves: true });
  MidiQOL.genericActions.register(PICKPOCKET, {
    label: `${MODULE_ID}.Pickpocket.label`, icon: "fa-solid fa-hand-holding-dollar", targets: "creature", range: 5, priority: 15,
    cost: { action: 1 },
    relevant: c => {
      const target = c.target as TokenDocument.Implementation | undefined;
      return !!target?.actor && target !== c.subject && Number((target.actor.system as { attributes?: { hp?: { value?: number } } }).attributes?.hp?.value ?? 1) > 0;
    },
    variants: () => WHATS.map(id => ({ id, label: `${MODULE_ID}.Pickpocket.${id}` })),
    run: pickpocket
  });
}
