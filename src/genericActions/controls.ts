import type { GenericActionOffer, GenericActionResult, GenericActionTarget } from "@midi-qol/types";
import { genericActionsOn, MODULE_ID, setting } from "../constants.js";
import { DOOR_LOCK } from "./doors.js";
import { searchFlag, stillHidden } from "./hidden.js";
import { isWorldTargetable, toggleWorldTarget, worldTarget } from "./worldTarget.js";
import { groundItem, isGround } from "../ground.js";

/*
 * Using an object from the canvas: a control on each placeable the user's creature has a generic action for, as a door
 * has its control. A click does the one thing that can be done now, or asks which; a right click makes it the user's
 * world target. A door keeps core's control: a player's click on a locked door, or right click on any door, always asks.
 * The creature acting is the user's controlled token, else their character's.
 *   game.modules.get("midi-qol-world").api.use(tile);   // as the click
 * The GM has a control on every item on the ground, with or without a creature: dragged, it moves the item to the
 * square it is dropped on; clicked, Edit (the item's sheet) beside the creature's generic actions.
 */

const LAYER_NAME = "midiObjectControls";
const ICON = "icons/svg/lever.svg";
const COLLECTIONS = ["tiles", "regions", "lights", "sounds", "drawings", "notes"] as const;
type Point = { x: number, y: number };
type Control = PIXI.Container & { midiTarget: GenericActionTarget, midiCentre: Point };

const enabled = () => genericActionsOn();
const doorControlsInteract = () => enabled() && setting("doors") === true && setting("doorControls") === true;
const say = (key: string) => game.i18n?.localize(key) ?? key;

/** The creature the user acts with: the controlled token, else their character's on this scene */
export function actingToken(): TokenDocument.Implementation | undefined {
  const controlled = canvas?.tokens?.controlled[0]?.document;
  if (controlled) return controlled as TokenDocument.Implementation;
  const character = game.user?.character;
  return canvas?.scene?.tokens.find(t => !!character && t.actor === character) as TokenDocument.Implementation | undefined;
}

/** The list's own entry: target the object (world target), or stop targeting it */
export const TARGET_CHOICE = `${MODULE_ID}.target`;
const EDIT_CHOICE = `${MODULE_ID}.edit`;
/** The GM's ground item: its control moves it and edits it */
const gmGround = (doc: unknown) => !!game.user?.isGM && isGround(doc);
const editGround = (doc: unknown) => void groundItem(doc)?.sheet?.render(true);

/** Asks which of several: a button each (one not possible now is listed with its reason); Target for an object that can be one */
async function choose(offers: GenericActionOffer[], doc?: unknown): Promise<string | undefined> {
  const doable = offers.filter(o => !o.reason);
  const refused = offers.filter(o => o.reason);
  const escape = foundry.utils.escapeHTML;
  const content = refused.length ? `<ul class="midi-qol-faint">${refused.map(o => `<li>${escape(o.label)}: ${escape(o.reason!)}</li>`).join("")}</ul>` : "";
  const target = [...(isWorldTargetable(doc) ? [{ action: TARGET_CHOICE, label: say(`${MODULE_ID}.Use.${worldTarget() === doc ? "untarget" : "target"}`), icon: "fa-solid fa-crosshairs" }] : []),
    ...(gmGround(doc) ? [{ action: EDIT_CHOICE, label: say("SIDEBAR.Edit"), icon: "fa-solid fa-pen-to-square" }] : [])];
  if (!doable.length && !target.length) { ui.notifications?.warn(refused[0]?.reason ?? say("midi-qol.GenericActions.Reason.unknown")); return undefined; }
  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: say("midi-qol.GenericActions.Title") }, content, rejectClose: false,
    buttons: [...doable.map(o => ({ action: o.id, label: o.label, icon: o.icon })), ...target]
  } as never);
  return typeof picked === "string" ? picked : undefined;
}

/** The acting creature uses the object: the one thing it can do now, or the user's choice (ask: always the choice) */
export async function useObject(ref: unknown, subject = actingToken(), { ask = false }: { ask?: boolean } = {}): Promise<GenericActionResult | undefined> {
  // The GM with no creature acting: their ground item's sheet
  if (!subject && gmGround(ref)) { editGround(ref); return { done: true } as GenericActionResult; }
  if (!subject) { ui.notifications?.warn(say(`${MODULE_ID}.Use.noToken`)); return undefined; }
  const offers = MidiQOL.genericActions.available(subject, ref as never);
  const doable = offers.filter(o => !o.reason);
  const id = !ask && !gmGround(ref) && doable.length === 1 && offers.length === 1 ? doable[0].id : await choose(offers, ref);
  if (!id) return undefined;
  if (id === TARGET_CHOICE) { await toggleWorldTarget(ref as never); return { done: true } as GenericActionResult; }
  if (id === EDIT_CHOICE) { editGround(ref); return { done: true } as GenericActionResult; }
  const result = await MidiQOL.genericActions.run(id, subject, ref as never);
  if (!result.done && result.reason) ui.notifications?.warn(result.reason);
  return result;
}

