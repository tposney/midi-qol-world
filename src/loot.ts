import { inStartedCombat, LOOT_IN_SIGHT_INTERACTION, LOOT_INTERACTION, LOOT_SERVICE, MODULE_ID, PILE_KIND, PROVIDERS, setting, t } from "./constants.js";
import { isBody, lootOf, ownProvider, registerOwnProvider } from "./providers/own.js";
import { isPile, itemPilesActive, itemPilesProvider, registerItemPilesHooks } from "./providers/itemPiles.js";
import type { LootOptions, LootProvider } from "./types.js";

/*
 * Loot (plan ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md, stage 2): a creature loots a defeated
 * one, or an Item Piles pile, through midi's interaction registry, so midi's reach and sight rule (the GM's row on the
 * Interactions tab) and the turn's action apply. What looting does is the loot service's: Item Piles when it is
 * active, the module's own window otherwise; another module may register its provider:
 *   MidiQOL.services.register("midi-qol-world.loot", "my-module.loot", { loot: async (subject, targets, options) => true });
 */

/** The loot service: a provider loots the targets for the subject (true: done; false: not) */
export function defineLootService(services: typeof MidiQOL.services) {
  const service = services.define<LootProvider>(LOOT_SERVICE, {
    kind: "single", description: "Looting a defeated creature or a pile: what opens and what moves",
    selector: () => { const chosen = setting("lootProvider"); return chosen === "auto" ? undefined : chosen; }
  });
  service.register(PROVIDERS.own, ownProvider, { priority: 0, label: "Midi QOL World" });
  service.register(PROVIDERS.itemPiles, itemPilesProvider, { priority: 10, available: itemPilesActive, label: "Item Piles" });
  return service;
}

/** What Loot acts on: a pile, or a body (a defeated or unconscious creature) */
const lootable = (token: TokenDocument.Implementation) => isPile(token) || (!!token.actor && isBody(token.actor));
/** Whether there is something to take (a pile is Item Piles' to judge) */
function hasLoot(token: TokenDocument.Implementation) {
  if (isPile(token)) return true;
  const { items, currency } = lootOf(token.actor!);
  return items.length > 0 || Object.values(currency).some(n => n > 0);
}

/**
 * Everything the subject can loot now: what Loot is offered on, within Loot's reach rule (the GM's row). Those with
 * something to take come first; one with nothing left is listed too, so it reads as looted, not as overlooked
 */
export function lootTargets(subject: TokenDocument.Implementation): TokenDocument.Implementation[] {
  const { interactions } = globalThis.MidiQOL;
  const actors = new Set<Actor.Implementation | null>([subject.actor]);
  const reached = (subject.parent?.tokens.contents ?? []).filter(token => {
    if (token === subject || token.hidden || actors.has(token.actor) || !lootable(token)) return false;
    if (interactions.reach.reason(LOOT_INTERACTION, subject, token, interactions.targetKind(subject, token) ?? "creature")) return false;
    actors.add(token.actor);
    return true;
  });
  return [...reached.filter(hasLoot), ...reached.filter(token => !hasLoot(token))];
}

/** Looting is one process whatever chose the targets: the provider loots them for the subject */
async function loot(subject: TokenDocument.Implementation, targets: TokenDocument.Implementation[], options: LootOptions) {
  const provider = globalThis.MidiQOL.services.get<LootProvider>(LOOT_SERVICE);
  if (!provider || !targets.length) return false;
  return (await provider.loot(subject, targets, options)) === false ? false : undefined;
}

export function registerLoot() {
  const midi = globalThis.MidiQOL;
  // A pile is a pile, not a creature: Help or Grapple aren't offered against it
  midi.interactions.registerTargetKind(PILE_KIND, { label: `${MODULE_ID}.Target.pile`, priority: 5,
    claim: ref => ref instanceof TokenDocument && isPile(ref) ? ref : undefined });
  const available = ({ subject }: { subject: TokenDocument.Implementation }) => subject.actor ? undefined : t("Loot.noActor");
  midi.interactions.register(LOOT_INTERACTION, {
    label: `${MODULE_ID}.Loot.name`, hint: `${MODULE_ID}.Loot.hint`, icon: "fa-solid fa-sack",
    targets: ["creature", PILE_KIND], range: 5, sight: true, cost: { action: 1 },
    relevant: ({ target }) => setting("loot") && target instanceof TokenDocument && lootable(target),
    available,
    run: ({ subject, target, options }) => loot(subject, [target as TokenDocument.Implementation], options as LootOptions)
  });
  // The same looting with the targets chosen for the looter: everything Loot reaches (its row decides, so it has none).
  // Not in a fight: there a body is looted one at a time
  midi.interactions.register(LOOT_IN_SIGHT_INTERACTION, {
    label: `${MODULE_ID}.Loot.inSight`, hint: `${MODULE_ID}.Loot.inSightHint`, icon: "fa-solid fa-sack",
    targets: "self", reachSetting: false, cost: { action: 1 },
    relevant: ({ subject }) => setting("loot") && setting("lootInSight") && !inStartedCombat(subject) && lootTargets(subject).some(hasLoot),
    available,
    run: ({ subject, options }) => loot(subject, lootTargets(subject), options as LootOptions)
  });
  registerOwnProvider();
  registerItemPilesHooks();
}
