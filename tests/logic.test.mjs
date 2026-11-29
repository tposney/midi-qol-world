import { test } from "node:test";
import assert from "node:assert/strict";
import { currencyToTake, currencyUpdates, isDefeated, lootableItems } from "../scripts/logic.mjs";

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
