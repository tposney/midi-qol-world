import type { Recipe } from "@midi-qol/types";
import { MODULE_ID } from "../constants.js";
import { partPath } from "./record.js";
import { objectEntries, objectState, openRulesEditor, RULES_BEHAVIOR } from "./behaviour.js";
import { trapActor } from "./traps.js";

/*
 * Ready-made object rules. A preset is a whole object (its states and every rule it needs: a lever's use and the door
 * it opens), applied from the object's Rules part; a recipe is one rule, offered where midi's entry editor adds an entry
 * to an object. What a preset can't know (which door, which lights, the trap's item) is left for the GM to fill in the
 * editor, which opens after a preset is applied. Words: `midi-qol-world.Preset.<id>.*` and `midi-qol-world.Recipe.<id>.*`.
 */

type Rule = { id: string, on: string, label?: string, takes?: string, do: Record<string, unknown>[] };
type Doc = foundry.abstract.Document.Any & { uuid: string, documentName?: string, update(changes: object): Promise<unknown> };

const say = (key: string) => game.i18n.localize(`${MODULE_ID}.${key}`);

/** A trap item the pressure plate starts with: the traps actor's Poisoned Darts, if it has them */
const defaultTrap = () => trapActor()?.items.find(i => i.getFlag(MODULE_ID as never, "trapKey" as never) === "dnd5e:dmgPoisonedDarts")?.uuid ?? "";

/* The rules, each a recipe too */

const RULES = {
  stepState: (): Omit<Rule, "id"> => ({ on: "object.used", label: say("Preset.lever.use"), do: [{ objectState: { step: "next" } }] }),
  door: (): Omit<Rule, "id"> => ({ on: "object.used", label: say("Recipe.door.use"), do: [{ door: { door: "", state: "toggle" } }] }),
  showOnState: (): Omit<Rule, "id"> => ({ on: "object.state", do: [
    { show: { documents: [], hidden: false }, if: "event.to === 'on'" },
    { show: { documents: [], hidden: true }, if: "event.to === 'off'" }] }),
  examine: (): Omit<Rule, "id"> => ({ on: "object.used", label: say("Preset.focalPoint.use"), takes: "none", do: [{ examine: { skills: ["inv", "prc"], to: "self",
    results: [{ dc: 10, text: say("Preset.focalPoint.low") }, { dc: 15, text: say("Preset.focalPoint.high") }] } }] }),
  read: (): Omit<Rule, "id"> => ({ on: "object.used", label: say("Preset.sign.use"), takes: "none", do: [{ reveal: { text: say("Preset.sign.text"), to: "self" } }] }),
  trapOnEnter: (): Omit<Rule, "id"> => ({ on: "object.entered", do: [{ trap: { item: defaultTrap() } }] })
};

export const OBJECT_RECIPES: readonly Recipe[] = (Object.keys(RULES) as (keyof typeof RULES)[]).map(id => ({
  id: `${MODULE_ID}.${id}`, homes: ["object"], entry: () => RULES[id]() as never,
  label: `${MODULE_ID}.Recipe.${id}.Label`, hint: `${MODULE_ID}.Recipe.${id}.Hint`
}));

/* The presets */

export interface ObjectPreset {
  id: string;
  /** The kinds of document it suits */
  documents: readonly string[];
  states?: readonly string[];
  rules: () => Rule[];
  /** A region's: the "Run its rules" behaviour, so its region events are raised */
  regionBehavior?: boolean;
}

