import { MODULE_ID } from "../constants.js";

/*
 * The traps actor: the actor a trap's item is used by (a TrapWorkflow) when it goes off. The active GM makes it on
 * startup if there isn't one and fills it with traps, each added once (one the GM deletes doesn't come back): dnd5e's
 * SRD 5.2 traps from its 2024 equipment pack, and the module's own for common traps the SRD lacks. A trap item has an
 * activity per level band ("Trigger (5-10)"); the band of the creature that sets it off is used.
 */

const TRAP_ACTOR = "trapActor";
/** The traps already added to the actor, by key ("dnd5e:<id>", "own:<id>") */
const SEEDED = "trapsSeeded";
const TRAP_KEY = "trapKey";

/** dnd5e's SRD 5.2 traps (dnd5e.equipment24, folder Traps) */
const SRD_PACK = "dnd5e.equipment24";
const SRD_TRAPS = ["dmgCollapsingRoo", "dmgFallingNet000", "dmgFirecastingSt", "dmgHiddenPit0000", "dmgPoisonedDarts", "dmgPoisonedNeedl", "dmgRollingStone0", "dmgSpikedPit0000"];

const BANDS = ["1-4", "5-10", "11-16", "17-20"] as const;

type Band = { dc?: number, bonus?: number, dice: string };
interface OwnTrap {
  id: string;
  name: string;
  img: string;
  description: string;
  /** A save (ability, half on a success) or an attack (melee/ranged weapon) */
  save?: string;
  attack?: "melee" | "ranged";
  type: string;
  bands: readonly Band[];
  /** A status on a failed save, for this many seconds */
  status?: { id: string, seconds: number };
}

/** The module's own traps (16-character ids, a band per level range) */
const OWN_TRAPS: readonly OwnTrap[] = [
  { id: "mqwTrapArrow0000", name: "Arrow Trap", img: "icons/weapons/ammunition/arrow-broadhead-glowing-orange.webp", type: "piercing", attack: "ranged",
    description: "A hidden crossbow or arrow slit fires at the creature that sets it off.",
    bands: [{ bonus: 5, dice: "1d10" }, { bonus: 7, dice: "2d10" }, { bonus: 9, dice: "4d10" }, { bonus: 11, dice: "6d10" }] },
  { id: "mqwTrapScythe000", name: "Scything Blade", img: "icons/weapons/sickles/scythe-crescent-steel.webp", type: "slashing", attack: "melee",
    description: "A blade swings out of the wall or ceiling at the creature that sets it off.",
    bands: [{ bonus: 6, dice: "2d10" }, { bonus: 8, dice: "4d10" }, { bonus: 10, dice: "6d10" }, { bonus: 12, dice: "10d10" }] },
  { id: "mqwTrapShock0000", name: "Electric Shock", img: "icons/magic/lightning/bolt-strike-blue.webp", type: "lightning", save: "con",
    description: "A charged plate or handle shocks the creature that touches it. Constitution save, half damage on a success.",
    bands: [{ dc: 13, dice: "2d10" }, { dc: 15, dice: "4d10" }, { dc: 17, dice: "10d10" }, { dc: 19, dice: "18d10" }] },
  { id: "mqwTrapBolt00000", name: "Lightning Bolt", img: "icons/magic/lightning/bolt-forked-large-blue.webp", type: "lightning", save: "dex",
    description: "A rune fires a bolt of lightning at the creature that sets it off. Dexterity save, half damage on a success.",
    bands: [{ dc: 13, dice: "4d6" }, { dc: 15, dice: "8d6" }, { dc: 17, dice: "12d6" }, { dc: 19, dice: "16d6" }] },
  { id: "mqwTrapGas000000", name: "Gas Cloud", img: "icons/magic/air/fog-gas-smoke-green.webp", type: "poison", save: "con",
    description: "A cloud of poison gas bursts out around the creature that sets it off. Constitution save: on a failure it takes the damage and is poisoned for 1 minute; on a success half the damage only.",
    bands: [{ dc: 12, dice: "2d6" }, { dc: 14, dice: "4d6" }, { dc: 16, dice: "8d6" }, { dc: 18, dice: "12d6" }], status: { id: "poisoned", seconds: 60 } }
];

const EFFECT_ID = "mqwTrapStatus000";

