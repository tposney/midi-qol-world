import type { Recipe } from "@midi-qol/types";
import { MODULE_ID } from "../constants.js";
import { partPath } from "./record.js";
import { objectEntries, objectState, openRulesEditor, RULES_BEHAVIOR } from "./behaviour.js";
import { trapActor } from "./traps.js";

/*
 * Ready-made object behaviours, named for what they do, not what the object looks like (a lever, a chain or a statue's
 * eye is only its image and name): combined by adding more than one (Toggle + Door follows its state). Each is offered
 * twice: in the object's Rules part, where it may also give the object its states (and a region its "Run its rules"
 * behaviour), and as a recipe where midi's entry editor adds a rule to an object. The effects follow the object's state,
 * so whatever changes it (a use, a check, another object's rule) works the same. What a behaviour can't know (which
 * door, which lights, the results' texts) is filled in in the editor, which opens after one is added.
 * Words: `midi-qol-world.Behaviour.<id>.Label` / `.Hint`.
 */

type Rule = { id: string, on: string, label?: string, takes?: string, do: Record<string, unknown>[] };
type Doc = foundry.abstract.Document.Any & { uuid: string, documentName?: string, name?: string, text?: string, update(changes: object): Promise<unknown> };

const say = (key: string, data?: Record<string, string>) => data ? game.i18n.format(`${MODULE_ID}.Behaviour.${key}`, data) : game.i18n.localize(`${MODULE_ID}.Behaviour.${key}`);

/** What players call the object: its name (a note's or drawing's text), if it has one */
const nameOf = (doc: Doc | undefined) => (doc?.name || doc?.text || "").trim();
/** A use's label from the object's name ("Use the rusty lever"), else the plain verb */
const useLabel = (verb: string, doc: Doc | undefined) => nameOf(doc) ? say(`verb.${verb}Named`, { name: nameOf(doc) }) : say(`verb.${verb}`);

/** The trap item a new trap rule starts with: the traps actor's Poisoned Darts, if it has them */
const defaultTrap = () => trapActor()?.items.find(i => i.getFlag(MODULE_ID as never, "trapKey" as never) === "dnd5e:dmgPoisonedDarts")?.uuid ?? "";

const ON_OFF = ["off", "on"] as const;
const ANY = ["Tile", "Wall", "Drawing", "Note", "Region", "AmbientLight", "AmbientSound"] as const;

export interface ObjectBehaviour {
  id: string;
  /** The kinds of document it suits */
  documents: readonly string[];
  /** States it needs (set when the object has none) */
  states?: readonly string[];
  /** Its rule, for this object (none: as a recipe) */
  rule: (doc?: Doc) => Rule;
  /** A region's: needs the "Run its rules" behaviour so its events are raised */
  regionBehavior?: boolean;
  /** On/off behaviours: not for a door, which has its own states */
  notDoors?: boolean;
}

export const OBJECT_BEHAVIOURS: readonly ObjectBehaviour[] = [
  { id: "toggle", documents: ANY, states: ON_OFF, notDoors: true,
    rule: doc => ({ id: "toggle", on: "object.used", label: useLabel("use", doc), do: [{ objectState: { step: "next" } }] }) },
  { id: "doorFollows", documents: ANY, states: ON_OFF, notDoors: true,
    rule: () => ({ id: "door", on: "object.state", do: [{ door: { door: "", state: "follow" } }] }) },
  { id: "showFollows", documents: ANY, states: ON_OFF, notDoors: true,
    rule: () => ({ id: "show", on: "object.state", do: [{ show: { documents: [], hidden: "follow" } }] }) },
  { id: "examine", documents: ANY,
    rule: doc => ({ id: "examine", on: "object.used", label: useLabel("examine", doc), takes: "none", do: [{ examine: { skills: ["inv", "prc"], to: "self",
      results: [{ dc: 10, text: say("examine.low") }, { dc: 15, text: say("examine.high") }] } }] }) },
  { id: "read", documents: ANY,
    rule: doc => ({ id: "read", on: "object.used", label: useLabel("read", doc), takes: "none", do: [{ reveal: { text: say("read.text"), to: "self" } }] }) },
  { id: "trapWhenEntered", documents: ["Region"], regionBehavior: true,
    rule: () => ({ id: "trap", on: "object.entered", do: [{ trap: { item: defaultTrap() } }] }) }
];

