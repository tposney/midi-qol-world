import { MODULE_ID, setting } from "../constants.js";
import { lockConfigParts, lockData, lockableFor, registerLockable, stateEvents, triggerTrap, type LockData, type LockState, type Side } from "./locks.js";
import { partPath } from "./record.js";
import { hasOwnProfile, registerObjectDefaults, woodenDefaults } from "./objects.js";
import { objectEntries, runObjectEvent } from "./behaviour.js";

/*
 * M8d (4): doors, locks and traps (user, 2026-11-23), with the Doors, locks and traps setting. Doors are the first
 * holder of the shared lock and trap model (locks.ts): the data is the wall's record (record.ts: its lock and trap parts),
 * edited in the wall's config; the state is the door's own (ds). Opening the door, however it is opened (an
 * generic action, the door control), sets off an armed trap on the creature that opened it, on the active GM.
 * A door's rules hear its lock events however its state changes: midi's generic actions raise them (marked midiEvents),
 * any other change (core's control, a macro, another module) raises them on the client of the user who made it.
 */

/** The update options midi's door changes carry: the creature that acted (a token uuid), and that the events are raised */
type DoorOptions = { midiOpener?: string, midiEvents?: boolean, midiPriorDs?: number };

export const DOOR_LOCK = `${MODULE_ID}.door`;
const STATES = () => CONST.WALL_DOOR_STATES;
const enabled = () => setting("doors") === true;
const isDoor = (wall: unknown): wall is WallDocument.Implementation => wall instanceof WallDocument && ((wall as WallDocument.Implementation).door ?? 0) > 0;

export function doorData(wall: WallDocument.Implementation): LockData {
  const def = lockableFor(DOOR_LOCK);
  return def ? lockData(def, wall) : {};
}

const DS_STATE = (ds: number | null | undefined): LockState => ds === STATES().OPEN ? "open" : ds === STATES().LOCKED ? "locked" : "closed";
const STATE_DS = (state: LockState) => state === "open" ? STATES().OPEN : state === "locked" ? STATES().LOCKED : STATES().CLOSED;

/** Who opened the door: the token the generic action named, else that user's token nearest the door within 10 ft */
function openerOf(wall: WallDocument.Implementation, userId: string, options: DoorOptions): TokenDocument.Implementation | undefined {
  if (options.midiOpener) return MidiQOL.tokenFor(options.midiOpener);
  const user = game.users?.get(userId);
  const scene = wall.parent;
  if (!user || !scene) return undefined;
  const [x0, y0, x1, y1] = wall.c;
  const mid = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const size = scene.grid.size;
  const near = scene.tokens.filter(t => !!t.actor && (user.isGM ? true : t.actor.testUserPermission(user, "OWNER")))
    .map(t => ({ t, d: Math.hypot(t._source.x + (t.width * size) / 2 - mid.x, t._source.y + (t.height * size) / 2 - mid.y) / size * scene.grid.distance }))
    .filter(e => e.d <= 10).sort((a, b) => a.d - b.d);
  return near[0]?.t as TokenDocument.Implementation | undefined;
}

/** A door's state changed by something other than midi's generic actions: its lock events, for who did it (none found, none raised) */
async function raiseDoorEvents(wall: WallDocument.Implementation, changes: { ds?: number }, options: DoorOptions, userId: string) {
  if (options.midiEvents || userId !== game.user?.id || changes.ds === undefined || options.midiPriorDs === undefined || !objectEntries(wall).length) return;
  const opener = openerOf(wall, userId, options);
  if (!opener?.actor) return;
  const from = DS_STATE(options.midiPriorDs);
  const to = DS_STATE(changes.ds);
  for (const event of stateEvents(from, to)) await runObjectEvent(event, wall as never, opener.actor as Actor.Implementation, { by: opener.uuid, from, to });
}

/** A door changed (any way): its events; opened, its armed trap goes off, on the active GM */
function onUpdateWall(wall: WallDocument.Implementation, changes: { ds?: number }, options: DoorOptions, userId: string) {
  if (!isDoor(wall)) return;
  void raiseDoorEvents(wall, changes, options, userId).catch(err => console.error(`${MODULE_ID} | door events`, err));
  if (!enabled() || !game.user?.isActiveGM || changes.ds !== STATES().OPEN) return;
  const trap = doorData(wall).trap;
  if (!trap || trap.disarmed) return;
  void triggerTrap(DOOR_LOCK, wall, openerOf(wall, userId, options)).catch(err => console.error(`${MODULE_ID} | door trap`, err));
}

/** Which side of a door's wall a token stands (its centre against the wall's line) */
function sideOf(wall: WallDocument.Implementation, token: TokenDocument.Implementation): Side | undefined {
  const scene = token.parent;
  if (!scene) return undefined;
  const size = scene.grid.size;
  const centre = token.object?.center ?? { x: token._source.x + (token.width * size) / 2, y: token._source.y + (token.height * size) / 2 };
  const [x0, y0, x1, y1] = wall.c;
  const cross = (x1 - x0) * (centre.y - y0) - (y1 - y0) * (centre.x - x0);
  return cross === 0 ? undefined : cross > 0 ? 1 : -1;
}

