import type { ActionHandler, ActionModel, EventDefinition, FoundEntry, InteractionContext } from "@midi-qol/types";
import { MODULE_ID } from "../constants.js";
import { asGM, registerGMHandler, requester, type SocketContext } from "../socket.js";
import { partOf, partPath, RECORD } from "./record.js";
import { actionStored, nextState, type ObjectState } from "../logic.js";
import { gmRunTrapItem, trapBandOptions } from "./locks.js";
import { behaviourPicker } from "./objectBehaviours.js";

/*
 * What an object does, as midi entries on its record (`flags.midi-qol-world.interactable.entries`): the same rules
 * items and effects use, at the object's events. A use entry (`on: "object.used"`) is an interaction offered on the
 * object under its own label ("Pull the lever"), held to the object's access and reach and costing what its `takes`
 * says (the free object interaction unless told otherwise); its actions run with the creature using it as the actor.
 * The object has named states (`state: { states, value }`); a change of state is the `object.state` event, its
 * from and to in the event data. Actions that change the scene (state, show/hide, doors, a tile's image) are made by
 * the GM, and only as an action stored on the object says: a player's client can't ask for anything else.
 * A module adds its own actions and events through MidiQOL.entries, and they work here as on items.
 */

export const USED_EVENT = "object.used";
export const STATE_EVENT = "object.state";
/** A region's events, raised by its "Run its rules" behaviour for the creature whose token it is */
export const REGION_EVENTS = { entered: "object.entered", left: "object.left", turnStart: "object.turnStart", turnEnd: "object.turnEnd" } as const;
export const RULES_BEHAVIOR = `${MODULE_ID}.rules`;
/** A lock holder's events (a door, a chest...), raised by the lock model for the creature that did it; broken by an attacked object's */
export const LOCK_EVENTS = {
  opened: "object.opened", closed: "object.closed", locked: "object.locked", unlocked: "object.unlocked",
  picked: "object.picked", forced: "object.forced", trapFound: "object.trapFound", trapTriggered: "object.trapTriggered",
  trapDisarmed: "object.trapDisarmed", broken: "object.broken"
} as const;
const USE_INTERACTION = `${MODULE_ID}.object.use`;

type Entry = { id: string, on: string | string[], label?: string, description?: string, takes?: string, do: unknown[], [key: string]: unknown };
type SceneDoc = foundry.abstract.Document.Any & { uuid: string, parent?: unknown, name?: string, update(changes: object, options?: object): Promise<unknown> };

const say = (key: string, data?: Record<string, string>) => data ? game.i18n.format(`${MODULE_ID}.Object.${key}`, data) : game.i18n.localize(`${MODULE_ID}.Object.${key}`);

export const objectEntries = (doc: unknown): Entry[] => {
  const list = partOf<unknown>(doc, "entries");
  return Array.isArray(list) ? list.filter((e): e is Entry => !!e && typeof e === "object" && typeof (e as Entry).id === "string" && Array.isArray((e as Entry).do)) : [];
};
export const objectState = (doc: unknown): ObjectState => partOf<ObjectState>(doc, "state") ?? {};
const onEvent = (entry: Entry, event: string) => [entry.on].flat().includes(event);
const useEntries = (doc: unknown) => objectEntries(doc).filter(entry => onEvent(entry, USED_EVENT));

/** The event data an object's conditions read as `event` */
function eventData(doc: SceneDoc, extra: Record<string, unknown> = {}) {
  return { object: { uuid: doc.uuid, name: doc.name ?? "", state: objectState(doc).value }, ...extra };
}

type EventContext = Parameters<NonNullable<EventDefinition["collect"]>>[0];
type ActionRun = Parameters<ActionHandler>[0];

/** The object's entries for an event, as midi's engine finds them: the creature acting is their actor */
function collectFor(eventId: string) {
  return (context: EventContext): FoundEntry[] => {
    const ref = (context.event?.object as { uuid?: string } | undefined)?.uuid;
    const doc = ref ? fromUuidSync(ref) as foundry.abstract.Document.Any | null : null;
    if (!doc) return [];
    const only = context.event?.entry;
    return objectEntries(doc).filter(entry => onEvent(entry, eventId) && (!only || entry.id === only))
      .map(entry => ({ entry: entry as unknown as FoundEntry["entry"], home: "object", document: doc, who: { is: "owner" }, actor: context.actor }));
  };
}

