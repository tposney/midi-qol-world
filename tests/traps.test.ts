import { test } from "node:test";
import assert from "node:assert/strict";
import { trapActivityFor } from "../src/logic.ts";

const bands = [{ name: "Trigger (1-4)" }, { name: "Trigger (5-10)" }, { name: "Trigger (11-16)" }, { name: "Trigger (17-20)" }];
const creature = (details: object) => ({ system: { details } }) as never;

test("a trap's activity: the band holding the creature's level (a character's level, else its CR)", () => {
  assert.equal(trapActivityFor(bands, creature({ level: 3 }))?.name, "Trigger (1-4)");
  assert.equal(trapActivityFor(bands, creature({ level: 5 }))?.name, "Trigger (5-10)");
  assert.equal(trapActivityFor(bands, creature({ level: 16 }))?.name, "Trigger (11-16)");
  assert.equal(trapActivityFor(bands, creature({ cr: 17 }))?.name, "Trigger (17-20)");
  assert.equal(trapActivityFor(bands, creature({ cr: 0.5 }))?.name, "Trigger (1-4)", "below 1: the first band");
  assert.equal(trapActivityFor(bands, creature({ cr: 24 }))?.name, "Trigger (17-20)", "above 20: the highest");
  assert.equal(trapActivityFor(bands, undefined)?.name, "Trigger (1-4)");
});

test("a trap without bands: its first usable activity; automation-only ones are skipped", () => {
  const acts = [{ name: "Hidden", midiProperties: { automationOnly: true } }, { name: "Spring" }, { name: "Slow" }];
  assert.equal(trapActivityFor(acts, creature({ level: 9 }))?.name, "Spring");
  assert.equal(trapActivityFor([{ name: "Dash (5-10)", midiProperties: { automationOnly: true } }, { name: "Spring" }], creature({ level: 7 }))?.name, "Spring");
});

test("a trap set for a band uses it whoever sets it off", () => {
  const bands = ["Trigger (1-4)", "Trigger (5-10)", "Trigger (11-16)", "Trigger (17-20)"].map(name => ({ name }));
  assert.equal(trapActivityFor(bands, { system: { details: { level: 3 } } }, 11)?.name, "Trigger (11-16)");
  assert.equal(trapActivityFor(bands, { system: { details: { level: 18 } } }, 5)?.name, "Trigger (5-10)");
  assert.equal(trapActivityFor(bands, { system: { details: { level: 7 } } }, undefined)?.name, "Trigger (5-10)", "unset: the creature's level");
});
