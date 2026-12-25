import type { GenericActionTarget, SearchCandidate, SearchablesContributor } from "@midi-qol/types";
import { genericActionsOn, MODULE_ID } from "../constants.js";
import { asGM, registerGMHandler } from "../socket.js";
import { accessOf, partOf, partPath } from "./record.js";
import { groundItem } from "../ground.js";

/*
 * M9 stage 1 (plan ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md, 3c): what midi's Search finds among
 * the world's things, and who may use them. The module contributes hidden placeables to midi's `searchables` service
 * (midi's Search rolls, holds each candidate to Search's reach and calls `found`), provides midi's `genericActionAccess`
 * service from the record's access part, and adds the Hidden and Access parts to a placeable's config.
 */


const say = (key: string, data?: Record<string, string>) => (data ? game.i18n?.format(`${MODULE_ID}.${key}`, data) : game.i18n?.localize(`${MODULE_ID}.${key}`)) ?? key;
const skillLabel = (skill: string) => {
  const entry = (CONFIG.DND5E as { skills?: Record<string, { label?: string }> }).skills?.[skill];
  return entry?.label ? game.i18n?.localize(entry.label) ?? skill : skill;
};

export interface SearchFlag { dc?: number, skills?: string[], found?: number[] }
type Placeable = foundry.abstract.Document.Any & { uuid: string, flags?: Record<string, unknown>, hidden?: boolean, door?: number, name?: string | null, isOwner?: boolean };
export const searchFlag = (doc: { flags?: Record<string, unknown> }) => partOf<SearchFlag>(doc, "search");

/** The scene's placeables of every kind */
const PLACEABLE_COLLECTIONS = ["tokens", "tiles", "drawings", "lights", "sounds", "notes", "regions", "walls"] as const;

/** Still hidden from the searcher's side: hidden by the GM, a secret door, or (a kind with no hidden state) not yet found by its side */
export function stillHidden(doc: Placeable, disposition: number): boolean {
  if (doc instanceof WallDocument) return doc.door === CONST.WALL_DOOR_TYPES.SECRET;
  if ("hidden" in doc && typeof doc.hidden === "boolean") return doc.hidden;
  return !searchFlag(doc)?.found?.includes(disposition);
}

/** What finding it changes: shown (hidden off), a secret door a door; the finder's side recorded. The GM's client
 * makes it when the finder can't (the revealSearchFind handler, which allows only these changes) */
export function revealChanges(doc: Placeable, disposition: number): Record<string, unknown> {
  const changes: Record<string, unknown> = { [partPath("search", "found")]: [...new Set([...(searchFlag(doc)?.found ?? []), disposition])] };
  if (doc instanceof WallDocument) { if (doc.door === CONST.WALL_DOOR_TYPES.SECRET) changes.door = CONST.WALL_DOOR_TYPES.DOOR; }
  else if ("hidden" in doc && doc.hidden === true) changes.hidden = false;
  return changes;
}

/** What an item shows of itself: its name and description, an unidentified item's what it admits to */
function shown(item: Item.Implementation): { name: string, description: string } {
  const system = item.system as { identified?: boolean, unidentified?: { name?: string, description?: string }, description?: { value?: string } };
  if (system.identified === false) return { name: system.unidentified?.name || item.name, description: system.unidentified?.description ?? "" };
  return { name: item.name, description: system.description?.value ?? "" };
}

/** A found item on the ground: a card of its own (picture, name, description), from the finder */
async function foundItemCard(item: Item.Implementation, finder: TokenDocument.Implementation) {
  const { name, description } = shown(item);
  const escape = foundry.utils.escapeHTML;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ token: finder as TokenDocument.Stored }),
    content: `<h3><img src="${escape(item.img ?? "")}" width="32" height="32" alt=""> ${escape(name)}</h3>${description}` });
}