/** What a use costs: `takes` action, bonus, reaction or none; else the free object interaction */
function costOf(entry: Entry | undefined) {
  switch (entry?.takes) {
    case "action": return { action: 1 };
    case "bonus": return { bonus: 1 };
    case "reaction": return { reaction: 1 };
    case "none": return {};
    default: return { object: 1 };
  }
}

/** Runs an event on an object for the creature acting (its entries' actions, in midi's engine) */
export async function runObjectEvent(eventId: string, doc: SceneDoc, actor: Actor.Implementation | null | undefined, extra: Record<string, unknown> = {}) {
  if (!actor) return [];
  return MidiQOL.entries.run(eventId, { actor, event: eventData(doc, extra) });
}

/* Actions: each changes the scene through the GM, checked against the object's stored actions */

/** Whether `action` is one of the object's stored actions (in any entry, at any depth) */
const storedAction = (doc: unknown, action: unknown) => actionStored(objectEntries(doc), action);

/** A document of the object's own scene, by uuid */
function sameScene(doc: SceneDoc, uuid: unknown): SceneDoc | undefined {
  const other = typeof uuid === "string" ? fromUuidSync(uuid) as SceneDoc | null : null;
  return other && other.parent === doc.parent ? other : undefined;
}

type Applier = (doc: SceneDoc, params: Record<string, unknown>, user: User, extra?: Record<string, unknown>) => Promise<unknown>;
const appliers = new Map<string, Applier>();

appliers.set("objectState", async (doc, params) => {
  const target = params.object ? sameScene(doc, params.object) : doc;
  if (!target) return undefined;
  const state = objectState(target);
  const to = nextState(state, params);
  if (to === state.value) return { from: state.value, to };
  await target.update({ [partPath("state", "value")]: to });
  return { from: state.value, to, object: target.uuid };
});
/** The object's state read as on (on, open) or off (anything else): what "follow" goes by */
const stateOn = (doc: SceneDoc) => ["on", "open"].includes(String(objectState(doc).value ?? ""));

appliers.set("show", async (doc, params) => {
  for (const uuid of [params.documents].flat()) {
    const target = sameScene(doc, uuid);
    if (!target || !("hidden" in (target as object))) continue;
    // follow: shown while the object is on
    const hidden = params.hidden === "follow" ? !stateOn(doc) : params.hidden === "toggle" ? !(target as unknown as { hidden: boolean }).hidden : params.hidden !== false;
    if (hidden !== (target as unknown as { hidden: boolean }).hidden) await target.update({ hidden });
  }
});
// The door's own events follow (doors.ts: its updateWall), for the creature that acted
appliers.set("door", async (doc, params, _user, extra) => {
  const wall = sameScene(doc, params.door);
  if (!(wall instanceof WallDocument) || !wall.door) return;
  const states = CONST.WALL_DOOR_STATES;
  const named = { open: states.OPEN, closed: states.CLOSED, locked: states.LOCKED } as Record<string, number>;
  // follow: open while the object is on, locked while it is "locked", else closed
  const followed = objectState(doc).value === "locked" ? states.LOCKED : stateOn(doc) ? states.OPEN : states.CLOSED;
  const ds = params.state === "follow" ? followed : params.state === "toggle" ? (wall.ds === states.OPEN ? states.CLOSED : states.OPEN) : named[String(params.state)];
  if (ds !== undefined && ds !== wall.ds) await wall.update({ ds }, { midiOpener: typeof extra?.token === "string" ? extra.token : undefined } as never);
});
appliers.set("texture", async (doc, params) => {
  const tile = params.tile ? sameScene(doc, params.tile) : doc;
  if (tile instanceof TileDocument && typeof params.src === "string") await tile.update({ "texture.src": params.src });
});

type Reveal = { text?: string, page?: string, to?: "self" | "gm" | "all" };

