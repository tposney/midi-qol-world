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
