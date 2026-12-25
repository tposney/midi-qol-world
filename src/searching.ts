import { inStartedCombat, MODULE_ID } from "./constants.js";

/*
 * Searching that takes time (the rules: a room takes about 10 minutes; trying again, each attempt might take a minute;
 * older editions' take 20). Each search is an effect on the searcher, and all there is to it:
 *   - it lasts its setting's minutes, ending as world time passes;
 *   - a fight starting, or its bearer taking an action, ends it early (DAE's special durations);
 *   - its own rules search. Searching: a check made unseen for each minute of its time that passes, what is found
 *     shown then, and a line when its time is up. Searching thoroughly: no check; when its whole time has run out, and
 *     only then, what a 20 on the die finds.
 * midi's Search, out of combat, gives the searcher the status with id `searching` when one is defined, in place of a
 * check; Search thoroughly is this module's own generic action. Any other activity that takes time is the same kind of
 * effect with other rules.
 */

const THOROUGH = `${MODULE_ID}.searchThorough`;
const t = (key: string) => game.i18n?.localize(`${MODULE_ID}.Searching.${key}`) ?? key;
const expired = { on: "ended", if: "event.expired" };
/** Each search's own rules (a rule in one of an effect's changes would be its bearer's, which doesn't hear the effect end) */
const SEARCHES = {
  searching: { minutes: "searchMinutes", entries: () => [
    { id: "searching", on: "timePassed", if: "event.minutes > 0", do: [{ type: "search", rolls: "@event.minutes" }] },
    { id: "searched", ...expired, do: [{ type: "tell", to: "all", text: t("finished") }] }
  ] },
  searchingThoroughly: { minutes: "searchThoroughMinutes", entries: () => [{ id: "searched", ...expired, do: [{ type: "search", take: "20" }] }] }
} as const;

/** The search's effect as the settings have it now; none while searching takes no time */
function searchEffect(id: keyof typeof SEARCHES) {
  const value = game.settings.get(MODULE_ID, SEARCHES[id].minutes);
  if (!game.settings.get(MODULE_ID, "searchTakesTime") || !(value > 0)) return undefined;
  return {
    name: t(id), img: "icons/svg/eye.svg", statuses: [id], duration: { value, units: "minutes" as const },
    // Deleted when its time runs out, whatever the world's expiry settings: the delete carries why it ended
    flags: { dae: { specialDuration: ["combatStart", "joinCombat", "Turn Action", "Bonus Action", "isMoved"], expiryMode: "delete" as const }, "midi-qol": { entries: SEARCHES[id].entries() } }
  };
}

/** The Searching status midi's Search gives, as the settings have it now. From setup: dnd5e builds the status list after init */
export function defineSearching() {
  // By id, never by position: core's status list drops the id of every status after one spliced out of it
  const statuses = CONFIG.statusEffects as unknown as { [id: string]: unknown };
  delete statuses.searching;
  const effect = searchEffect("searching");
  if (effect) statuses.searching = { id: "searching", ...effect };
}

export function registerSearching() {
  game.settings.register(MODULE_ID, "searchTakesTime", {
    name: `${MODULE_ID}.Settings.searchTakesTime.name`, hint: `${MODULE_ID}.Settings.searchTakesTime.hint`,
    scope: "world", config: true, type: Boolean, default: true, onChange: defineSearching
  });
  for (const [key, initial] of [["searchMinutes", 10], ["searchThoroughMinutes", 20]] as const) game.settings.register(MODULE_ID, key, {
    name: `${MODULE_ID}.Settings.${key}.name`, hint: `${MODULE_ID}.Settings.${key}.hint`,
    scope: "world", config: true, type: Number, default: initial, onChange: defineSearching
  });
}

/** Search thoroughly (take 20): offered out of combat while searching takes time */
export function registerThoroughSearch() {
  globalThis.MidiQOL.genericActions.register(THOROUGH, {
    label: `${MODULE_ID}.Searching.thorough`, hint: `${MODULE_ID}.Searching.thoroughHint`, icon: "fa-solid fa-magnifying-glass-plus",
    targets: "self", cost: { action: 1 }, priority: 48,
    relevant: ({ subject }) => !!searchEffect("searchingThoroughly") && !inStartedCombat(subject),
    run: async ({ subject }) => { await subject.actor?.createEmbeddedDocuments("ActiveEffect", [searchEffect("searchingThoroughly")!]); }
  });
}