/** A text or a journal page's content shown in chat, as the object: to the user who acted (and the GM), the GM, or everyone */
async function reveal(doc: SceneDoc, params: Reveal, user: User) {
  let content = typeof params.text === "string" ? params.text : "";
  const page = typeof params.page === "string" ? fromUuidSync(params.page) as { name?: string, text?: { content?: string } } | null : null;
  if (page) content += `${content ? "<hr>" : ""}<h3>${foundry.utils.escapeHTML(page.name ?? "")}</h3>${page.text?.content ?? ""}`;
  if (!content) return;
  const gms = game.users.filter(u => u.isGM).map(u => u.id!);
  const to = params.to ?? "self";
  const whisper = to === "all" ? [] : to === "gm" ? gms : [...new Set([user.id!, ...gms])];
  const html = await foundry.applications.ux.TextEditor.implementation.enrichHTML(content, { secrets: false });
  await ChatMessage.implementation.create({ content: html, whisper, speaker: { alias: doc.name || say("object") } });
}
appliers.set("reveal", (doc, params, user) => reveal(doc, params as Reveal, user));
// The examine roll's results: those whose DC the total meets
appliers.set("examine", async (doc, params, user, extra) => {
  const total = Number(extra?.total);
  if (!Number.isFinite(total)) return;
  for (const result of examineResults(params)) if (total >= result.dc) await reveal(doc, { to: params.to as Reveal["to"], ...result }, user);
});

// A trap item (the traps actor's, or any) set off on the creature
appliers.set("trap", async (_doc, params, _user, extra) => {
  const band = Number(params.band);
  if (typeof params.item === "string" && typeof extra?.token === "string") await gmRunTrapItem(params.item, extra.token, band > 0 ? band : undefined);
});

type ExamineResult = Reveal & { dc: number };
const examineResults = (params: Record<string, unknown>): ExamineResult[] =>
  (Array.isArray(params.results) ? params.results : []).filter((r): r is ExamineResult => !!r && typeof r === "object" && Number.isFinite(Number((r as ExamineResult).dc)))
    .map(r => ({ ...r, dc: Number(r.dc) })).sort((a, b) => a.dc - b.dc);

/** The GM's side: only an action stored on that scene placeable, applied by its own applier */
async function gmObjectAction(this: SocketContext, data: { object: string, key: string, action: Record<string, unknown>, extra?: Record<string, unknown> }) {
  const doc = fromUuidSync(data.object) as SceneDoc | null;
  const apply = appliers.get(data.key);
  if (!doc || !(doc.parent instanceof Scene) || !apply || !storedAction(doc, data.action)) return undefined;
  const { type: _type, if: _if, then: _then, else: _else, on: _on, label: _label, ...params } = data.action;
  return apply(doc, params, requester(this), data.extra);
}

/** A scene action's handler: on an object, through the GM; a state change then runs the object's state event */
function sceneAction(key: string) {
  return async (run: ActionRun) => {
    const doc = run.found.document as SceneDoc;
    if (run.found.home !== "object" || !doc?.uuid) return undefined;
    const token = (run.context.event as { by?: string } | undefined)?.by ?? (run.context.actor ? tokenOf(run.context.actor, doc)?.uuid : undefined);
    const result = await asGM<{ from?: string, to?: string, object?: string } | undefined>("objectAction", { object: doc.uuid, key, action: run.action as Record<string, unknown>, extra: { token } });
    if (key === "objectState" && result?.object && result.from !== result.to) {
      const changed = fromUuidSync(result.object) as SceneDoc | null;
      Hooks.callAll("midi-qol-world.objectState", { object: changed, from: result.from, to: result.to, actor: run.context.actor });
      if (changed) await runObjectEvent(STATE_EVENT, changed, run.context.actor, { from: result.from, to: result.to });
    }
    return undefined;
  };
}

/** Examine: the creature's best of the skills rolled; the GM reveals each result the total meets; success when it meets the lowest */
async function examineAction(run: ActionRun) {
  const doc = run.found.document as SceneDoc;
  const params = run.action as Record<string, unknown>;
  const actor = run.context.actor as Actor.Implementation & { system: { skills?: Record<string, { total?: number }> } };
  if (run.found.home !== "object" || !doc?.uuid || !actor) return undefined;
  const skills = [params.skills ?? params.skill ?? "inv"].flat().filter((s): s is string => typeof s === "string");
  const skill = [...skills].sort((a, b) => (actor.system.skills?.[b]?.total ?? 0) - (actor.system.skills?.[a]?.total ?? 0))[0];
  // @ts-expect-error no dnd5e-types
  const rolls = await actor.rollSkill({ skill }, { configure: false }, { create: true }) as Roll[] | Roll | null;
  const roll = Array.isArray(rolls) ? rolls[0] : rolls;
  if (!roll) return undefined;
  const total = roll.total ?? 0;
  await asGM("objectAction", { object: doc.uuid, key: "examine", action: run.action as Record<string, unknown>, extra: { total } });
  const lowest = examineResults(params)[0]?.dc;
  return lowest === undefined ? undefined : { success: total >= lowest };
}