/* The controls */

let layer: PIXI.Container | undefined;

/** Whether this user may know the object is there */
function known(doc: GenericActionTarget, subject: TokenDocument.Implementation): boolean {
  if (game.user?.isGM) return true;
  if ((doc as { hidden?: boolean }).hidden === true) return false;
  return !(typeof searchFlag(doc as never)?.dc === "number" && stillHidden(doc as never, subject.disposition));
}

const seen = (centre: Point) => !!game.user?.isGM || !canvas?.visibility?.tokenVision || !!canvas.visibility.testVisibility(centre as never, { tolerance: 2 } as never);

function control(doc: GenericActionTarget, centre: Point): Control {
  const s = canvas!.dimensions!.uiScale;
  const size = 32 * s;
  const icon = new PIXI.Container() as Control;
  icon.midiTarget = doc;
  icon.midiCentre = centre;
  const bg = icon.addChild(new PIXI.Graphics());
  bg.beginFill(0x000000, 0.5).drawRoundedRect(-2 * s, -2 * s, size + 4 * s, size + 4 * s, 5 * s).endFill();
  const sprite = icon.addChild(new PIXI.Sprite());
  sprite.width = sprite.height = size;
  sprite.alpha = 0.7;
  void foundry.canvas.loadTexture(ICON).then(texture => { if (!icon.destroyed && texture) { sprite.texture = texture as PIXI.Texture; sprite.width = sprite.height = size; } });
  const border = icon.addChild(new PIXI.Graphics());
  border.lineStyle(s, 0xff5500, 0.8).drawRoundedRect(-2 * s, -2 * s, size + 4 * s, size + 4 * s, 5 * s);
  border.visible = false;
  icon.position.set(centre.x - size / 2, centre.y - size / 2);
  icon.eventMode = "static";
  icon.interactiveChildren = false;
  icon.hitArea = new PIXI.Rectangle(-2 * s, -2 * s, size + 4 * s, size + 4 * s);
  icon.cursor = "pointer";
  icon.on("pointerover", () => { border.visible = true; sprite.alpha = 1; })
    .on("pointerout", () => { border.visible = false; sprite.alpha = 0.7; })
    .on("pointerdown", (event: PIXI.FederatedPointerEvent) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      if (gmGround(doc)) return dragGround(icon, doc as TileDocument.Implementation, event);
      void useObject(doc);
    })
    .on("rightdown", (event: PIXI.FederatedPointerEvent) => {
      event.stopPropagation();
      if (isWorldTargetable(doc)) void toggleWorldTarget(doc);
    });
  return icon;
}

/** The GM's drag of a ground item's control: moved to the square it is let go on; a click (no drag) is the control's click */
function dragGround(icon: Control, tile: TileDocument.Implementation, down: PIXI.FederatedPointerEvent) {
  const stage = canvas!.stage!;
  const start = down.getLocalPosition(stage);
  const from = { x: icon.position.x, y: icon.position.y };
  let moved = false;
  const move = (event: PIXI.FederatedPointerEvent) => {
    const at = event.getLocalPosition(stage);
    if (!moved && Math.hypot(at.x - start.x, at.y - start.y) < 8) return;
    moved = true;
    icon.position.set(from.x + at.x - start.x, from.y + at.y - start.y);
  };
  const up = (event: PIXI.FederatedPointerEvent) => {
    stage.off("pointermove", move);
    stage.off("pointerup", up);
    stage.off("pointerupoutside", up);
    if (!moved) return void useObject(tile);
    const at = event.getLocalPosition(stage);
    const centre = canvas!.grid!.getCenterPoint({ x: icon.midiCentre.x + at.x - start.x, y: icon.midiCentre.y + at.y - start.y });
    void tile.update({ x: centre.x, y: centre.y });
  };
  stage.on("pointermove", move);
  stage.on("pointerup", up);
  stage.on("pointerupoutside", up);
}