export const OBJECT_PRESETS: readonly ObjectPreset[] = [
  { id: "lever", documents: ["Tile", "Wall", "Drawing", "Note"], states: ["off", "on"],
    rules: () => [{ id: "lever", ...RULES.stepState(), do: [{ objectState: { step: "next" } }, { door: { door: "", state: "toggle" } }] }] },
  { id: "lightSwitch", documents: ["Tile", "Wall", "Drawing", "Note"], states: ["off", "on"],
    rules: () => [{ id: "switch", ...RULES.stepState(), label: say("Preset.lightSwitch.use") }, { id: "lights", ...RULES.showOnState() }] },
  { id: "focalPoint", documents: ["Tile", "Drawing", "Note", "Region", "Wall"], rules: () => [{ id: "examine", ...RULES.examine() }] },
  { id: "sign", documents: ["Tile", "Drawing", "Note", "Wall"], rules: () => [{ id: "read", ...RULES.read() }] },
  { id: "pressurePlate", documents: ["Region"], regionBehavior: true, rules: () => [{ id: "plate", ...RULES.trapOnEnter() }] }
];

export const presetsFor = (doc: unknown) => OBJECT_PRESETS.filter(p => p.documents.includes((doc as Doc | undefined)?.documentName ?? ""));

/** A preset applied to an object: its rules added to the object's (an id already used gets a suffix), its states set when it has none, a region's behaviour added */
export async function applyPreset(doc: Doc, id: string): Promise<boolean> {
  const preset = OBJECT_PRESETS.find(p => p.id === id);
  if (!preset || !preset.documents.includes(doc.documentName ?? "")) return false;
  const existing = objectEntries(doc);
  const used = new Set(existing.map(e => e.id));
  const added = preset.rules().map(rule => {
    let ruleId = rule.id;
    for (let n = 2; used.has(ruleId); n++) ruleId = `${rule.id}${n}`;
    used.add(ruleId);
    return { ...rule, id: ruleId };
  });
  const state = objectState(doc);
  const changes: Record<string, unknown> = { [partPath("entries")]: [...existing, ...added] };
  if (preset.states && !state.states?.length) {
    changes[partPath("state", "states")] = [...preset.states];
    changes[partPath("state", "value")] = preset.states[0];
  }
  await doc.update(changes);
  const behaviors = (doc as unknown as { behaviors?: { some(fn: (b: { type: string }) => boolean): boolean }, createEmbeddedDocuments?: (type: string, data: object[]) => Promise<unknown> });
  if (preset.regionBehavior && behaviors.behaviors && !behaviors.behaviors.some(b => b.type === RULES_BEHAVIOR))
    await behaviors.createEmbeddedDocuments?.("RegionBehavior", [{ type: RULES_BEHAVIOR, name: say("Preset.behaviorName"), system: {} }]);
  return true;
}

/** The Rules part's preset picker: a preset for this kind of object, applied, then the editor to fill it in */
function onRenderPlaceableConfig(app: { document?: Doc }, html: HTMLElement) {
  const doc = app.document;
  const fieldset = html.querySelector<HTMLFieldSetElement>("fieldset[data-midi-world-rules]");
  if (!doc || !fieldset || fieldset.querySelector("[data-midi-world-presets]")) return;
  const presets = presetsFor(doc);
  if (!presets.length) return;
  const select = foundry.applications.fields.createSelectInput({ name: "", options: presets.map(p => ({ value: p.id, label: say(`Preset.${p.id}.Label`) })) });
  select.dataset.midiWorldPresets = "true";
  const hint = () => say(`Preset.${select.value}.Hint`);
  const line = document.createElement("p");
  line.className = "hint";
  line.textContent = hint();
  select.addEventListener("change", () => { line.textContent = hint(); });
  const apply = document.createElement("button");
  apply.type = "button";
  apply.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> ${say("Preset.apply")}`;
  apply.addEventListener("click", async () => {
    if (await applyPreset(doc, select.value)) await openRulesEditor(doc as never);
  });
  const group = foundry.applications.fields.createFormGroup({ label: say("Preset.label"), input: select });
  group.querySelector(".form-fields")?.append(apply);
  fieldset.prepend(group, line);
}

export function registerPresets() {
  MidiQOL.services.register("entryRecipes", `${MODULE_ID}.objects`, { recipes: home => home === "object" ? OBJECT_RECIPES : [] }, { label: "Midi QOL World: object rules" });
  Hooks.on("renderPlaceableConfig", (app, html) => onRenderPlaceableConfig(app as never, html as HTMLElement));
}
