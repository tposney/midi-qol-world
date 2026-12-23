import { MODULE_ID, t } from "./constants.js";
import { groupLoad, type Load } from "./logic.js";

/*
 * A group's encumbrance (dnd5e gives a group none): what its members carry plus the group's own inventory (and its
 * coins, with dnd5e's currency weight), against the sum of what each member can carry. Members are its characters and
 * NPCs; a vehicle has its own capacity and inventory and is left out. Read when asked (`attributes.encumbrance` is a
 * getter), since the members may be prepared after the group; wrapped at init, as world actors are prepared before
 * setup. Shown as the first card of the inventory tab's sidebar, beside the members' own, on dnd5e's and Tidy's group
 * sheets.
 */

type Encumbrance = Load & { max: number };
type ItemSystem = { container?: unknown, totalWeightIn?: (units: string) => number };
type Dnd5eWeights = {
  utils: { convertWeight(value: number, from: string, options: { to: string, legacy: boolean }): { value: number } },
  settings: { metricWeightUnits?: boolean }
};
type EncumbranceConfig = { baseUnits: Record<string, Record<string, string>>, currencyPerWeight: Record<string, number> };
type GroupSystem = { parent: Actor.Implementation, attributes?: Record<string, unknown>, currency?: Record<string, number>, members?: { actor?: Actor.Implementation | null }[] };

const enabled = () => game.settings.get(MODULE_ID, "groupEncumbrance");
const dnd5e = () => (globalThis as unknown as { dnd5e: Dnd5eWeights }).dnd5e;
const encumbranceConfig = () => (CONFIG as unknown as { DND5E: { encumbrance: EncumbranceConfig } }).DND5E.encumbrance;

const measure = () => dnd5e().settings.metricWeightUnits ? "metric" : "imperial";
/** The units the group's load is in: dnd5e's default weight units */
const units = () => encumbranceConfig().baseUnits.default[measure()];

/** A member's encumbrance in the group's units (a type with its own units, as a vehicle's tons, converted) */
function memberLoad(actor: Actor.Implementation): Load | undefined {
  const encumbrance = (actor.system as { attributes?: { encumbrance?: Encumbrance } }).attributes?.encumbrance;
  if (!encumbrance?.thresholds) return undefined;
  const from = (encumbranceConfig().baseUnits[actor.type as string] ?? encumbranceConfig().baseUnits.default)[measure()];
  const to = units();
  const convert = (n: number) => from === to || !Number.isFinite(n) ? n : dnd5e().utils.convertWeight(n, from, { to, legacy: false }).value;
  const { encumbered, heavilyEncumbered, maximum } = encumbrance.thresholds;
  return { value: convert(encumbrance.value), thresholds: { encumbered: convert(encumbered), heavilyEncumbered: convert(heavilyEncumbered), maximum: convert(maximum) } };
}

/** The group's own inventory: its top-level items (a container's weight includes its contents) and its coins */
function ownWeight(group: GroupSystem): number {
  const to = units();
  let weight = group.parent.items.reduce((total, item) => {
    const system = item.system as ItemSystem;
    return system.container ? total : total + (system.totalWeightIn?.(to) ?? 0);
  }, 0);
  if (game.settings.get("dnd5e" as never, "currencyWeight" as never) && group.currency) {
    const coins = Object.values(group.currency).reduce((n, count) => n + Math.max(Number(count) || 0, 0), 0);
    weight += coins / encumbranceConfig().currencyPerWeight[measure()];
  }
  return weight;
}

/** The group's encumbrance, or undefined when the setting is off */
export function groupEncumbrance(group: GroupSystem) {
  if (!enabled()) return undefined;
  const members = (group.members ?? []).flatMap(m => m.actor && !["vehicle", "group"].includes(m.actor.type as string) ? [m.actor] : []);
  const own = ownWeight(group);
  return { ...groupLoad(members.flatMap(actor => memberLoad(actor) ?? []), own), own: Math.round(own * 10) / 10, units: units() };
}

export function registerGroupEncumbrance() {
  const { libWrapper } = globalThis as unknown as { libWrapper: { register(module: string, target: string, fn: unknown, type: string): void } };
  libWrapper.register(MODULE_ID, "CONFIG.Actor.dataModels.group.prototype.prepareDerivedData", function (this: GroupSystem, wrapped: () => void) {
    wrapped();
    if (!this.attributes) return;
    Object.defineProperty(this.attributes, "encumbrance", { get: () => groupEncumbrance(this), configurable: true, enumerable: false });
  }, "WRAPPER");
  // No Encumbered statuses on the group: dnd5e sets them on the actor's own updates, which a member's change isn't
  libWrapper.register(MODULE_ID, "CONFIG.Actor.documentClass.prototype.updateEncumbrance", function (this: Actor.Implementation, wrapped: (...args: unknown[]) => unknown, ...args: unknown[]) {
    return (this.type as string) === "group" ? undefined : wrapped(...args);
  }, "MIXED");
}

