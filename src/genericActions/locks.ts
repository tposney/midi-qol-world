import type { ConfigPart, GenericActionContext, GenericActionDefinition, GenericActionTarget, GenericActionTargetKind, SearchablesContributor } from "@midi-qol/types";
import { MODULE_ID, setting } from "../constants.js";
import { asGM, registerGMHandler } from "../socket.js";
import { inParts, partOf, partPath } from "./record.js";
import { ensureTrapActor, trapActor, trapCopiesOf } from "./traps.js";
import { LOCK_EVENTS, runObjectEvent } from "./behaviour.js";
import { keyPicker, masterKeys } from "./keys.js";
import { keyList } from "../logic.js";
import { TRAP_BANDS, trapActivityFor } from "../logic.js";

/*
 * M9 stage 1 (plan ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md, 3d): locks and traps as one model
 * any lockable thing carries. Its data is two parts of the holder's record (record.ts): lock (lockDC: thieves' tools to
 * pick it; forceDC: Athletics to force it, breaking the lock; key: its keys, each a key item's identifier or name (keys.ts); the master keys of where it is open it too) and trap (findDC,
 * disarmDC, its item, resets); its state (open, closed, locked) is the holder's own (a door's ds) or the lock part's
 * `state`. Each holder gets
 * the same generic actions (`<prefix>.open/close/unlock/lock/pick/force/findTrap/disarm`), rolls, messages, config fields
 * and Search contributor (its armed traps). Doors are one holder (doors.ts); a module's chest another:
 *   game.modules.get("midi-qol-world").api.locks.register("my-module.chest", { kind: "my-module.chest",
 *     holds: doc => ..., all: scene => scene.tiles.filter(...) });
 * Opening an armed holder sets its trap off on the opener; so does failing a disarm by 5 or more. With the Jam locks
 * setting a pick failing by 5 or more jams the lock (`jammed`): no more picking until it is forced or repaired.
 */

export interface Trap {
  findDC?: number; disarmDC?: number;
  /** What it does: an item's uuid (a feature with a save, damage or attack activity), used on whoever sets it off */
  item?: string;
  resets?: boolean;
  /** What sets it off: opening (default), or opening and tampering (a failed pick or force) */
  trigger?: TrapTrigger;
  /** The level its item's bands are picked for (1, 5, 11, 17); unset, the level of the creature that sets it off */
  band?: number;
  /** Dispositions that have found it */
  found?: number[];
  disarmed?: boolean;
  /** The GM's notes: whispered to the GM when it is found or goes off */
  notes?: string;
}
export type LockState = "open" | "closed" | "locked";
/** Which side of a holder with sides a creature is on (a door: of its wall's line) */
export type Side = 1 | -1;
export type TrapTrigger = "open" | "tamper";
export const TRAP_TRIGGERS: readonly TrapTrigger[] = ["open", "tamper"];
/**
 * spiked: held shut (iron spikes a creature drove in, or a bar the GM set); it won't open until forced (its Force DC + 5), which pulls the spikes. spikedFrom: the side it was spiked from (a holder with sides: a door's wall), where a creature can
 * pull the spikes out without a roll; none (the GM's checkbox), it has to be forced from either side
 */
export interface LockData { lockDC?: number, forceDC?: number, key?: string | string[], broken?: boolean, spiked?: boolean, spikedFrom?: Side | null, jammed?: boolean, state?: LockState, trap?: Trap,
  /** Who has tried what (actor uuids by action): with the One attempt rule each gets one try at each */
  tried?: Partial<Record<TriedAction, string[]>> }

/** The attempts that are tracked: a roll each, made once per character with the One attempt rule */
export const TRIED_ACTIONS = ["pick", "force", "findTrap", "disarm"] as const;
export type TriedAction = typeof TRIED_ACTIONS[number];
const isTried = (id: string): id is TriedAction => (TRIED_ACTIONS as readonly string[]).includes(id);
/** The One attempt setting. Off, no limit on tries */
const oneAttempt = () => setting("oneAttempt") === true;
const jamLocks = () => setting("jamLocks") === true;
/** The changes that forget the attempts (all, or some actions') */
export const clearTried = (actions: readonly TriedAction[] = TRIED_ACTIONS) => Object.fromEntries(actions.map(action => [LOCK(`tried.${action}`), []]));

export const LOCK_ACTIONS = ["open", "close", "unlock", "lock", "pick", "force", "findTrap", "disarm", "spike", "unspike"] as const;
export type LockAction = typeof LOCK_ACTIONS[number];
type LockText = LockAction | "trapFound" | "trapLabel" | "spikedFromHere";

