import type { Workflow } from "@midi-qol/types";
import { MODULE_ID, t } from "./constants.js";
import { addAmmoUsed, ammoOutcome, ammoRecovered, isDefeated, type AmmoUsed } from "./logic.js";

/*
 * Ammunition recovered after a fight (2024 rules: half of what was used, rounded down). The pieces a use spent (midi's
 * count) are counted only while the shooter is in a started combat, per ammunition item, by what became of each: as it
 * was, lost its magic (a hit that used it: its magical bonus, or an activity of its own ran), or destroyed (the One-Off
 * property, on a hit). When a combat is deleted the active GM gives its creatures back the setting's share, drawn at
 * random: a piece that lost its magic comes back as dnd5e's plain ammunition of its kind, and a used-up stack is made
 * again. A defeated NPC gets nothing back.
 */

export const ONE_OFF = "midiOneOff";

interface AmmoSystem {
  quantity?: number; container?: string | null; identifier?: string; magicalBonus?: number | null;
  type?: { value?: string, subtype?: string }; properties: Set<string>; activities?: { size: number };
}
/** A stack's shots; `data`: the stack as it was when its last piece was spent and it was deleted */
type Used = AmmoUsed & { data?: Item.CreateData };
type AmmoRecord = { [itemId: string]: Used };
type Dnd5eConfig = {
  itemProperties: { [key: string]: { label: string } };
  validProperties: { consumable: Set<string> & { ammo?: Set<string> } };
  ammoIds: { [subtype: string]: string };
};

const dnd5eConfig = () => (CONFIG as unknown as { DND5E: Dnd5eConfig }).DND5E;
const systemOf = (item: { system?: unknown }) => item.system as AmmoSystem;
const recordOf = (actor: Actor.Implementation) => foundry.utils.getProperty(actor, `flags.${MODULE_ID}.ammoUsed`) as AmmoRecord | undefined;
const inCombat = (actor: Actor.Implementation) => !!game.combats?.some(combat => combat.started && combat.combatants.some(c => c.actor?.uuid === actor.uuid));

/** Counts the pieces a use spent, by what became of them; waited for by midi, so a creature's uses are counted in turn */
async function onUseComplete({ workflow }: { workflow: Workflow }) {
  const { actor, ammunition: ammo, ammunitionSpent: used } = workflow;
  if (!actor || !ammo?.id || !used || !game.settings.get(MODULE_ID, "ammoRecovery") || !inCombat(actor)) return;
  const system = systemOf(ammo);
  const hits = workflow.hitTargets.count;
  // The hits that used its magic: all of them for a magical bonus, else those an activity of its own ran on
  const usedMagic = Number(system.magicalBonus) > 0 ? hits : system.activities?.size ? workflow.ammunitionDamageMatches?.count ?? hits : 0;
  const was = recordOf(actor)?.[ammo.id];
  const now: Used = { ...addAmmoUsed(was, ammoOutcome(used, hits, usedMagic, system.properties.has("mgc"), system.properties.has(ONE_OFF))) };
  const data = workflow.spentAmmunitionData ?? was?.data;
  if (data) now.data = data;
  await actor.setFlag(MODULE_ID as never, "ammoUsed" as never, { [ammo.id]: now } as never);
}

