// Pure rules, no Foundry globals (tests/logic.test.ts)

/** An item as plain data */
export interface LootData { _id?: string | null; type: string; system?: object | null }
type LootSystem = { container?: unknown; type?: { value?: string } };
type Amounts = Record<string, unknown>;
export interface BodyState { type: string; statuses?: string[]; hp?: number | null }

/** dnd5e's physical item types a body can be looted of */
export const LOOT_TYPES = ["weapon", "equipment", "consumable", "tool", "loot", "container"];

/**
 * What can be taken from a body: physical items that aren't part of the creature (natural weapons and armour), top
 * level only (a container's contents go with it). Items as plain data: { _id, type, system }.
 */
export function lootableItems<T extends LootData>(items: T[]): T[] {
  return items.filter(item => {
    if (!LOOT_TYPES.includes(item.type)) return false;
    const system: LootSystem = item.system ?? {};
    if (system.container) return false;
    if (system.type?.value === "natural") return false;
    return true;
  });
}

/** Coins to move: the asked amount of each denomination, no more than the body has, whole and not negative */
export function currencyToTake(available: Amounts = {}, asked: Amounts | "all" = {}): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [denomination, have] of Object.entries(available)) {
    const want = asked === "all" ? have : Number(asked[denomination] ?? 0);
    const amount = Math.max(0, Math.min(Math.floor(Number(have) || 0), Math.floor(Number(want) || 0)));
    if (amount) out[denomination] = amount;
  }
  return out;
}

/** The currency update for each side of a move */
export function currencyUpdates(from: Amounts = {}, to: Amounts = {}, taken: Record<string, number> = {}) {
  const fromUpdate: Record<string, number> = {}, toUpdate: Record<string, number> = {};
  for (const [denomination, amount] of Object.entries(taken)) {
    fromUpdate[denomination] = (Number(from[denomination]) || 0) - amount;
    toUpdate[denomination] = (Number(to[denomination]) || 0) + amount;
  }
  return { from: fromUpdate, to: toUpdate };
}

/** Defeated: dnd5e's Dead status, or an NPC at 0 hit points (a character at 0 is dying, not loot) */
export function isDefeated({ type, statuses = [], hp }: BodyState) {
  if (statuses.includes("dead")) return true;
  return type === "npc" && hp !== undefined && hp !== null && hp <= 0;
}

/** What can be looted: a defeated creature or an unconscious one */
export function isLootable(state: BodyState) {
  return isDefeated(state) || (state.statuses ?? []).includes("unconscious");
}

/** The creature's level for a trap's bands: a character's level, else its CR */
function levelOf(actor: { system?: unknown } | null | undefined): number {
  const details = (actor?.system as { details?: { level?: number, cr?: number } } | undefined)?.details;
  return Number(details?.level ?? details?.cr ?? 1) || 1;
}

/** The levels a trap can be set for (the start of each band), its own bands' or these */
export const TRAP_BANDS = [1, 5, 11, 17] as const;

/** The trap's activity: the one whose band ("(5-10)") holds the level it is set for, else the level of the creature that
 * set it off; else the first usable */
export function trapActivityFor<T extends { name?: string, midiProperties?: { automationOnly?: boolean } }>(activities: readonly T[], actor: { system?: unknown } | null | undefined, setFor?: number): T | undefined {
  const usable = activities.filter(a => !a.midiProperties?.automationOnly);
  const level = typeof setFor === "number" && Number.isFinite(setFor) && setFor > 0 ? setFor : levelOf(actor);
  const banded = usable.find(a => {
    const match = a.name?.match(/\((\d+)\s*[-–]\s*(\d+)\)/);
    return !!match && level >= Number(match[1]) && level <= Number(match[2]);
  });
  // Above the highest band: the highest; otherwise the first (a trap without bands)
  if (banded) return banded;
  const bands = usable.filter(a => /\(\d+\s*[-–]\s*\d+\)/.test(a.name ?? ""));
  return level > 20 && bands.length ? bands.at(-1) : usable[0] ?? activities[0];
}

/** An object's named states and the one it is in (Midi QOL World's record, behaviour.ts) */
export interface ObjectState { states?: string[], value?: string }

/** The next state: `set` a named one (one of its states, if it lists any), else `step` next or previous, cycling unless `clamp` */
export function nextState(state: ObjectState, params: { set?: unknown, step?: unknown, clamp?: unknown }): string | undefined {
  const states = state.states ?? [];
  if (typeof params.set === "string") return states.length && !states.includes(params.set) ? state.value : params.set;
  if (!states.length) return state.value;
  const at = Math.max(0, states.indexOf(state.value ?? states[0]));
  const to = at + (params.step === "previous" ? -1 : 1);
  if (params.clamp) return states[Math.min(states.length - 1, Math.max(0, to))];
  return states[(to + states.length) % states.length];
}