/**
 * Hidden placeables (every placeable may be searchable, depending on its DC; user, 2026-11-29), so a token, tile,
 * drawing, light, sound, note, region or wall that carries a search part in its record (record.ts: `{ dc, skills? }`) and is still
 * hidden from the searcher's side: an item pile or chest the GM hid, a secret door, a trap's region, a clue's note.
 * Found, it is revealed as its kind allows (above) and `midi-qol-world.searchFound` is called (a module does the rest).
 */
const hiddenPlaceables: SearchablesContributor = {
  candidates: searcher => {
    const scene = searcher.parent;
    if (!scene) return [];
    const out: SearchCandidate[] = [];
    for (const name of PLACEABLE_COLLECTIONS) {
      const collection = (scene as unknown as Record<string, { contents?: Placeable[] } | undefined>)[name];
      for (const doc of collection?.contents ?? []) {
        const flag = searchFlag(doc);
        if (typeof flag?.dc !== "number" || doc === (searcher as unknown) || !stillHidden(doc, searcher.disposition)) continue;
        const item = groundItem(doc);
        out.push({
          id: doc.uuid,
          label: (doc instanceof TokenDocument && doc.name) || (item && shown(item).name) || game.i18n?.localize(doc instanceof WallDocument ? `${MODULE_ID}.Search.secretDoor` : `${MODULE_ID}.Search.something`) || "something",
          dc: flag.dc, skills: flag.skills?.length ? flag.skills : ["prc"],
          target: doc as unknown as GenericActionTarget, kind: MidiQOL.genericActions.targetKind(searcher, doc as unknown as GenericActionTarget),
          found: async (finder: TokenDocument.Implementation, total: number) => {
            const changes = revealChanges(doc, finder.disposition);
            if (doc.isOwner) await (doc as unknown as { update(changes: object): Promise<unknown> }).update(changes);
            else await asGM("revealSearchFind", { uuid: doc.uuid, disposition: finder.disposition });
            if (item) await foundItemCard(item, finder);
            Hooks.callAll("midi-qol-world.searchFound", doc, finder, total);
          }
        });
      }
    }
    return out;
  }
};

/** A placeable's find DC and skills (its Midi QOL settings' Hidden tab) */
function searchPart(doc: Placeable) {
  const { row: compactRow, number: numberInput, status: statusLine } = MidiQOL.genericActions.config;
  const flag = searchFlag(doc) ?? {};
  const fieldset = document.createElement("fieldset");
  fieldset.dataset.midiSearch = "true";
  const skills = foundry.applications.fields.createMultiSelectInput({ name: partPath("search", "skills"), value: flag.skills ?? [],
    // The skills the GM allows for searching (midi's setting), and any this one already names
    options: [...new Set([...MidiQOL.genericActions.searchSkills(), ...(flag.skills ?? [])])].map(skill => ({ value: skill, label: skillLabel(skill) })) });
  fieldset.append(compactRow(say("Search.Field.dc"), numberInput(partPath("search", "dc"), flag.dc)),
    foundry.applications.fields.createFormGroup({ label: say("Search.Field.skills"), hint: say("Search.Field.skillsHint"), input: skills }));
  const found = flag.found ?? [];
  if (found.length) fieldset.append(statusLine(say("Search.Field.foundBy", { sides: found.map(dispositionLabel).join(", ") })));
  return { fieldset, label: say("Search.Field.toggle"), hint: say("Search.Field.dcHint"), on: typeof flag.dc === "number" };
}

const PLACEABLE_TYPES = ["Token", "Tile", "Wall", "Drawing", "Note", "AmbientLight", "AmbientSound", "Region", "MeasuredTemplate"];