/** A door's two sides by compass: side 1 is the one the wall's normal (-dy, dx) points to, as sideOf's cross product */
function doorSides(wall: WallDocument.Implementation): { value: Side, label: string }[] {
  const [x0, y0, x1, y1] = wall.c;
  const compass = (x: number, y: number) => game.i18n.localize(`${MODULE_ID}.Lock.Side.${["e", "se", "s", "sw", "w", "nw", "n", "ne"][((Math.round(Math.atan2(y, x) / (Math.PI / 4)) % 8) + 8) % 8]}`);
  return [{ value: 1, label: compass(-(y1 - y0), x1 - x0) }, { value: -1, label: compass(y1 - y0, -(x1 - x0)) }];
}

const SPIKED = partPath("lock", "spiked");
const SPIKED_FROM = partPath("lock", "spikedFrom");

/** A spiked door doesn't open from its control, the GM's click too; the GM's Alt-click opens it, the spikes left in. Forcing it (the generic action) pulls them */
function onPreUpdateWall(wall: WallDocument.Implementation, changes: { ds?: number }, options: DoorOptions): boolean | void {
  // The state it changes from, for its events (this client's update only)
  if (changes.ds !== undefined && isDoor(wall)) options.midiPriorDs = wall.ds ?? STATES().CLOSED;
  // Unspiked (the GM's checkbox too): the side it was spiked from goes with the spikes
  if (foundry.utils.hasProperty(changes, SPIKED) && !foundry.utils.getProperty(changes, SPIKED) && !foundry.utils.hasProperty(changes, SPIKED_FROM)) {
    foundry.utils.setProperty(changes, SPIKED_FROM, null);
  }
  // Spiked as this update leaves it: one that pulls the spikes as it opens the door (broken at 0 HP) is not stopped by them
  const spiked = foundry.utils.hasProperty(changes, SPIKED) ? !!foundry.utils.getProperty(changes, SPIKED) : !!doorData(wall).spiked;
  if (!enabled() || options.midiOpener || changes.ds !== STATES().OPEN || !isDoor(wall) || !spiked) return;
  const gm = !!game.user?.isGM;
  if (gm && game.keyboard?.isModifierActive("ALT")) return;
  ui.notifications?.warn(game.i18n?.localize(`${MODULE_ID}.Lock.${gm ? "spikedShutGM" : "spikedShut"}`) ?? "Spiked shut");
  return false;
}

/** A door with no Breakable settings of its own: wood (2024 DMG, AC 15), the module's door hit points and damage threshold; opened at 0 HP */
function registerDoorDefaults() {
  registerObjectDefaults(`${MODULE_ID}.doors`, {
    applies: doc => enabled() && isDoor(doc) && Number(setting("doorHP")) > 0 && !hasOwnProfile(doc),
    profile: () => woodenDefaults("doorHP", "doorThreshold", setting("doorAtZero") === "unlock" ? "unlock" : "destroy")
  });
}

export function registerDoorGenericActions() {
  registerDoorDefaults();
  const door = (key: string) => `${MODULE_ID}.Door.${key}`;
  registerLockable(DOOR_LOCK, {
    kind: "door", holds: isDoor, enabled, triggersOnOpen: true, stateFields: ["ds"], spikes: true,
    side: (wall, token) => sideOf(wall as WallDocument.Implementation, token),
    sides: wall => doorSides(wall as WallDocument.Implementation),
    all: scene => scene.walls.contents.filter(isDoor),
    state: wall => DS_STATE((wall as WallDocument.Implementation).ds),
    stateChanges: (_wall, state) => ({ ds: STATE_DS(state) }),
    text: { open: door("open"), close: door("close"), unlock: door("unlock"), lock: door("lock"), pick: door("pick"), force: door("force"),
      findTrap: door("findTrap"), disarm: door("disarm"), trapFound: door("trapFound"), trapLabel: door("trapLabel"),
      spike: door("spike"), unspike: door("unspike"), spikedFromHere: door("spikedFromHere") }
  });
  Hooks.on("updateWall", (wall, changes, options, userId) => onUpdateWall(wall, changes as never, options as never, userId));
  Hooks.on("preUpdateWall", (wall, changes, options) => onPreUpdateWall(wall, changes as never, options as never));
  // The door's lock and trap: tabs in its Midi QOL settings
  const { registerPart, parts: ORDER } = MidiQOL.genericActions.config;
  const applies = (doc: unknown) => !!game.user?.isGM && enabled() && doc instanceof WallDocument && isDoor(doc);
  registerPart(`${DOOR_LOCK}.lock`, { order: ORDER.lock, applies, build: doc => lockConfigParts(DOOR_LOCK, doc)?.lock });
  registerPart(`${DOOR_LOCK}.trap`, { order: ORDER.trap, applies, build: doc => lockConfigParts(DOOR_LOCK, doc)?.trap });
}