export interface LockableDefinition {
  /** The generic action target kind it is (registerTargetKind) */
  kind: GenericActionTargetKind;
  /** The document carrying the record when it isn't the placeable (a chest token's container item: dropped on the map,
   * the item brings its lock and trap); default the placeable */
  source?(target: GenericActionTarget): foundry.abstract.Document.Any | undefined;
  /** Whether this document is one (a door, not a plain wall) */
  holds(doc: unknown): boolean;
  /** Its holders on a scene (Search finds their traps) */
  all(scene: Scene.Implementation): GenericActionTarget[];
  /** Its own state (a door's ds); default the lock part's `state`, closed when unset */
  state?(target: GenericActionTarget): LockState;
  /** The changes that put it in a state (a door's ds); default the lock part's `state` */
  stateChanges?(target: GenericActionTarget, state: LockState): Record<string, unknown>;
  /** Top-level fields of its state a player's change may set through the GM ("ds"); its lock and trap parts always may */
  stateFields?: string[];
  /** It sets its own trap off when it opens, however it is opened (doors: the door control too) */
  triggersOnOpen?: boolean;
  /** It can be spiked shut with iron spikes (doors) */
  spikes?: boolean;
  /** The side of it a creature is on (a door: of its wall), for spikes pulled from the side they were driven in from */
  side?(target: GenericActionTarget, subject: TokenDocument.Implementation): Side | undefined;
  /** Its two sides named for the GM (a door: by compass), who chooses the one it is barred or spiked from */
  sides?(target: GenericActionTarget): { value: Side, label: string }[];
  /** Whether it is in use (doors: the Doors and object interactions setting) */
  enabled?(): boolean;
  /** Lang keys replacing the generic labels and messages ("Open the door") */
  text?: Partial<Record<LockText, string>>;
  /** Listing order of its generic actions (each action below the one before) */
  priority?: number;
}

const lockables = new Map<string, LockableDefinition>();
const say = (key: string, data?: Record<string, string>) => (data ? game.i18n?.format(key, data) : game.i18n?.localize(key)) ?? key;
const lockKey = (key: string) => `${MODULE_ID}.Lock.${key}`;
const textKey = (def: LockableDefinition, key: LockText) => def.text?.[key] ?? lockKey(key);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const enabledFor = (def: LockableDefinition) => def.enabled?.() ?? true;

export function lockableFor(prefix: string): LockableDefinition | undefined {
  return lockables.get(prefix);
}

/** The lock holder this document is (its prefix), if any */
export function lockableOf(doc: unknown): string | undefined {
  for (const [prefix, def] of lockables) if (def.holds(doc)) return prefix;
  return undefined;
}

const sourceOf = (def: LockableDefinition, target: unknown): unknown => def.source?.(target as GenericActionTarget) ?? target;
/** Whether a stored trap part is a trap: something of it set beyond the form's defaults (a DC, an effect, notes, a
 * band, going off when tampered with). A part saved with only defaults (the window saved with the tab untouched) isn't */
export function trapIsSet(trap: Trap | undefined): boolean {
  return !!trap && (num(trap.findDC) !== undefined || num(trap.disarmDC) !== undefined || !!trap.item || !!trap.notes || num(trap.band) !== undefined || trap.trigger === "tamper");
}

/** The holder's lock part, with its trap part as `trap` (only when it is a trap: trapIsSet) */
export function lockData(def: LockableDefinition, target: unknown): LockData {
  const source = sourceOf(def, target);
  const stored = partOf<Trap>(source, "trap");
  const trap = stored && trapIsSet(stored) ? stored : undefined;
  return { ...(partOf<LockData>(source, "lock") ?? {}), ...(trap ? { trap } : {}) };
}
export function lockState(def: LockableDefinition, target: GenericActionTarget): LockState {
  return def.state?.(target) ?? lockData(def, target).state ?? "closed";
}
const stateChanges = (def: LockableDefinition, target: GenericActionTarget, state: LockState) =>
  def.stateChanges?.(target, state) ?? { [LOCK("state")]: state };

type Updatable = { uuid: string, canUserModify(user: User, action: "update", data?: object): boolean, update(changes: object, options?: object): Promise<unknown> };
const LOCK = (field: string) => partPath("lock", field);
const TRAP = (field: string) => partPath("trap", field);
const isData = (key: string) => inParts(key, ["lock", "trap"]);

/** A holder's state or data changed (the data on its source), by the GM when this user can't (the updateLockable handler allows only those) */
export async function updateLockable(prefix: string, target: GenericActionTarget, changes: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const def = lockables.get(prefix);
  const doc = target as unknown as Updatable;
  if (!def) return;
  const applied = applyLockChanges(def, doc, changes, options, true);
  if (applied) await applied;
  else await asGM("updateLockable", { prefix, uuid: doc.uuid, changes, options });
}

/** Applies the changes this user may make (the holder's state fields on it, its data on the source); false if it may not.
 * The user makes what core lets them (a player opening an unlocked door), so the update is theirs as with core's control */
function applyLockChanges(def: LockableDefinition, target: Updatable, changes: Record<string, unknown>, options: Record<string, unknown>, ownerOnly: boolean): Promise<unknown> | false {
  const source = sourceOf(def, target) as Updatable;
  const fields = def.stateFields ?? [];
  const own = Object.fromEntries(Object.entries(changes).filter(([key]) => fields.includes(key) || (source === target && isData(key))));
  const data = source === target ? {} : Object.fromEntries(Object.entries(changes).filter(([key]) => isData(key)));
  const docs = [[target, own], [source, data]].filter(([, c]) => Object.keys(c as object).length) as [Updatable, object][];
  if (ownerOnly && docs.some(([doc, c]) => !doc.canUserModify(game.user!, "update", c))) return false;
  return Promise.all(docs.map(([doc, c]) => doc.update(c, options)));
}

/** The updateLockable handler: only a holder's state fields and data */
export async function gmUpdateLockable(prefix: string, doc: unknown, changes: Record<string, unknown>, options: Record<string, unknown>) {
  const def = lockables.get(prefix);
  if (!def || !def.holds(doc)) return;
  await applyLockChanges(def, doc as Updatable, changes, options, false);
}