/** Who may use it and from how far (the record's access part), beside Hidden */
function accessPart(doc: Placeable) {
  const { row: compactRow, number: numberInput, check: checkInput } = MidiQOL.genericActions.config;
  const access = accessOf(doc) ?? {};
  const fieldset = document.createElement("fieldset");
  fieldset.dataset.midiAccess = "true";
  const core = (key: string) => game.i18n?.localize(key) ?? key;
  fieldset.append(compactRow(say("Access.toggle"), [core("SCENE.AccessibilityGM"), checkInput(partPath("access", "gmOnly"), access.gmOnly)],
    [`${core("TOKEN.DetectionRange")} (${core("DND5E.DistFtAbbr")})`, numberInput(partPath("access", "range"), access.range)]));
  return { fieldset, label: say("Access.toggle"), hint: say("Access.hint"), on: !!access.gmOnly || typeof access.range === "number" };
}

const dispositionLabel = (disposition: number) => {
  const key = Object.entries(CONST.TOKEN_DISPOSITIONS).find(([, value]) => value === disposition)?.[0];
  return key ? game.i18n?.localize(`TOKEN.DISPOSITION.${key}`) ?? key : String(disposition);
};

/** The revealSearchFind handler: only a scene placeable carrying a find DC, and only the reveal's changes */
async function gmRevealSearchFind(data: { uuid: string, disposition: number }): Promise<void> {
  const doc = fromUuidSync(data.uuid) as (Placeable & { parent?: unknown, update(changes: object): Promise<unknown> }) | null;
  if (!doc || !(doc.parent instanceof Scene) || typeof searchFlag(doc)?.dc !== "number" || typeof data.disposition !== "number") return;
  await doc.update(revealChanges(doc, data.disposition));
}

/** The kinds core hides from players with their own `hidden` */
const HIDEABLE = ["Tile", "Token", "Drawing", "Note", "AmbientLight", "AmbientSound"] as const;
/** A find DC given to a placeable that had none: hidden too (core's hidden is what keeps it from players until found) */
function hideWithDc(doc: Placeable, changes: Record<string, unknown>) {
  const dcPath = partPath("search", "dc");
  const dc = foundry.utils.getProperty(changes, dcPath) ?? (changes as Record<string, unknown>)[dcPath];
  if (typeof dc !== "number" || typeof searchFlag(doc)?.dc === "number") return;
  if (foundry.utils.hasProperty(changes, "hidden")) return;
  changes.hidden = true;
}

export function registerHidden() {
  for (const type of HIDEABLE) {
    Hooks.on(`preUpdate${type}` as never, ((doc: Placeable, changes: Record<string, unknown>) => hideWithDc(doc, changes)) as never);
    Hooks.on(`preCreate${type}` as never, ((doc: Placeable, data: Record<string, unknown>) => {
      if (typeof foundry.utils.getProperty(data, partPath("search", "dc")) === "number" && !foundry.utils.hasProperty(data, "hidden")) (doc as unknown as { updateSource(c: object): void }).updateSource({ hidden: true });
    }) as never);
  }
  MidiQOL.services.register("genericActionAccess", `${MODULE_ID}.record`, { access: (target: GenericActionTarget) => accessOf(target) }, { label: "Midi QOL World: the object's access part" });
  MidiQOL.services.register("searchables", `${MODULE_ID}.hiddenPlaceables`, hiddenPlaceables, { label: "Midi QOL World: hidden placeables with a find DC" });
  registerGMHandler("revealSearchFind", gmRevealSearchFind);
  // Hidden (any placeable) and Access (not a creature's token: midi never asks for a creature's) in its Midi QOL settings
  const { registerPart, parts: ORDER } = MidiQOL.genericActions.config;
  const placeable = (doc: unknown): doc is Placeable => !!game.user?.isGM && genericActionsOn() && doc instanceof foundry.abstract.Document
    && (doc as { parent?: unknown }).parent instanceof Scene && PLACEABLE_TYPES.includes((doc as { documentName: string }).documentName);
  registerPart(`${MODULE_ID}.search`, { order: ORDER.search, applies: placeable, build: doc => searchPart(doc as Placeable) });
  registerPart(`${MODULE_ID}.access`, { order: ORDER.access, applies: doc => placeable(doc) && !(doc instanceof TokenDocument), build: doc => accessPart(doc as Placeable) });
}
