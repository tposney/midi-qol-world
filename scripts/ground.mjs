import { MODULE_ID, t } from "./constants.mjs";
import { itemPilesActive } from "./providers/itemPiles.mjs";
import { asGM, registerGMHandler, requester } from "./socket.mjs";
import { chooseToTake, moveCurrency, moveItems, reportTaken } from "./transfer.mjs";

/*
 * Items on the ground (plan ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md, 4c and section 14), when
 * Item Piles isn't active: an item dropped on the map is a dnd5e item in the world's Items (a container with its
 * contents, as on a character) and a tile pointing at it; no actor. A creature picks it up (the free object
 * interaction); a container is one of midi's lock holders with its lock and trap on the item (so they travel with it),
 * opened, picked, forced or searched like a door, and once open its contents and coins are taken from it. With Item
 * Piles active, Item Piles handles drops and piles; nothing here is registered for drops.
 */

export const GROUND_KIND = `${MODULE_ID}.ground`;
export const CONTAINER_LOCK = `${MODULE_ID}.container`;
const PICK_UP = `${MODULE_ID}.pickUp`;
const TAKE = `${MODULE_ID}.take`;
const FOLDER_FLAG = "groundFolder";

const tileFlag = tile => tile?.flags?.[MODULE_ID]?.item;
export const isGround = doc => doc instanceof TileDocument && !!tileFlag(doc);
/** The world item a ground tile stands for (none when it is gone) */
export const groundItem = tile => { const item = tileFlag(tile) ? fromUuidSync(tileFlag(tile)) : null; return item instanceof Item ? item : undefined; };
export const isGroundContainer = doc => isGround(doc) && groundItem(doc)?.type === "container";
const containerState = tile => MidiQOL.interactions.locks.state(CONTAINER_LOCK, tile) ?? "closed";

/** The world's folder for items on the ground (made once, GM) */
async function groundFolder() {
  const existing = game.folders.find(f => f.type === "Item" && f.getFlag(MODULE_ID, FOLDER_FLAG));
  if (existing) return existing;
  return Folder.create({ name: t("Ground.folder"), type: "Item", flags: { [MODULE_ID]: { [FOLDER_FLAG]: true } } });
}

/**
 * The drop, on the GM: the item (from an actor: moved off it; from the sidebar or a compendium: a copy) into the world's
 * Items and a tile for it at the point (its grid square's centre). Returns the tile's uuid.
 */
export async function drop({ itemUuid, sceneId, x, y }, user = game.user) {
  const item = await fromUuid(itemUuid);
  const scene = game.scenes.get(sceneId);
  // Only physical items (they have a quantity): not a spell or a feature
  if (!(item instanceof Item) || !scene || !("quantity" in item.system)) return undefined;
  const owner = item.parent;
  if (owner ? !owner.testUserPermission(user, "OWNER") : !user.isGM) return undefined;
  const folder = (await groundFolder())?.id;
  let placed;
  if (owner) [placed] = await moveItems([item], null, { folder });
  else {
    const data = await CONFIG.Item.documentClass.createWithContents([item]) ?? [];
    for (const entry of data) entry.folder = folder;
    const created = await CONFIG.Item.documentClass.createDocuments(data, { keepId: true });
    placed = created.find(entry => !entry.system.container);
  }
  if (!placed) return undefined;
  const size = scene.grid.size;
  const centre = scene.grid.getCenterPoint({ x, y });
  const [tile] = await scene.createEmbeddedDocuments("Tile", [{
    x: centre.x, y: centre.y, width: size, height: size, texture: { src: placed.img },
    flags: { [MODULE_ID]: { item: placed.uuid } }
  }]);
  return tile?.uuid;
}

const owns = (user, tokenUuid) => !!fromUuidSync(tokenUuid)?.actor?.testUserPermission(user, "OWNER");

/** Pick up, on the GM: the item (a container with its contents) onto the creature; the tile goes */
async function pickUp({ subjectUuid, tileUuid }, user) {
  const subject = fromUuidSync(subjectUuid);
  const tile = fromUuidSync(tileUuid);
  const item = groundItem(tile);
  if (!subject?.actor || !item || !owns(user, subjectUuid)) return undefined;
  // The tile first (marked moved, so its item stays for the move); the item's deletion then finds no tile to remove
  await tile.delete({ [MODULE_ID]: { moved: true } });
  await moveItems([item], subject.actor);
  return item.name;
}

/** The container's contents now (world items whose container is it) */
async function contentsOf(container) {
  const contents = await container.system.contents;
  return contents ? [...contents] : [];
}

/** Take from an open container, on the GM: the chosen contents and coins onto the creature */
async function takeFrom({ subjectUuid, tileUuid, itemIds, currency }, user) {
  const subject = fromUuidSync(subjectUuid);
  const tile = fromUuidSync(tileUuid);
  const container = groundItem(tile);
  if (!subject?.actor || container?.type !== "container" || !owns(user, subjectUuid) || containerState(tile) !== "open") return { items: [], currency: {} };
  const contents = await contentsOf(container);
  const items = itemIds === "all" ? contents : contents.filter(item => itemIds.includes(item.id));
  await moveItems(items, subject.actor);
  const coins = await moveCurrency(container, subject.actor, currency);
  return { items: items.map(item => item.name), currency: coins };
}