const sameData = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every(key => sameData((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
};

/** Whether an action is one of the entries' actions, at any depth (their branches, under the keys midi names: MidiQOL.entries.branchKeys()): the GM applies only those */
export function actionStored(entries: readonly { do?: unknown }[], action: unknown, branches: readonly string[]): boolean {
  const walk = (list: unknown): boolean => Array.isArray(list) && list.some(a => !!a && typeof a === "object"
    && (sameData(a, action) || branches.some(branch => walk((a as Record<string, unknown>)[branch]))));
  return entries.some(entry => walk(entry.do));
}

/** A scene level's elevation range */
export interface LevelRange { id: string; bottom: number; top: number }

/** Whether a level holds an elevation: from its bottom up to its top, which belongs to the level above; a flat level holds its one elevation */
export const levelHolds = (level: LevelRange, elevation: number) =>
  elevation >= level.bottom && (elevation < level.top || level.top === level.bottom);

/**
 * The levels a token at this elevation could be moved to: none while its own level holds the elevation, else the other
 * levels that hold it (none: above, below or between every level).
 */
export function levelsForElevation(levels: LevelRange[], own: string, elevation: number): string[] {
  const current = levels.find(level => level.id === own);
  if (!current || levelHolds(current, elevation)) return [];
  return levels.filter(level => level.id !== own && levelHolds(level, elevation)).map(level => level.id);
}

/** What a creature carries and can carry, in one unit (dnd5e's `attributes.encumbrance`, its thresholds) */
export interface Load { value: number; thresholds: { encumbered: number; heavilyEncumbered: number; maximum: number } }

/**
 * A group's load: what its members carry plus its own inventory, against the sum of what each member can carry
 * (each threshold summed). Shaped as dnd5e's encumbrance (value, max, pct, stops) so its meter template shows it.
 */
export function groupLoad(members: readonly Load[], own: number) {
  const sum = (pick: (load: Load) => number) => members.reduce((total, load) => total + (Number.isFinite(pick(load)) ? pick(load) : 0), 0);
  const round = (n: number) => Math.round(n * 10) / 10;
  const thresholds = {
    encumbered: round(sum(l => l.thresholds.encumbered)),
    heavilyEncumbered: round(sum(l => l.thresholds.heavilyEncumbered)),
    maximum: round(sum(l => l.thresholds.maximum))
  };
  const value = round(sum(l => l.value) + own);
  const max = thresholds.maximum;
  const pct = (n: number) => max > 0 ? Math.min(100, Math.max(0, (n * 100) / max)) : 0;
  return {
    value, max, thresholds,
    pct: pct(value),
    stops: { encumbered: pct(thresholds.encumbered), heavilyEncumbered: pct(thresholds.heavilyEncumbered) },
    encumbered: value > thresholds.encumbered
  };
}

/** How a fight's shots of one ammunition item ended: pieces as they were, pieces that lost their magic, pieces destroyed */
export interface AmmoUsed { kept: number; spent: number; destroyed: number }
/**
 * What a use's pieces of ammunition became
 * @param used pieces fired
 * @param hits targets hit (one piece each, at most `used`)
 * @param usedMagic hits where the piece used its magic (its magical bonus, or an activity of its own ran)
 * @param magic whether the ammunition is magical
 * @param oneOff destroyed by a hit (the One-Off property)
 */
export function ammoOutcome(used: number, hits: number, usedMagic: number, magic: boolean, oneOff: boolean): AmmoUsed {
  const hit = Math.min(Math.max(hits, 0), used);
  if (oneOff) return { kept: used - hit, spent: 0, destroyed: hit };
  const spent = magic ? Math.min(hit, Math.max(usedMagic, 0)) : 0;
  return { kept: used - spent, spent, destroyed: 0 };
}

export function addAmmoUsed(a: AmmoUsed | undefined, b: AmmoUsed): AmmoUsed {
  return { kept: (a?.kept ?? 0) + b.kept, spent: (a?.spent ?? 0) + b.spent, destroyed: (a?.destroyed ?? 0) + b.destroyed };
}

/**
 * What is found after the fight: `share` of the pieces used (rounded down), drawn at random from those that can be
 * found. Destroyed pieces are among the lost first.
 * @param random a number in [0, 1)
 * @returns pieces found as they were, and pieces found that lost their magic (plain ammunition now)
 */
export function ammoRecovered(used: AmmoUsed, share: number, random: () => number = Math.random): { kept: number; spent: number } {
  let { kept, spent } = used;
  const total = kept + spent + used.destroyed;
  let found = Math.min(Math.floor(total * Math.min(Math.max(share, 0), 1) + 1e-9), kept + spent);
  const out = { kept: 0, spent: 0 };
  for (; found > 0; found--) {
    if (Math.floor(random() * (kept + spent)) < kept) { kept--; out.kept++; } else { spent--; out.spent++; }
  }
  return out;
}

/** A lock's keys as stored: a list, or (older) one string of names separated by commas; each trimmed and lower-cased */
export function keyList(stored: unknown): string[] {
  const list = Array.isArray(stored) ? stored : typeof stored === "string" ? stored.split(",") : [];
  return list.map(key => String(key).trim().toLowerCase()).filter(Boolean);
}

/** A scene's master keys: for the whole scene, and for each of its levels by level id */
export interface SceneMasterKeys { scene?: unknown; levels?: { [levelId: string]: unknown } }

/**
 * The master keys of where a lock is: the world's, its scene's, and those of the levels it is on
 * @param on the levels the lock is on; none: all of them (Foundry's meaning for a wall with no levels chosen)
 * @param sceneLevels the scene's levels now (a deleted level's keys are left out)
 */
export function masterKeysAt(world: unknown, stored: SceneMasterKeys | undefined, on: readonly string[], sceneLevels: readonly string[]): string[] {
  const levels = Object.entries(stored?.levels ?? {})
    .filter(([id]) => sceneLevels.includes(id) && (!on.length || on.includes(id)))
    .flatMap(([, keys]) => keyList(keys));
  return [...new Set([...keyList(world), ...keyList(stored?.scene), ...levels])];
}
