/**
 * 5 - Object Attack Tests (from midi-qol-tests batch 200; M9 stage 1b; plan ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md, 3e A)
 *
 * Walls, doors and tiles are impervious unless configured: an object profile (AC, HP...) on the placeable's flag or a
 * module's default for its kind makes it attackable; a use that may target
 * objects adds the user's world target's stand-in (a hidden NPC token carrying the profile): any attack with the
 * attackObjects setting, or a use whose target affects objects. dnd5e's damage calculation applies the threshold, damage modification and
 * immunities; the HP is written back to the profile; at 0 HP the door opens with its lock broken and the stand-in goes;
 * a stand-in no user's world target holds is removed. actor1's test weapon: +20 to hit, 5 bludgeoning, dice 0.5.
 */
import { MOD, api, testMessage, actor1Name, getToken, createOrdered, waitFor, completeItemUseNoFumble, settingsFor, withSetting } from '../helpers.js';

export function registerObjectAttackTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.objectAttack",
    (context: any) => {
      const { describe, it, before, after, afterEach } = context;
      const assert: any = context.assert;
      const MQ = () => (globalThis as any).MidiQOL;
      const world = () => api().targets.world;
      const cleanup: (() => Promise<unknown> | unknown)[] = [];
      const settle = (ms = 400) => new Promise(r => setTimeout(r, ms));
      const scene = () => canvas!.scene as any;
      const size = () => scene().grid.size;
      const STATES = () => CONST.WALL_DOOR_STATES;
      let me: any, saved: any, hadActor = false;
      const centre = (t: any) => ({ x: t.x + (t.width * size()) / 2, y: t.y + (t.height * size()) / 2 });
      const dice = (value: number) => {
        const random = CONFIG.Dice.randomUniform;
        CONFIG.Dice.randomUniform = () => value;
        cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
      };
      const create = async (type: string, data: any[]) => {
        const docs = await createOrdered(scene(), type, data);
        cleanup.push(() => scene().deleteEmbeddedDocuments(type, docs.map((d: any) => d.id).filter((id: string) => scene().getEmbeddedCollection(type).has(id))));
        await settle(300);
        return docs;
      };
      // A wooden door (2024 DMG: AC 15, Medium resilient 18 HP) unless told otherwise; null: no profile
      const door = async (object: any = {}) => {
        const p = centre(me);
        const profile = object === null ? undefined : foundry.utils.mergeObject({ ac: 15, hp: { max: 18 } }, object, { inplace: false });
        const [wall] = await create("Wall", [{ c: [p.x + 75, p.y - 50, p.x + 75, p.y + 50], door: 1, ...(profile ? { flags: { "midi-qol-world": { interactable: { object: profile } } } } : {}) }]);
        return wall;
      };
      const weapon = async (affects = "") => {
        const [item] = await createOrdered(me.actor, "Item", [{
          name: "W5 Maul", type: "weapon",
          system: { type: { value: "simpleM", baseItem: "" }, equipped: true, proficient: 1, range: { reach: 5, units: "ft" },
            damage: { base: { number: 1, denomination: 4, types: ["bludgeoning"] } },
            activities: { t200attack000000: { _id: "t200attack000000", type: "attack", activation: { type: "action" },
              attack: { ability: "str", bonus: "20", type: { value: "melee", classification: "weapon" } },
              damage: { includeBase: false, parts: [{ custom: { enabled: true, formula: "5" }, types: ["bludgeoning"] }] },
              target: { affects: { type: affects } } } } }
        }]);
        cleanup.push(() => item.delete());
        return item;
      };
      const standIns = () => scene().tokens.filter((t: any) => t.flags?.["midi-qol"]?.standInFor);
      const hp = (wall: any) => api().objects.profile(wall)?.hp.value;
      const rule = (on: boolean) => game.settings.set(MOD as any, "attackObjects" as any, on as any);
      const attack = async (item: any) => {
        (canvas!.tokens as any).setTargets([], { mode: "replace" });
        const workflow = await completeItemUseNoFumble(item, {}, { configure: false });
        await settle(800);
        return workflow;
      };

      describe("5. Object Attack Tests", function (this: any) {
        before(async function (this: any) {
          me = getToken(actor1Name)!.document;
          const cs = MQ().configSettings();
          saved = { doors: game.settings.get(MOD as any, "doors" as any), attackObjects: game.settings.get(MOD as any, "attackObjects" as any), autoApplyDamage: cs.autoApplyDamage };
          await game.settings.set(MOD as any, "doors" as any, true as any);
          cs.autoApplyDamage = "yes";
          hadActor = !!game.actors!.find((a: any) => a.flags?.["midi-qol-world"]?.objectActor);
        });
        after(async function (this: any) {
          const cs = MQ().configSettings();
          await game.settings.set(MOD as any, "doors" as any, saved.doors);
          await rule(saved.attackObjects);
          cs.autoApplyDamage = saved.autoApplyDamage;
          await world().clear();
          if (!hadActor) await game.actors!.find((a: any) => a.flags?.["midi-qol-world"]?.objectActor)?.delete();
        });
        afterEach(async function (this: any) {
          await rule(false);
          await world().clear();
          await waitFor(() => !standIns().length, 3000);
          for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
          await settle(300);
        });

        it("5.1 impervious unless configured (the door default off): a door's profile from its flag (poison and psychic immunity by default), not attackable over a module's default, damage reduction as text", async function (this: any) {
          await testMessage("5.1", "object profile");
          this.timeout(20000);
          // With the module's door default off (Door hit points 0); 3.27 covers the default
          const restore = await withSetting("doorHP", 0);
          try { assert.isUndefined(api().objects.profile(await door(null)), "a door without a profile: impervious"); } finally { await restore(); }
          const plain = await door();
          const profile = api().objects.profile(plain);
          assert.equal(profile.ac, 15);
          assert.deepEqual(profile.hp, { max: 18, value: 18 });
          assert.sameMembers(profile.di, ["poison", "psychic"]);
          const tough = await door({ ac: 18, hp: { value: 5 }, dm: "slashing: -5, piercing -3" });
          assert.equal(api().objects.profile(tough).ac, 18, "the flag's AC");
          assert.deepEqual(api().objects.profile(tough).hp, { max: 18, value: 5 });
          assert.deepEqual(api().objects.profile(tough).dm, { slashing: -5, piercing: -3 }, "the text parsed");
          const p = centre(me);
          const [plainTile, chest, emptied, refused] = await create("Tile", [
            { x: p.x, y: p.y + 100, width: 50, height: 50, texture: { src: "icons/svg/chest.svg" } },
            { x: p.x, y: p.y + 200, width: 50, height: 50, texture: { src: "icons/svg/chest.svg" }, flags: { "midi-qol-world": { interactable: { object: { ac: 13, hp: { max: 10 } } } } } },
            { x: p.x, y: p.y + 300, width: 50, height: 50, texture: { src: "icons/svg/book.svg" }, flags: { "midi-qol-world": { interactable: { object: { ac: null, hp: { max: null }, di: [], dm: "" } } } } },
            { x: p.x, y: p.y + 400, width: 50, height: 50, texture: { src: "icons/svg/book.svg" }, flags: { "midi-qol-world": { interactable: { object: { attackable: false } } } } }]);
          assert.isUndefined(api().objects.profile(plainTile), "a tile without a profile");
          assert.equal(api().objects.profile(chest).hp.max, 10);
          cleanup.push(api().objects.registerDefaults("test5.books", { applies: (d: any) => d.texture?.src === "icons/svg/book.svg", profile: () => ({ ac: 11, hp: { max: 4 } }) }));
          assert.equal(api().objects.profile(emptied)?.ac, 11, "empty config fields don't override the module's default");
          assert.isUndefined(api().objects.profile(refused), "attackable false over the default");
        });

        it("5.2 an attack on the world-targeted door: none with the rule off; on (the default), the stand-in is a target, hit, and the door loses the damage", async function (this: any) {
          await testMessage("5.2", "attack a door");
          this.timeout(40000);
          const wall = await door();
          const item = await weapon();
          await world().set(wall);
          dice(0.5);
          await rule(false);
          const off = await attack(item);
          assert.equal(standIns().length, 0, "the rule off: no stand-in");
          assert.notOk(off?.targets?.documents?.some((t: any) => t.flags?.["midi-qol"]?.standInFor), "not a target");
          await rule(true);
          const workflow = await attack(item);
          const [standIn] = standIns();
          assert.ok(standIn, "a stand-in");
          assert.isTrue(standIn.hidden, "hidden");
          assert.equal(standIn.flags["midi-qol"].standInFor, wall.uuid);
          assert.isTrue(workflow.targets.documents.includes(standIn), "the use's target");
          assert.ok(await waitFor(() => hp(wall) === 13, 5000), `18 - 5 = 13 (${hp(wall)})`);
        });

        it("5.3 dnd5e's damage calculation: a threshold above the hit does nothing; damage reduction (by type, all damage, a bare amount; not for another type) reduces it; an immunity stops it", async function (this: any) {
          await testMessage("5.3", "threshold, modification, immunity");
          this.timeout(60000);
          await rule(true);
          const item = await weapon();
          dice(0.5);
          // 5 bludgeoning a hit: a threshold of 10 stops it; -3 by type, for all damage (no types chosen) or as a bare "-3" leaves 2
          const cases: [any, number][] = [[{ dt: 10 }, 18], [{ dm: { bludgeoning: -3 } }, 16], [{ dm: { types: [], amount: -3 } }, 16], [{ dm: { types: ["all"], amount: -3 } }, 16], [{ dm: "-3" }, 16],
            [{ dm: { types: ["fire"], amount: -3 } }, 13], [{ di: ["bludgeoning"] }, 18]];
          for (const [object, expected] of cases) {
            const wall = await door(object);
            await world().set(wall);
            await attack(item);
            assert.ok(await waitFor(() => standIns().length > 0, 3000), "a stand-in");
            await settle(800);
            assert.equal(hp(wall), expected, JSON.stringify(object));
            await world().clear();
            await waitFor(() => !standIns().length, 3000);
          }
        });

        it("5.4 at 0 HP the door opens with its lock broken and the stand-in goes; shut again, damage breaks it again", async function (this: any) {
          await testMessage("5.4", "broken");
          this.timeout(40000);
          await rule(true);
          const wall = await door({ hp: { value: 3 } });
          await scene().updateEmbeddedDocuments("Wall", [{ _id: wall.id, ds: STATES().LOCKED }]);
          const item = await weapon();
          await world().set(wall);
          dice(0.5);
          await attack(item);
          assert.ok(await waitFor(() => wall.ds === STATES().OPEN, 5000), "opened");
          assert.isTrue(wall.flags["midi-qol-world"].interactable.lock.broken, "the lock broken");
          assert.equal(hp(wall), 0);
          assert.ok(await waitFor(() => !standIns().length, 3000), "the stand-in removed");
          // Shut again and spiked, still at 0 HP: damage breaks it again
          await world().clear();
          await scene().updateEmbeddedDocuments("Wall", [{ _id: wall.id, ds: STATES().CLOSED, "flags.midi-qol-world.interactable.lock.spiked": true }]);
          await world().set(wall);
          await attack(item);
          assert.ok(await waitFor(() => wall.ds === STATES().OPEN, 5000), "broken again: opened");
          assert.isFalse(wall.flags["midi-qol-world"].interactable.lock.spiked, "the spikes pulled");
          assert.equal(hp(wall), 0);
          assert.ok(await waitFor(() => !standIns().length, 3000), "its stand-in removed");
        });

        it("5.5 a use whose target affects creatures or objects targets the object without the rule; releasing the world target removes the stand-in", async function (this: any) {
          await testMessage("5.5", "affects objects; released");
          this.timeout(40000);
          const wall = await door();
          const item = await weapon("creatureOrObject");
          await world().set(wall);
          dice(0.5);
          await attack(item);
          assert.ok(await waitFor(() => hp(wall) === 13, 5000), `hit without the rule (${hp(wall)})`);
          assert.equal(standIns().length, 1);
          await world().clear();
          assert.ok(await waitFor(() => !standIns().length, 3000), "released: removed");
          assert.equal(hp(wall), 13, "the door keeps its damage");
        });

        it("5.7 a spell attack targets the world-targeted door too", async function (this: any) {
          await testMessage("5.7", "spell attack");
          this.timeout(30000);
          await rule(true);
          const wall = await door();
          const item = await weapon();
          await item.update({ "system.activities.t200attack000000.attack.type.classification": "spell" });
          await world().set(wall);
          dice(0.5);
          const workflow = await attack(await fromUuid(item.uuid));
          assert.ok(workflow?.targets?.documents?.some((t: any) => t.flags?.["midi-qol"]?.standInFor === wall.uuid), "the stand-in a target");
          assert.ok(await waitFor(() => hp(wall) === 13, 5000), `18 - 5 = 13 (${hp(wall)})`);
        });

        it("5.8 a preset: the material gives the AC, the size the hit points (2024 DMG); custom: the AC and hit points fields", async function (this: any) {
          await testMessage("5.8", "object presets");
          this.timeout(20000);
          const iron = await door({ material: "iron", size: "largeResilient", ac: null, hp: { max: null } });
          assert.equal(api().objects.profile(iron).ac, 19, "iron: AC 19");
          assert.equal(api().objects.profile(iron).hp.max, 27, "large, resilient: 27 HP");
          const custom = await door({ material: "custom", ac: 12, hp: { max: 9 } });
          assert.equal(api().objects.profile(custom).ac, 12);
          assert.equal(api().objects.profile(custom).hp.max, 9);
          await settingsFor(iron).render({ force: true });
          cleanup.push(() => settingsFor(iron).close());
          await settle(600);
          const fieldset = settingsFor(iron).element.querySelector("[data-midi-object]");
          assert.equal(fieldset.querySelector("[name='flags.midi-qol-world.interactable.object.material']").value, "iron");
          assert.isTrue(fieldset.querySelector("[name='flags.midi-qol-world.interactable.object.ac']").closest(".form-group").hidden, "custom fields hidden");
        });

        it("5.9 a stand-in is a target for uses that can target objects and explicit target lists; scans (nearby creatures, isTargetable without a use) leave it out", async function (this: any) {
          await testMessage("5.9", "stand-ins out of scans");
          this.timeout(30000);
          await rule(true);
          const wall = await door();
          const item = await weapon();
          await world().set(wall);
          dice(0.5);
          const workflow = await attack(item);
          const [standIn] = standIns();
          assert.ok(standIn, "a stand-in while the door is the world target");
          assert.isTrue(workflow.targets.documents.includes(standIn), "the attack's target");
          assert.isFalse(MQ().isTargetable(standIn.object), "not valid for a scan");
          assert.isTrue(MQ().isTargetable(standIn.object, { standIns: true }), "valid in an explicit target list");
          const activity = item.system.activities.contents[0];
          assert.isTrue(MQ().isTargetable(standIn.object, { activity }), "valid for a use that can target objects (an attack, the rule on)");
          await rule(false);
          assert.isFalse(MQ().isTargetable(standIn.object, { activity }), "not for a use that can't (the rule off, a creature target)");
          await rule(true);
          const nearby = MQ().findNearby(null, me.object, 30, { includeIncapacitated: true });
          assert.isFalse(nearby.map((t: any) => t.document ?? t).includes(standIn), "findNearby leaves it out");
        });

        it("5.6 the wall's config has the object fields, saved with the form", async function (this: any) {
          await testMessage("5.6", "object config fields");
          this.timeout(20000);
          const wall = await door({ ac: 17, dt: 5 });
          await settingsFor(wall).render({ force: true });
          cleanup.push(() => settingsFor(wall).close());
          await settle(600);
          const fieldset = settingsFor(wall).element.querySelector("[data-midi-object]");
          assert.ok(fieldset, "the fieldset");
          assert.equal(fieldset.querySelector("[name='flags.midi-qol-world.interactable.object.ac']").value, "17");
          assert.equal(fieldset.querySelector("[name='flags.midi-qol-world.interactable.object.dt']").value, "5");
          fieldset.querySelector("[name='flags.midi-qol-world.interactable.object.hp.max']").value = "27";
          fieldset.querySelector("[name='flags.midi-qol-world.interactable.object.dm.amount']").value = "-2";
          fieldset.querySelector("[name='flags.midi-qol-world.interactable.object.dm.types']").value = ["bludgeoning"];
          await settingsFor(wall).submit();
          await settle(400);
          const profile = api().objects.profile(wall);
          assert.equal(profile.hp.max, 27, "saved");
          assert.deepEqual(profile.dm, { bludgeoning: -2 });
          assert.sameMembers(profile.di, ["poison", "psychic"], "none chosen: the default immunities");
        });

        it("5.10 the door's rules hear attacks on its stand-in: when hit, the attacker takes the door's fire damage", async function (this: any) {
          await testMessage("5.10", "door rules on attack");
          this.timeout(40000);
          await rule(true);
          const wall = await door();
          await wall.update({ "flags.midi-qol-world.interactable.entries": [{ id: "burn", on: "hit", do: [{ type: "damage", formula: "7", damageType: "fire", to: "source" }] }] });
          const item = await weapon();
          const before = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": before }));
          await world().set(wall);
          dice(0.5);
          await attack(item);
          assert.ok(await waitFor(() => hp(wall) === 13, 5000), `the door took the hit (${hp(wall)})`);
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value === before - 7, 5000), `the attacker burned: ${before} - 7 (${me.actor.system.attributes.hp.value})`);
        });
      });
    },
    { displayName: "Midi QOL World 5. Object Attack Tests" }
  );
}
