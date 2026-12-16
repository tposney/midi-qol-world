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
