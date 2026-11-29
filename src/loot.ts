import { LOOT_INTERACTION, LOOT_SERVICE, MODULE_ID, PILE_KIND, PROVIDERS, setting, t } from "./constants.js";
import { isDefeated } from "./logic.js";
import { bodyState, ownProvider, registerOwnProvider } from "./providers/own.js";
import { isPile, itemPilesActive, itemPilesProvider, registerItemPilesHooks } from "./providers/itemPiles.js";
import type { LootOptions, LootProvider } from "./types.js";

/*
 * Loot (plan ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md, stage 2): a creature loots a defeated
 * one, or an Item Piles pile, through midi's interaction registry, so midi's reach and sight rule (the GM's row on the
 * Interactions tab) and the turn's action apply. What looting does is the loot service's: Item Piles when it is
 * active, the module's own window otherwise; another module may register its provider:
 *   MidiQOL.services.register("midi-qol-world.loot", "my-module.loot", { loot: async (subject, target, options) => true });
 */

/** The loot service: a provider loots the target for the subject (true: done; false: not) */
export function defineLootService(services: typeof MidiQOL.services) {
  const service = services.define<LootProvider>(LOOT_SERVICE, {
    kind: "single", description: "Looting a defeated creature or a pile: what opens and what moves",
    selector: () => { const chosen = setting("lootProvider"); return chosen === "auto" ? undefined : chosen; }
  });
  service.register(PROVIDERS.own, ownProvider, { priority: 0, label: "Midi QOL World" });
  service.register(PROVIDERS.itemPiles, itemPilesProvider, { priority: 10, available: itemPilesActive, label: "Item Piles" });
  return service;
}

export function registerLoot() {
  const midi = globalThis.MidiQOL;
  // A pile is a pile, not a creature: Help or Grapple aren't offered against it
  midi.interactions.registerTargetKind(PILE_KIND, { label: `${MODULE_ID}.Target.pile`, priority: 5,
    claim: ref => ref instanceof TokenDocument && isPile(ref) ? ref : undefined });
  midi.interactions.register(LOOT_INTERACTION, {
    label: `${MODULE_ID}.Loot.name`, hint: `${MODULE_ID}.Loot.hint`, icon: "fa-solid fa-sack",
    targets: ["creature", PILE_KIND], range: 5, sight: true, cost: { action: 1 },
    relevant: ({ target, targetKind }) => setting("loot") && (targetKind === PILE_KIND || (target instanceof TokenDocument && !!target.actor && isDefeated(bodyState(target.actor)))),
    available: ({ subject }) => subject.actor ? undefined : t("Loot.noActor"),
    run: async ({ subject, target, options }) => {
      const provider = midi.services.get<LootProvider>(LOOT_SERVICE);
      if (!provider) return false;
      return (await provider.loot(subject, target as TokenDocument.Implementation, options as LootOptions)) === false ? false : undefined;
    }
  });
  registerOwnProvider();
  registerItemPilesHooks();
}
