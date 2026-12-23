/**
 * 11 - Ammunition Recovery Tests
 *
 * actor1 fires a test blowgun's needles (a kind nobody else in the world uses) at three test NPCs: a dragon and a
 * humanoid it always hits, and a wall of AC 99 it always misses (dice fixed at 10, +20 to hit). Shots count only in a
 * started combat; deleting the combat gives back the share of the needles fired (1 here, so nothing is left to chance,
 * but 11.2's half): magic needles that used their magic on a hit come back as dnd5e's plain Needles, One-Off ones
 * destroyed on a hit don't come back, a used-up stack is recreated, and a defeated NPC gets nothing back.
 */
import { testMessage, actor1Name, getToken, withSetting, until, createOrdered, completeItemUseNoFumble, wait, MOD } from '../helpers.js';

const ATTACK = "a11attack0000000";

export function registerAmmoRecoveryTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.ammoRecovery",
    (context: any) => {
      const { describe, it, before, beforeEach, after, afterEach } = context;
      const assert: any = context.assert;
      const g: any = globalThis;
      // What the batch set up, and what a test did
      const setup: (() => Promise<unknown> | unknown)[] = [];
      const cleanup: (() => Promise<unknown> | unknown)[] = [];
      let me: any, actor: any, blowgun: any, dragon: any, humanoid: any, wall: any;
      const made: any[] = [];
      const grid = () => g.canvas.grid.size;

      const needles = async (data: any = {}) => {
        const [item] = await createOrdered(actor, "Item", [g.foundry.utils.mergeObject({
          name: "A11 Needles", type: "consumable",
          system: { type: { value: "ammo", subtype: "blowgunNeedle" }, quantity: 4, properties: [] }
        }, data)]);
        cleanup.push(() => actor.items.get(item.id)?.delete());
        return item;
      };
      /** actor1's plain needles: what recovery adds to, or creates */
      const plain = () => actor.items.filter((i: any) => i.type === "consumable" && i.system.type?.subtype === "blowgunNeedle" && !i.system.properties.has("mgc") && !i.name.startsWith("A11"));
      let plainBefore: Map<string, number>;
      const plainCount = () => plain().reduce((n: number, i: any) => n + i.system.quantity, 0);
      const quantity = (item: any) => actor.items.get(item.id)?.system.quantity;
      const record = () => g.foundry.utils.getProperty(actor, `flags.${MOD}.ammoUsed`);

      const shoot = async (ammo: any, target: any) => {
        // midi keeps the last ammunition on the activity and uses it over dnd5e's flag: an earlier test's, deleted since
        await blowgun.update({ [`flags.dnd5e.last.${ATTACK}.ammunition`]: ammo.id, [`system.activities.${ATTACK}.ammunition`]: ammo.id });
        g.canvas.tokens.setTargets([target.id], { mode: "replace" });
        const workflow = await completeItemUseNoFumble(await g.fromUuid(blowgun.uuid), {}, { configure: false });
        await wait(800);
        return workflow;
      };
      const inCombat = async () => {
        const [combat] = await g.Combat.createDocuments([{ scene: g.canvas.scene.id, active: true }]);
        cleanup.push(() => g.game.combats.get(combat.id)?.delete());
        await combat.createEmbeddedDocuments("Combatant", [{ tokenId: me.id, sceneId: g.canvas.scene.id, actorId: actor.id }]);
        await combat.startCombat();
        await wait(300);
        return combat;
      };
      /** Ends the fight: the active GM (this client) gives the ammunition back */
      const endFight = async (combat: any) => {
        await combat.delete();
        assert.ok(await until(() => !record(), { timeout: 5000 }), "the record is cleared");
        await wait(500);
      };
      const share = async (value: number) => cleanup.push(await withSetting("ammoRecoveryShare", value));
      const slaying = async (quantityOf: number, autoDestroy = false) => {
        const pack = g.game.packs.get("midi-qol-content.midiqol-sample-items");
        const entry = pack?.index.find((e: any) => e.name === "Arrow of Slaying (Dragon)");
        if (!entry) return undefined;
        const source = (await pack.getDocument(entry._id)).toObject();
        return needles(g.foundry.utils.mergeObject(source, { name: "A11 Needle of Slaying (Dragon)", system: { type: { subtype: "blowgunNeedle" }, quantity: quantityOf, uses: { autoDestroy } } }));
      };

      describe("11. Ammunition Recovery Tests", function (this: any) {
        before(async function (this: any) {
          this.timeout(20000);
          me = getToken(actor1Name)!.document;
          actor = me.actor;
          const npc = (name: string, type: string, ac: number) => ({ name, type: "npc", system: { details: { type: { value: type } }, attributes: { ac: { calc: "flat", flat: ac }, hp: { value: 500, max: 500 } } }, prototypeToken: { actorLink: false, disposition: -1 } });
          const actors = await createOrdered(g.Actor, null, [npc("A11 Dragon", "dragon", 5), npc("A11 Humanoid", "humanoid", 5), npc("A11 Wall", "humanoid", 99)]);
          made.push(...actors);
          const tokens = await createOrdered(g.canvas.scene, "Token", actors.map((a: any, i: number) => ({ ...a.prototypeToken.toObject(), actorId: a.id, x: me.x + (i + 2) * grid(), y: me.y + 2 * grid() })));
          [dragon, humanoid, wall] = tokens;
          made.push(...tokens);
          [blowgun] = await createOrdered(actor, "Item", [{
            name: "A11 Blowgun", type: "weapon",
            system: { type: { value: "martialR", baseItem: "" }, equipped: true, proficient: 1, properties: ["amm"], ammunition: { type: "blowgunNeedle" },
              range: { value: 25, long: 100, units: "ft" }, damage: { base: { number: 0, denomination: 0, bonus: "1", types: ["piercing"] } },
              activities: { [ATTACK]: { _id: ATTACK, type: "attack", activation: { type: "action" },
                attack: { ability: "dex", bonus: "20", type: { value: "ranged", classification: "weapon" } }, damage: { includeBase: true, parts: [] } } } }
          }]);
          made.push(blowgun);
          setup.push(await withSetting("ammoRecovery", true));
          // dnd5e-scriptlets' own tracker would give ammunition back as well
          if (g.game.modules.get("dnd5e-scriptlets")?.active && g.game.settings.get("dnd5e-scriptlets", "ammoTracker")) {
            await g.game.settings.set("dnd5e-scriptlets", "ammoTracker", false);
            setup.push(() => g.game.settings.set("dnd5e-scriptlets", "ammoTracker", true));
          }
          const random = g.CONFIG.Dice.randomUniform;
          g.CONFIG.Dice.randomUniform = () => 0.5;
          setup.push(() => { g.CONFIG.Dice.randomUniform = random; });
        });
        beforeEach(function (this: any) { plainBefore = new Map(plain().map((i: any) => [i.id, i.system.quantity])); });
        after(async function (this: any) {
          for (const undo of setup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
          for (const doc of made.splice(0).reverse()) { try { await doc.delete(); } catch { /* gone */ } }
          g.canvas.tokens.setTargets([], { mode: "replace" });
          if (record()) await actor.unsetFlag(MOD, "ammoUsed");
        });
        afterEach(async function (this: any) {
          for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
          // Plain needles recovery made are removed; a stack actor1 already had gets its count back
          for (const item of plain()) {
            if (!plainBefore.has(item.id)) await item.delete();
            else if (item.system.quantity !== plainBefore.get(item.id)) await item.update({ "system.quantity": plainBefore.get(item.id) });
          }
          if (record()) await actor.unsetFlag(MOD, "ammoUsed");
        });

        it("11.1 One-Off is a dnd5e property of ammunition", async function (this: any) {
          await testMessage("11.1", "the One-Off property");
          this.timeout(10000);
          assert.ok(g.CONFIG.DND5E.itemProperties.midiOneOff?.label, "an item property");
          const ammo = await needles();
          assert.isTrue(ammo.system.validProperties.has("midiOneOff"), "valid for ammunition");
          await ammo.update({ "system.properties": ["mgc", "midiOneOff"] });
          assert.isTrue(ammo.system.properties.has("midiOneOff"), "kept on the item");
        });

        it("11.2 plain needles: none counted out of combat; half of those fired in it come back, rounded down", async function (this: any) {
          await testMessage("11.2", "plain ammunition, half back");
          this.timeout(40000);
          await share(0.5);
          const ammo = await needles();
          await shoot(ammo, dragon);
          assert.equal(quantity(ammo), 3, "a needle spent out of combat");
          assert.notOk(record(), "not counted");
          const combat = await inCombat();
          await shoot(ammo, dragon);
          await shoot(ammo, wall);
          await shoot(ammo, humanoid);
          assert.equal(quantity(ammo), 0, "three spent in the fight");
          assert.deepInclude(record()[ammo.id], { kept: 3, spent: 0, destroyed: 0 });
          const messages = g.game.messages.size;
          await endFight(combat);
          assert.equal(quantity(ammo), 1, "half of three, rounded down");
          assert.equal(plainCount(), 0, "no plain needles made from plain ones");
          assert.isAbove(g.game.messages.size, messages, "a chat note");
          assert.include(g.game.messages.contents.at(-1).content, "A11 Needles");
        });

        it("11.3 needles of dragon slaying: a miss and a hit on a humanoid keep their magic; a hit on a dragon comes back plain", async function (this: any) {
          await testMessage("11.3", "slaying ammunition");
          this.timeout(40000);
          const ammo = await slaying(3);
          if (!ammo) return this.skip();
          await share(1);
          const before = plainCount();
          const combat = await inCombat();
          await shoot(ammo, wall);
          await shoot(ammo, humanoid);
          await shoot(ammo, dragon);
          assert.deepInclude(record()[ammo.id], { kept: 2, spent: 1, destroyed: 0 });
          await endFight(combat);
          assert.equal(quantity(ammo), 2, "the miss and the humanoid's");
          assert.equal(plainCount(), before + 1, "the dragon's, as plain needles");
          assert.isTrue(plain().some((i: any) => i._stats?.compendiumSource === g.CONFIG.DND5E.ammoIds.blowgunNeedle), "dnd5e's Needles");
        });

        it("11.4 +1 needles: a hit uses the bonus and comes back plain; a miss comes back +1", async function (this: any) {
          await testMessage("11.4", "magical bonus ammunition");
          this.timeout(40000);
          await share(1);
          const ammo = await needles({ name: "A11 Needle +1", system: { quantity: 2, properties: ["mgc"], magicalBonus: 1 } });
          const before = plainCount();
          const combat = await inCombat();
          await shoot(ammo, humanoid);
          await shoot(ammo, wall);
          await endFight(combat);
          assert.equal(quantity(ammo), 1, "the miss");
          assert.equal(plainCount(), before + 1, "the hit, plain");
        });

        it("11.5 One-Off needles: destroyed on a hit; a miss comes back", async function (this: any) {
          await testMessage("11.5", "one-off ammunition");
          this.timeout(40000);
          await share(1);
          const ammo = await needles({ name: "A11 Needle One-Off", system: { quantity: 2, properties: ["mgc", "midiOneOff"], magicalBonus: 1 } });
          const before = plainCount();
          const combat = await inCombat();
          await shoot(ammo, humanoid);
          await shoot(ammo, wall);
          assert.deepInclude(record()[ammo.id], { kept: 1, spent: 0, destroyed: 1 });
          await endFight(combat);
          assert.equal(quantity(ammo), 1, "the miss");
          assert.equal(plainCount(), before, "nothing from the hit");
        });

        it("11.6 a used-up stack (destroyed on empty) is made again with what comes back", async function (this: any) {
          await testMessage("11.6", "used-up stack recreated");
          this.timeout(40000);
          await share(1);
          const ammo = await slaying(1, true);
          if (!ammo) return this.skip();
          const combat = await inCombat();
          await shoot(ammo, humanoid);
          assert.notOk(actor.items.get(ammo.id), "the stack is gone");
          await endFight(combat);
          const back = actor.items.find((i: any) => i.name === ammo.name);
          cleanup.push(() => back?.delete());
          assert.ok(back, "made again");
          assert.equal(back.system.quantity, 1);
          assert.isTrue(back.system.properties.has("mgc"), "still magic");
        });

        it("11.7 the setting off: nothing counted", async function (this: any) {
          await testMessage("11.7", "setting off");
          this.timeout(30000);
          cleanup.push(await withSetting("ammoRecovery", false));
          const ammo = await needles();
          const combat = await inCombat();
          await shoot(ammo, humanoid);
          assert.notOk(record(), "not counted");
          await combat.delete();
          await wait(500);
          assert.equal(quantity(ammo), 3, "none back");
        });

        it("11.8 a defeated NPC gets nothing back; a living one does", async function (this: any) {
          await testMessage("11.8", "defeated NPC");
          this.timeout(30000);
          await share(1);
          const fired = { kept: 2, spent: 0, destroyed: 0 };
          const stacks: any[] = [];
          for (const token of [humanoid, dragon]) {
            const [stack] = await token.actor.createEmbeddedDocuments("Item", [{ name: "A11 NPC Needles", type: "consumable", system: { type: { value: "ammo", subtype: "blowgunNeedle" }, quantity: 1 } }]);
            await token.actor.setFlag(MOD, "ammoUsed", { [stack.id]: fired });
            stacks.push(stack);
          }
          await humanoid.actor.update({ "system.attributes.hp.value": 0 });
          cleanup.push(() => humanoid.actor.update({ "system.attributes.hp.value": 500 }));
          const [combat] = await g.Combat.createDocuments([{ scene: g.canvas.scene.id, active: true }]);
          cleanup.push(() => g.game.combats.get(combat.id)?.delete());
          await combat.createEmbeddedDocuments("Combatant", [humanoid, dragon].map(token => ({ tokenId: token.id, sceneId: g.canvas.scene.id, actorId: token.actor.id })));
          await combat.delete();
          const flag = (token: any) => g.foundry.utils.getProperty(token.actor, `flags.${MOD}.ammoUsed`);
          assert.ok(await until(() => !flag(humanoid) && !flag(dragon), { timeout: 5000 }), "both records cleared");
          await wait(300);
          assert.equal(humanoid.actor.items.get(stacks[0].id).system.quantity, 1, "the defeated one: nothing");
          assert.equal(dragon.actor.items.get(stacks[1].id).system.quantity, 3, "the living one: its two back");
        });
      });
    },
    { displayName: "11. Ammunition Recovery Tests" }
  );
}
