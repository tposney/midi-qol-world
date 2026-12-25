import { MODULE_ID, setting, t } from "./constants.js";
import { asGM, registerGMHandler, requester, type SocketContext } from "./socket.js";
import { moveItems } from "./transfer.js";

/*
 * Sending an item to another character: the item's right-click menu on its owner's sheet, a window choosing the
 * character and how many; the GM moves them (a container with its contents, all of a stack, or some of it, added to a
 * matching stack the character has) and the two characters' players and the GM are told. The recipients: the sender's
 * player's other characters, and every member of the party (dnd5e's primary party) and of any group the sender is in.
 */

interface SendRequest { itemUuid: string, toUuid: string, count: number }
type Physical = { quantity?: number, container?: string | null, contents?: { size: number }, identifier?: string };
const physical = (item: Item.Implementation) => item.system as Physical;
const isPhysical = (item: Item.Implementation) => "quantity" in (item.system as object);
const esc = foundry.utils.escapeHTML;

/** The players (not GMs) who own the actor */
const playersOf = (actor: Actor.Implementation) => game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER"));
const isCharacter = (actor: Actor.Implementation) => (actor.type as string) === "character";
export const membersOf = (group: Actor.Implementation) =>
  ((group.system as { members?: { actor?: Actor.Implementation | null }[] }).members ?? []).flatMap(m => m.actor ? [m.actor] : []);

/**
 * Who the user may send the sender's items to: the characters the user owns (a GM: those players own), and every
 * member of the party and of any group the sender is in (an NPC too: a mule, a hireling); never the sender
 */
export function recipients(from: Actor.Implementation, user: User.Implementation = game.user!): Actor.Implementation[] {
  const actors = game.actors.contents as Actor.Implementation[];
  const owned = actors.filter(a => isCharacter(a) && (user.isGM ? playersOf(a).length > 0 : a.testUserPermission(user, "OWNER")));
  const party = (game.actors as unknown as { party?: Actor.Implementation | null }).party;
  const groups = actors.filter(a => (a.type as string) === "group" && (a === party || membersOf(a).some(m => m.id === from.id)));
  const found = new Set([...owned, ...groups.flatMap(membersOf).filter(a => (a.type as string) !== "group")]);
  return [...found].filter(a => a.id !== from.id).sort((a, b) => a.name.localeCompare(b.name));
}

/** The recipient's loose stack of the same item, to add to */
function sameStack(item: Item.Implementation, to: Actor.Implementation) {
  if ((item.type as string) === "container") return undefined;
  const id = physical(item).identifier;
  return to.items.find(i => i.type === item.type && i.name === item.name && !physical(i as Item.Implementation).container
    && physical(i as Item.Implementation).identifier === id) as Item.Implementation | undefined;
}

/** The GM's side: checks the requester owns the item and may send it to the recipient, then moves them */
async function gmSend(this: SocketContext, data: SendRequest): Promise<boolean> {
  const user = requester(this);
  const item = fromUuidSync(data.itemUuid) as Item.Implementation | null;
  const to = fromUuidSync(data.toUuid) as Actor.Implementation | null;
  const from = item?.parent;
  if (!item || !isPhysical(item) || !(from instanceof Actor) || !(to instanceof Actor) || to === from) return false;
  if (!item.testUserPermission(user, "OWNER") || !recipients(from as Actor.Implementation, user).includes(to)) return false;
  const quantity = physical(item).quantity ?? 1;
  const count = Math.floor(Number(data.count));
  if (!(count >= 1 && count <= quantity)) return false;
  const stack = sameStack(item, to);
  if (stack) await stack.update({ "system.quantity": (physical(stack).quantity ?? 0) + count } as never);
  else if (count < quantity) {
    const copy = foundry.utils.mergeObject(item.toObject(), { "system.quantity": count, "system.container": null, "system.equipped": false, "system.attuned": false });
    await to.createEmbeddedDocuments("Item", [copy as never]);
  }
  if (count < quantity) await item.update({ "system.quantity": quantity - count } as never);
  else if (stack) await from.deleteEmbeddedDocuments("Item", [item.id!]);
  else await moveItems([item], to);
  const whisper = [...new Set([user, ...playersOf(from), ...playersOf(to), ...game.users.filter(u => u.isGM)].map(u => u.id!))];
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: from as Actor.Stored }), whisper,
    content: `<p>${esc(t("Send.sent", { name: from.name, item: count > 1 ? `${item.name} ×${count}` : item.name, to: to.name }))}</p>` });
  return true;
}

/** The window: which character, how many; undefined when left */
async function chooseRecipient(item: Item.Implementation, choices: Actor.Implementation[]): Promise<{ toUuid: string, count: number } | undefined> {
  const quantity = physical(item).quantity ?? 1;
  const options = choices.map(a => `<option value="${a.uuid ?? ""}">${esc(a.name)}</option>`).join("");
  const count = quantity > 1
    ? `<div class="form-group"><label>${esc(t("Send.count"))}</label><input type="number" name="count" value="${quantity}" min="1" max="${quantity}" step="1"></div>` : "";
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: t("Send.title", { item: item.name }), icon: "fa-solid fa-hand-holding-hand" },
    position: { width: 340 },
    content: `<div class="form-group"><label>${esc(t("Send.to"))}</label><select name="to">${options}</select></div>${count}`,
    buttons: [
      { action: "send", label: t("Send.send"), icon: "fa-solid fa-hand-holding-hand", default: true,
        callback: (_event, button) => {
          const form = button.form as HTMLFormElement;
          const n = Number((form.elements.namedItem("count") as HTMLInputElement | null)?.value ?? 1);
          return { toUuid: (form.elements.namedItem("to") as HTMLSelectElement).value, count: Math.min(quantity, Math.max(1, Math.floor(n) || 1)) };
        } },
      { action: "cancel", label: t("Send.cancel"), icon: "fa-solid fa-xmark" }
    ],
    rejectClose: false
  });
  return choice && typeof choice === "object" ? choice as { toUuid: string, count: number } : undefined;
}

/** Sends some of the item (all by default) to the character; asks which and how many without them */
export async function sendItem(item: Item.Implementation, to?: Actor.Implementation, count?: number): Promise<boolean> {
  const from = item.parent;
  if (!(from instanceof Actor)) return false;
  let request: { toUuid: string, count: number } | undefined = to ? { toUuid: to.uuid ?? "", count: count ?? physical(item).quantity ?? 1 } : undefined;
  if (!request) {
    const choices = recipients(from as Actor.Implementation);
    if (!choices.length) { ui.notifications?.warn(t("Send.nobody")); return false; }
    request = await chooseRecipient(item, choices);
  }
  if (!request) return false;
  if (!game.users.activeGM) { ui.notifications?.warn(t("Send.noGM")); return false; }
  return asGM<boolean>("sendItem", { itemUuid: item.uuid, ...request });
}

export function registerSend() {
  registerGMHandler("sendItem", gmSend, { moves: true });
  Hooks.on("dnd5e.getItemContextOptions", (item, options) => {
    if (!setting("sendItems") || !(item.parent instanceof Actor) || !isPhysical(item) || !item.isOwner || item.pack) return;
    options.push({ label: `${MODULE_ID}.Send.label`, icon: "fa-solid fa-hand-holding-hand", group: "action", onClick: () => void sendItem(item) });
  });
}