type CheckRoll = { total?: number } | undefined;
async function skill(context: GenericActionContext, skillId: string, target?: number): Promise<CheckRoll> {
  const actor = context.subject.actor as unknown as { rollSkill(config: object, dialog?: object): Promise<CheckRoll[] | null> };
  return (await actor.rollSkill({ skill: skillId, ...(target ? { target } : {}) }))?.[0];
}
/** The changes that pull a holder's spikes */
const UNSPIKED = { [partPath("lock", "spiked")]: false, [partPath("lock", "spikedFrom")]: null };
/** A default DC from the module's settings (0 or less: none) */
const defaultDC = (key: "defaultForceDC" | "defaultLockDC") => { const dc = Number(setting(key)); return dc > 0 ? dc : undefined; };
/** The DC to force it open: its own Force DC, else the default; + 5 when spiked */
function forceDC(data: LockData): number | undefined {
  const dc = num(data.forceDC) ?? defaultDC("defaultForceDC");
  return dc === undefined ? undefined : dc + (data.spiked ? 5 : 0);
}
/** The DC to pick it: its own, else the default */
const lockDC = (data: LockData) => num(data.lockDC) ?? defaultDC("defaultLockDC");
const quantityOf = (item: Item.Implementation) => Number((item.system as { quantity?: number }).quantity) || 0;
/** The creature's iron spikes, one at least (dnd5e's Spikes, Iron: identifier spikes-iron, else by name) */
function spikesOf(actor: Actor.Implementation | null | undefined): Item.Implementation | undefined {
  const named = (i: Item.Implementation) => (i.system as { identifier?: string }).identifier === "spikes-iron" || /^(spikes, iron|iron spikes?)$/i.test(i.name ?? "");
  return (actor?.items.find(i => named(i as Item.Implementation) && quantityOf(i as Item.Implementation) > 0) ?? undefined) as Item.Implementation | undefined;
}

function thievesTools(actor: Actor.Implementation | null | undefined): Item.Implementation | undefined {
  return actor?.items.find(i => (i.type as string) === "tool" && (i.system as { type?: { baseItem?: string } }).type?.baseItem === "thief");
}
/** Proficient with thieves' tools (the creature's tool proficiency, carried or not) */
function toolsProficient(actor: Actor.Implementation | null | undefined): boolean {
  const tools = (actor?.system as { tools?: Record<string, { value?: number }> } | undefined)?.tools;
  return (Number(tools?.thief?.value) || 0) > 0;
}
/** Can try a thieves' tools check: carrying them, or proficient with them (at disadvantage) */
const canUseTools = (actor: Actor.Implementation | null | undefined) => !!thievesTools(actor) || toolsProficient(actor);
/**
 * A thieves' tools check: with the creature's tools; without them, one proficient with them rolls with disadvantage
 * (no tools and no proficiency: no roll)
 */
async function tools(context: GenericActionContext, target?: number): Promise<CheckRoll> {
  const item = thievesTools(context.subject.actor);
  if (!item) {
    if (!toolsProficient(context.subject.actor)) return undefined;
    const actor = context.subject.actor as unknown as { rollToolCheck(config: object, dialog?: object): Promise<CheckRoll[] | null> };
    return (await actor.rollToolCheck({ tool: "thief", ability: "dex", disadvantage: true, ...(target ? { target } : {}) }))?.[0];
  }
  const system = item.system as { ability?: string, bonus?: string, prof?: unknown };
  const actor = context.subject.actor as unknown as { rollToolCheck(config: object, dialog?: object): Promise<CheckRoll[] | null> };
  return (await actor.rollToolCheck({ ability: system.ability, bonus: system.bonus, prof: system.prof, item, tool: "thief", ...(target ? { target } : {}) }))?.[0];
}
/** Whether the creature carries one of the keys (each an item's identifier or name), loose or in a container it carries */
function hasKey(actor: Actor.Implementation | null | undefined, keys: readonly string[]): boolean {
  const wanted = new Set(keys);
  if (!actor || !wanted.size) return false;
  return actor.items.some(i => wanted.has(((i.system as { identifier?: string }).identifier ?? "").toLowerCase()) || wanted.has(i.name.trim().toLowerCase()));
}

/** The trap's notes, whispered to the GM (found, set off) */
async function whisperNotes(trap: Trap | undefined, key: "notesFound" | "notesTriggered", name: string) {
  const notes = trap?.notes?.trim();
  if (!notes) return;
  await ChatMessage.create({ whisper: game.users!.filter(u => u.isGM).map(u => u.id!),
    content: `<p>${say(lockKey(key), { name })}</p><p>${foundry.utils.escapeHTML(notes)}</p>` });
}

/**
 * A trap's item: by its uuid; one on a traps actor that is gone (rebuilt), the current traps actor's item with that id
 * (its own traps keep fixed ids)
 */
export function trapItem(uuid: string | undefined): Item.Implementation | undefined {
  if (!uuid) return undefined;
  const found = fromUuidSync(uuid);
  if (found instanceof Item) return found as Item.Implementation;
  const parts = foundry.utils.parseUuid(uuid) as { embedded?: string[], primaryType?: string } | undefined;
  const [kind, id] = parts?.embedded ?? [];
  if (parts?.primaryType !== "Actor" || kind !== "Item" || !id) return undefined;
  return trapActor()?.items.get(id) as Item.Implementation | undefined;
}

