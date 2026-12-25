import { MODULE_ID, setting, t } from "./constants.js";
import { itemPilesDrops } from "./providers/itemPiles.js";
import { asGM, registerGMHandler, requester, type SocketContext } from "./socket.js";
import { lockConfigParts, lockableFor, lockState, registerLockable } from "./genericActions/locks.js";
import { hasOwnProfile, registerObjectDefaults, registerProfileHolder, woodenDefaults } from "./genericActions/objects.js";
import { partOf } from "./genericActions/record.js";
import { chooseToTake, moveCurrency, moveItems, reportTaken } from "./transfer.js";
import type { Coins, ItemClass5e, PhysicalSystem, Taken } from "./types.js";

interface DropRequest { itemUuid: string; sceneId: string; x: number; y: number }
interface PickUpRequest { subjectUuid: string; tileUuid: string }
interface TakeFromRequest extends PickUpRequest { itemIds: string[] | "all"; currency: Coins | "all" }
/** What is dropped on the canvas (dropCanvasData) */
interface DropData { type?: string; uuid?: string; x: number; y: number }
/** Marks a tile deletion whose item stays (it is being moved) */
type DeleteOptions = { [MODULE_ID]?: { moved?: boolean } };
type Flagged = { flags?: { [MODULE_ID]?: { item?: string } } };

/*
 * Items on the ground (plan ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md, 4c and section 14), when
 * Item Piles isn't active: an item dropped on the map is a dnd5e item in the world's Items (a container with its
 * contents, as on a character) and a tile pointing at it; no actor. A creature picks it up (the free object
 * generic action); a container is one of midi's lock holders with its lock and trap on the item (so they travel with it),
 * opened, picked, forced or searched like a door, and once open its contents and coins are taken from it. With Item
 * Piles active, Item Piles handles drops and piles; nothing here is registered for drops.
 */

export const GROUND_KIND = `${MODULE_ID}.ground`;
export const CONTAINER_LOCK = `${MODULE_ID}.container`;
const PICK_UP = `${MODULE_ID}.pickUp`;
const TAKE = `${MODULE_ID}.take`;
const FOLDER_FLAG = "groundFolder";

const tileFlag = (tile: unknown) => (tile as Flagged | null | undefined)?.flags?.[MODULE_ID]?.item;
const physical = (item: Item.Implementation) => item.system as unknown as PhysicalSystem;
/** The token (or whatever has an actor) a uuid names */
const subjectOf = (uuid: string) => fromUuidSync(uuid) as unknown as { actor?: Actor.Implementation | null } | null;
export const isGround = (doc: unknown): doc is TileDocument.Implementation => doc instanceof TileDocument && !!tileFlag(doc);
/** The world item a ground tile stands for (none when it is gone) */
export const groundItem = (tile: unknown): Item.Implementation | undefined => { const item = tileFlag(tile) ? fromUuidSync(tileFlag(tile)) : null; return item instanceof Item ? item : undefined; };
export const isGroundContainer = (doc: unknown): doc is TileDocument.Implementation => isGround(doc) && (groundItem(doc)?.type as string) === "container";
const containerState = (tile: TileDocument.Implementation) => { const def = lockableFor(CONTAINER_LOCK); return def ? lockState(def, tile) : "closed"; };

/** The world's folder for items on the ground (made once, GM) */
async function groundFolder(): Promise<Folder.Implementation | undefined> {
  const existing = game.folders.find(f => f.type === "Item" && !!f.getFlag(MODULE_ID, FOLDER_FLAG));
  if (existing) return existing;
  return Folder.create({ name: t("Ground.folder"), type: "Item", flags: { [MODULE_ID]: { [FOLDER_FLAG]: true } } } as never) as Promise<Folder.Implementation | undefined>;
}

/**
 * The drop, on the GM: the item (from an actor: moved off it; from the sidebar or a compendium: a copy) into the world's
 * Items and a tile for it at the point (its grid square's centre). Returns the tile's uuid.
 */
export async function drop({ itemUuid, sceneId, x, y }: DropRequest, user: User.Implementation = game.user): Promise<string | undefined> {
  const item = await fromUuid(itemUuid);
  const scene = game.scenes.get(sceneId);
  // Only physical items (they have a quantity): not a spell or a feature
  if (!(item instanceof Item) || !scene || !("quantity" in item.system)) return undefined;
  const owner = item.parent;
  if (owner ? !owner.testUserPermission(user, "OWNER") : !user.isGM) return undefined;
  const folder = (await groundFolder())?.id as string | undefined;
  let placed;
  if (owner) [placed] = await moveItems([item], null, { folder });
  else {
    const data = await (CONFIG.Item.documentClass as unknown as ItemClass5e).createWithContents([item]) ?? [];
    for (const entry of data) entry.folder = folder;
    const created = await CONFIG.Item.documentClass.createDocuments(data as never, { keepId: true }) as Item.Implementation[];
    placed = created.find(entry => !physical(entry).container);
  }
  if (!placed) return undefined;
  const size = scene.grid.size;
  const centre = scene.grid.getCenterPoint({ x, y });
  const [tile] = await scene.createEmbeddedDocuments("Tile", [{
    x: centre.x, y: centre.y, width: size, height: size, texture: { src: placed.img },
    flags: { [MODULE_ID]: { item: placed.uuid } }
  } as never]);
  return tile?.uuid;
}