/** A trap item set off on the creature the event is about (its token), by the GM */
async function trapAction(run: ActionRun) {
  const doc = run.found.document as SceneDoc;
  const token = (run.context.event as { token?: string } | undefined)?.token ?? tokenOf(run.context.actor, doc)?.uuid;
  if (run.found.home !== "object" || !doc?.uuid || !token) return undefined;
  await asGM("objectAction", { object: doc.uuid, key: "trap", action: run.action as Record<string, unknown>, extra: { token } });
  return undefined;
}
/** The creature's token on the object's scene */
const tokenOf = (actor: Actor.Implementation, doc: SceneDoc) => (actor.getActiveTokens(false, true) as TokenDocument.Implementation[]).find(t => t.parent === doc.parent);

/** A sound, heard by everyone (or only the user) */
async function soundAction(run: ActionRun) {
  const params = run.action as { src?: string, volume?: number, everyone?: boolean };
  if (!params.src) return undefined;
  await foundry.audio.AudioHelper.play({ src: params.src, volume: params.volume ?? 0.8, loop: false }, params.everyone !== false);
  return undefined;
}

/** Each action's data model (its fields in midi's entries form) and label; made once Foundry's fields exist */
function actionModels(): Record<string, { label: string, model: ActionModel, initial: Record<string, unknown> }> {
  const f = foundry.data.fields;
  const { ListField, ComboField, SelectField, ManyField } = MidiQOL.entries.fields();
  const opt = { required: false, blank: true } as const;
  const str = (label: string) => new f.StringField({ ...opt, label });
  const pick = (label: string, values: readonly string[], stored?: Record<string, unknown>) =>
    new SelectField({ ...opt, label }, { choices: () => Object.fromEntries(values.map(v => [v, v])), stored });
  const to = () => pick("To", ["self", "gm", "all"]);
  const model = (fields: () => foundry.data.fields.DataSchema) => class extends foundry.abstract.DataModel<foundry.data.fields.DataSchema, null> {
    static override defineSchema(): foundry.data.fields.DataSchema { return fields(); }
  };
  const skills = () => {
    const table: Record<string, { label?: string }> = CONFIG.DND5E?.skills ?? {};
    return Object.fromEntries(Object.entries(table).map(([id, skill]) => [id, game.i18n.localize(skill.label ?? id)]));
  };
  return {
    objectState: { label: "Set the object's state", initial: { step: "next" },
      model: model(() => ({ set: str("State"), step: pick("Step", ["next", "previous"]), object: str("Object (uuid; empty: this one)") })) },
    show: { label: "Show or hide", initial: { documents: [], hidden: true },
      model: model(() => ({ documents: new ListField({ ...opt, label: "Documents (uuids)" }),
        hidden: pick("Hidden", ["true", "false", "toggle", "follow"], { true: true, false: false }) })) },
    door: { label: "Set a door", initial: { state: "open" },
      model: model(() => ({ door: str("Door (uuid)"), state: pick("State", ["open", "closed", "locked", "toggle", "follow"]) })) },
    texture: { label: "Change a tile's image", initial: {},
      model: model(() => ({ src: new f.FilePathField({ required: false, categories: ["IMAGE"], label: "Image" }), tile: str("Tile (uuid; empty: this one)") })) },
    reveal: { label: "Reveal", initial: { to: "self" },
      model: model(() => ({ text: str("Text"), page: str("Journal page (uuid)"), to: to() })) },
    examine: { label: "Examine (a skill check revealing what its total meets)", initial: { skills: ["inv"], to: "self" },
      model: model(() => ({ skills: new ManyField({ ...opt, label: "Skills" }, { choices: skills, list: true }), to: to(),
        results: new f.ArrayField(new f.SchemaField({ dc: new f.NumberField({ required: true, integer: true, label: "DC" }), text: str("Text"), page: str("Journal page (uuid)") }), { required: false, label: "Results" }) })) },
    trap: { label: "Set off a trap", initial: {},
      model: model(() => ({ item: str("Trap item (uuid)"),
        band: new ComboField({ ...opt, label: "Level band" }, { choices: () => Object.fromEntries(trapBandOptions().map(o => [o.value, o.label])) }) })) },
    sound: { label: "Play a sound", initial: { volume: 0.8 },
      model: model(() => ({ src: new f.FilePathField({ required: false, categories: ["AUDIO"], label: "Sound" }), volume: new f.NumberField({ required: false, nullable: true, min: 0, max: 1, label: "Volume" }),
        everyone: new f.BooleanField({ required: false, label: "Everyone hears it" }) })) }
  };
}

