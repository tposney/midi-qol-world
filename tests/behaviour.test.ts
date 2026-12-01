import { test } from "node:test";
import assert from "node:assert/strict";
import { actionStored, nextState } from "../src/logic.ts";

test("states: a named one (only one it lists), or a step that cycles, or stops at the ends with clamp", () => {
  const lever = { states: ["off", "on"], value: "off" };
  assert.equal(nextState(lever, { step: "next" }), "on");
  assert.equal(nextState({ ...lever, value: "on" }, { step: "next" }), "off", "past the last: the first");
  assert.equal(nextState(lever, { step: "previous" }), "on", "before the first: the last");
  assert.equal(nextState({ ...lever, value: "on" }, { step: "next", clamp: true }), "on");
  assert.equal(nextState(lever, { set: "on" }), "on");
  assert.equal(nextState(lever, { set: "broken" }), "off", "not one of its states: unchanged");
  assert.equal(nextState({}, { set: "open" }), "open", "no list: any name");
  assert.equal(nextState({ states: ["a", "b", "c"] }, {}), "b", "no value yet: from the first");
});

test("the GM applies only an action stored on the object, at any depth", () => {
  const entries = [{ do: [{ type: "objectState", step: "next" }, { type: "check", skill: ["ath"], dc: 12, then: [{ type: "door", door: "Scene.s.Wall.w", state: "open" }], else: [{ type: "show", documents: ["Scene.s.AmbientLight.l"], hidden: false }] }] }];
  assert.ok(actionStored(entries, { type: "objectState", step: "next" }));
  assert.ok(actionStored(entries, { type: "door", door: "Scene.s.Wall.w", state: "open" }), "in a then");
  assert.ok(actionStored(entries, { type: "show", documents: ["Scene.s.AmbientLight.l"], hidden: false }), "in an else");
  assert.ok(!actionStored(entries, { type: "door", door: "Scene.s.Wall.other", state: "open" }), "another door");
  assert.ok(!actionStored(entries, { type: "show", documents: ["Scene.s.AmbientLight.l", "Scene.s.Tile.t"], hidden: false }), "more documents");
  assert.ok(!actionStored([], { type: "objectState", step: "next" }));
});