const owns = (user: User.Implementation, tokenUuid: string) => !!subjectOf(tokenUuid)?.actor?.testUserPermission(user, "OWNER");

/** Pick up, on the GM: the item (a container with its contents) onto the creature; the tile goes */
async function pickUp({ subjectUuid, tileUuid }: PickUpRequest, user: User.Implementation) {
  const subject = subjectOf(subjectUuid);
  const tile = fromUuidSync(tileUuid) as TileDocument.Implementation | null;
  const item = groundItem(tile);
  if (!subject?.actor || !item || !owns(user, subjectUuid)) return undefined;
  // The tile first (marked moved, so its item stays for the move); the item's deletion then finds no tile to remove
  await tile!.delete({ [MODULE_ID]: { moved: true } } as never);
  await moveItems([item], subject.actor);
  return item.name;
}

/** The container's contents now (world items whose container is it) */
async function contentsOf(container: Item.Implementation): Promise<Item.Implementation[]> {
  const contents = await physical(container).contents;
  return contents ? [...contents] : [];
}

/** Take from an open container, on the GM: the chosen contents and coins onto the creature */
async function takeFrom({ subjectUuid, tileUuid, itemIds, currency }: TakeFromRequest, user: User.Implementation): Promise<Taken> {
  const subject = subjectOf(subjectUuid);
  const tile = fromUuidSync(tileUuid) as TileDocument.Implementation | null;
  const container = groundItem(tile);
  if (!subject?.actor || (container?.type as string) !== "container" || !owns(user, subjectUuid) || containerState(tile!) !== "open") return { items: [], currency: {} };
  const contents = await contentsOf(container!);
  const items = itemIds === "all" ? contents : contents.filter(item => itemIds.includes(item.id as string));
  await moveItems(items, subject.actor);
  const coins = await moveCurrency(container!, subject.actor, currency);
  return { items: items.map(item => item.name), currency: coins };
}

/** Item Piles not active, a drop on the map off any token: the module's; otherwise left to others */
export function onDropCanvasData(canvas: foundry.canvas.Canvas, data: DropData, { itemPiles = itemPilesDrops() }: { itemPiles?: boolean } = {}) {
  if (data?.type !== "Item" || !data.uuid || itemPiles) return true;
  if (game.modules.get("midi-qol")?.active && game.settings.get("midi-qol", "DragDropTarget")) return true;
  if (canvas.tokens!.placeables.some(token => token.bounds?.contains(data.x, data.y))) return true;
  void asGM("drop", { itemUuid: data.uuid, sceneId: canvas.scene!.id, x: data.x, y: data.y });
  return false;
}

/** Cleanup (the active GM): a ground tile deleted takes its item (and contents) with it, and the other way round */
async function onDeleteTile(tile: TileDocument.Implementation, options?: DeleteOptions) {
  if (!game.users.activeGM?.isSelf || !isGround(tile) || options?.[MODULE_ID]?.moved) return;
  const item = groundItem(tile);
  if (item && !item.parent) await item.delete({ deleteContents: true } as never);
}
async function onDeleteItem(item: Item.Implementation) {
  if (!game.users.activeGM?.isSelf || item.parent) return;
  for (const scene of game.scenes) {
    const tiles = scene.tiles.filter(tile => tileFlag(tile) === item.uuid).map(tile => tile.id as string);
    if (tiles.length) await scene.deleteEmbeddedDocuments("Tile", tiles, { [MODULE_ID]: { moved: true } } as never);
  }
}

