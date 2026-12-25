import { MODULE_ID, t } from "./constants.js";

/*
 * Generic action reach, from the module's own settings: the range and sight rows of this module's generic actions (Loot, Pick
 * up, the lock actions...). They are midi's rows (its Generic Actions tab shows them with every other generic action's): this
 * window reads and sets them through MidiQOL.genericActions.reach, so there is one rule wherever it is set.
 */

type Row = ReturnType<typeof MidiQOL.genericActions.reach.rows>[number];
type Rule = Row["rule"];

const { ApplicationV2 } = foundry.applications.api;
const esc = foundry.utils.escapeHTML;
const midiText = (key: string) => game.i18n.localize(`midi-qol.GenericActions.ReachRows.${key}`);

/** This module's rows of midi's table: one for each of its generic actions that acts on a target, one for each group of lock actions */
export const reachRows = (): Row[] => MidiQOL.genericActions.reach.rows().filter(row => row.id.startsWith(`${MODULE_ID}.`));

/** Sets the rows that changed; one put back to its default is no longer stored */
export async function saveReachRows(rules: Record<string, Rule>) {
  const same = (a: Rule, b: Rule) => a.range === b.range && a.sight === b.sight;
  for (const { id, rule, fallback } of reachRows()) {
    const next = rules[id];
    if (next && !same(next, rule)) await MidiQOL.genericActions.reach.set(id, same(next, fallback) ? null : next);
  }
}

class ReachSettings extends ApplicationV2 {
  static override DEFAULT_OPTIONS = {
    id: "midi-qol-world-reach", tag: "form", classes: ["midi-qol-world-reach"],
    window: { title: `${MODULE_ID}.Settings.reach.name`, icon: "fa-solid fa-ruler", contentClasses: ["standard-form"] },
    position: { width: 560 },
    form: { handler: ReachSettings.save, closeOnSubmit: true }
  };

  protected override async _renderHTML() {
    const modes = { feet: midiText("feet"), reach: midiText("reach"), any: midiText("any") };
    const rows = reachRows().map(({ id, label, rule }, index) => {
      const mode = typeof rule.range === "number" ? "feet" : rule.range;
      const options = Object.entries(modes).map(([value, text]) => `<option value="${value}"${value === mode ? " selected" : ""}>${esc(text)}</option>`).join("");
      return `<tr>
        <td>${esc(label)}<input type="hidden" name="row.${index}.id" value="${esc(id)}"></td>
        <td><div class="midi-qol-world-reach-range"><select name="row.${index}.mode">${options}</select>
          <input type="number" name="row.${index}.feet" value="${typeof rule.range === "number" ? rule.range : ""}" min="0" step="5"></div></td>
        <td><input type="checkbox" name="row.${index}.sight"${rule.sight ? " checked" : ""}></td>
      </tr>`;
    }).join("");
    return `<p class="hint">${esc(t("Settings.reach.hint"))}</p>
      <table>
        <thead><tr><th>${esc(midiText("genericAction"))}</th><th>${esc(midiText("range"))}</th><th>${esc(midiText("sight"))}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <footer class="form-footer"><button type="submit"><i class="fa-solid fa-floppy-disk" inert></i> ${esc(game.i18n.localize("SETTINGS.Save"))}</button></footer>`;
  }

  protected override _replaceHTML(result: string, content: HTMLElement) {
    content.innerHTML = result;
  }

  static async save(this: ReachSettings, _event: Event, _form: HTMLFormElement, formData: foundry.applications.ux.FormDataExtended) {
    const { row = {} } = foundry.utils.expandObject(formData.object) as { row?: Record<string, { id: string, mode: string, feet?: number | null, sight?: boolean }> };
    const rules: Record<string, Rule> = {};
    for (const { id, mode, feet, sight } of Object.values(row)) {
      // Feet left blank or at 0: no limit
      rules[id] = { range: mode === "reach" ? mode : (mode === "feet" && Number(feet) > 0) ? Number(feet) : "any", sight: !!sight };
    }
    await saveReachRows(rules);
  }
}

export function registerReachSettings() {
  game.settings.registerMenu(MODULE_ID, "reach", {
    name: `${MODULE_ID}.Settings.reach.name`, label: `${MODULE_ID}.Settings.reach.label`, hint: `${MODULE_ID}.Settings.reach.hint`,
    icon: "fa-solid fa-ruler", type: ReachSettings, restricted: true
  });
}
