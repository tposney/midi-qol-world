import { t } from "./constants.mjs";
import { currencyToTake, currencyUpdates } from "./logic.mjs";

// Moving items between owners (an actor, the world's Items), containers always with their contents, and the window that
// chooses what to take (a body's carried items, a container's contents).

const esc = foundry.utils.escapeHTML;

/** A copy that isn't worn or attuned: what is put down or taken off someone */
const unworn = item => foundry.utils.mergeObject(item.toObject(), { "system.equipped": false, "system.attuned": false });

/**
 * Moves the items (containers with their contents) to an actor, or to the world's Items (`to` null, `folder` its
 * folder); deletes them where they were. Returns the created top-level items.
 */
export async function moveItems(items, to, { folder } = {}) {
  if (!items.length) return [];
  // dnd5e gives each item a new id and points the contents at it: those ids are kept
  const data = await CONFIG.Item.documentClass.createWithContents(items, { transformAll: unworn }) ?? [];
  if (!to && folder) for (const entry of data) entry.folder = folder;
  const created = to ? await to.createEmbeddedDocuments("Item", data, { keepId: true }) : await CONFIG.Item.documentClass.createDocuments(data, { keepId: true });
  const byParent = new Map();
  for (const item of items) byParent.set(item.parent ?? null, [...(byParent.get(item.parent ?? null) ?? []), item.id]);
  for (const [parent, ids] of byParent) {
    if (parent) await parent.deleteEmbeddedDocuments("Item", ids, { deleteContents: true });
    else await CONFIG.Item.documentClass.deleteDocuments(ids, { deleteContents: true });
  }
  // createWithContents sets each top-level item's container to none, its contents' to their container's new id
  const topIds = new Set(data.filter(entry => !entry.system?.container).map(entry => entry._id));
  return created.filter(item => topIds.has(item.id));
}

/** Coins from one document's system.currency (an actor, a container) to an actor's */
export async function moveCurrency(from, to, asked) {
  const coins = currencyToTake(from.system.currency ?? {}, asked);
  if (!Object.keys(coins).length) return coins;
  const updates = currencyUpdates(from.system.currency, to.system.currency, coins);
  await from.update({ "system.currency": updates.from });
  await to.update({ "system.currency": updates.to });
  return coins;
}

function windowContent(items, currency) {
  const rows = items.map(item => {
    const quantity = item.system.quantity > 1 ? ` ×${item.system.quantity}` : "";
    const inside = item.system.contents?.size ? ` <span class="hint">(${t("Loot.contents", { count: String(item.system.contents.size) })})</span>` : "";
    return `<label class="midi-qol-world-loot-row"><input type="checkbox" name="item" value="${item.id}" checked>
      <img src="${esc(item.img)}" alt=""> <span>${esc(item.name)}${quantity}${inside}</span></label>`;
  }).join("");
  const coins = Object.entries(currency ?? {}).filter(([, n]) => n > 0).map(([denomination, n]) =>
    `<label class="midi-qol-world-coin">${esc(CONFIG.DND5E.currencies?.[denomination]?.abbreviation ?? denomination)}
      <input type="number" name="coin.${denomination}" value="${n}" min="0" max="${n}" step="1"></label>`).join("");
  return `<div class="midi-qol-world-loot">
    ${rows || `<p class="hint">${t("Loot.nothing")}</p>`}
    ${coins ? `<div class="midi-qol-world-coins">${coins}</div>` : ""}
  </div>`;
}

/** The window choosing what to take: { itemIds, currency }, or undefined when left */
export async function chooseToTake(title, items, currency) {
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title, icon: "fa-solid fa-sack" },
    classes: ["midi-qol-world-loot-dialog"],
    content: windowContent(items, currency),
    buttons: [
      { action: "take", label: t("Loot.take"), icon: "fa-solid fa-hand", default: true,
        callback: (_event, button) => {
          const form = button.form;
          const itemIds = [...form.querySelectorAll("input[name='item']:checked")].map(input => input.value);
          const coins = Object.fromEntries([...form.querySelectorAll("input[name^='coin.']")].map(input => [input.name.slice(5), Number(input.value) || 0]));
          return { itemIds, currency: coins };
        } },
      { action: "cancel", label: t("Loot.cancel"), icon: "fa-solid fa-xmark" }
    ],
    rejectClose: false
  });
  return choice && typeof choice === "object" ? choice : undefined;
}

/** "X loots Y: a, b, 5 gp." */
export async function reportTaken(subject, fromName, taken) {
  const names = [...taken.items, ...Object.entries(taken.currency).map(([d, n]) => `${n} ${d}`)];
  if (!names.length) return;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ token: subject }),
    content: `<p>${t("Loot.taken", { name: esc(subject.name), body: esc(fromName), list: esc(names.join(", ")) })}</p>` });
}