type GroupLoad = NonNullable<ReturnType<typeof groupEncumbrance>>;
const esc = (text: string) => foundry.utils.escapeHTML(text);
const number = (n: number) => Number.isFinite(n) ? n.toLocaleString(game.i18n!.lang, { maximumFractionDigits: 1 }) : "∞";
const CARD_CLASS = `${MODULE_ID}-group-load`;

/** What the card's tooltip says: the members' share, the group's own, what they can carry */
function tooltip(load: GroupLoad): string {
  return t("GroupEncumbrance.Tooltip", { members: number(load.value - load.own), own: number(load.own), max: number(load.max), units: load.units });
}

const loadOf = (actor: Actor.Implementation | null | undefined) => actor && (actor.type as string) === "group" ? groupEncumbrance(actor.system as unknown as GroupSystem) : undefined;

/** dnd5e's sheet: a card as its members' (meter, portrait, name), first in the inventory sidebar */
async function dnd5eCard(app: { document: Actor.Implementation, inventorySource?: Actor.Implementation }, element: HTMLElement) {
  const sidebar = element.querySelector('.tab[data-tab="inventory"] .sidebar');
  sidebar?.querySelector(`.${CARD_CLASS}`)?.remove();
  const load = loadOf(app.document);
  if (!sidebar || !load || (app.inventorySource && app.inventorySource !== app.document)) return;
  const meter = await foundry.applications.handlebars.renderTemplate("systems/dnd5e/templates/inventory/encumbrance.hbs", { encumbrance: load });
  if (sidebar.querySelector(`.${CARD_CLASS}`)) return;
  sidebar.insertAdjacentHTML("afterbegin", `<div class="encumbrance card ${CARD_CLASS}" data-tooltip="${esc(tooltip(load))}">${meter}
    <div class="stats"><div class="portrait"><img src="${esc(app.document.img ?? "")}" alt=""></div>
    <div class="pane"><strong class="name">${esc(t("GroupEncumbrance.Label"))}</strong></div></div></div>`);
}

/** Tidy's sheet: a card as its members' (portrait, name, meter), kept by Tidy across its re-renders */
function tidyCard(actor: Actor.Implementation): string {
  const load = loadOf(actor);
  if (!load) return "";
  const level = load.pct > load.stops.heavilyEncumbered ? "high" : load.pct > load.stops.encumbered ? "medium" : "low";
  return `<div class="actor-container flexrow ${CARD_CLASS}" data-tooltip="${esc(tooltip(load))}">
    <div class="actor-image-container flexshrink"><div class="actor-image transparent"><img src="${esc(actor.img ?? "")}" alt=""></div></div>
    <div class="actor-name flexcol"><h4 class="font-label-medium">${esc(t("GroupEncumbrance.Label"))}</h4>
      <div class="separated-list"><span class="font-body-medium color-text-lighter">${esc(t("GroupEncumbrance.Hint"))}</span></div>
      <div role="meter" aria-valuemin="0" aria-valuenow="${load.pct}" aria-valuetext="${load.value}" aria-valuemax="${load.max}" class="meter progress encumbrance theme-dark ${level}"
        style="--bar-percentage: ${load.pct}%; --encumbrance-low: ${load.stops.encumbered}%; --encumbrance-high: ${load.stops.heavilyEncumbered}%;">
        <div class="label"><i class="fas fa-weight-hanging text-label-icon"></i> <span class="value font-weight-label">${number(load.value)}</span>
          <span class="separator">/</span> <span class="max color-text-default">${number(load.max)}</span></div></div>
    </div></div>`;
}

type TidyApi = { registerGroupContent(content: unknown, options?: unknown): void, models: { HtmlContent: new (options: unknown) => unknown } };
let tidyDone = false;
function registerTidy(api: TidyApi) {
  if (tidyDone) return;
  tidyDone = true;
  api.registerGroupContent(new api.models.HtmlContent({
    html: (context: { actor?: Actor.Implementation, document?: Actor.Implementation }) => tidyCard((context.actor ?? context.document)!),
    enabled: (context: { actor?: Actor.Implementation, document?: Actor.Implementation }) => !!loadOf(context.actor ?? context.document),
    injectParams: { selector: ".tidy-tab.inventory aside.sidebar", position: "afterbegin" }
  }), { layout: "quadrone" });
}

/** The group's card on its sheets. Tidy announces its API once: listened for from load, or taken if already out */
export function registerGroupLoadCards() {
  Hooks.on("renderGroupActorSheet" as never, ((app: never, element: HTMLElement) => { void dnd5eCard(app, element); }) as never);
  Hooks.once("tidy5e-sheet.ready" as never, registerTidy as never);
  const api = (game.modules.get("tidy5e-sheet" as never) as { active?: boolean, api?: TidyApi } | undefined);
  if (api?.active && api.api) registerTidy(api.api);
}