/** An own trap as item data: one activity per band */
function ownTrapData(trap: OwnTrap): Record<string, unknown> {
  const activities: Record<string, unknown> = {};
  trap.bands.forEach((band, index) => {
    const id = `${trap.id.slice(0, 12)}act${index}`;
    const [count, faces] = band.dice.split("d").map(Number);
    const damage = { parts: [{ custom: { enabled: false, formula: "" }, number: count, denomination: faces, bonus: "", types: [trap.type], scaling: { number: 1 } }] };
    activities[id] = {
      _id: id, type: trap.save ? "save" : "attack", name: `Trigger (${BANDS[index]})`, sort: index,
      activation: { type: "", value: null, override: false, condition: "" },
      range: { override: false, units: "self", special: "" },
      target: { affects: { choice: false, count: "", type: "creature", special: "" }, override: false, prompt: false },
      ...(trap.save
        ? { save: { ability: [trap.save], dc: { calculation: "", formula: String(band.dc) } }, damage: { ...damage, onSave: "half" },
          effects: trap.status ? [{ _id: EFFECT_ID, onSave: false }] : [] }
        : { attack: { ability: "none", bonus: String(band.bonus), flat: true, type: { value: trap.attack, classification: "weapon" } }, damage: { ...damage, includeBase: false } })
    };
  });
  return {
    _id: trap.id, name: trap.name, type: "feat", img: trap.img,
    system: { description: { value: `<p>${trap.description}</p>` }, activities },
    effects: trap.status ? [{ _id: EFFECT_ID, name: trap.name, img: "icons/svg/poison.svg", transfer: false, statuses: [trap.status.id],
      duration: { seconds: trap.status.seconds } }] : []
  };
}

/** The module's traps actor (the active GM makes it) */
export async function trapActor(create = true): Promise<Actor.Implementation | undefined> {
  const existing = game.actors?.find(a => !!a.getFlag(MODULE_ID as never, TRAP_ACTOR as never));
  if (existing || !create) return existing as Actor.Implementation | undefined;
  const [actor] = await Actor.implementation.createDocuments([{
    name: game.i18n?.localize(`${MODULE_ID}.Lock.trapActor`) ?? "Midi-QOL: traps", type: "npc", img: "icons/svg/trap.svg",
    flags: { [MODULE_ID]: { [TRAP_ACTOR]: true } }
  }] as never);
  return actor as Actor.Implementation | undefined;
}

/** Whether an item is one of the traps actor's own */
export function onTrapActor(item: Item): boolean {
  return !!(item.parent instanceof Actor && item.parent.getFlag(MODULE_ID as never, TRAP_ACTOR as never));
}

/** The traps not yet added to the actor, added; the keys recorded so a deleted one isn't added again */
export async function fillTrapActor(actor: Actor.Implementation): Promise<void> {
  const seeded = new Set<string>((actor.getFlag(MODULE_ID as never, SEEDED as never) as string[] | undefined) ?? []);
  const toAdd: Record<string, unknown>[] = [];
  const keys: string[] = [];
  const pack = game.packs?.get(SRD_PACK);
  for (const id of SRD_TRAPS) {
    const key = `dnd5e:${id}`;
    if (seeded.has(key) || !pack) continue;
    const doc = await pack.getDocument(id).catch(() => undefined);
    if (!(doc instanceof Item)) continue;
    const data = game.items!.fromCompendium(doc as never, { keepId: true }) as Record<string, unknown>;
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.${TRAP_KEY}`, key);
    toAdd.push(data);
    keys.push(key);
  }
  for (const trap of OWN_TRAPS) {
    const key = `own:${trap.id}`;
    if (seeded.has(key)) continue;
    const data = ownTrapData(trap);
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.${TRAP_KEY}`, key);
    toAdd.push(data);
    keys.push(key);
  }
  if (!toAdd.length) return;
  await actor.createEmbeddedDocuments("Item", toAdd as never, { keepId: true });
  await actor.setFlag(MODULE_ID as never, SEEDED as never, [...seeded, ...keys] as never);
}

/** On startup the active GM makes sure the traps actor exists and holds the traps */
export function registerTraps() {
  Hooks.once("ready", async () => {
    if (!game.users?.activeGM?.isSelf) return;
    try {
      const actor = await trapActor();
      if (actor) await fillTrapActor(actor);
    } catch (err) {
      console.error(`${MODULE_ID} | the traps actor`, err);
    }
  });
}
