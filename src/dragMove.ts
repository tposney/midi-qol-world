import { MODULE_ID } from "./constants.js";

/*
 * Dragging an item from one creature's sheet to another's moves it (a user setting, on by default), as dnd5e's Move key
 * (Shift) does: dnd5e creates the copy (a container with its contents), then deletes the original with its contents.
 * dnd5e's Copy key (Ctrl/Alt) still copies. Only an item kept as an item (physical: no spell scroll, no advancement)
 * that the user may delete (dnd5e deletes it on the user's client), onto a sheet that takes its type.
 */

type DragData = { type?: string, uuid?: string };
type DropSheet = { inventorySource?: Actor.Implementation, constructor: { unsupportedItemTypes?: Set<string> } };

function movesByDefault(sheet: DropSheet, data: DragData | undefined): boolean {
  if (data?.type !== "Item" || !data.uuid || !game.settings.get(MODULE_ID, "dragMovesItems")) return false;
  const item = fromUuidSync(data.uuid, { strict: false });
  if (!(item instanceof Item) || !(item.parent instanceof Actor) || item.pack || item.parent === sheet.inventorySource) return false;
  if (!item.isOwner || !("quantity" in (item.system as object))) return false;
  return !sheet.constructor.unsupportedItemTypes?.has(item.type);
}

export function registerDragMove() {
  const { libWrapper } = globalThis as unknown as { libWrapper: { register(module: string, target: string, fn: unknown, type: string): void } };
  libWrapper.register(MODULE_ID, "dnd5e.applications.actor.BaseActorSheet.prototype._defaultDropBehavior",
    function (this: DropSheet, wrapped: (event: DragEvent, data?: DragData) => string, event: DragEvent, data?: DragData) {
      const behavior = wrapped(event, data);
      return behavior === "copy" && movesByDefault(this, data) ? "move" : behavior;
    }, "WRAPPER");
}