/* The use interaction */

function registerUseInteraction() {
  const entryOf = (c: InteractionContext) => useEntries(c.target).find(entry => entry.id === c.options.variant);
  MidiQOL.interactions.register(USE_INTERACTION, {
    label: `${MODULE_ID}.Object.use`, icon: "fa-solid fa-hand-pointer", targets: ["door", "wall", "tile", "placeable"], range: 5, priority: 30,
    relevant: c => useEntries(c.target).length > 0,
    variants: c => useEntries(c.target).map(entry => ({ id: entry.id, label: entry.label || `${MODULE_ID}.Object.use`, ...(entry.description ? { hint: entry.description } : {}) })),
    cost: c => costOf(entryOf(c)),
    run: async c => {
      const entry = entryOf(c);
      const doc = c.target as unknown as SceneDoc;
      if (!entry || !doc) return false;
      const results = await runObjectEvent(USED_EVENT, doc, c.subject.actor, { entry: entry.id, subject: c.subject.uuid });
      // Its condition didn't hold (nothing ran): not done, nothing spent
      if (!results.length) return false;
      return { entry: entry.id, ran: results.flatMap(r => r.actions) };
    }
  });
}

/* The object's config (GM): its states and its rules, as JSON for now */

const PLACEABLES = ["Wall", "Tile", "Region", "AmbientLight", "AmbientSound", "Drawing", "Note"] as const;

/** The rules field's text saved as data (a list of entries; invalid JSON refuses the save), the states' as a list */
function parseRules(changes: Record<string, unknown>): boolean {
  const flat = foundry.utils.flattenObject(changes) as Record<string, unknown>;
  // The change as a dotted key or nested: replaced either way
  const set = (key: string, value: unknown) => { delete changes[key]; foundry.utils.setProperty(changes, key, value); };
  const entriesKey = partPath("entries");
  const statesKey = partPath("state", "states");
  if (typeof flat[entriesKey] === "string") {
    const text = (flat[entriesKey] as string).trim();
    let parsed: unknown;
    try { parsed = text ? JSON.parse(text) : null; }
    catch (err) {
      ui.notifications?.error(say("badRules", { error: String((err as Error).message ?? err) }));
      return false;
    }
    if (parsed !== null && !Array.isArray(parsed)) {
      ui.notifications?.error(say("badRules", { error: say("notAList") }));
      return false;
    }
    set(entriesKey, parsed);
  }
  if (typeof flat[statesKey] === "string") {
    const states = (flat[statesKey] as string).split(",").map(state => state.trim()).filter(Boolean);
    set(statesKey, states.length ? states : null);
  }
  return true;
}

/** The object's rules' counts: "<label> <count>" for each entry used under a limit */
export function objectLimitCounts(doc: SceneDoc, entries: Entry[] = objectEntries(doc)): string[] {
  const stored = (doc as unknown as { getFlag(scope: string, key: string): unknown }).getFlag("midi-qol", "entryLimits");
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((record: { key?: string, count?: number }) => {
    const id = String(record.key ?? "").split("#").at(-1);
    const entry = entries.find(e => e.id === id);
    return entry && record.count ? [`${(entry as { label?: string }).label ?? entry.id} ${record.count}`] : [];
  });
}

