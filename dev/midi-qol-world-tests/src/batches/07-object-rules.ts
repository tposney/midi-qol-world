/**
 * 7 - Object Rules Tests
 *
 * What an object does, as midi entries on its record: a use entry is offered under its own label and runs its actions
 * for the creature using it (here a lever tile beside actor1: its state steps off/on, a door opens and closes, a light
 * is shown when it is on); an entry whose condition doesn't hold is not done and spends nothing; the rules field of
 * the config is saved as data, and invalid JSON is refused; examine reveals each result its roll meets (a focal point);
 * a check on an object is the creature's, its then or else run on the result.
 */
import { MOD, api, testMessage, actor1Name, getToken, waitFor, withSetting, player2, playerDo, settingsFor } from '../helpers.js';

export function registerObjectRuleTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.objectRules",
    (context: any) => {
      const { describe, it, before, afterEach } = context;
      // Tests of the item view on an object (the Midi QOL Editor module's window): skipped without it
      const itEditor = game.modules?.get("midi-qol-editor")?.active ? it : it.skip;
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
        { id: "lever", on: "object.used", label: "Pull the lever", do: [{ type: "objectState", step: "next" }, { type: "door", door: "@door", state: "toggle" }] },
        { id: "lamp", on: "object.state", do: [{ type: "show", documents: ["@light"], hidden: false, if: "event.to === 'on'" }, { type: "show", documents: ["@light"], hidden: true, if: "event.to === 'off'" }] }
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
          const offer = MQ().genericActions.available(me, tile).find((o: any) => o.id === `${MOD}.object.use#lever`);
          assert.ok(offer, "offered");
          assert.equal(offer.label, "Pull the lever");
          assert.notOk(offer.reason, offer.reason);
          const first = await MQ().genericActions.run(offer.id, me, tile);
          assert.isTrue(first.done, first.reason);
          assert.ok(await waitFor(() => state(tile) === "on" && door.ds === CONST.WALL_DOOR_STATES.OPEN && light.hidden === false, 6000),
            `on, open, lit (state ${state(tile)}, door ${door.ds}, light hidden ${light.hidden})`);
          await MQ().genericActions.run(offer.id, me, tile);
          assert.ok(await waitFor(() => state(tile) === "off" && door.ds === CONST.WALL_DOOR_STATES.CLOSED && light.hidden === true, 6000), "off, closed, dark");
        });

        it("7.14 a rule's limit on an object counts on the object: twice in total, a third pull does nothing; the count is the lever's, not the creature's; the config shows it, Reset clears it", async function (this: any) {
          await testMessage("7.14", "object limits");
          this.timeout(30000);
          const { tile } = await leverRoom([{ id: "lever", on: "object.used", label: "Pull the lever", takes: "none", limit: { per: "total", max: 2 }, do: [{ type: "objectState", step: "next" }] }]);
          const pull = () => MQ().genericActions.run(`${MOD}.object.use#lever`, me, tile);
          await pull();
          assert.ok(await waitFor(() => state(tile) === "on", 5000), "first pull: on");
          await pull();
          assert.ok(await waitFor(() => state(tile) === "off", 5000), "second pull: off");
          await pull();
          await new Promise(r => setTimeout(r, 1000));
          assert.equal(state(tile), "off", "third pull: nothing");
          const records = tile.getFlag("midi-qol", "entryLimits") ?? [];
          assert.deepEqual(records.map((r: any) => [r.stamp, r.count]), [["total", 2]], "counted on the lever");
          assert.notOk((me.actor.getFlag("midi-qol", "entryLimits") ?? []).some((r: any) => String(r.key).startsWith(tile.uuid)), "not on the creature");
          await settingsFor(tile).render({ force: true });
          cleanup.push(() => settingsFor(tile).close());
          await new Promise(r => setTimeout(r, 600));
          const rules = settingsFor(tile).element.querySelector("[data-midi-world-rules]") as HTMLElement;
          assert.include(rules.textContent, "Pull the lever 2", "the config shows the count");
          const reset = Array.from(rules.querySelectorAll("button")).find((b: any) => b.textContent.includes("Reset")) as HTMLButtonElement;
          reset.click();
          assert.ok(await waitFor(() => !tile.getFlag("midi-qol", "entryLimits"), 5000), "Reset cleared it");
          await pull();
          assert.ok(await waitFor(() => state(tile) === "on", 5000), "after the reset: pulled again");
        });

        it("7.2 a use whose condition doesn't hold is not done and changes nothing", async function (this: any) {
          await testMessage("7.2", "condition");
          this.timeout(20000);
          const { tile } = await leverRoom([{ ...LEVER[0], if: "false" }]);
          const result = await MQ().genericActions.run(`${MOD}.object.use#lever`, me, tile);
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
          const { tile } = await leverRoom([{ id: "look", on: "object.used", label: "Examine the statue", takes: "none", do: [{ type: "examine", skills: ["inv", "prc"], results, to: "self" }] }]);
          const random = CONFIG.Dice.randomUniform;
          CONFIG.Dice.randomUniform = () => 0.001;
          cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
          const before = new Set(game.messages!.map((m: any) => m.id));
          const result = await MQ().genericActions.run(`${MOD}.object.use#look`, me, tile);
          assert.isTrue(result.done, result.reason);
          const shown = () => game.messages!.filter((m: any) => !before.has(m.id)).map((m: any) => m.content as string);
          assert.ok(await waitFor(() => shown().some(c => c.includes("a loose stone")), 6000), "the DC 15 result");
          assert.ok(shown().some(c => c.includes("scratches on the floor")), "the DC 5 result");
          assert.notOk(shown().some(c => c.includes("the hidden rune")), "not the DC 99 one");
        });

        it("7.5 a check on an object: the creature using it rolls; ifPassed on a success, ifFailed on a failure", async function (this: any) {
          await testMessage("7.5", "check ifPassed ifFailed");
          this.timeout(30000);
          const rule = (dc: number) => [{ id: "push", on: "object.used", label: "Push the statue", takes: "none",
            do: [{ type: "check", skill: ["ath"], dc, ifPassed: [{ type: "objectState", set: "on" }], ifFailed: [{ type: "objectState", set: "stuck" }] }] }];
          const random = CONFIG.Dice.randomUniform;
          cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
          const easy = await leverRoom(rule(5));
          await easy.tile.update({ [`flags.${MOD}.interactable.state.states`]: ["off", "on", "stuck"] });
          CONFIG.Dice.randomUniform = () => 0.001;
          await MQ().genericActions.run(`${MOD}.object.use#push`, me, easy.tile);
          assert.ok(await waitFor(() => state(easy.tile) === "on", 6000), `a 20 against DC 5: ifPassed (${state(easy.tile)})`);
          await easy.tile.update({ [`flags.${MOD}.interactable.entries`]: rule(40) });
          CONFIG.Dice.randomUniform = () => 0.999;
          await MQ().genericActions.run(`${MOD}.object.use#push`, me, easy.tile);
          assert.ok(await waitFor(() => state(easy.tile) === "stuck", 6000), `a 1 against DC 40: ifFailed (${state(easy.tile)})`);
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
            flags: { [MOD]: { interactable: { entries: [{ id: "plate", on: "object.entered", do: [{ type: "trap", item: shock.uuid }] }] } } } });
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

        itEditor("7.7 midi's entry editor on an object: its rules as an object home, read from and saved to the record", async function (this: any) {
          await testMessage("7.7", "entry editor");
          this.timeout(30000);
          const { tile } = await leverRoom(LEVER);
          void new (globalThis as any).MidiQOL.apps.EntryEditor(tile, { view: "sentence" }).render({ force: true });
          let app: any;
          assert.ok(await waitFor(() => (app = [...foundry.applications.instances.values()].find((a: any) => a.ed && a.document === tile && a.rendered)), 5000), "the editor opened");
          cleanup.push(() => app.close());
          assert.equal(app.ed.homes[0].kind, "object");
          assert.sameMembers(app.ed.homes[0].drafts.map((d: any) => d.entry.id), ["lever", "lamp"]);
          app.ed.homes[0].drafts.find((d: any) => d.entry.id === "lever").entry.label = "Yank the lever";
          await app.render();
          app.element.querySelector("[data-action='save']")?.click();
          assert.ok(await waitFor(() => tile.flags[MOD].interactable.entries.find((e: any) => e.id === "lever")?.label === "Yank the lever", 5000), "saved to the record");
          assert.ok(MQ().genericActions.available(me, tile).some((o: any) => o.label === "Yank the lever"), "offered under the new label");
        });

        it("7.8 behaviours combined on a tile: Toggle + a door follows its state + shown with its state; whatever changes the state, the door and light follow; the use named from the object (a tile's name, a note's text)", async function (this: any) {
          await testMessage("7.8", "toggle and follows");
          this.timeout(40000);
          const { door, light, tile } = await leverRoom([]);
          await tile.update({ [`flags.${MOD}.interactable.state`]: null });
          const closeEditors = async (doc: any) => { for (const app of [...foundry.applications.instances.values()] as any[]) if (app.ed && app.document === doc) await app.close(); };
          for (const id of ["toggle", "doorFollows", "showFollows"]) assert.isTrue(await api().behaviour.add(tile, id), id);
          await closeEditors(tile);
          assert.deepEqual(tile.flags[MOD].interactable.state.states, ["off", "on"], "states from Toggle");
          // What the GM fills in: the door and the light
          const entries = foundry.utils.deepClone(api().behaviour.entries(tile));
          entries.find((e: any) => e.id === "door").do[0].door = door.uuid;
          entries.find((e: any) => e.id === "show").do[0].documents = [light.uuid];
          await tile.update({ [`flags.${MOD}.interactable.entries`]: entries });
          const offer = MQ().genericActions.available(me, tile).find((o: any) => o.id === `${MOD}.object.use#toggle`);
          // A tile is named after its image ("Lever"); without a name, the plain verb
          const expected = tile.name ? game.i18n!.format(`${MOD}.Behaviour.verb.useNamed`, { name: tile.name }) : game.i18n!.localize(`${MOD}.Behaviour.verb.use`);
          assert.equal(offer?.label, expected, "named from the tile");
          await MQ().genericActions.run(offer.id, me, tile);
          assert.ok(await waitFor(() => state(tile) === "on" && door.ds === CONST.WALL_DOOR_STATES.OPEN && light.hidden === false, 6000), "used: on, open, lit");
          // The state changed another way (here by hand, then its state event): the same effects
          await tile.update({ [`flags.${MOD}.interactable.state.value`]: "off" });
          await MQ().entries.run("object.state", { actor: me.actor, event: { object: { uuid: tile.uuid }, from: "on", to: "off" } });
          assert.ok(await waitFor(() => door.ds === CONST.WALL_DOOR_STATES.CLOSED && light.hidden === true, 6000), "off: closed, dark");
          assert.sameMembers(api().behaviour.entries(tile).map((e: any) => e.id), ["toggle", "door", "show"]);
          await api().behaviour.add(tile, "toggle");
          await closeEditors(tile);
          assert.include(api().behaviour.entries(tile).map((e: any) => e.id), "toggle2", "again: a suffixed id");
          const g = canvas!.grid!.size;
          const note = await make("Note", { x: me._source.x + 1.5 * g, y: me._source.y - 0.5 * g, text: "the rusty lever", texture: { src: "icons/svg/book.svg" } });
          await api().behaviour.add(note, "toggle");
          await closeEditors(note);
          assert.equal(api().behaviour.entries(note)[0].label, game.i18n!.format(`${MOD}.Behaviour.verb.useNamed`, { name: "the rusty lever" }), "named from its text");
          await settingsFor(tile).render({ force: true });
          cleanup.push(() => settingsFor(tile).close());
          assert.ok(await waitFor(() => settingsFor(tile).element?.querySelector("[data-midi-world-rules] [data-midi-world-behaviours]"), 5000), "the picker");
          const options = [...settingsFor(tile).element.querySelectorAll("[data-midi-world-behaviours] option")].map((o: any) => o.value);
          assert.sameMembers(options, ["toggle", "doorFollows", "showFollows", "examine", "read"], "a tile's (not the region trap)");
        });

        itEditor("7.15 a door's Rules part: its rules in words (about the object, not an owner); no states or on/off behaviours, examine and read offered; the triggers registered per type", async function (this: any) {
          await testMessage("7.15", "door rules part");
          this.timeout(20000);
          const x = me._source.x - 3 * canvas!.grid!.size;
          const wall = await make("Wall", { c: [x, me._source.y, x, me._source.y + canvas!.grid!.size], door: 1,
            flags: { [MOD]: { interactable: { entries: [{ id: "burn", on: "hit", do: [{ type: "damage", formula: "2d6", damageType: "fire", to: "source" }] }] } } } });
          await settingsFor(wall).render({ force: true });
          cleanup.push(() => settingsFor(wall).close());
          assert.ok(await waitFor(() => !!settingsFor(wall).element?.querySelector("[data-midi-world-rules] [data-midi-world-behaviours]"), 5000), "the Rules part");
          const part = settingsFor(wall).element.querySelector("[data-midi-world-rules]");
          assert.isNull(part.querySelector("textarea, [data-midi-world-edit-rules]"), "no JSON box or Edit rules button: the rules are midi's Rules part");
          const words = [(globalThis as any).MidiQOL.entries.inWords(wall)].flat();
          assert.lengthOf(words, 1, "one rule");
          assert.include(words[0], game.i18n!.localize("midi-qol.Creature.object.sentence"), words[0]);
          assert.notInclude(words[0], game.i18n!.localize("midi-qol.Creature.this.sentence"), "not the owner");
          assert.isNull(part.querySelector(`[name$="state.states"]`), "no states on a door");
          const options = [...part.querySelectorAll("[data-midi-world-behaviours] option")].map((o: any) => o.value);
          assert.sameMembers(options, ["examine", "read"], "no on/off behaviours");
          // The triggers each kind offers in the rule editor: registered per type
          const offered = (type: string) => (globalThis as any).MidiQOL.entries.triggersFor(type);
          const door = offered("object.door");
          for (const id of ["hit", "attacked", "object.opened", "object.used"]) assert.isTrue(door.has(id), `a door: ${id}`);
          for (const id of ["attacks", "object.entered", "turnStart"]) assert.isFalse(door.has(id), `not on a door: ${id}`);
          assert.isTrue(offered("object.region").has("object.entered"), "a region: entered");
          assert.isFalse(offered("object.region").has("hit"), "a region isn't attacked");
          const npc = offered("actor.npc");
          assert.isTrue(npc.has("attacks") && npc.has("hit"), "an actor's: midi's events");
          assert.isFalse(npc.has("object.opened"), "not an object's");
          const editor = new (globalThis as any).MidiQOL.apps.EntryEditor(wall, { view: "sentence" });
          await editor.render({ force: true });
          cleanup.push(() => editor.close());
          await waitFor(() => !!editor.element, 3000);
          assert.isNull(editor.element.querySelector("[data-midi-object-settings]"), "no settings button in the rule editor");
          editor.ed.selected = 0;
          editor.ed.expanded = true;
          await editor.render({ force: true });
          const field = (name: string) => editor.element.querySelector(`.midi-qol-entries [data-entries-at='0'][data-entries-field='${name}']`);
          await waitFor(() => !!field("on"), 3000);
          assert.ok(field("on"), "the rule's pane open");
          assert.isNull(field("who.is"), "no For whom on an object's rule");
          const off = (globalThis as any).MidiQOL.entries.registerTriggers("object.door", ["w7.knocked"]);
          assert.isTrue(offered("object.door").has("w7.knocked"), "a module's trigger added");
          off();
          assert.isFalse(offered("object.door").has("w7.knocked"), "and taken off");
        });

        it("7.16 an object's rules in its settings window: midi's Rules part (the entries form), each object action a sentence; a field edited there is saved to the record; only the object's triggers offered", async function (this: any) {
          await testMessage("7.16", "rules form on an object");
          this.timeout(30000);
          const { tile, door, light } = await leverRoom([{ id: "lever", on: "object.used", label: "Pull the lever", takes: "none", do: [
            { type: "objectState", step: "next" }, { type: "door", door: "@door", state: "follow" }, { type: "show", documents: ["@light"], hidden: "follow" },
            { type: "tell", text: "A click", to: "all" }, { type: "sound", src: "sounds/lock.wav", volume: 0.5, everyone: true }, { type: "objectState", set: "on" }] }]);
          const app = await api().behaviour.edit(tile);
          cleanup.push(() => settingsFor(tile).close());
          const form = () => settingsFor(tile).element?.querySelector(".midi-qol-entries") as HTMLElement | null;
          assert.ok(await waitFor(() => !!form()?.querySelector("[data-entries-action='open']"), 5000), "the form, in the Rules part");
          assert.equal(app, settingsFor(tile), "behaviour.edit opens the object's settings");
          const lines = [...form()!.querySelectorAll(".midi-qol-entries-actions [data-entries-action='open']")].map((a: any) => a.textContent);
          assert.deepEqual(lines, ["step this object to its next state", `set the door ${door.uuid} to this object's state`, `show while this object is on: ${light.uuid}`,
            "tell everyone: A click", "play sounds/lock.wav at volume 0.5 for everyone", "set this object to the state on"], "each action in words");
          // The tell's text edited in its sentence
          (form()!.querySelector("[data-entries-action='open'][data-path='0.do.3']") as HTMLElement).click();
          let text: HTMLInputElement | null = null;
          assert.ok(await waitFor(() => !!(text = form()?.querySelector("[data-entries-at='0.do.3'][data-entries-field='text']") as HTMLInputElement | null), 5000), "opened: its text field");
          text!.value = "A loud click";
          text!.dispatchEvent(new Event("change", { bubbles: true }));
          assert.ok(await waitFor(() => tile.flags[MOD].interactable.entries[0].do[3].text === "A loud click", 5000), "saved to the record at once");
          assert.equal(tile.flags[MOD].interactable.entries[0].do.length, 6, "the other actions kept");
          // The events offered: the tile's triggers, not a creature's
          (form()!.querySelector("[data-entries-action='layout']") as HTMLElement).click();
          let on: HTMLElement | null = null;
          assert.ok(await waitFor(() => !!(on = form()?.querySelector("[data-entries-at='0'][data-entries-field='on']") as HTMLElement | null), 5000), "as a form: the rule's events");
          const offered = [...on!.querySelectorAll("option")].map((o: any) => o.value);
          assert.include(offered, "object.used");
          assert.include(offered, "hit", "a tile can be attacked");
          assert.notInclude(offered, "turnStart", "not a creature's events");
          assert.notInclude(offered, "object.opened", "not a door's");
        });

        it("7.9 Trap when entered on a region: its \"Run its rules\" behaviour added once and a rule setting off the traps actor's Poisoned Darts", async function (this: any) {
          await testMessage("7.9", "trap when entered");
          this.timeout(30000);
          const g = canvas!.grid!.size;
          const region = await make("Region", { name: "W7 plate", levels: [me.level], shapes: [{ type: "rectangle", x: me._source.x, y: me._source.y - 2 * g, width: g, height: g }] });
          const closeEditors = async () => { for (const app of [...foundry.applications.instances.values()] as any[]) if (app.ed && app.document === region) await app.close(); };
          assert.isTrue(await api().behaviour.add(region, "trapWhenEntered"));
          await closeEditors();
          assert.ok(region.behaviors.some((b: any) => b.type === `${MOD}.rules`), "the behaviour");
          const rule = api().behaviour.entries(region)[0];
          assert.equal(rule.on, "object.entered");
          const darts = api().traps.actor().items.find((i: any) => i.flags[MOD]?.trapKey === "dnd5e:dmgPoisonedDarts");
          assert.equal(rule.do[0].item, darts.uuid);
          await api().behaviour.add(region, "trapWhenEntered");
          await closeEditors();
          assert.equal(region.behaviors.filter((b: any) => b.type === `${MOD}.rules`).length, 1, "one behaviour");
          const { tile } = await leverRoom([]);
          assert.isFalse(await api().behaviour.add(tile, "trapWhenEntered"), "a region's: not for a tile");
        });

        it("7.10 the behaviours as recipes in midi's entry editor: offered for an object, not an item, each with its own words", async function (this: any) {
          await testMessage("7.10", "recipes");
          const provider = MQ().services.entries("entryRecipes").find((e: any) => e.id === `${MOD}.objects`)?.provider;
          const recipes = provider.recipes("object");
          assert.sameMembers(recipes.map((r: any) => r.id), api().behaviour.behaviours.map((b: any) => `${MOD}.${b.id}`));
          assert.lengthOf(provider.recipes("item"), 0, "not for items");
          for (const r of recipes) {
            assert.notEqual(game.i18n!.localize(r.label), r.label, `${r.id} has its name`);
            assert.notEqual(game.i18n!.localize(r.hint), r.hint, `${r.id} has its hint`);
          }
        });

        it("7.11 a door's rules at its lock events: unlocked with the key, opened, closed; its trap going off; each run for the creature that did it", async function (this: any) {
          await testMessage("7.11", "lock events");
          this.timeout(40000);
          cleanup.push(await withSetting("doors", true));
          const cs = MQ().configSettings();
          const objectInteractions = cs.objectInteractions;
          cs.objectInteractions = false;
          cleanup.push(() => { cs.objectInteractions = objectInteractions; });
          const g = canvas!.grid!.size;
          const x = me._source.x, y = me._source.y;
          const light = await make("AmbientLight", { x: x - g, y: y + g / 2, hidden: true, config: { bright: 10, dim: 20 } });
          const [trapItem] = await Item.createDocuments([{ name: "W7 door trap", type: "feat", system: { activities: { w7trapdamage0000: { _id: "w7trapdamage0000", type: "damage",
            activation: { type: "special" }, damage: { parts: [{ custom: { enabled: true, formula: "3" }, types: ["fire"] }] } } } } }] as any);
          cleanup.push(() => (trapItem as any).delete());
          const say = (text: string) => ({ type: "tell", text, to: "self" });
          const rules = [
            { id: "u", on: "object.unlocked", do: [say("W7 unlocked")] },
            { id: "o", on: "object.opened", do: [{ type: "show", documents: [light.uuid], hidden: false }, say("W7 opened")] },
            { id: "c", on: "object.closed", do: [{ type: "show", documents: [light.uuid], hidden: true }] },
            { id: "t", on: "object.trapTriggered", do: [say("W7 sprung")] }
          ];
          const door = await make("Wall", { c: [x, y - g, x, y], door: CONST.WALL_DOOR_TYPES.DOOR, ds: CONST.WALL_DOOR_STATES.LOCKED,
            flags: { [MOD]: { interactable: { lock: { key: "W7 iron key" }, trap: { item: (trapItem as any).uuid, resets: true }, entries: rules } } } });
          const [key] = await me.actor.createEmbeddedDocuments("Item", [{ name: "W7 Iron Key", type: "loot" }]);
          cleanup.push(() => key.delete());
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          const before = new Set(game.messages!.map((m: any) => m.id));
          const said = () => game.messages!.filter((m: any) => !before.has(m.id)).map((m: any) => m.content as string).join(" ");
          const run = (id: string) => MQ().genericActions.run(`midi-qol-world.door.${id}`, me, door);
          assert.isTrue((await run("unlock")).done, "unlocked");
          assert.ok(await waitFor(() => said().includes("W7 unlocked"), 5000), "the unlocked rule");
          await run("open");
          assert.ok(await waitFor(() => said().includes("W7 opened") && light.hidden === false, 5000), "the opened rule: the light shown");
          assert.ok(await waitFor(() => said().includes("W7 sprung"), 6000), "the trap went off on opening: its rule");
          // Its damage lands before the hit points are put back
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value === Math.max(0, hp - 3), 8000), "its item's damage");
          await run("close");
          assert.ok(await waitFor(() => light.hidden === true, 5000), "the closed rule: the light hidden");
        });

        /** A door beside actor1 (or `squares` west) whose rules say each lock event; what they said since it was made */
        async function sayingDoor(squares = 0, ds: number = CONST.WALL_DOOR_STATES.CLOSED) {
          const g = canvas!.grid!.size;
          const x = me._source.x - squares * g, y = me._source.y;
          const events = ["opened", "closed", "locked", "unlocked"];
          const tag = `W7.${foundry.utils.randomID(4)}`;
          const entries = events.map(e => ({ id: e, on: `object.${e}`, do: [{ type: "tell", text: `${tag} ${e}`, to: "self" }] }));
          const door = await make("Wall", { c: [x, y - g, x, y], door: CONST.WALL_DOOR_TYPES.DOOR, ds, flags: { [MOD]: { interactable: { entries } } } });
          const before = new Set(game.messages!.map((m: any) => m.id));
          const said = () => game.messages!.filter((m: any) => !before.has(m.id)).map((m: any) => m.content as string)
            .flatMap(c => events.filter(e => c.includes(`${tag} ${e}`)));
          return { door, said };
        }
        const settle = () => new Promise(r => setTimeout(r, 600));

        it("7.12 a door's events from changes midi didn't make (core's control, a macro, an object's rule), once each, for the creature nearest; midi's own generic actions raise theirs once", async function (this: any) {
          await testMessage("7.12", "door events from any change");
          this.timeout(40000);
          cleanup.push(await withSetting("doors", true));
          const states = CONST.WALL_DOOR_STATES;
          const { door, said } = await sayingDoor();
          await door.update({ ds: states.OPEN });
          assert.ok(await waitFor(() => said().includes("opened"), 5000), "opened by an update: the opened rule");
          await door.update({ ds: states.CLOSED });
          await door.update({ ds: states.LOCKED });
          await door.update({ ds: states.CLOSED });
          assert.ok(await waitFor(() => said().length === 4, 5000), `closed, locked, unlocked: ${said().join(", ")}`);
          assert.deepEqual(said(), ["opened", "closed", "locked", "unlocked"]);
          // Core's own click (the GM's: Foundry's handling) is a change midi didn't make
          (door.object as any).doorControl._onMouseDown({ button: 0, stopPropagation() {} });
          assert.ok(await waitFor(() => door.ds === states.OPEN && said().length === 5, 5000), "core's click: opened");
          // midi's generic action: its events once, not again from its update
          await MQ().genericActions.run("midi-qol-world.door.close", me, door);
          await settle();
          assert.deepEqual(said().slice(5), ["closed"], "midi's Close: one closed event");
          // An object's rule opening the door: the door's own rule hears it
          const { tile } = await leverRoom([{ id: "pull", on: "object.used", do: [{ type: "door", door: door.uuid, state: "open" }] }]);
          assert.isTrue((await MQ().genericActions.run(`${MOD}.object.use#pull`, me, tile)).done, "the lever used");
          assert.ok(await waitFor(() => door.ds === states.OPEN && said().length === 7, 5000), `the lever opened it: ${said().join(", ")}`);
          assert.equal(said()[6], "opened");
        });

        it("7.13 Door controls use the door generic actions (Player2's client): a player's click is the creature's Open or Close, by the player (refused out of reach, core's change not made); no creature, or the setting off, core's click", async function (this: any) {
          await testMessage("7.13", "door controls");
          if (!player2()?.active) this.skip();
          this.timeout(60000);
          cleanup.push(await withSetting("doors", true));
          cleanup.push(await withSetting("doorControls", true));
          const states = CONST.WALL_DOOR_STATES;
          const changedBy: string[] = [];
          const hook = Hooks.on("updateWall", (_w: any, changes: any, _o: any, userId: string) => { if ("ds" in changes) changedBy.push(game.users!.get(userId)?.name ?? userId); });
          cleanup.push(() => Hooks.off("updateWall", hook));
          // A player's click does nothing while the game is paused
          if (game.paused) {
            await (game as any).togglePause(false, { broadcast: true });
            cleanup.push(() => (game as any).togglePause(true, { broadcast: true }));
          }
          const click = (door: any, token?: any) => playerDo("doorClick", { wall: door.uuid, token: token?.uuid ?? null });
          const near = await sayingDoor();
          await click(near.door, me);
          assert.ok(await waitFor(() => near.door.ds === states.OPEN && near.said().includes("opened"), 5000), "the click opened it through midi: its rule");
          await click(near.door, me);
          assert.ok(await waitFor(() => near.door.ds === states.CLOSED, 5000), "the click closed it");
          await settle();
          assert.deepEqual(near.said(), ["opened", "closed"], "each event once");
          assert.deepEqual(changedBy, ["Player2", "Player2"], "the player made the change, as with core's click");
          const far = await sayingDoor(4);
          const refused = await click(far.door, me);
          await settle();
          assert.equal(far.door.ds, states.CLOSED, "out of reach: not opened, core's toggle not made");
          assert.isAbove(refused.warnings.length, 0, "out of reach: told why");
          // No creature (none controlled, no character): core's click
          const character = player2().character;
          if (character) {
            await player2().update({ character: null });
            cleanup.push(() => player2().update({ character: character.id }));
          }
          await click(far.door);
          assert.ok(await waitFor(() => far.door.ds === states.OPEN, 5000), "no creature: core opened it");
          // The setting off: core's click, even out of reach
          await game.settings.set(MOD, "doorControls", false);
          await click(far.door, me);
          assert.ok(await waitFor(() => far.door.ds === states.CLOSED, 5000), "setting off: core closed it");
        });

        it("7.14 an object with a rule is on midi's registry of who answers an event: added when made or changed, dropped when it no longer answers, found by scene", async function (this: any) {
          await testMessage("7.14", "objects on the events' registry");
          this.timeout(20000);
          const entries = () => MQ().entries;
          const g = canvas!.grid!.size;
          const door = await make("Wall", { c: [me._source.x - 4 * g, me._source.y, me._source.x - 4 * g, me._source.y + g], door: CONST.WALL_DOOR_TYPES.DOOR, ds: CONST.WALL_DOOR_STATES.CLOSED,
            flags: { [MOD]: { interactable: { entries: [{ id: "reg", on: "object.opened", do: [{ type: "chat", text: "W7.14" }] }] } } } });
          const plain = await make("Wall", { c: [me._source.x - 5 * g, me._source.y, me._source.x - 5 * g, me._source.y + g], door: CONST.WALL_DOOR_TYPES.DOOR, ds: CONST.WALL_DOOR_STATES.CLOSED });
          assert.include(entries().responders("object.opened")["object.opened"] ?? [], door.uuid, "registered when made");
          assert.notInclude(entries().responders("object.opened")["object.opened"] ?? [], plain.uuid, "a door with no rule is not");
          assert.sameMembers(entries().objectsAnswering("object.opened", scene()).map((d: any) => d.uuid).filter((u: string) => [door.uuid, plain.uuid].includes(u)), [door.uuid]);
          assert.lengthOf(entries().objectsAnswering("object.opened", { uuid: "Scene.noSuchScene00000" }), 0, "another scene's: none");
          // The rule moves to another event
          await door.update({ [RULES]: [{ id: "reg", on: "object.closed", do: [{ type: "chat", text: "W7.14" }] }] });
          assert.include(entries().responders("object.closed")["object.closed"] ?? [], door.uuid, "on its new event when changed");
          assert.notInclude(entries().objectsAnswering("object.opened", scene()).map((d: any) => d.uuid), door.uuid, "no longer answers the old one");
          assert.notInclude(entries().responders("object.opened")["object.opened"] ?? [], door.uuid, "and is dropped from it");
          const uuid = door.uuid;
          await door.delete();
          assert.notInclude(entries().objectsAnswering("object.closed", scene()).map((d: any) => d.uuid), uuid, "gone with the door");
          assert.notInclude(entries().responders("object.closed")["object.closed"] ?? [], uuid);
        });
      });
    },
    { displayName: "Midi QOL World 7. Object Rules Tests" }
  );
}
