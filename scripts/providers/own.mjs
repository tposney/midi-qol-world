import { t } from "../constants.mjs";
import { currencyToTake, currencyUpdates, isDefeated, lootableItems } from "../logic.mjs";
import { asGM, registerGMHandler, requester } from "../socket.mjs";

// The module's own loot provider (no Item Piles): a window listing what the body carries (its physical items, a
// container with its contents, its coins); what the looter takes is moved by the GM, containers with their contents.

const esc = foundry.utils.escapeHTML;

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
  const created = items.length ? await CONFIG.Item.documentClass.createWithContents(items, {
    transformAll: item => {
      const data = item.toObject();
      foundry.utils.mergeObject(data, { "system.equipped": false, "system.attuned": false });
      return data;
    }
  }) : [];
  // createWithContents gave the items new ids and pointed the contents at them: keep those ids
  if (created?.length) await subject.createEmbeddedDocuments("Item", created, { keepId: true });
  if (items.length) await body.deleteEmbeddedDocuments("Item", items.map(item => item.id), { deleteContents: true });
  const coins = currencyToTake(body.system.currency, currency);
  if (Object.keys(coins).length) {
    const updates = currencyUpdates(body.system.currency, subject.system.currency, coins);
    await body.update({ "system.currency": updates.from });
    await subject.update({ "system.currency": updates.to });
  }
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

function lootDialogContent(body) {
  const { items, currency } = lootOf(body);
  const rows = items.map(item => {
    const quantity = item.system.quantity > 1 ? ` ×${item.system.quantity}` : "";
    const contents = item.system.contents?.size ? ` <span class="hint">(${t("Loot.contents", { count: String(item.system.contents.size) })})</span>` : "";
    return `<label class="midi-qol-world-loot-row"><input type="checkbox" name="item" value="${item.id}" checked>
      <img src="${esc(item.img)}" alt=""> <span>${esc(item.name)}${quantity}${contents}</span></label>`;
  }).join("");
  const coins = Object.entries(currency).filter(([, n]) => n > 0).map(([denomination, n]) =>
    `<label class="midi-qol-world-coin">${esc(CONFIG.DND5E.currencies?.[denomination]?.abbreviation ?? denomination)}
      <input type="number" name="coin.${denomination}" value="${n}" min="0" max="${n}" step="1"></label>`).join("");
  return `<div class="midi-qol-world-loot">
    ${rows || `<p class="hint">${t("Loot.nothing")}</p>`}
    ${coins ? `<div class="midi-qol-world-coins">${coins}</div>` : ""}
  </div>`;
}

async function report(subject, body, taken) {
  const names = [...taken.items, ...Object.entries(taken.currency).map(([d, n]) => `${n} ${d}`)];
  if (!names.length) return;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ token: subject }),
    content: `<p>${t("Loot.taken", { name: esc(subject.name), body: esc(body.name), list: esc(names.join(", ")) })}</p>` });
}

export const ownProvider = {
  /** options.items: "all" or item ids, options.currency: "all" or amounts: taken without the window (macros, tests) */
  async loot(subject, target, options = {}) {
    const body = target.actor;
    if (!body) return false;
    let choice = options.items !== undefined ? { itemIds: options.items, currency: options.currency ?? "all" } : undefined;
    if (!choice) {
      choice = await foundry.applications.api.DialogV2.wait({
        window: { title: t("Loot.title", { body: body.name }), icon: "fa-solid fa-sack" },
        classes: ["midi-qol-world-loot-dialog"],
        content: lootDialogContent(body),
        buttons: [
          { action: "take", label: t("Loot.take"), icon: "fa-solid fa-hand", default: true,
            callback: (_event, button) => {
              const form = button.form;
              const itemIds = [...form.querySelectorAll("input[name='item']:checked")].map(input => input.value);
              const currency = Object.fromEntries([...form.querySelectorAll("input[name^='coin.']")].map(input => [input.name.slice(5), Number(input.value) || 0]));
              return { itemIds, currency };
            } },
          { action: "cancel", label: t("Loot.cancel"), icon: "fa-solid fa-xmark" }
        ],
        rejectClose: false
      });
      if (!choice || typeof choice !== "object") return false;
    }
    const taken = await asGM("take", { subjectUuid: subject.uuid, targetUuid: target.uuid, itemIds: choice.itemIds, currency: choice.currency });
    await report(subject, body, taken);
    return true;
  }
};