/** The object's Rules tab: what it does (behaviours to add, its rules in words, the editor), its own states, limits used */
function rulesPart(doc: SceneDoc) {
  const state = objectState(doc);
  const entries = objectEntries(doc);
  const fieldset = document.createElement("fieldset");
  fieldset.dataset.midiWorldRules = "true";
  const states = foundry.applications.fields.createTextInput({ name: partPath("state", "states"), value: (state.states ?? []).join(", ") });
  const value = foundry.applications.fields.createTextInput({ name: partPath("state", "value"), value: state.value ?? "" });
  const rules = document.createElement("textarea");
  rules.name = partPath("entries");
  rules.rows = 8;
  rules.value = entries.length ? JSON.stringify(entries, null, 1) : "";
  // midi's entry editor on the object (its sentence view), saved to the record; the JSON under a fold for the rest
  const edit = document.createElement("button");
  edit.type = "button";
  edit.dataset.midiWorldEditRules = "true";
  edit.innerHTML = `<i class="fa-solid fa-pen-to-square"></i> ${say("editRules", { count: String(entries.length) })}`;
  edit.addEventListener("click", () => openRulesEditor(doc));
  const json = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = say("rules");
  json.append(summary, foundry.applications.fields.createFormGroup({ label: say("rules"), hint: say("rulesHint"), input: rules, stacked: true }));
  // Its rules in words, one line each
  const words = document.createElement("ul");
  for (const line of MidiQOL.entries.inWords(doc as foundry.abstract.Document.Any)) words.append(Object.assign(document.createElement("li"), { textContent: line }));
  // A door has its own states (closed, open, locked): its own list is for levers and the like
  const isDoorWall = doc instanceof WallDocument && !!(doc as WallDocument.Implementation).door;
  if (!isDoorWall) fieldset.append(
    foundry.applications.fields.createFormGroup({ label: say("states"), hint: say("statesHint"), input: states }),
    foundry.applications.fields.createFormGroup({ label: say("state"), input: value }));
  fieldset.prepend(...behaviourPicker(doc));
  fieldset.append(...(words.childElementCount ? [words] : []), edit, json);
  // Its rules' limits are counted on it (midi's flags.midi-qol.entryLimits): what was used, and the GM's reset
  const used = objectLimitCounts(doc, entries);
  if (used.length) fieldset.append(MidiQOL.interactions.config.status(say("limitsUsed", { used: used.join(", ") }),
    { label: say("limitsReset"), onClick: () => doc.update({ "flags.midi-qol.entryLimits": new foundry.data.operators.ForcedDeletion() }) }));
  return { fieldset, label: say("toggle"), hint: say("toggleHint"), on: entries.length > 0 || !!state.states?.length };
}

/** The region's rules at its events: run on the mover's client (or the active GM's at a turn), the movement paused meanwhile */
class RulesBehavior extends foundry.data.regionBehaviors.RegionBehaviorType<{}> {
  static LOCALIZATION_PREFIXES = [`BEHAVIOR.TYPES.${RULES_BEHAVIOR}`, "BEHAVIOR.TYPES.base"];
  static defineSchema() { return {}; }
  static events = {
    [CONST.REGION_EVENTS.TOKEN_MOVE_IN]: function (this: RulesBehavior, event: RegionEventLike) { return this.raise(REGION_EVENTS.entered, event); },
    [CONST.REGION_EVENTS.TOKEN_MOVE_OUT]: function (this: RulesBehavior, event: RegionEventLike) { return this.raise(REGION_EVENTS.left, event); },
    [CONST.REGION_EVENTS.TOKEN_TURN_START]: function (this: RulesBehavior, event: RegionEventLike) { return this.raise(REGION_EVENTS.turnStart, event); },
    [CONST.REGION_EVENTS.TOKEN_TURN_END]: function (this: RulesBehavior, event: RegionEventLike) { return this.raise(REGION_EVENTS.turnEnd, event); }
  };
  async raise(eventId: string, event: RegionEventLike) {
    if (!event.user?.isSelf) return;
    const token = event.data?.token;
    const region = (this as unknown as { region?: SceneDoc }).region;
    if (!token?.actor || !region || !objectEntries(region).some(entry => onEvent(entry, eventId))) return;
    const resume = event.data?.movement ? token.pauseMovement?.() : undefined;
    try {
      if (token.rendered) await token.object?.movementAnimationPromise;
      await runObjectEvent(eventId, region, token.actor, { token: token.uuid });
    } finally {
      await resume?.();
    }
  }
}
type RegionEventLike = { user?: User, data?: { token?: TokenDocument.Implementation & { pauseMovement?: () => () => Promise<unknown>, rendered?: boolean, object?: { movementAnimationPromise?: Promise<unknown> } | null }, movement?: unknown } };