/** Item Piles not active, a drop on the map off any token: the module's; otherwise left to others */
export function onDropCanvasData(canvas, data, { itemPiles = itemPilesActive() } = {}) {
  if (data?.type !== "Item" || !data.uuid || itemPiles) return true;
  if (game.modules.get("midi-qol")?.active && game.settings.get("midi-qol", "DragDropTarget")) return true;
  if (canvas.tokens.placeables.some(token => token.bounds?.contains(data.x, data.y))) return true;
  void asGM("drop", { itemUuid: data.uuid, sceneId: canvas.scene.id, x: data.x, y: data.y });
  return false;
}

/** The container's lock and trap fields on its item sheet (the details tab), for the GM */
function onRenderItemSheet(app, html) {
  const item = app.document;
  if (!game.user.isGM || item?.type !== "container" || html.querySelector?.("[data-midi-lock]")) return;
  const parts = MidiQOL.interactions.locks.configParts(CONTAINER_LOCK, item);
  const form = html.matches?.("form") ? html : html.querySelector?.("form") ?? html;
  const within = html.querySelector?.(".tab[data-tab='details']");
  if (!parts || !within) return;
  const { addPart, parts: order } = MidiQOL.interactions.config;
  addPart(form, order.lock, parts.lock, { within });
  addPart(form, order.trap, parts.trap, { within });
}

/** Cleanup (the active GM): a ground tile deleted takes its item (and contents) with it, and the other way round */
async function onDeleteTile(tile, options) {
  if (!game.users.activeGM?.isSelf || !isGround(tile) || options?.[MODULE_ID]?.moved) return;
  const item = groundItem(tile);
  if (item && !item.parent) await item.delete({ deleteContents: true });
}
async function onDeleteItem(item) {
  if (!game.users.activeGM?.isSelf || item.parent) return;
  for (const scene of game.scenes) {
    const tiles = scene.tiles.filter(tile => tileFlag(tile) === item.uuid).map(tile => tile.id);
    if (tiles.length) await scene.deleteEmbeddedDocuments("Tile", tiles, { [MODULE_ID]: { moved: true } });
  }
}

export function registerGround() {
  const midi = globalThis.MidiQOL;
  midi.interactions.registerTargetKind(GROUND_KIND, { label: `${MODULE_ID}.Target.ground`, priority: 6, claim: ref => isGround(ref) ? ref : undefined });
  midi.interactions.locks.register(CONTAINER_LOCK, {
    kind: GROUND_KIND, holds: isGroundContainer, all: scene => scene.tiles.filter(isGroundContainer), source: tile => groundItem(tile)
  });
  midi.interactions.register(PICK_UP, {
    label: `${MODULE_ID}.Ground.pickUp`, hint: `${MODULE_ID}.Ground.pickUpHint`, icon: "fa-solid fa-hand", targets: GROUND_KIND,
    range: 5, sight: true, cost: { object: 1 }, priority: 30,
    relevant: ({ target }) => !!groundItem(target),
    run: async ({ subject, target }) => {
      const name = await asGM("pickUp", { subjectUuid: subject.uuid, tileUuid: target.uuid });
      if (!name) return false;
      await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ token: subject }), content: `<p>${t("Ground.pickedUp", { name: subject.name, item: name })}</p>` });
    }
  });
  midi.interactions.register(TAKE, {
    label: `${MODULE_ID}.Ground.take`, hint: `${MODULE_ID}.Ground.takeHint`, icon: "fa-solid fa-sack", targets: GROUND_KIND,
    range: 5, sight: true, cost: { object: 1 }, priority: 31,
    relevant: ({ target }) => isGroundContainer(target) && containerState(target) === "open",
    run: async ({ subject, target, options }) => {
      const container = groundItem(target);
      const choice = options.items !== undefined ? { itemIds: options.items, currency: options.currency ?? "all" }
        : await chooseToTake(t("Ground.takeTitle", { container: container.name }), await contentsOf(container), container.system.currency);
      if (!choice) return false;
      const taken = await asGM("takeFrom", { subjectUuid: subject.uuid, tileUuid: target.uuid, itemIds: choice.itemIds, currency: choice.currency });
      await reportTaken(subject, container.name, taken);
    }
  });
  registerGMHandler("drop", function (data) { return drop(data, requester(this)); });
  registerGMHandler("pickUp", function (data) { return pickUp(data, requester(this)); });
  registerGMHandler("takeFrom", function (data) { return takeFrom(data, requester(this)); });
  Hooks.on("dropCanvasData", (canvas, data) => onDropCanvasData(canvas, data));
  Hooks.on("renderItemSheet5e", onRenderItemSheet);
  Hooks.on("deleteTile", onDeleteTile);
  Hooks.on("deleteItem", onDeleteItem);
}