const isDoor = (doc: unknown) => doc instanceof WallDocument && !!(doc as WallDocument.Implementation).door;
export const behavioursFor = (doc: unknown) => OBJECT_BEHAVIOURS.filter(b => b.documents.includes((doc as Doc | undefined)?.documentName ?? "") && !(b.notDoors && isDoor(doc)));

/** The behaviours as recipes for an object's rules in midi's entry editor */
export const OBJECT_RECIPES: readonly Recipe[] = OBJECT_BEHAVIOURS.map(b => ({
  id: `${MODULE_ID}.${b.id}`, homes: ["object"], entry: () => { const { id: _id, ...rule } = b.rule(); return rule as never; },
  label: `${MODULE_ID}.Behaviour.${b.id}.Label`, hint: `${MODULE_ID}.Behaviour.${b.id}.Hint`
}));

/**
 * A behaviour added to an object: its rule after the object's (an id already used gets a suffix), its states set when the
 * object has none, a region's behaviour added
 */
export async function addBehaviour(doc: Doc, id: string): Promise<boolean> {
  const behaviour = OBJECT_BEHAVIOURS.find(b => b.id === id);
  if (!behaviour || !behaviour.documents.includes(doc.documentName ?? "")) return false;
  const existing = objectEntries(doc);
  const used = new Set(existing.map(e => e.id));
  const rule = behaviour.rule(doc);
  let ruleId = rule.id;
  for (let n = 2; used.has(ruleId); n++) ruleId = `${rule.id}${n}`;
  const changes: Record<string, unknown> = { [partPath("entries")]: [...existing, { ...rule, id: ruleId }] };
  if (behaviour.states && !objectState(doc).states?.length) {
    changes[partPath("state", "states")] = [...behaviour.states];
    changes[partPath("state", "value")] = behaviour.states[0];
  }
  await doc.update(changes);
  const region = doc as unknown as { behaviors?: { some(fn: (b: { type: string }) => boolean): boolean }, createEmbeddedDocuments?: (type: string, data: object[]) => Promise<unknown> };
  if (behaviour.regionBehavior && region.behaviors && !region.behaviors.some(b => b.type === RULES_BEHAVIOR))
    await region.createEmbeddedDocuments?.("RegionBehavior", [{ type: RULES_BEHAVIOR, name: say("behaviorName"), system: {} }]);
  return true;
}

/** The Rules part's picker: a behaviour for this kind of object, added, then the editor to fill it in */
function onRenderPlaceableConfig(app: { document?: Doc }, html: HTMLElement) {
  const doc = app.document;
  const fieldset = html.querySelector<HTMLFieldSetElement>("fieldset[data-midi-world-rules]");
  if (!doc || !fieldset || fieldset.querySelector("[data-midi-world-behaviours]")) return;
  const behaviours = behavioursFor(doc);
  if (!behaviours.length) return;
  const select = foundry.applications.fields.createSelectInput({ name: "", options: behaviours.map(b => ({ value: b.id, label: say(`${b.id}.Label`) })) });
  select.dataset.midiWorldBehaviours = "true";
  const line = document.createElement("p");
  line.className = "hint";
  const hint = () => { line.textContent = say(`${select.value}.Hint`); };
  hint();
  select.addEventListener("change", hint);
  const add = document.createElement("button");
  add.type = "button";
  add.innerHTML = `<i class="fa-solid fa-plus"></i> ${say("add")}`;
  add.addEventListener("click", async () => {
    if (await addBehaviour(doc, select.value)) await openRulesEditor(doc as never);
  });
  const group = foundry.applications.fields.createFormGroup({ label: say("label"), input: select });
  group.querySelector(".form-fields")?.append(add);
  fieldset.prepend(group, line);
}

export function registerBehaviours() {
  MidiQOL.services.register("entryRecipes", `${MODULE_ID}.objects`, { recipes: home => home === "object" ? OBJECT_RECIPES : [] }, { label: "Midi QOL World: object behaviours" });
  Hooks.on("renderPlaceableConfig", (app, html) => onRenderPlaceableConfig(app as never, html as HTMLElement));
}