/** The holder's trap goes off on the creature: its item's activity used on it (a TrapWorkflow, on the GM), once unless it resets */
export async function triggerTrap(prefix: string, target: GenericActionTarget, token: TokenDocument.Implementation | undefined) {
  const def = lockables.get(prefix);
  const trap = def && lockData(def, target).trap;
  if (!def || !trap || trap.disarmed) return;
  // Its item gone: the GM told, the trap not spent (a compendium's item is checked when it is used)
  if (trap.item && !trap.item.startsWith("Compendium.") && !trapItem(trap.item)) {
    await ChatMessage.create({ whisper: game.users!.filter(u => u.isGM).map(u => u.id!),
      content: `<p>${say(lockKey("trapItemMissing"), { name: (target as { name?: string }).name || say(textKey(def, "trapLabel")), item: trap.item })}</p>` });
    return;
  }
  await whisperNotes(trap, "notesTriggered", token?.name ?? "");
  if (!trap.resets) await updateLockable(prefix, target, { [TRAP("disarmed")]: true });
  if (token?.actor) await runObjectEvent(LOCK_EVENTS.trapTriggered, target as unknown as Parameters<typeof runObjectEvent>[1], token.actor, { by: token.uuid });
  if (trap.item && token?.uuid) {
    const band = num(trap.band);
    const holderUuid = (target as { uuid?: string | null }).uuid ?? undefined;
    if (game.user?.isGM) await gmRunTrapItem(trap.item, token.uuid, band, holderUuid);
    else await asGM("runTrapItem", { itemUuid: trap.item, tokenUuid: token.uuid, band, holderUuid });
    return;
  }
  await ChatMessage.create({ speaker: token?.actor ? ChatMessage.getSpeaker({ actor: token.actor as Actor.Stored }) : {}, content: `<p>${say(lockKey("trapTriggered"), { name: token?.name ?? "" })}</p>` });
}

type TrapActivity = ConstructorParameters<typeof MidiQOL.TrapWorkflow>[1];
const TRAP_SOURCE = "trapSource";

/**
 * The runTrapItem handler: the trap's item used on the creature by the traps actor (one of its own items directly, any
 * other through a copy on it, refreshed when the item changes), its activity for the band it is set for, else the creature's level
 */
/** Where a trap's area spreads from: its holder (a door's middle, a tile's centre), else the creature it went off on */
function trapCentre(holderUuid: string | undefined, token: TokenDocument.Implementation): { x: number, y: number } {
  const holder = holderUuid ? fromUuidSync(holderUuid) : undefined;
  if (holder instanceof WallDocument) { const [x0, y0, x1, y1] = holder.c; return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }; }
  if (holder instanceof TileDocument) return { x: holder.x + holder.width / 2, y: holder.y + holder.height / 2 };
  return (token.object as Token.Implementation).center;
}