export function registerGround() {
  const midi = globalThis.MidiQOL;
  midi.genericActions.registerTargetKind(GROUND_KIND, { label: `${MODULE_ID}.Target.ground`, priority: 6, claim: ref => isGround(ref) ? ref : undefined });
  registerLockable(CONTAINER_LOCK, {
    kind: GROUND_KIND, holds: isGroundContainer, all: scene => scene.tiles.filter(isGroundContainer), source: tile => groundItem(tile)
  });
  midi.genericActions.register(PICK_UP, {
    label: `${MODULE_ID}.Ground.pickUp`, hint: `${MODULE_ID}.Ground.pickUpHint`, icon: "fa-solid fa-hand", targets: GROUND_KIND,
    range: 5, sight: true, cost: { object: 1 }, priority: 30,
    relevant: ({ target }) => !!groundItem(target),
    run: async ({ subject, target }) => {
      const name = await asGM<string | undefined>("pickUp", { subjectUuid: subject.uuid, tileUuid: target!.uuid });
      if (!name) return false;
      await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ token: subject as TokenDocument.Stored }), content: `<p>${t("Ground.pickedUp", { name: subject.name, item: name })}</p>` });
    }
  });
  midi.genericActions.register(TAKE, {
    label: `${MODULE_ID}.Ground.take`, hint: `${MODULE_ID}.Ground.takeHint`, icon: "fa-solid fa-sack", targets: GROUND_KIND,
    range: 5, sight: true, cost: { object: 1 }, priority: 31,
    relevant: ({ target }) => isGroundContainer(target) && containerState(target) === "open",
    run: async ({ subject, target, options }) => {
      const container = groundItem(target)!;
      const contents = async () => ({ items: await contentsOf(container), currency: physical(container).currency });
      const choice = options.items !== undefined ? { itemIds: options.items as string[] | "all", currency: (options.currency ?? "all") as Coins | "all" }
        : await chooseToTake(t("Ground.takeTitle", { container: container.name }), { ...await contents(), now: contents });
      if (!choice) return false;
      const taken = await asGM<Taken>("takeFrom", { subjectUuid: subject.uuid, tileUuid: target!.uuid, itemIds: choice.itemIds, currency: choice.currency });
      await reportTaken(subject, container.name, taken);
    }
  });
  registerGMHandler("drop", function (this: SocketContext, data: DropRequest) { return drop(data, requester(this)); }, { moves: true });
  registerGMHandler("pickUp", function (this: SocketContext, data: PickUpRequest) { return pickUp(data, requester(this)); }, { moves: true });
  registerGMHandler("takeFrom", function (this: SocketContext, data: TakeFromRequest) { return takeFrom(data, requester(this)); }, { moves: true });
  Hooks.on("dropCanvasData", (canvas, data) => onDropCanvasData(canvas, data));
  // A container's lock and trap: tabs in its Midi QOL settings
  const { registerPart, parts: ORDER } = MidiQOL.genericActions.config;
  const applies = (doc: unknown) => !!game.user?.isGM && doc instanceof Item && (doc.type as string) === "container";
  registerPart(`${CONTAINER_LOCK}.lock`, { order: ORDER.lock, applies, build: doc => lockConfigParts(CONTAINER_LOCK, doc)?.lock });
  registerPart(`${CONTAINER_LOCK}.trap`, { order: ORDER.trap, applies, build: doc => lockConfigParts(CONTAINER_LOCK, doc)?.trap });
  // A container's rules (and its activities' and effects') are the GM's, as its lock and trap are: a player carrying
  // it must not read or change what happens when it is opened, whatever the world lets players edit
  const ofContainer = (doc: object): boolean => (doc instanceof Item && (doc.type as string) === "container")
    || (doc instanceof ActiveEffect && !!doc.parent && ofContainer(doc.parent))
    || ("item" in doc && !!doc.item && typeof doc.item === "object" && ofContainer(doc.item));
  MidiQOL.entries.restrictEditing(`${MODULE_ID}.containers`, doc => ofContainer(doc) ? false : undefined);
  // A ground tile's Breakable record is its item's (it travels with it, as its lock does)
  registerProfileHolder(`${MODULE_ID}.ground`, doc => isGround(doc) ? groundItem(doc) as foundry.abstract.Document.Any | undefined : undefined);
  // A container with a lock (a chest) with no Breakable settings of its own: a wooden one, the container settings
  registerObjectDefaults(`${MODULE_ID}.containers`, {
    applies: doc => isGroundContainer(doc) && Number(setting("containerHP")) > 0 && Object.keys(partOf<object>(groundItem(doc), "lock") ?? {}).length > 0 && !hasOwnProfile(doc),
    profile: () => woodenDefaults("containerHP", "containerThreshold", "open")
  });
  // The same on the container's ground tile: its lock is the item's, saved there
  const onTile = (doc: unknown) => !!game.user?.isGM && isGroundContainer(doc);
  const tilePart = (doc: unknown, which: "lock" | "trap") => {
    const part = lockConfigParts(CONTAINER_LOCK, doc)?.[which];
    const item = groundItem(doc);
    return part && item ? { ...part, document: item as foundry.abstract.Document.Any } : undefined;
  };
  registerPart(`${CONTAINER_LOCK}.tileLock`, { order: ORDER.lock, applies: onTile, build: doc => tilePart(doc, "lock") });
  registerPart(`${CONTAINER_LOCK}.tileTrap`, { order: ORDER.trap, applies: onTile, build: doc => tilePart(doc, "trap") });
  Hooks.on("deleteTile", (tile, options) => onDeleteTile(tile, options as DeleteOptions));
  Hooks.on("deleteItem", onDeleteItem);
}
