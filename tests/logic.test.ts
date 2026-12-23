import { test } from "node:test";
import assert from "node:assert/strict";
import { addAmmoUsed, ammoOutcome, ammoRecovered, keyList, masterKeysAt, currencyToTake, currencyUpdates, groupLoad, isDefeated, isLootable, levelsForElevation, lootableItems } from "../src/logic.ts";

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

test("group load: members' loads and capacities summed, the group's own inventory added", () => {
  const member = (value: number, encumbered: number, heavilyEncumbered: number, maximum: number) => ({ value, thresholds: { encumbered, heavilyEncumbered, maximum } });
  const load = groupLoad([member(40, 75, 150, 225), member(10, 50, 100, 150)], 25);
  assert.deepEqual(load.thresholds, { encumbered: 125, heavilyEncumbered: 250, maximum: 375 });
  assert.equal(load.value, 75);
  assert.equal(load.max, 375);
  assert.equal(load.pct, 20);
  assert.deepEqual(load.stops, { encumbered: 125 * 100 / 375, heavilyEncumbered: 250 * 100 / 375 });
  assert.equal(load.encumbered, false);
  assert.equal(groupLoad([member(100, 75, 150, 225)], 0).encumbered, true);
});

test("group load: no members can carry nothing; an unlimited capacity counts as none", () => {
  const empty = groupLoad([], 30);
  assert.equal(empty.value, 30);
  assert.equal(empty.max, 0);
  assert.equal(empty.pct, 0);
  assert.equal(groupLoad([{ value: 5, thresholds: { encumbered: Infinity, heavilyEncumbered: Infinity, maximum: Infinity } }], 0).max, 0);
});

test("lootable creatures: the defeated and the unconscious", () => {
  assert.equal(isLootable({ type: "character", statuses: ["unconscious"], hp: 5 }), true);
  assert.equal(isLootable({ type: "npc", statuses: [], hp: 0 }), true);
  assert.equal(isLootable({ type: "npc", statuses: [], hp: 3 }), false);
});

test("ammunition outcome: plain pieces are as they were; magic loses its magic on a hit that uses it", () => {
  assert.deepEqual(ammoOutcome(1, 1, 1, false, false), { kept: 1, spent: 0, destroyed: 0 }, "plain bolt");
  assert.deepEqual(ammoOutcome(1, 0, 0, true, false), { kept: 1, spent: 0, destroyed: 0 }, "a miss");
  assert.deepEqual(ammoOutcome(1, 1, 0, true, false), { kept: 1, spent: 0, destroyed: 0 }, "slaying hits a non-dragon");
  assert.deepEqual(ammoOutcome(1, 1, 1, true, false), { kept: 0, spent: 1, destroyed: 0 }, "slaying hits a dragon");
  assert.deepEqual(ammoOutcome(2, 1, 1, true, false), { kept: 1, spent: 1, destroyed: 0 }, "one hit of two");
  assert.deepEqual(ammoOutcome(2, 1, 1, true, true), { kept: 1, spent: 0, destroyed: 1 }, "one-off: the hit destroyed, the miss kept");
  assert.deepEqual(ammoOutcome(1, 3, 3, true, false), { kept: 0, spent: 1, destroyed: 0 }, "hits beyond the pieces fired");
  assert.deepEqual(addAmmoUsed(undefined, { kept: 1, spent: 2, destroyed: 0 }), { kept: 1, spent: 2, destroyed: 0 });
  assert.deepEqual(addAmmoUsed({ kept: 1, spent: 0, destroyed: 1 }, { kept: 1, spent: 2, destroyed: 0 }), { kept: 2, spent: 2, destroyed: 1 });
});

test("ammunition recovered: half rounded down, drawn from the pieces that can be found; destroyed ones lost first", () => {
  const first = () => 0, last = () => 0.999;
  assert.deepEqual(ammoRecovered({ kept: 2, spent: 0, destroyed: 0 }, 0.5), { kept: 1, spent: 0 });
  assert.deepEqual(ammoRecovered({ kept: 1, spent: 0, destroyed: 0 }, 0.5), { kept: 0, spent: 0 }, "half of one rounds down");
  assert.deepEqual(ammoRecovered({ kept: 3, spent: 3, destroyed: 0 }, 0.5, first), { kept: 3, spent: 0 });
  assert.deepEqual(ammoRecovered({ kept: 3, spent: 3, destroyed: 0 }, 0.5, last), { kept: 0, spent: 3 });
  assert.deepEqual(ammoRecovered({ kept: 1, spent: 0, destroyed: 3 }, 0.5), { kept: 1, spent: 0 }, "the destroyed are the lost half");
  assert.deepEqual(ammoRecovered({ kept: 0, spent: 0, destroyed: 4 }, 0.5), { kept: 0, spent: 0 });
  assert.deepEqual(ammoRecovered({ kept: 10, spent: 0, destroyed: 0 }, 1), { kept: 10, spent: 0 });
  assert.deepEqual(ammoRecovered({ kept: 10, spent: 0, destroyed: 0 }, 0), { kept: 0, spent: 0 });
  assert.deepEqual(ammoRecovered({ kept: 10, spent: 0, destroyed: 0 }, 0.3), { kept: 3, spent: 0 }, "no floating-point loss");
});

test("a lock's keys: a list, or an older comma-separated string; trimmed and lower-cased", () => {
  assert.deepEqual(keyList("W3 brass key, w3-iron-key ,"), ["w3 brass key", "w3-iron-key"]);
  assert.deepEqual(keyList(["Vault Key", " "]), ["vault key"]);
  assert.deepEqual(keyList(undefined), []);
});

test("master keys: the world's, the scene's, and those of the levels the lock is on", () => {
  const stored = { scene: ["scene-key"], levels: { upper: ["upper-key"], lower: ["lower-key"], gone: ["old-key"] } };
  const levels = ["upper", "lower"];
  assert.deepEqual(masterKeysAt(["world-key"], stored, ["upper"], levels), ["world-key", "scene-key", "upper-key"]);
  assert.deepEqual(masterKeysAt([], stored, [], levels), ["scene-key", "upper-key", "lower-key"], "on no level in particular: every level's");
  assert.deepEqual(masterKeysAt(["world-key"], undefined, ["upper"], levels), ["world-key"], "a scene with none");
  assert.deepEqual(masterKeysAt([], stored, ["upper", "lower"], levels), ["scene-key", "upper-key", "lower-key"], "a door on two levels");
});
