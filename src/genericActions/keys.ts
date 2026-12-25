import type { ConfigPart } from "@midi-qol/types";
import { MODULE_ID } from "../constants.js";
import { keyList, masterKeysAt, type SceneMasterKeys } from "../logic.js";

/*
 * Keys. An item is a key when it has the Key property (a dnd5e item property the module adds to loot, tools,
 * consumables, equipment and containers); the GM's key pickers list the world's key items by name and store each by
 * its identifier (its name, without one), which is what a carried copy is matched by.
 *
 * Master keys open every lock of a place, whatever its own keys: the world's (a setting), a scene's, and a level's
 * (both kept on the scene, flags.midi-qol-world.masterKeys: { scene, levels: { <level id> } }), so a copied scene
 * keeps them. They are set in the scene's Midi QOL settings and from the module's settings.
 */

export const KEY = "midiKey";
const KEY_TYPES = ["loot", "tool", "consumable", "equipment", "container"] as const;
const FLAG = `flags.${MODULE_ID}.masterKeys`;

type Dnd5eConfig = { itemProperties: { [key: string]: { label: string } }, validProperties: { [type: string]: Set<string> } };
type KeyItem = { name: string, folder?: { name?: string } | null, system: { identifier?: string, properties?: Set<string> } };
type Placed = { parent?: unknown, level?: string | null, levels?: Iterable<string> | null };
type Option = { value: string, label: string, group?: string, selected?: boolean };

const say = (key: string) => game.i18n.localize(`${MODULE_ID}.Keys.${key}`);
const valueOf = (item: KeyItem) => (item.system.identifier || item.name).trim().toLowerCase();

/** The Key property: at init, before world items are prepared */
export function registerKeyProperty() {
  const config = (CONFIG as unknown as { DND5E: Dnd5eConfig }).DND5E;
  config.itemProperties[KEY] ??= { label: `${MODULE_ID}.Keys.property` };
  for (const type of KEY_TYPES) (config.validProperties[type] ??= new Set()).add(KEY);
}

/** The world's key items as choices, by name under their folder; a chosen key that is no world item stays a choice */
export function keyOptions(chosen: readonly string[]): Option[] {
  const options = new Map<string, Option>();
  for (const item of game.items as unknown as Iterable<KeyItem & { system: { container?: string | null } }>) {
    // Items sharing an identifier are one key (a copy of it): listed once, under the shortest name
    if (!item.system.properties?.has(KEY) || (options.get(valueOf(item))?.label.length ?? Infinity) <= item.name.length) continue;
    options.set(valueOf(item), { value: valueOf(item), label: item.name, group: item.folder?.name ?? "" });
  }
  for (const key of chosen) if (!options.has(key)) options.set(key, { value: key, label: key });
  return [...options.values()].sort((a, b) => (a.group ?? "").localeCompare(b.group ?? "") || a.label.localeCompare(b.label));
}

/** A picker of keys: a multi-select by name, saved as a list */
export function keyPicker(name: string, stored: unknown): HTMLElement {
  const chosen = keyList(stored);
  return foundry.applications.fields.createMultiSelectInput({ name, value: chosen, options: keyOptions(chosen), type: "multi" } as never);
}

/** The master keys of where a lock is (a wall, a token, a tile on a scene; anything else: the world's only) */
export function masterKeys(target: unknown): string[] {
  const placed = (target ?? {}) as Placed;
  const scene = placed.parent instanceof Scene ? placed.parent : undefined;
  const on = placed.level ? [placed.level] : [...(placed.levels ?? [])];
  return masterKeysAt(game.settings.get(MODULE_ID, "masterKeys"), scene ? foundry.utils.getProperty(scene, FLAG) as SceneMasterKeys | undefined : undefined,
    on, scene ? scene.levels.map(level => level.id!) : []);
}

/** A scene's Master keys tab (its Midi QOL settings): the keys of the whole scene, and of each level */
function scenePart(scene: Scene.Implementation): ConfigPart {
  const stored = (foundry.utils.getProperty(scene, FLAG) ?? {}) as SceneMasterKeys;
  const fieldset = document.createElement("fieldset");
  const row = (label: string, name: string, keys: unknown) => foundry.applications.fields.createFormGroup({ label, input: keyPicker(`${FLAG}.${name}`, keys) } as never);
  fieldset.append(row(say("wholeScene"), "scene", stored.scene));
  // One level is the scene itself
  if (scene.levels.size > 1) for (const level of scene.levels) fieldset.append(row(level.name || level.id!, `levels.${level.id}`, stored.levels?.[level.id!]));
  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = say("sceneHint");
  fieldset.append(hint);
  const on = keyList(stored.scene).length > 0 || Object.values(stored.levels ?? {}).some(keys => keyList(keys).length > 0);
  return { fieldset, label: say("masterKeys"), on, hint: say("sceneHint") };
}

const { ApplicationV2 } = foundry.applications.api;

/** The world's master keys: opened from the module's settings */
class WorldMasterKeys extends ApplicationV2 {
  static override DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-master-keys`, tag: "form", classes: ["standard-form"],
    window: { title: `${MODULE_ID}.Settings.masterKeys.name`, icon: "fa-solid fa-key", contentClasses: ["standard-form"] },
    position: { width: 480, height: "auto" as const },
    form: { handler: WorldMasterKeys.save, closeOnSubmit: true }
  };

  protected override async _renderHTML(): Promise<HTMLElement> {
    const body = document.createElement("div");
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = game.i18n.localize(`${MODULE_ID}.Settings.masterKeys.hint`);
    const footer = document.createElement("footer");
    footer.className = "form-footer";
    footer.innerHTML = `<button type="submit"><i class="fa-solid fa-floppy-disk"></i> ${foundry.utils.escapeHTML(game.i18n.localize("Save"))}</button>`;
    body.append(foundry.applications.fields.createFormGroup({ label: say("masterKeys"), input: keyPicker("keys", game.settings.get(MODULE_ID, "masterKeys")) } as never), hint, footer);
    return body;
  }

  protected override _replaceHTML(result: HTMLElement, content: HTMLElement) {
    content.replaceChildren(result);
  }

  static async save(this: WorldMasterKeys, _event: Event, _form: HTMLFormElement, formData: foundry.applications.ux.FormDataExtended) {
    await game.settings.set(MODULE_ID, "masterKeys", keyList((formData.object as { keys?: unknown }).keys));
  }
}

export function registerKeySettings() {
  game.settings.register(MODULE_ID, "masterKeys", { scope: "world", config: false, type: Array, default: [] });
  game.settings.registerMenu(MODULE_ID, "masterKeys", {
    name: `${MODULE_ID}.Settings.masterKeys.name`, label: `${MODULE_ID}.Settings.masterKeys.label`, hint: `${MODULE_ID}.Settings.masterKeys.hint`,
    icon: "fa-solid fa-key", type: WorldMasterKeys, restricted: true
  });
}

/** The scene's Master keys tab, after midi's own parts */
export function registerMasterKeys() {
  MidiQOL.genericActions.config.registerPart(`${MODULE_ID}.masterKeys`, {
    order: MidiQOL.genericActions.config.parts.rules + 5,
    applies: doc => !!game.user?.isGM && doc instanceof Scene,
    build: doc => scenePart(doc as Scene.Implementation)
  });
}