export function registerObjectBehaviourType() {
  (CONFIG.RegionBehavior.dataModels as unknown as Record<string, unknown>)[RULES_BEHAVIOR] = RulesBehavior;
}

/** The object's rules edited: the item view (Midi QOL Editor) where it is active, else the Rules part of the object's Midi QOL settings */
export function openRulesEditor(doc: SceneDoc) {
  const Editor = (MidiQOL.apps as { EntryEditor?: new (document: unknown, options: object) => { render(options: object): unknown } }).EntryEditor;
  if (Editor) return new Editor(doc, { view: "sentence" }).render({ force: true });
  return MidiQOL.interactions.config.open(doc as unknown as Parameters<typeof MidiQOL.interactions.config.open>[0]);
}

/** An object's rules as an entry home: a scene placeable (not a token), its record's entries */
const isObjectDocument = (doc: unknown) => doc instanceof foundry.abstract.Document && !(doc instanceof TokenDocument) && (doc as SceneDoc).parent instanceof Scene
  && PLACEABLES.includes((doc as { documentName?: string }).documentName as typeof PLACEABLES[number]);

/** What happens to an attackable object (its stand-in's target events) */
const ATTACK_EVENTS = ["attacked", "hit", "missed", "damaged"];
const OBJECT_TYPES: Record<string, string> = { Wall: "wall", Tile: "tile", Region: "region", AmbientLight: "light", AmbientSound: "sound", Drawing: "drawing", Note: "note" };
/** An object's trigger type: a door, a wall, a tile... */
function objectType(doc: unknown): string | undefined {
  if (doc instanceof WallDocument && doc.door) return "door";
  return OBJECT_TYPES[(doc as { documentName?: string }).documentName ?? ""];
}

export function registerObjectBehaviour() {
  MidiQOL.entries.registerHome(`${MODULE_ID}.objects`, { claims: isObjectDocument, path: partPath("entries"), typeOf: objectType });
  // The triggers each kind of object offers in the rule editor (a module adds its own with registerTriggers)
  MidiQOL.entries.registerTriggers("object", [USED_EVENT, STATE_EVENT]);
  MidiQOL.entries.registerTriggers("object.door", [...Object.values(LOCK_EVENTS), ...ATTACK_EVENTS]);
  for (const type of ["wall", "tile"]) MidiQOL.entries.registerTriggers(`object.${type}`, ATTACK_EVENTS);
  MidiQOL.entries.registerTriggers("object.region", Object.values(REGION_EVENTS));
  for (const [id, key] of [[USED_EVENT, "used"], [STATE_EVENT, "state"], ...Object.entries(REGION_EVENTS).map(([k, v]) => [v, k] as const),
    ...Object.entries(LOCK_EVENTS).map(([k, v]) => [v, k] as const)] as const)
    MidiQOL.entries.registerEvent(id, { collect: collectFor(id), wording: { sentence: `${MODULE_ID}.Object.Event.${key}`, group: "happens", only: "object" } });
  const models = actionModels();
  const handlers: Record<string, ActionHandler> = { sound: soundAction, trap: trapAction, examine: examineAction };
  for (const [key, { label, model, initial }] of Object.entries(models))
    MidiQOL.entries.registerAction(key, handlers[key] ?? sceneAction(key), { label, model, initial });
  registerGMHandler("objectAction", gmObjectAction);
  registerUseInteraction();
  for (const name of PLACEABLES) Hooks.on(`preUpdate${name}` as never, ((_doc: unknown, changes: Record<string, unknown>) => parseRules(changes)) as never);
  MidiQOL.interactions.config.registerPart(`${MODULE_ID}.rules`, { order: MidiQOL.interactions.config.parts.rules,
    applies: doc => !!game.user?.isGM && isObjectDocument(doc), build: doc => rulesPart(doc as SceneDoc) });
}

export const behaviourApi = { entries: objectEntries, state: objectState, run: runObjectEvent, nextState, edit: openRulesEditor, RECORD };