/** Redraws the controls: one on each placeable the acting creature has a generic action for (the token layer only) */
export function drawObjectControls(): number {
  if (!canvas?.ready || !canvas.interface) return 0;
  if (!layer || layer.destroyed || layer.parent !== canvas.interface) {
    layer = new PIXI.Container();
    layer.name = LAYER_NAME;
    layer.eventMode = "passive";
    canvas.interface.addChild(layer);
  }
  for (const child of layer.removeChildren()) child.destroy({ children: true });
  const onTokens = enabled() && !!canvas.tokens?.active;
  const subject = onTokens ? actingToken() : undefined;
  if (!onTokens || !canvas.scene || (!subject && !game.user?.isGM)) return 0;
  for (const name of COLLECTIONS) {
    for (const doc of canvas.scene[name].contents as unknown as GenericActionTarget[]) {
      const centre = (doc as { object?: { center?: Point } | null }).object?.center;
      const usable = !!subject && known(doc, subject) && MidiQOL.genericActions.has(subject, doc);
      if (!centre || (!usable && !gmGround(doc))) continue;
      const icon = layer.addChild(control(doc, { x: centre.x, y: centre.y }));
      icon.visible = seen(icon.midiCentre);
    }
  }
  return layer.children.length;
}

/** The drawn controls (tests, macros) */
export const objectControls = (): Control[] => (layer && !layer.destroyed ? layer.children as Control[] : []);

function refreshSeen() {
  for (const icon of objectControls()) icon.visible = seen(icon.midiCentre);
}

let pending: ReturnType<typeof setTimeout> | undefined;
const redraw = () => { clearTimeout(pending); pending = setTimeout(drawObjectControls, 50); };

/* Doors: core's control, with the list for what core's click doesn't do. With Door controls use the generic actions, a
 * player's click on an unlocked door is the creature's Open or Close (reach, cost, its trap, its events); with no
 * creature or no such generic action for it, the click is core's */

type DoorControl = { wall: { document: WallDocument.Implementation } };
function doorAsks(control: DoorControl): boolean {
  const subject = enabled() && !game.user?.isGM && !game.paused ? actingToken() : undefined;
  if (!subject || !MidiQOL.genericActions.has(subject, control.wall.document)) return false;
  void useObject(control.wall.document, subject, { ask: true });
  return true;
}
/** The click as the creature's Open or Close: true when midi handled it (done, or refused with its reason) */
function doorInteracts(control: DoorControl, event: PIXI.FederatedPointerEvent): boolean {
  const wall = control.wall.document;
  const states = CONST.WALL_DOOR_STATES;
  if (event.button !== 0 || wall.ds === states.LOCKED || !doorControlsInteract() || game.user?.isGM || game.paused || !game.user?.can("WALL_DOORS")) return false;
  const subject = actingToken();
  const id = `${DOOR_LOCK}.${wall.ds === states.OPEN ? "close" : "open"}`;
  const offer = subject ? MidiQOL.genericActions.available(subject, wall as never).find(o => o.id === id) : undefined;
  if (!subject || !offer) return false;
  event.stopPropagation();
  if (offer.reason) ui.notifications?.warn(offer.reason);
  else void MidiQOL.genericActions.run(id, subject, wall as never).then(result => { if (!result.done && result.reason) ui.notifications?.warn(result.reason); });
  return true;
}
function doorMouseDown(this: DoorControl, wrapped: (event: PIXI.FederatedPointerEvent) => unknown, event: PIXI.FederatedPointerEvent) {
  if (doorInteracts(this, event)) return false;
  const locked = event.button === 0 && this.wall.document.ds === CONST.WALL_DOOR_STATES.LOCKED;
  const result = wrapped(event);
  if (locked) doorAsks(this);
  return result;
}
function doorRightDown(this: DoorControl, wrapped: (event: PIXI.FederatedPointerEvent) => unknown, event: PIXI.FederatedPointerEvent) {
  const result = wrapped(event);
  doorAsks(this);
  return result;
}

export function setupObjectControls() {
  const { libWrapper } = globalThis as unknown as { libWrapper: { register(module: string, target: string, fn: unknown, type: string): void } };
  libWrapper.register(MODULE_ID, "foundry.canvas.containers.DoorControl.prototype._onMouseDown", doorMouseDown, "MIXED");
  libWrapper.register(MODULE_ID, "foundry.canvas.containers.DoorControl.prototype._onRightDown", doorRightDown, "WRAPPER");
  for (const hook of ["canvasReady", "controlToken", "activateCanvasLayer"]) Hooks.on(hook as never, redraw as never);
  Hooks.on("sightRefresh", refreshSeen);
  for (const type of ["Tile", "Region", "AmbientLight", "AmbientSound", "Drawing", "Note"]) {
    for (const event of ["create", "update", "delete"]) Hooks.on(`${event}${type}` as never, redraw as never);
  }
}
