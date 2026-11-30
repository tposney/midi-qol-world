/**
 * 7 - Object Rules Tests
 *
 * What an object does, as midi entries on its record: a use entry is offered under its own label and runs its actions
 * for the creature using it (here a lever tile beside actor1: its state steps off/on, a door opens and closes, a light
 * is shown when it is on); an entry whose condition doesn't hold is not done and spends nothing; the rules field of
 * the config is saved as data, and invalid JSON is refused; examine reveals each result its roll meets (a focal point);
 * a check on an object is the creature's, its then or else run on the result.
 */
import { MOD, api, testMessage, actor1Name, getToken, waitFor } from '../helpers.js';

export function registerObjectRuleTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.objectRules",
    (context: any) => {
      const { describe, it, before, afterEach } = context;
      const assert: any = context.assert;
      const MQ = () => (globalThis as any).MidiQOL;
      const cleanup: (() => Promise<unknown> | unknown)[] = [];
      const RULES = `flags.${MOD}.interactable.entries`;
      let me: any;
      const scene = () => canvas!.scene! as any;

      async function make(type: string, data: any) {
        const [doc] = await scene().createEmbeddedDocuments(type, [data]);
        cleanup.push(() => doc.delete());
        return doc;
      }
      /** A door three squares west of actor1, a hidden light, and a lever tile on actor1's east side */
      async function leverRoom(entries: any[]) {
        const g = canvas!.grid!.size;
        const x = me._source.x, y = me._source.y;
        const door = await make("Wall", { c: [x - 3 * g, y, x - 3 * g, y + g], door: CONST.WALL_DOOR_TYPES.DOOR, ds: CONST.WALL_DOOR_STATES.CLOSED });
        const light = await make("AmbientLight", { x: x - 2 * g, y: y + g / 2, hidden: true, config: { bright: 10, dim: 20 } });
        const resolved = JSON.parse(JSON.stringify(entries).replaceAll("@door", door.uuid).replaceAll("@light", light.uuid));
        const tile = await make("Tile", { x: x + 1.5 * g, y: y + 0.5 * g, width: g, height: g, texture: { src: "icons/svg/lever.svg" },
          flags: { [MOD]: { interactable: { state: { states: ["off", "on"], value: "off" }, entries: resolved } } } });
        return { door, light, tile };
      }
      const LEVER = [
        { id: "lever", on: "object.used", label: "Pull the lever", do: [{ objectState: { step: "next" } }, { door: { door: "@door", state: "toggle" } }] },
        { id: "lamp", on: "object.state", do: [{ show: { documents: ["@light"], hidden: false }, if: "event.to === 'on'" }, { show: { documents: ["@light"], hidden: true }, if: "event.to === 'off'" }] }
      ];
      const state = (tile: any) => tile.flags[MOD]?.interactable?.state?.value;

      describe("7. Object Rules Tests", function (this: any) {
        before(function (this: any) { me = getToken(actor1Name)!.document; });
        afterEach(async function (this: any) {
          for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
        });

        it("7.1 a lever: offered as \"Pull the lever\"; used, its state steps off to on, the door opens and the light is shown; again, all back", async function (this: any) {
          await testMessage("7.1", "lever");
          this.timeout(30000);
          const { door, light, tile } = await leverRoom(LEVER);
          const offer = MQ().interactions.available(me, tile).find((o: any) => o.id === `${MOD}.object.use#lever`);
          assert.ok(offer, "offered");
          assert.equal(offer.label, "Pull the lever");
          assert.notOk(offer.reason, offer.reason);
          const first = await MQ().interactions.run(offer.id, me, tile);
          assert.isTrue(first.done, first.reason);
          assert.ok(await waitFor(() => state(tile) === "on" && door.ds === CONST.WALL_DOOR_STATES.OPEN && light.hidden === false, 6000),
            `on, open, lit (state ${state(tile)}, door ${door.ds}, light hidden ${light.hidden})`);
          await MQ().interactions.run(offer.id, me, tile);
          assert.ok(await waitFor(() => state(tile) === "off" && door.ds === CONST.WALL_DOOR_STATES.CLOSED && light.hidden === true, 6000), "off, closed, dark");
        });

        it("7.2 a use whose condition doesn't hold is not done and changes nothing", async function (this: any) {
          await testMessage("7.2", "condition");
          this.timeout(20000);
          const { tile } = await leverRoom([{ ...LEVER[0], if: "false" }]);
          const result = await MQ().interactions.run(`${MOD}.object.use#lever`, me, tile);
          assert.isFalse(result.done);
          assert.equal(state(tile), "off");
        });

        it("7.3 the config's rules are saved as data; invalid JSON is refused with a message", async function (this: any) {
          await testMessage("7.3", "rules field");
          this.timeout(20000);
          const { tile } = await leverRoom([]);
          await tile.update({ [RULES]: JSON.stringify(LEVER) });
          assert.isArray(tile.flags[MOD].interactable.entries, "a list");
          assert.equal(tile.flags[MOD].interactable.entries[0].label, "Pull the lever");
          assert.equal(api().behaviour.entries(tile).length, 2);
          const shown: string[] = [];
          const notify = ui.notifications!.error;
          (ui.notifications as any).error = (message: string) => { shown.push(String(message)); return undefined; };
          try { await tile.update({ [RULES]: "[{ not json" }); }
          finally { (ui.notifications as any).error = notify; }
          assert.equal(tile.flags[MOD].interactable.entries.length, 2, "unchanged");
          assert.ok(shown.some(m => /not saved/i.test(m)), "told why");
        });

        it("7.4 examine (a focal point): the creature's best skill rolled, every result whose DC the total meets revealed, none above it", async function (this: any) {
          await testMessage("7.4", "examine");
          this.timeout(30000);
          const results = [{ dc: 5, text: "W7 scratches on the floor" }, { dc: 15, text: "W7 a loose stone" }, { dc: 99, text: "W7 the hidden rune" }];
          const { tile } = await leverRoom([{ id: "look", on: "object.used", label: "Examine the statue", takes: "none", do: [{ examine: { skills: ["inv", "prc"], results, to: "self" } }] }]);
          const random = CONFIG.Dice.randomUniform;
          CONFIG.Dice.randomUniform = () => 0.001;
          cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
          const before = new Set(game.messages!.map((m: any) => m.id));
          const result = await MQ().interactions.run(`${MOD}.object.use#look`, me, tile);
          assert.isTrue(result.done, result.reason);
          const shown = () => game.messages!.filter((m: any) => !before.has(m.id)).map((m: any) => m.content as string);
          assert.ok(await waitFor(() => shown().some(c => c.includes("a loose stone")), 6000), "the DC 15 result");
          assert.ok(shown().some(c => c.includes("scratches on the floor")), "the DC 5 result");
          assert.notOk(shown().some(c => c.includes("the hidden rune")), "not the DC 99 one");
        });

        it("7.5 a check on an object: the creature using it rolls; then on a success, else on a failure", async function (this: any) {
          await testMessage("7.5", "check then else");
          this.timeout(30000);
          const rule = (dc: number) => [{ id: "push", on: "object.used", label: "Push the statue", takes: "none",
            do: [{ check: { skill: ["ath"], dc }, then: [{ objectState: { set: "on" } }], else: [{ objectState: { set: "stuck" } }] }] }];
          const random = CONFIG.Dice.randomUniform;
          cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
          const easy = await leverRoom(rule(5));
          await easy.tile.update({ [`flags.${MOD}.interactable.state.states`]: ["off", "on", "stuck"] });
          CONFIG.Dice.randomUniform = () => 0.001;
          await MQ().interactions.run(`${MOD}.object.use#push`, me, easy.tile);
          assert.ok(await waitFor(() => state(easy.tile) === "on", 6000), `a 20 against DC 5: then (${state(easy.tile)})`);
          await easy.tile.update({ [`flags.${MOD}.interactable.entries`]: rule(40) });
          CONFIG.Dice.randomUniform = () => 0.999;
          await MQ().interactions.run(`${MOD}.object.use#push`, me, easy.tile);
          assert.ok(await waitFor(() => state(easy.tile) === "stuck", 6000), `a 1 against DC 40: else (${state(easy.tile)})`);
        });

        it("7.6 a floor trap: a region with \"Run its rules\" whose rule on entering sets off the traps actor's Electric Shock on the creature", async function (this: any) {
          await testMessage("7.6", "region trap");
          this.timeout(40000);
          const g = canvas!.grid!.size;
          const x = me._source.x, y = me._source.y;
          const shock = api().traps.actor().items.find((i: any) => i.flags[MOD]?.trapKey === "own:mqwTrapShock0000");
          // Two squares north of actor1 (south is actor2's), on its level (a region on no level holds no one)
          const region = await make("Region", { name: "W7 pressure plate", levels: [me.level], shapes: [{ type: "rectangle", x: x, y: y - 2 * g, width: g, height: g }],
            behaviors: [{ type: `${MOD}.rules`, system: {} }],
            flags: { [MOD]: { interactable: { entries: [{ id: "plate", on: "object.entered", do: [{ trap: { item: shock.uuid } }] }] } } } });
          assert.ok(region.behaviors.some((b: any) => b.type === `${MOD}.rules`), "the behaviour");
          const hp = me.actor.system.attributes.hp.value;
          const home = { x, y };
          cleanup.push(async () => { await me.update(home, { animate: false } as any); await me.actor.update({ "system.attributes.hp.value": hp }); });
          const random = CONFIG.Dice.randomUniform;
          CONFIG.Dice.randomUniform = () => 0.999;
          cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
          await me.update({ y: y - 2 * g }, { animate: false } as any);
          // The movement pauses at the edge while the rules run, then goes on
          assert.ok(await waitFor(() => me.y === y - 2 * g, 10000), `moved onto it (y ${me.y})`);
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value < hp, 10000), `the trap went off (hp ${me.actor.system.attributes.hp.value}, was ${hp})`);
        });

        it("7.7 midi's entry editor on an object: its rules as an object home, read from and saved to the record", async function (this: any) {
          await testMessage("7.7", "entry editor");
          this.timeout(30000);
          const { tile } = await leverRoom(LEVER);
          await api().behaviour.edit(tile);
          let app: any;
          assert.ok(await waitFor(() => (app = [...foundry.applications.instances.values()].find((a: any) => a.ed && a.document === tile && a.rendered)), 5000), "the editor opened");
          cleanup.push(() => app.close());
          assert.equal(app.ed.homes[0].kind, "object");
          assert.sameMembers(app.ed.homes[0].drafts.map((d: any) => d.entry.id), ["lever", "lamp"]);
          app.ed.homes[0].drafts.find((d: any) => d.entry.id === "lever").entry.label = "Yank the lever";
          await app.render();
          app.element.querySelector("[data-action='save']")?.click();
          assert.ok(await waitFor(() => tile.flags[MOD].interactable.entries.find((e: any) => e.id === "lever")?.label === "Yank the lever", 5000), "saved to the record");
          assert.ok(MQ().interactions.available(me, tile).some((o: any) => o.label === "Yank the lever"), "offered under the new label");
        });

        it("7.8 the lever preset on a tile: states off and on, its rule offered as \"Pull the lever\"; again, the rule's id gets a suffix; the config offers the tile's presets", async function (this: any) {
          await testMessage("7.8", "lever preset");
          this.timeout(30000);
          const { tile } = await leverRoom([]);
          await tile.update({ [`flags.${MOD}.interactable.state`]: null });
          assert.isTrue(await api().behaviour.applyPreset(tile, "lever"));
          for (const app of [...foundry.applications.instances.values()] as any[]) if (app.ed && app.document === tile) await app.close();
          assert.deepEqual(tile.flags[MOD].interactable.state.states, ["off", "on"]);
          assert.equal(tile.flags[MOD].interactable.state.value, "off");
          const offer = MQ().interactions.available(me, tile).find((o: any) => o.id === `${MOD}.object.use#lever`);
          assert.equal(offer?.label, game.i18n!.localize(`${MOD}.Preset.lever.use`));
          await api().behaviour.applyPreset(tile, "lever");
          for (const app of [...foundry.applications.instances.values()] as any[]) if (app.ed && app.document === tile) await app.close();
          assert.sameMembers(api().behaviour.entries(tile).map((e: any) => e.id), ["lever", "lever2"]);
          assert.isFalse(await api().behaviour.applyPreset(tile, "pressurePlate"), "a region's preset: not for a tile");
          await tile.sheet.render({ force: true });
          cleanup.push(() => tile.sheet.close());
          assert.ok(await waitFor(() => tile.sheet.element?.querySelector("[data-midi-world-rules] [data-midi-world-presets]"), 5000), "the picker");
          const options = [...tile.sheet.element.querySelectorAll("[data-midi-world-presets] option")].map((o: any) => o.value);
          assert.sameMembers(options, ["lever", "lightSwitch", "focalPoint", "sign"]);
        });

        it("7.9 the pressure plate preset on a region: its \"Run its rules\" behaviour added and a rule setting off the traps actor's Poisoned Darts on entering", async function (this: any) {
          await testMessage("7.9", "pressure plate preset");
          this.timeout(30000);
          const g = canvas!.grid!.size;
          const region = await make("Region", { name: "W7 plate preset", levels: [me.level], shapes: [{ type: "rectangle", x: me._source.x, y: me._source.y - 2 * g, width: g, height: g }] });
          await api().behaviour.applyPreset(region, "pressurePlate");
          for (const app of [...foundry.applications.instances.values()] as any[]) if (app.ed && app.document === region) await app.close();
          assert.ok(region.behaviors.some((b: any) => b.type === `${MOD}.rules`), "the behaviour");
          const rule = api().behaviour.entries(region)[0];
          assert.equal(rule.on, "object.entered");
          const darts = api().traps.actor().items.find((i: any) => i.flags[MOD]?.trapKey === "dnd5e:dmgPoisonedDarts");
          assert.equal(rule.do[0].trap.item, darts.uuid);
          await api().behaviour.applyPreset(region, "pressurePlate");
          for (const app of [...foundry.applications.instances.values()] as any[]) if (app.ed && app.document === region) await app.close();
          assert.equal(region.behaviors.filter((b: any) => b.type === `${MOD}.rules`).length, 1, "one behaviour");
        });

        it("7.10 the object recipes in midi's entry editor: offered for an object, named from the world module's words", async function (this: any) {
          await testMessage("7.10", "recipes");
          const provider = MQ().services.entries("entryRecipes").find((e: any) => e.id === `${MOD}.objects`)?.provider;
          const recipes = provider.recipes("object");
          assert.includeMembers(recipes.map((r: any) => r.id), [`${MOD}.stepState`, `${MOD}.examine`, `${MOD}.trapOnEnter`]);
          assert.lengthOf(provider.recipes("item"), 0, "not for items");
          for (const r of recipes) assert.notEqual(game.i18n!.localize(r.label), r.label, `${r.id} has its words`);
        });
      });
    },
    { displayName: "Midi QOL World 7. Object Rules Tests" }
  );
}
