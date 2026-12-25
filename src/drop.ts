import { MODULE_ID } from "./constants.js";
import { asGM, registerGMHandler } from "./socket.js";
import { itemPilesDrops } from "./providers/itemPiles.js";
import { drop, isGround } from "./ground.js";

/*
 * Dropping a creature's item onto the map, as midi's itemDrop service (a rule's `drop` action: Command, Fear) and the
 * shield drop: unequipped, then on the ground and out of its inventory (an Item Piles pile when
 * Item Piles handles drops, else the module's own ground item). Done by a GM: a spell makes a creature drop what it
 * holds whoever owns it (as midi's own GM updates do). It lands on a free square beside the creature (dropPoint), else in
 * its space. No token on a scene: midi's own letting go (unequipped).
 */

interface DropItemRequest { tokenUuid: string, itemUuid: string }
type Holder = { actor: Actor.Implementation, token?: TokenDocument.Implementation };

type Offset = { i: number, j: number };
const key = ({ i, j }: Offset) => `${i},${j}`;

/**
 * Where a creature's dropped item lands: a free square next to its space (no token in it, nothing on the ground there,
 * no wall between it and the creature when its scene is the one on the canvas), the one it faces first; else its own
 * space's centre. Gridless: its centre.
 */
export function dropPoint(token: TokenDocument.Implementation): { x: number, y: number } {
  const scene = token.parent!;
  const grid = scene.grid;
  const size = grid.size;
  const centre = { x: token._source.x + (token.width * size) / 2, y: token._source.y + (token.height * size) / 2 };
  if (grid.isGridless) return centre;
  const own = token.getOccupiedGridSpaceOffsets();
  if (!own.length) return centre;
  const taken = new Set(own.map(key));
  for (const other of scene.tokens) if (other !== token && !other.hidden) for (const o of other.getOccupiedGridSpaceOffsets()) taken.add(key(o));
  for (const tile of scene.tiles) if (isGround(tile)) taken.add(key(grid.getOffset({ x: tile.x, y: tile.y })));
  const around = new Map<string, Offset>();
  for (const o of own) for (const n of grid.getAdjacentOffsets({ i: o.i, j: o.j })) if (!taken.has(key(n))) around.set(key(n), n);
  const onCanvas = canvas?.scene === scene;
  const walled = (point: { x: number, y: number }) => onCanvas && !!CONFIG.Canvas.polygonBackends.move.testCollision(
    { ...centre, elevation: token.elevation } as never, { ...point, elevation: token.elevation } as never, { type: "move", mode: "any" } as never);
  // Foundry's rotation 0 faces down the screen; the squares nearest that way first
  const facing = Math.toRadians((token.rotation ?? 0) + 90);
  const turn = (p: { x: number, y: number }) => { const d = Math.abs(Math.atan2(p.y - centre.y, p.x - centre.x) - facing) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
  const free = [...around.values()].map(o => grid.getCenterPoint(o)).filter(p => !walled(p)).sort((a, b) => turn(a) - turn(b));
  return free[0] ?? centre;
}

/** On a GM: the item beside the token (dropPoint); the pile's or ground tile's uuid */
async function dropHere(token: TokenDocument.Implementation, item: Item.Implementation): Promise<string | undefined> {
  const scene = token.parent;
  if (!scene || item.parent !== token.actor) return undefined;
  const centre = dropPoint(token);
  if ((item.system as { equipped?: boolean }).equipped) await item.update({ "system.equipped": false } as never);
  if (itemPilesDrops()) {
    const api = (game as unknown as { itempiles: { API: { createItemPile(options: object): Promise<{ tokenUuid?: string } | undefined> } } }).itempiles.API;
    const data = item.toObject() as { _id?: string };
    delete data._id;
    const pile = await api.createItemPile({ position: scene.grid.getTopLeftPoint(centre), sceneId: scene.id, items: [data] });
    if (!pile?.tokenUuid) return undefined;
    await item.delete();
    return pile.tokenUuid;
  }
  return drop({ itemUuid: item.uuid ?? "", sceneId: scene.id!, x: centre.x, y: centre.y });
}

/** The creature's item dropped where it stands (by a GM); the pile's or ground tile's uuid */
export async function dropItem(token: TokenDocument.Implementation, item: Item.Implementation): Promise<string | undefined> {
  if (game.user.isGM) return dropHere(token, item);
  return asGM<string | undefined>("dropItem", { tokenUuid: token.uuid ?? "", itemUuid: item.uuid ?? "" } satisfies DropItemRequest);
}

export function registerItemDrop() {
  registerGMHandler("dropItem", async ({ tokenUuid, itemUuid }: DropItemRequest) => {
    const token = fromUuidSync(tokenUuid) as TokenDocument.Implementation | null;
    const item = fromUuidSync(itemUuid);
    return token && item instanceof Item ? dropHere(token, item) : undefined;
  }, { moves: true });
  MidiQOL.services.register("itemDrop", `${MODULE_ID}.ground`, {
    drop: async (items: Item.Implementation[], holder: Holder) => {
      if (!holder.token?.parent) return MidiQOL.items.letGo(items, holder);
      let all = true;
      for (const item of items) if (!await dropItem(holder.token, item)) all = false;
      return all;
    }
  }, { priority: 10, label: "Midi QOL World: on the ground" });
}