/** Gives the actor back its share of what it fired, and says what was found */
async function recover(actor: Actor.Implementation) {
  const record = recordOf(actor);
  if (!record) return;
  const share = game.settings.get(MODULE_ID, "ammoRecoveryShare");
  const updates = new Map<string, number>();
  const creates: Item.CreateData[] = [];
  const found: string[] = [];
  const add = (item: Item.Implementation, n: number) => updates.set(item.id!, (updates.get(item.id!) ?? systemOf(item).quantity ?? 0) + n);
  // A defeated NPC's ammunition stays lost
  const lost = (actor.type as string) === "npc" && isDefeated({ type: "npc", statuses: [...actor.statuses], hp: (actor.system as { attributes?: { hp?: { value?: number } } }).attributes?.hp?.value });
  for (const [id, used] of lost ? [] : Object.entries(record)) {
    const item = actor.items.get(id);
    const source = (item?.toObject() ?? used.data) as (Item.CreateData & { name: string }) | undefined;
    if (!source) continue;
    const back = ammoRecovered(used, share);
    const held = systemOf(source).container;
    const place = { quantity: 0, container: held && actor.items.has(held) ? held : null };
    if (back.kept) {
      if (item) add(item, back.kept);
      else creates.push(foundry.utils.mergeObject(source, { system: { ...place, quantity: back.kept } }, { inplace: false }) as Item.CreateData);
      found.push(t("AmmoRecovery.Kept", { count: `${back.kept}`, name: source.name }));
    }
    const subtype = systemOf(source).type?.subtype ?? "";
    const base = back.spent && dnd5eConfig().ammoIds[subtype] ? await fromUuid(dnd5eConfig().ammoIds[subtype]) as Item.Implementation | null : null;
    if (!base) continue;
    // The actor's plain ammunition of the kind: a stack from dnd5e's item for it, else one of its name
    const plain = actor.items.filter(i => (i.type as string) === "consumable" && systemOf(i).type?.subtype === subtype && !systemOf(i).properties.has("mgc"));
    const stack = plain.find(i => (i._stats as { compendiumSource?: string | null }).compendiumSource === base.uuid) ?? plain.find(i => i.name === base.name);
    const waiting = creates.find(c => (c._stats as { compendiumSource?: string } | undefined)?.compendiumSource === base.uuid);
    if (stack) add(stack, back.spent);
    else if (waiting) (waiting.system as { quantity: number }).quantity += back.spent;
    else creates.push(foundry.utils.mergeObject(game.items!.fromCompendium(base) as Item.CreateData, { system: { ...place, quantity: back.spent }, _stats: { compendiumSource: base.uuid } }) as Item.CreateData);
    found.push(t("AmmoRecovery.Plain", { count: `${back.spent}`, name: base.name, from: source.name }));
  }
  if (updates.size) await actor.updateEmbeddedDocuments("Item", [...updates].map(([_id, quantity]) => ({ _id, "system.quantity": quantity })));
  if (creates.length) await actor.createEmbeddedDocuments("Item", creates);
  await actor.unsetFlag(MODULE_ID as never, "ammoUsed" as never);
  if (!found.length || !game.settings.get(MODULE_ID, "ammoRecoveryMessage")) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: actor as Actor.Stored }),
    whisper: game.users!.filter(u => u.isGM || actor.testUserPermission(u, "OWNER")).flatMap(u => u.id ? [u.id] : []),
    content: `<p>${foundry.utils.escapeHTML(t("AmmoRecovery.Found"))}</p><ul>${found.map(line => `<li>${foundry.utils.escapeHTML(line)}</li>`).join("")}</ul>`
  });
}

/** The active GM gives every creature of an ended fight its ammunition back (also what an earlier fight left) */
async function onDeleteCombat(combat: Combat.Implementation) {
  if (!game.users?.activeGM?.isSelf || !game.settings.get(MODULE_ID, "ammoRecovery")) return;
  for (const actor of new Set(combat.combatants.map(c => c.actor))) {
    try { if (actor) await recover(actor); } catch (error) { console.error(`${MODULE_ID} | recovering ammunition for ${actor?.name}`, error); }
  }
}

/** The One-Off property: at init, before world items are prepared */
export function registerAmmoProperty() {
  const config = dnd5eConfig();
  config.itemProperties[ONE_OFF] ??= { label: `${MODULE_ID}.AmmoRecovery.OneOff` };
  (config.validProperties.consumable.ammo ??= new Set()).add(ONE_OFF);
}

export function registerAmmoRecovery() {
  MidiQOL.interception.register<{ workflow: Workflow }>("use.rollComplete", `${MODULE_ID}.ammoRecovery`, onUseComplete);
  Hooks.on("deleteCombat", combat => { void onDeleteCombat(combat); });
}