export async function gmRunTrapItem(itemUuid: string, tokenUuid: string, band?: number, holderUuid?: string): Promise<void> {
  const source = trapItem(itemUuid) ?? await fromUuid(itemUuid);
  const token = fromUuidSync(tokenUuid) as TokenDocument.Implementation | null;
  if (!(source instanceof Item) || !token?.object) return;
  const actor = await ensureTrapActor();
  if (!actor) return;
  const stamp = `${source.uuid}@${(source as { _stats?: { modifiedTime?: number } })._stats?.modifiedTime ?? 0}`;
  let copy: Item.Implementation | undefined = source.parent === actor ? source as Item.Implementation
    : actor.items.find(i => i.getFlag(MODULE_ID as never, TRAP_SOURCE as never) === stamp) as Item.Implementation | undefined;
  if (!copy) {
    const stale = trapCopiesOf(source.uuid ?? "");
    if (stale.length) await actor.deleteEmbeddedDocuments("Item", stale.map(i => i.id!));
    const data = source.toObject() as { _id?: string, flags?: Record<string, Record<string, unknown>> };
    delete data._id;
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.${TRAP_SOURCE}`, stamp);
    copy = (await actor.createEmbeddedDocuments("Item", [data as never]))?.[0] as Item.Implementation | undefined;
  }
  const activities = (copy?.system as { activities?: { contents: TrapActivity[] } } | undefined)?.activities?.contents ?? [];
  const activity = trapActivityFor(activities as (TrapActivity & { name?: string, midiProperties?: { automationOnly?: boolean } })[], token.actor, band);
  if (!activity) return;
  // An area (an emanation, a burst): centred on the trap's holder, catching those around it; gone after a moment
  const area = !!(activity as { target?: { template?: { type?: string } } }).target?.template?.type;
  const centre = trapCentre(holderUuid, token);
  new MidiQOL.TrapWorkflow(actor, activity, [token.object as Token.Implementation], area ? { x: centre.x, y: centre.y, removeDelay: 3 } : undefined);
  animateTrap(copy!, token, actor);
}

type AutomatedAnimationsApi = { playAnimation(source: Token.Implementation, item: Item.Implementation, options: { targets: Token.Implementation[] }): Promise<unknown> };
/** Automated Animations skips a use with no source token (the traps actor has none on the scene): the trap's animation
 * (its item's AA entry, or AA's recognition of its name) played on the creature it went off on, as its own source */
function animateTrap(item: Item.Implementation, token: TokenDocument.Implementation, actor: Actor.Implementation) {
  const aa = (globalThis as { AutomatedAnimations?: AutomatedAnimationsApi }).AutomatedAnimations;
  const target = token.object as Token.Implementation | null;
  if (!aa || !game.modules.get("autoanimations")?.active || !target) return;
  if ((actor.getActiveTokens(false, true) as TokenDocument.Implementation[]).some(t => t.parent === token.parent)) return;
  void aa.playAnimation(target, item, { targets: [target] }).catch(err => console.error(`${MODULE_ID} | trap animation`, err));
}

/** Search (3c): the holders' armed traps with a find DC, not yet found by the searcher's side */
function trapsContributor(prefix: string, def: LockableDefinition): SearchablesContributor {
  return {
    candidates: searcher => {
      if (!enabledFor(def) || !searcher.parent) return [];
      return def.all(searcher.parent).flatMap(target => {
        const trap = lockData(def, target).trap;
        const dc = num(trap?.findDC);
        if (!trap || trap.disarmed || dc === undefined || trap.found?.includes(searcher.disposition)) return [];
        return [{ id: target.uuid ?? "", label: say(textKey(def, "trapLabel")), dc, skills: ["prc"], target, kind: def.kind,
          found: (finder: TokenDocument.Implementation) => markFound(prefix, def, target, finder) }];
      });
    }
  };
}
async function markFound(prefix: string, def: LockableDefinition, target: GenericActionTarget, finder: TokenDocument.Implementation) {
  const trap = lockData(def, target).trap;
  await updateLockable(prefix, target, { [TRAP("found")]: [...new Set([...(trap?.found ?? []), finder.disposition])] });
  await whisperNotes(trap, "notesFound", finder.name ?? "");
}

const ICONS: Record<LockAction, string> = {
  open: "fa-solid fa-door-open", close: "fa-solid fa-door-closed", unlock: "fa-solid fa-key", lock: "fa-solid fa-lock",
  pick: "fa-solid fa-unlock-keyhole", force: "fa-solid fa-hammer", findTrap: "fa-solid fa-magnifying-glass", disarm: "fa-solid fa-screwdriver-wrench",
  spike: "fa-solid fa-thumbtack", unspike: "fa-solid fa-thumbtack-slash"
};

/** Each action's reach row on midi's Generic Actions tab, shared by every lockable kind (open and close, lock and unlock share one) */
const REACH_GROUPS: Record<LockAction, string> = { open: "openClose", close: "openClose", unlock: "key", lock: "key", pick: "pick", force: "force", findTrap: "findTrap", disarm: "disarm",
  spike: "spike", unspike: "spike" };

type Snapshot = { state: LockState, broken: boolean, found: boolean, disarmed: boolean };
const snapshot = (def: LockableDefinition, target: GenericActionTarget, disposition: number): Snapshot => {
  const data = lockData(def, target);
  return { state: lockState(def, target), broken: !!data.broken, found: !!data.trap?.found?.includes(disposition), disarmed: !!data.trap?.disarmed };
};

/** A state change as the holder's events (a pick or force that changed it first) */
export function stateEvents(from: LockState, to: LockState, action = ""): string[] {
  if (from === to) return [];
  const events: string[] = [];
  if (action === "pick") events.push(LOCK_EVENTS.picked);
  if (action === "force") events.push(LOCK_EVENTS.forced);
  events.push(to === "open" ? LOCK_EVENTS.opened : to === "locked" ? LOCK_EVENTS.locked : from === "locked" ? LOCK_EVENTS.unlocked : LOCK_EVENTS.closed);
  // Unlocked and opened at once (a force, a key opening it): both
  if (from === "locked" && to === "open") events.push(LOCK_EVENTS.unlocked);
  return events;
}

/** What a lock action did, as the holder's events: its new state, a pick or force that worked, a trap found or disarmed */
async function raiseLockEvents(action: string, before: Snapshot, after: Snapshot, target: GenericActionTarget, subject: TokenDocument.Implementation) {
  const events = stateEvents(before.state, after.state, action);
  if (after.found && !before.found) events.push(LOCK_EVENTS.trapFound);
  if (after.disarmed && !before.disarmed && action === "disarm") events.push(LOCK_EVENTS.trapDisarmed);
  const doc = target as unknown as Parameters<typeof runObjectEvent>[1];
  for (const event of events) await runObjectEvent(event, doc, subject.actor, { by: subject.uuid, action, from: before.state, to: after.state });
}

/** A lockable kind: its generic actions and its Search contributor. Returns its unregistration */
export function registerLockable(prefix: string, def: LockableDefinition): () => void {
  lockables.set(prefix, def);
  const data = (c: GenericActionContext) => lockData(def, c.target);
  const state = (c: GenericActionContext) => lockState(def, c.target!);
  const trap = (c: GenericActionContext) => data(c).trap;
  const armed = (c: GenericActionContext) => { const t = trap(c); return !!t && !t.disarmed; };
  const found = (c: GenericActionContext) => !!trap(c)?.found?.includes(c.subject.disposition);
  // On the side the spikes were driven in from (none recorded: no side may pull them)
  /** The keys that open it: its own, and the master keys of where it is */
  const keys = (c: GenericActionContext) => [...keyList(data(c).key), ...masterKeys(c.target)];
  const fromSpikedSide = (c: GenericActionContext) => {
    const from = data(c).spikedFrom;
    return !!from && def.side?.(c.target!, c.subject) === from;
  };
  // A failed pick or force sets off a trap that goes off when tampered with
  const tampered = async (c: GenericActionContext) => { if (armed(c) && trap(c)?.trigger === "tamper") await triggerTrap(prefix, c.target!, c.subject); };
  // Marked with who did it, and that its events are raised here (a door's updateWall doesn't raise them again)
  const update = (c: GenericActionContext, changes: Record<string, unknown>) => updateLockable(prefix, c.target!, changes, { midiOpener: c.subject.uuid, midiEvents: true });
  const open = async (c: GenericActionContext, extra: Record<string, unknown> = {}) => {
    await update(c, { ...stateChanges(def, c.target!, "open"), ...extra });
    if (!def.triggersOnOpen) await triggerTrap(prefix, c.target!, c.subject);
  };
  const base = def.priority ?? 20;
  const ids: string[] = [];
  const action = (id: LockAction, definition: Omit<GenericActionDefinition, "targets" | "label" | "relevant"> & { relevant: (c: GenericActionContext) => boolean }) => {
    ids.push(`${prefix}.${id}`);
    const tracked = isTried(id);
    const actorId = (c: GenericActionContext) => c.subject.actor?.uuid ?? "";
    // The holder's events for what the action did (its lock state and trap before and after), for the creature that did it
    const run = definition.run;
    const withEvents = run ? async (c: GenericActionContext) => {
      const before = snapshot(def, c.target!, c.subject.disposition);
      const result = await run(c);
      if (result !== false && def.holds(c.target)) await raiseLockEvents(id, before, snapshot(def, c.target!, c.subject.disposition), c.target!, c.subject);
      return result;
    } : undefined;
    MidiQOL.genericActions.register(`${prefix}.${id}`, {
      label: textKey(def, id), icon: ICONS[id], targets: def.kind, range: 5,
      reachGroup: { id: `${MODULE_ID}.lock.${REACH_GROUPS[id]}`, label: lockKey(`reach.${REACH_GROUPS[id]}`) }, priority: base - LOCK_ACTIONS.indexOf(id), ...definition,
      ...(withEvents ? { run: withEvents } : {}),
      relevant: c => enabledFor(def) && def.holds(c.target) && definition.relevant(c),
      // One attempt (the rule): refused once tried; every attempt that was rolled is recorded on the holder
      ...(tracked ? {
        available: c => oneAttempt() && data(c).tried?.[id]?.includes(actorId(c)) ? say(lockKey("tried")) : definition.available?.(c),
        run: async c => {
          const before = data(c).tried?.[id] ?? [];
          const result = await withEvents?.(c);
          if (result !== false && actorId(c) && !before.includes(actorId(c)) && def.holds(c.target)) await update(c, { [LOCK(`tried.${id}`)]: [...before, actorId(c)] });
          return result;
        }
      } : {})
    });
  };
  action("open", { sight: false, cost: { object: 1 }, relevant: c => state(c) === "closed",
    available: c => !data(c).spiked ? undefined : say(fromSpikedSide(c) ? textKey(def, "spikedFromHere") : lockKey("spikedShut")), run: c => open(c) });
  action("close", { sight: false, cost: { object: 1 }, relevant: c => state(c) === "open", run: c => update(c, stateChanges(def, c.target!, "closed")) });
  action("unlock", { sight: false, cost: { object: 1 },
    relevant: c => state(c) === "locked" && keys(c).length > 0,
    available: c => hasKey(c.subject.actor, keys(c)) ? undefined : say(lockKey("noKey")),
    run: c => update(c, stateChanges(def, c.target!, "closed")) });
  action("lock", { sight: false, cost: { object: 1 },
    relevant: c => state(c) === "closed" && keys(c).length > 0 && !data(c).broken,
    available: c => hasKey(c.subject.actor, keys(c)) ? undefined : say(lockKey("noKey")),
    run: c => update(c, { ...stateChanges(def, c.target!, "locked"), ...clearTried(["pick", "force"]) }) });
  action("pick", { cost: { action: 1 },
    relevant: c => state(c) === "locked" && lockDC(data(c)) !== undefined,
    available: c => data(c).jammed ? say(lockKey("jammed")) : canUseTools(c.subject.actor) ? undefined : say(lockKey("noTools")),
    run: async c => {
      const dc = lockDC(data(c))!;
      const roll = await tools(c, dc);
      if (!roll) return false;
      const total = roll.total ?? 0;
      if (total >= dc) await update(c, stateChanges(def, c.target!, "closed"));
      else {
        // Jam locks (the setting): a miss by 5 or more jams it
        if (jamLocks() && total <= dc - 5) await update(c, { [LOCK("jammed")]: true });
        await tampered(c);
      }
    } });
  // A locked one opens with its lock broken; a spiked one opens with the spikes pulled (its Force DC + 5, else the
  // spikedForceDC setting); a jammed one is no longer jammed
  action("force", { sight: false, cost: { action: 1 },
    relevant: c => (state(c) === "locked" || (state(c) === "closed" && !!data(c).spiked)) && forceDC(data(c)) !== undefined,
    run: async c => {
      const dc = forceDC(data(c))!;
      const roll = await skill(c, "ath", dc);
      if (!roll) return false;
      if ((roll.total ?? 0) < dc) return tampered(c);
      await open(c, { ...(state(c) === "locked" ? { [LOCK("broken")]: true } : {}), ...(data(c).spiked ? UNSPIKED : {}),
        ...(data(c).jammed ? { [LOCK("jammed")]: false } : {}) });
    } });
  // Iron spikes (a door): driven in with a Utilize action, one spike used up; pulled out with a Utilize action, no roll,
  // only from the side they were driven in from
  action("spike", { cost: { action: 1 },
    relevant: c => !!def.spikes && (state(c) === "closed" || state(c) === "locked") && !data(c).spiked,
    available: c => spikesOf(c.subject.actor) ? undefined : say(lockKey("noSpikes")),
    run: async c => {
      const spikes = spikesOf(c.subject.actor);
      if (!spikes) return false;
      await spikes.update({ "system.quantity": Math.max(0, quantityOf(spikes) - 1) } as never);
      await update(c, { [LOCK("spiked")]: true, [LOCK("spikedFrom")]: def.side?.(c.target!, c.subject) ?? null });
    } });
  action("unspike", { cost: { action: 1 },
    relevant: c => !!def.spikes && !!data(c).spiked && fromSpikedSide(c),
    run: c => update(c, UNSPIKED) });

  // Offered whether or not there is a trap (the players don't know): the roll shows no DC, and a miss reads as no trap does
  action("findTrap", { cost: { action: 1 },
    relevant: c => !found(c),
    run: async c => {
      const dc = armed(c) ? num(trap(c)?.findDC) : undefined;
      const skills = (c.subject.actor?.system as { skills?: Record<string, { total?: number }> }).skills ?? {};
      const best = (skills.inv?.total ?? 0) > (skills.prc?.total ?? 0) ? "inv" : "prc";
      const roll = thievesTools(c.subject.actor) && c.options.useTools ? await tools(c) : await skill(c, best);
      if (!roll) return false;
      const finds = dc !== undefined && (roll.total ?? 0) >= dc;
      if (finds) await markFound(prefix, def, c.target!, c.subject);
      await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: c.subject.actor as Actor.Stored }), content: `<p>${say(finds ? textKey(def, "trapFound") : lockKey("noTrapFound"), { name: c.subject.name ?? "" })}</p>`,
        whisper: [game.user!.id, ...game.users!.filter(u => u.isGM).map(u => u.id)] });
    } });
  action("disarm", { cost: { action: 1 },
    relevant: c => armed(c) && found(c),
    available: c => canUseTools(c.subject.actor) ? undefined : say(lockKey("noTools")),
    run: async c => {
      const dc = num(trap(c)!.disarmDC) ?? 15;
      const roll = await tools(c, dc);
      if (!roll) return false;
      const total = roll.total ?? 0;
      if (total >= dc) await update(c, { [TRAP("disarmed")]: true });
      else if (total <= dc - 5) await triggerTrap(prefix, c.target!, c.subject);
    } });
  MidiQOL.services.register("searchables", `${prefix}.traps`, trapsContributor(prefix, def), { label: `${prefix}: traps` });
  return () => {
    lockables.delete(prefix);
    for (const id of ids) MidiQOL.genericActions.unregister(id);
    MidiQOL.services.unregister("searchables", `${prefix}.traps`);
  };
}

/** A trap's band choices: automatic (the level of whoever sets it off) or one of the bands */
export function trapBandOptions(): { value: string, label: string }[] {
  const label = (key: string, values?: Record<string, string>) => say(lockKey(`Field.${key}`), values);
  return [{ value: "", label: label("bandAuto") },
    ...TRAP_BANDS.map((start, i) => ({ value: String(start), label: label("bandLevels", { from: String(start), to: String(TRAP_BANDS[i + 1] ? TRAP_BANDS[i + 1] - 1 : 20) }) }))];
}

/** A holder's config parts (midi's Generic actions section): its lock (data-midi-lock) and its trap (data-midi-trap), each
 * with its toggle; saved with the form */
export function lockConfigParts(prefix: string, target: unknown): { lock: ConfigPart, trap: ConfigPart } | undefined {
  const def = lockables.get(prefix);
  if (!def) return undefined;
  const { row: compactRow, number: numberInput, check: checkInput, status: statusLine } = MidiQOL.genericActions.config;
  const data = lockData(def, target);
  const trap = data.trap ?? {};
  const name = (path: string) => path.startsWith("trap.") ? TRAP(path.slice(5)) : LOCK(path);
  const label = (key: string, values?: Record<string, string>) => say(lockKey(`Field.${key}`), values);
  const holder = target as GenericActionTarget;
  const set = (changes: Record<string, unknown>) => updateLockable(prefix, holder, Object.fromEntries(Object.entries(changes).map(([k, v]) => [name(k), v])));

  const lock = document.createElement("fieldset");
  lock.dataset.midiLock = prefix;
  // A holder with no state of its own (a container; a door has its door state): closed, open or locked
  if (!def.state) lock.append(foundry.applications.fields.createFormGroup({ label: label("state"),
    input: foundry.applications.fields.createSelectInput({ name: name("state"), value: data.state ?? "closed",
      options: (["closed", "open", "locked"] as const).map(value => ({ value, label: game.i18n.localize(`WALL.DoorStates.${value.toUpperCase()}`) })) } as never) }));
  lock.append(
    compactRow(label("dcs"), [label("lockDC"), numberInput(name("lockDC"), data.lockDC)], [label("forceDC"), numberInput(name("forceDC"), data.forceDC)]),
    foundry.applications.fields.createFormGroup({ label: label("key"), input: keyPicker(name("key"), data.key), hint: label("keyHint") } as never),
    compactRow(label("spiked"), checkInput(name("spiked"), data.spiked)));
  if (data.broken) lock.append(statusLine(label("brokenStatus"), { label: label("repair"), onClick: () => set({ broken: false, jammed: false }) }));
  if (data.jammed) lock.append(statusLine(label("jammedStatus"), { label: label("repair"), onClick: () => set({ jammed: false }) }));
  // The side it is held shut from: where a creature can release it (none: it can only be forced)
  const sides = def.sides?.(holder) ?? [];
  if (sides.length) {
    const from = foundry.applications.fields.createSelectInput({ name: name("spikedFrom"), value: data.spikedFrom ? String(data.spikedFrom) : "",
      options: [{ value: "", label: label("spikedNoSide") }, ...sides.map(side => ({ value: String(side.value), label: side.label }))] } as never);
    from.dataset.dtype = "Number";
    lock.append(compactRow(label("spikedFrom"), from));
  }
  const fromSide = sides.find(side => side.value === data.spikedFrom)?.label;
  if (data.spiked) lock.append(statusLine(fromSide ? label("spikedFromSide", { side: fromSide }) : label(data.spikedFrom ? "spikedOneSide" : "spikedStatus"),
    { label: label("unspike"), onClick: () => set({ spiked: false, spikedFrom: null }) }));
  const names = [...new Set(Object.values(data.tried ?? {}).flat())].map(uuid => (fromUuidSync(uuid) as { name?: string } | null)?.name).filter(Boolean);
  if (names.length) lock.append(statusLine(label("triedStatus", { names: names.join(", ") }), { label: label("reset"), onClick: () => updateLockable(prefix, holder, clearTried()) }));

  const trapSet = document.createElement("fieldset");
  trapSet.dataset.midiTrap = prefix;
  const item = foundry.applications.elements.HTMLDocumentTagsElement.create({ name: name("trap.item"), type: "Item", single: true, value: trap.item ? [trap.item] : [] } as never);
  // The band: automatic (the opener's level) or the level the trap is set for
  const bandSelect = foundry.applications.fields.createSelectInput({ name: name("trap.band"), value: num(trap.band) === undefined ? "" : String(trap.band),
    options: trapBandOptions() } as never);
  bandSelect.dataset.dtype = "Number";
  const triggerSelect = foundry.applications.fields.createSelectInput({ name: name("trap.trigger"), value: trap.trigger ?? "open",
    options: TRAP_TRIGGERS.map(value => ({ value, label: label(`trigger.${value}`) })) } as never);
  // Its preset is saved only when changed (midi's data-midi-preset)
  if (trap.trigger === undefined) triggerSelect.dataset.midiPreset = triggerSelect.value;
  const notes = document.createElement("textarea");
  Object.assign(notes, { name: name("trap.notes"), rows: 2, value: trap.notes ?? "", placeholder: label("notesHint") });
  trapSet.append(
    compactRow(label("dcs"), [label("findDC"), numberInput(name("trap.findDC"), trap.findDC)], [label("disarmDC"), numberInput(name("trap.disarmDC"), trap.disarmDC)],
      [label("resets"), checkInput(name("trap.resets"), trap.resets)]),
    foundry.applications.fields.createFormGroup({ label: label("item"), hint: label("itemHint"), input: item as unknown as HTMLElement }),
    foundry.applications.fields.createFormGroup({ label: label("goesOffWhen"), hint: label("goesOffWhenHint"), input: triggerSelect }),
    foundry.applications.fields.createFormGroup({ label: label("band"), hint: label("bandHint"), input: bandSelect }),
    foundry.applications.fields.createFormGroup({ label: label("notes"), input: notes, stacked: true } as never));
  const status = [trap.found?.length ? label("foundStatus", { count: String(trap.found.length) }) : "", trap.disarmed ? label("disarmedStatus") : ""].filter(Boolean);
  if (status.length) trapSet.append(statusLine(status.join(" · "), { label: label("reset"), onClick: () => set({ "trap.found": [], "trap.disarmed": false }) }));
  // A part left from no trap (saved with only defaults, then gone off): a trap set up here starts armed
  const stored = partOf<Trap>(sourceOf(def, target), "trap");
  if (stored?.disarmed && !trapIsSet(stored)) {
    const armed = checkInput(name("trap.disarmed"), false);
    armed.hidden = true;
    trapSet.append(armed);
  }

  return {
    lock: { fieldset: lock, label: label("toggleLock"), on: data.state === "locked" || num(data.lockDC) !== undefined || num(data.forceDC) !== undefined || keyList(data.key).length > 0 || !!data.spiked || !!data.broken || !!data.jammed },
    trap: { fieldset: trapSet, label: label("toggleTrap"), on: trapIsSet(data.trap) }
  };
}

export const locksApi = {
  register: registerLockable,
  clearTried: (prefix: string, target: GenericActionTarget, actions?: readonly TriedAction[]) => updateLockable(prefix, target, clearTried(actions)),
  data: (prefix: string, target: unknown) => { const def = lockables.get(prefix); return def ? lockData(def, target) : undefined; },
  state: (prefix: string, target: GenericActionTarget) => { const def = lockables.get(prefix); return def ? lockState(def, target) : undefined; },
  update: updateLockable,
  trigger: triggerTrap,
  configParts: lockConfigParts
};

/** The GM's side of a player's change: only a scene placeable that is a holder, only its state fields and lock/trap parts */
export function registerLockHandlers() {
  registerGMHandler("updateLockable", async (data: { prefix: string, uuid: string, changes: Record<string, unknown>, options?: Record<string, unknown> }) => {
    const doc = fromUuidSync(data.uuid);
    if (!doc || !((doc as { parent?: unknown }).parent instanceof Scene)) return;
    await gmUpdateLockable(data.prefix, doc, data.changes ?? {}, data.options ?? {});
  });
  registerGMHandler("runTrapItem", (data: { itemUuid: string, tokenUuid: string, band?: number, holderUuid?: string }) => gmRunTrapItem(data.itemUuid, data.tokenUuid, num(data.band), typeof data.holderUuid === "string" ? data.holderUuid : undefined));
}
