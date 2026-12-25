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

interface TakeContent { items: Item.Implementation[]; currency: Coins | undefined }
/**
 * What one owner (a body, a container) offers in the take window; `name` heads its part when there are several.
 * `now`: what it holds now, so the open window drops what someone else has taken meanwhile
 */
export interface TakeSource extends TakeContent { name?: string; now?: () => TakeContent | Promise<TakeContent> }

function sourceContent({ name, items, currency }: TakeSource, index: number) {
  const rows = items.map(item => {
    const system = physical(item);
    const quantity = (system.quantity as number) > 1 ? ` ×${system.quantity}` : "";
    const inside = system.contents?.size ? ` <span class="hint">(${t("Loot.contents", { count: String(system.contents.size) })})</span>` : "";
    return `<label class="midi-qol-world-loot-row"><input type="checkbox" name="item" value="${item.id}">
      <img src="${esc(item.img as string)}" alt=""> <span>${esc(item.name)}${quantity}${inside}</span></label>`;
  }).join("");
  const coins = Object.entries(currency ?? {}).filter(([, n]) => n > 0).map(([denomination, n]) =>
    `<label class="midi-qol-world-coin">${esc((CONFIG as unknown as { DND5E: { currencies?: Record<string, { abbreviation?: string }> } }).DND5E.currencies?.[denomination]?.abbreviation ?? denomination)}
      <input type="number" name="coin.${denomination}" value="0" min="0" max="${n}" step="1"> <span class="hint">/ ${n}</span></label>`).join("");
  return `<fieldset class="midi-qol-world-loot-source" data-source="${index}">
    ${name ? `<legend>${esc(name)}</legend>` : ""}
    ${rows || `<p class="hint">${t("Loot.nothing")}</p>`}
    ${coins ? `<div class="midi-qol-world-coins">${coins}</div>` : ""}
  </fieldset>`;
}

/**
 * The window choosing what to take from each source: a choice per source (in their order), or undefined when left.
 * `onHover`: told the source the pointer is over (none on leaving it)
 */
export async function chooseFromSources(title: string, sources: TakeSource[], destinations: Actor.Implementation[] = [], onHover?: (index?: number) => void): Promise<TakeChoice[] | undefined> {
  // Who gets it, when there is a choice (the looter, its groups): the first by default
  const to = destinations.length > 1 ? `<div class="form-group"><label>${esc(t("Send.to"))}</label><select name="to">
    ${destinations.map(actor => `<option value="${actor.uuid ?? ""}">${esc(actor.name)}</option>`).join("")}</select></div>` : "";
  // While it is open, what is gone from a source goes from its part: its rows, and its coins down to what is left
  let element: HTMLElement | undefined;
  const prune = async () => {
    for (const [index, source] of sources.entries()) {
      const part = element?.querySelector(`[data-source="${index}"]`);
      const now = part && await source.now?.();
      if (!part || !now) continue;
      const ids = new Set(now.items.map(item => item.id));
      for (const input of part.querySelectorAll<HTMLInputElement>("input[name='item']")) if (!ids.has(input.value)) input.closest("label")?.remove();
      for (const input of part.querySelectorAll<HTMLInputElement>("input[name^='coin.']")) {
        const left = Number(now.currency?.[input.name.slice(5) as keyof Coins]) || 0;
        input.max = String(left);
        input.value = String(Math.min(Number(input.value) || 0, left));
        if (input.nextElementSibling) input.nextElementSibling.textContent = `/ ${left}`;
      }
    }
  };
  const watched = (["deleteItem", "updateItem", "updateActor"] as const).map(name => [name, Hooks.on(name, () => void prune())] as const);
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title, icon: "fa-solid fa-sack" },
    classes: ["midi-qol-world-loot-dialog"],
    content: `${to}<div class="midi-qol-world-loot-select">
      <button type="button" data-select="all">${esc(game.i18n?.localize("SETUP.BACKUPS.SelectAll") ?? "")}</button>
      <button type="button" data-select="none">${esc(game.i18n?.localize("COMMON.None") ?? "")}</button></div>
      <div class="midi-qol-world-loot scrollable">${sources.map(sourceContent).join("")}</div>`,
    buttons: [
      { action: "take", label: t("Loot.take"), icon: "fa-solid fa-hand", default: true,
        callback: (_event, button) => {
          const form = button.form as HTMLFormElement;
          const chosen = (form.elements.namedItem("to") as HTMLSelectElement | null)?.value;
          return sources.map((_source, index) => {
          const part = form.querySelector<HTMLElement>(`[data-source="${index}"]`);
          const itemIds = [...part?.querySelectorAll<HTMLInputElement>("input[name='item']:checked") ?? []].map(input => input.value);
          const coins = Object.fromEntries([...part?.querySelectorAll<HTMLInputElement>("input[name^='coin.']") ?? []].map(input => [input.name.slice(5), Number(input.value) || 0]));
          return { itemIds, currency: coins, ...(chosen ? { to: chosen } : {}) };
          });
        } },
      { action: "cancel", label: t("Loot.cancel"), icon: "fa-solid fa-xmark" }
    ],
    render: (_event, dialog) => {
      element = dialog.element;
      // Nothing is chosen until ticked; all / none tick every item and set every coin to all of it or none
      for (const button of dialog.element.querySelectorAll<HTMLButtonElement>("[data-select]")) button.addEventListener("click", () => {
        const all = button.dataset.select === "all";
        for (const input of dialog.element.querySelectorAll<HTMLInputElement>("input[name='item']")) input.checked = all;
        for (const input of dialog.element.querySelectorAll<HTMLInputElement>("input[name^='coin.']")) input.value = all ? input.max : "0";
      });
      if (!onHover) return;
      for (const part of dialog.element.querySelectorAll<HTMLElement>("[data-source]")) {
        part.addEventListener("pointerenter", () => onHover(Number(part.dataset.source)));
        part.addEventListener("pointerleave", () => onHover());
      }
    },
    rejectClose: false
  }).finally(() => { for (const [name, id] of watched) Hooks.off(name, id); });
  return Array.isArray(choice) ? choice as TakeChoice[] : undefined;
}

/** The window choosing what to take from one owner: { itemIds, currency }, or undefined when left */
export async function chooseToTake(title: string, source: TakeSource, destinations: Actor.Implementation[] = []): Promise<TakeChoice | undefined> {
  return (await chooseFromSources(title, [source], destinations))?.[0];
}

/** "X loots Y: a, b, 5 gp." (`toName`: "X loots Y for the party: ...") */
export async function reportTaken(subject: TokenDocument.Implementation, fromName: string, taken: Taken, toName?: string) {
  const names = [...taken.items, ...Object.entries(taken.currency).map(([d, n]) => `${n} ${d}`)];
  if (!names.length) return;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ token: subject as TokenDocument.Stored }),
    content: `<p>${t(toName ? "Loot.takenFor" : "Loot.taken", { name: esc(subject.name), body: esc(fromName), list: esc(names.join(", ")), to: esc(toName ?? "") })}</p>` });
}
