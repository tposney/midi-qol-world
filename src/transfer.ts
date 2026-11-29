import { t } from "./constants.js";
import { currencyToTake, currencyUpdates } from "./logic.js";
import type { Coins, ItemClass5e, PhysicalSystem, TakeChoice, Taken } from "./types.js";

// Moving items between owners (an actor, the world's Items), containers always with their contents, and the window that
// chooses what to take (a body's carried items, a container's contents).

const esc = foundry.utils.escapeHTML;
const Item5e = () => CONFIG.Item.documentClass as unknown as ItemClass5e;
const physical = (doc: Actor.Implementation | Item.Implementation) => doc.system as unknown as PhysicalSystem;

/** A copy that isn't worn or attuned: what is put down or taken off someone */
const unworn = (item: Item.Implementation) => foundry.utils.mergeObject(item.toObject(), { "system.equipped": false, "system.attuned": false });

/**
 * Moves the items (containers with their contents) to an actor, or to the world's Items (`to` null, `folder` its
 * folder); deletes them where they were. Returns the created top-level items.
 */
export async function moveItems(items: Item.Implementation[], to: Actor.Implementation | null, { folder }: { folder?: string } = {}): Promise<Item.Implementation[]> {
  if (!items.length) return [];
  // dnd5e gives each item a new id and points the contents at it: those ids are kept
  const data = await Item5e().createWithContents(items, { transformAll: unworn }) ?? [];
  if (!to && folder) for (const entry of data) entry.folder = folder;
  const created = to ? await to.createEmbeddedDocuments("Item", data as never, { keepId: true }) : await CONFIG.Item.documentClass.createDocuments(data as never, { keepId: true });
  const byParent = new Map<Actor.Implementation | null, string[]>();
  for (const item of items) byParent.set(item.parent ?? null, [...(byParent.get(item.parent ?? null) ?? []), item.id as string]);
  for (const [parent, ids] of byParent) {
    if (parent) await parent.deleteEmbeddedDocuments("Item", ids, { deleteContents: true } as never);
    else await CONFIG.Item.documentClass.deleteDocuments(ids, { deleteContents: true } as never);
  }
  // createWithContents sets each top-level item's container to none, its contents' to their container's new id
  const topIds = new Set(data.filter(entry => !entry.system?.container).map(entry => entry._id));
  return (created as Item.Implementation[]).filter(item => topIds.has(item.id as string));
}

/** Coins from one document's system.currency (an actor, a container) to an actor's */
export async function moveCurrency(from: Actor.Implementation | Item.Implementation, to: Actor.Implementation, asked: Coins | "all"): Promise<Coins> {
  const coins = currencyToTake(physical(from).currency ?? {}, asked);
  if (!Object.keys(coins).length) return coins;
  const updates = currencyUpdates(physical(from).currency, physical(to).currency, coins);
  await (from as Item.Implementation).update({ "system.currency": updates.from } as never);
  await to.update({ "system.currency": updates.to } as never);
  return coins;
}

function windowContent(items: Item.Implementation[], currency: Coins | undefined) {
  const rows = items.map(item => {
    const system = physical(item);
    const quantity = (system.quantity as number) > 1 ? ` ×${system.quantity}` : "";
    const inside = system.contents?.size ? ` <span class="hint">(${t("Loot.contents", { count: String(system.contents.size) })})</span>` : "";
    return `<label class="midi-qol-world-loot-row"><input type="checkbox" name="item" value="${item.id}" checked>
      <img src="${esc(item.img as string)}" alt=""> <span>${esc(item.name)}${quantity}${inside}</span></label>`;
  }).join("");
  const coins = Object.entries(currency ?? {}).filter(([, n]) => n > 0).map(([denomination, n]) =>
    `<label class="midi-qol-world-coin">${esc((CONFIG as unknown as { DND5E: { currencies?: Record<string, { abbreviation?: string }> } }).DND5E.currencies?.[denomination]?.abbreviation ?? denomination)}
      <input type="number" name="coin.${denomination}" value="${n}" min="0" max="${n}" step="1"></label>`).join("");
  return `<div class="midi-qol-world-loot">
    ${rows || `<p class="hint">${t("Loot.nothing")}</p>`}
    ${coins ? `<div class="midi-qol-world-coins">${coins}</div>` : ""}
  </div>`;
}

/** The window choosing what to take: { itemIds, currency }, or undefined when left */
export async function chooseToTake(title: string, items: Item.Implementation[], currency: Coins | undefined): Promise<TakeChoice | undefined> {
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title, icon: "fa-solid fa-sack" },
    classes: ["midi-qol-world-loot-dialog"],
    content: windowContent(items, currency),
    buttons: [
      { action: "take", label: t("Loot.take"), icon: "fa-solid fa-hand", default: true,
        callback: (_event, button) => {
          const form = button.form as HTMLFormElement;
          const itemIds = [...form.querySelectorAll<HTMLInputElement>("input[name='item']:checked")].map(input => input.value);
          const coins = Object.fromEntries([...form.querySelectorAll<HTMLInputElement>("input[name^='coin.']")].map(input => [input.name.slice(5), Number(input.value) || 0]));
          return { itemIds, currency: coins };
        } },
      { action: "cancel", label: t("Loot.cancel"), icon: "fa-solid fa-xmark" }
    ],
    rejectClose: false
  });
  return choice && typeof choice === "object" ? choice as TakeChoice : undefined;
}

/** "X loots Y: a, b, 5 gp." */
export async function reportTaken(subject: TokenDocument.Implementation, fromName: string, taken: Taken) {
  const names = [...taken.items, ...Object.entries(taken.currency).map(([d, n]) => `${n} ${d}`)];
  if (!names.length) return;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ token: subject as TokenDocument.Stored }),
    content: `<p>${t("Loot.taken", { name: esc(subject.name), body: esc(fromName), list: esc(names.join(", ")) })}</p>` });
}
