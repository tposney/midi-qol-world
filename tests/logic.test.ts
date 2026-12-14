import { test } from "node:test";
import assert from "node:assert/strict";
import { currencyToTake, currencyUpdates, isDefeated, levelsForElevation, lootableItems } from "../src/logic.ts";

test("lootable: physical items at the top level, not natural weapons or armour", () => {
  const items = [
    { _id: "sword", type: "weapon", system: { type: { value: "martialM" } } },
    { _id: "bite", type: "weapon", system: { type: { value: "natural" } } },
    { _id: "hide", type: "equipment", system: { type: { value: "natural" } } },
    { _id: "bag", type: "container", system: {} },
    { _id: "gem", type: "loot", system: { container: "bag" } },
    { _id: "spell", type: "spell", system: {} },
    { _id: "feat", type: "feat", system: {} },
    { _id: "potion", type: "consumable", system: {} }
  ];
  assert.deepEqual(lootableItems(items).map(i => i._id), ["sword", "bag", "potion"]);
});

test("coins: what is asked, no more than there is, whole numbers; all", () => {
  assert.deepEqual(currencyToTake({ gp: 10, sp: 3, cp: 0 }, { gp: 4, sp: 9, cp: 2 }), { gp: 4, sp: 3 });
  assert.deepEqual(currencyToTake({ gp: 10, sp: 3 }, "all"), { gp: 10, sp: 3 });
  assert.deepEqual(currencyToTake({ gp: 10 }, { gp: -2 }), {});
  assert.deepEqual(currencyToTake({ gp: 10 }, { gp: 2.7 }), { gp: 2 });
});

test("coins move from one side to the other", () => {
  assert.deepEqual(currencyUpdates({ gp: 10, sp: 3 }, { gp: 1 }, { gp: 4, sp: 3 }), { from: { gp: 6, sp: 0 }, to: { gp: 5, sp: 3 } });
});

test("defeated: dead, or an NPC at 0 hit points; a character at 0 is dying", () => {
  assert.equal(isDefeated({ type: "npc", statuses: [], hp: 0 }), true);
  assert.equal(isDefeated({ type: "npc", statuses: [], hp: 3 }), false);
  assert.equal(isDefeated({ type: "character", statuses: [], hp: 0 }), false);
  assert.equal(isDefeated({ type: "character", statuses: ["dead"], hp: 0 }), true);
});

test("levels: a token whose elevation left its level is offered the levels that hold it", () => {
  const levels = [{ id: "dock", bottom: 0, top: 20 }, { id: "stone", bottom: 20, top: 40 }, { id: "prom", bottom: 40, top: 60 }, { id: "nest", bottom: 220, top: 220 }];
  assert.deepEqual(levelsForElevation(levels, "dock", 15), []);
  assert.deepEqual(levelsForElevation(levels, "dock", 20), ["stone"]);
  assert.deepEqual(levelsForElevation(levels, "dock", 45), ["prom"]);
  assert.deepEqual(levelsForElevation(levels, "stone", 10), ["dock"]);
  assert.deepEqual(levelsForElevation(levels, "stone", 20), []);
  // Above, below and between every level: nowhere to go
  assert.deepEqual(levelsForElevation(levels, "prom", 60), []);
  assert.deepEqual(levelsForElevation(levels, "dock", -5), []);
  assert.deepEqual(levelsForElevation(levels, "prom", 100), []);
  assert.deepEqual(levelsForElevation(levels, "prom", 220), ["nest"]);
  assert.deepEqual(levelsForElevation(levels, "nest", 220), []);
  // Variant maps at one height never offer each other
  assert.deepEqual(levelsForElevation([{ id: "a", bottom: 0, top: 20 }, { id: "b", bottom: 0, top: 20 }], "a", 10), []);
});
