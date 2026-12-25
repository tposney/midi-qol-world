/**
 * 8 - Pickpocket Tests
 *
 * Picking a pocket (actor1 at Orc2, 5 ft away): offered as coins or an item on a creature within reach, not on itself;
 * Sleight of Hand against the target's passive Perception; a success lifts a handful of one kind of coin or a loose item of 1 lb
 * or less (never one worn or wielded) onto the thief; a failure moves nothing and the target catches the thief; the
 * midi-qol-world.pickpocket hook reports the attempt.
 */
import { testMessage, actor1Name, target1Name, target2Name, getToken, waitFor } from '../helpers.js';

export function registerPickpocketTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.pickpocket",
    (context: any) => {
      const { describe, it, before, beforeEach, afterEach } = context;
      const assert: any = context.assert;
      const MQ = () => (globalThis as any).MidiQOL;
      const ID = "midi-qol-world.pickpocket";
      const cleanup: (() => Promise<unknown> | unknown)[] = [];
      let me: any, orc: any;
      /** Every d20 a 20 (0.001) or a 1 (0.999) until the test ends */
      const dice = (value: number) => {
        const random = CONFIG.Dice.randomUniform;
        CONFIG.Dice.randomUniform = () => value;
        cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
      };
      /** Both actors' coins and the items a test gives them, put back afterwards */
      const keep = () => {
        const coins = [me, orc].map((t: any) => foundry.utils.deepClone(t.actor.system.currency));
        const ids = [me, orc].map((t: any) => new Set(t.actor.items.map((i: any) => i.id)));
        cleanup.push(async () => {
          for (const [n, t] of [me, orc].entries()) {
            const added = t.actor.items.filter((i: any) => !ids[n].has(i.id)).map((i: any) => i.id);
            if (added.length) await t.actor.deleteEmbeddedDocuments("Item", added);
            await t.actor.update({ "system.currency": coins[n] });
          }
        });
      };
      const said = (before: Set<string>) => game.messages!.filter((m: any) => !before.has(m.id)).map((m: any) => m.content as string).join(" ");

      describe("8. Pickpocket Tests", function (this: any) {
        before(function (this: any) { me = getToken(actor1Name)!.document; orc = getToken(target2Name)!.document; });
        /** The pickpocket's items before each test: anything a test leaves on it goes after it */
        let held: Set<string> = new Set();
        beforeEach(function (this: any) { held = new Set(me.actor.items.map((i: any) => i.id)); });
        afterEach(async function (this: any) {
          for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
          const left = me.actor.items.filter((i: any) => !held.has(i.id)).map((i: any) => i.id);
          if (left.length) await me.actor.deleteEmbeddedDocuments("Item", left);
        });

        it("8.1 offered on a creature within reach as coins or an item; not on itself; out of reach refused", async function (this: any) {
          await testMessage("8.1", "offers");
          this.timeout(10000);
          const offers = MQ().genericActions.available(me, orc).filter((o: any) => o.id.startsWith(ID));
          assert.deepEqual(offers.map((o: any) => o.label), ["Pick their pocket: coins", "Pick their pocket: an item"]);
          assert.notOk(offers.some((o: any) => o.reason), "both possible");
          assert.notOk(MQ().genericActions.available(me, me).some((o: any) => o.id.startsWith(ID)), "not on itself");
          const far = MQ().genericActions.available(me, getToken(target1Name)!.document).filter((o: any) => o.id.startsWith(ID));
          assert.ok(far.length && far.every((o: any) => o.reason), "Orc1 (20 ft): out of reach");
        });

        it("8.2 a success lifts a handful of one kind of coin onto the thief (1d10, more for a bigger margin, never more than there is); the thief and the GM are told", async function (this: any) {
          await testMessage("8.2", "coins");
          this.timeout(20000);
          keep();
          await orc.actor.update({ "system.currency": { pp: 0, gp: 10, ep: 0, sp: 7, cp: 0 } });
          await me.actor.update({ "system.currency": { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 } });
          dice(0.001);
          const before = new Set(game.messages!.map((m: any) => m.id));
          const result = await MQ().genericActions.run(`${ID}#coins`, me, orc);
          assert.isTrue(result.done, result.reason);
          const taken = () => me.actor.system.currency.gp + me.actor.system.currency.sp;
          assert.ok(await waitFor(() => taken() > 0, 5000), `lifted (${JSON.stringify(me.actor.system.currency)})`);
          const { gp, sp } = me.actor.system.currency;
          assert.isTrue((gp > 0) !== (sp > 0), `one kind of coin (${gp} gp, ${sp} sp)`);
          assert.isAtMost(gp, 10, "no more gold than there was");
          assert.isAtMost(sp, 7, "no more silver than there was");
          assert.equal(orc.actor.system.currency.gp + gp, 10, "the gold moved, none lost");
          assert.equal(orc.actor.system.currency.sp + sp, 7, "the silver moved, none lost");
          assert.ok(await waitFor(() => said(before).includes("lifts"), 3000), "told");
        });

        it("8.3 a success lifts a loose item of 1 lb or less, never one worn or wielded", async function (this: any) {
          await testMessage("8.3", "item");
          this.timeout(20000);
          keep();
          await orc.actor.createEmbeddedDocuments("Item", [
            { name: "W8 ring", type: "loot", system: { weight: { value: 0.1 }, quantity: 1 } },
            { name: "W8 worn plate", type: "equipment", system: { type: { value: "heavy" }, equipped: true, weight: { value: 0.5 } } },
            { name: "W8 anvil", type: "loot", system: { weight: { value: 50 }, quantity: 1 } }]);
          dice(0.001);
          // Only the ring is small, loose and unworn: every other pocketable thing on Orc2 set aside for the test
          const others = orc.actor.items.filter((i: any) => "quantity" in i.system && i.name !== "W8 ring" && !i.system.equipped && (i.system.weight?.value ?? 0) <= 1 && !i.system.container);
          if (others.length) {
            await orc.actor.updateEmbeddedDocuments("Item", others.map((i: any) => ({ _id: i.id, "system.weight.value": 2 })));
            cleanup.push(() => orc.actor.updateEmbeddedDocuments("Item", others.map((i: any) => ({ _id: i.id, "system.weight.value": i.system.weight?.value ?? 0 }))));
          }
          const result = await MQ().genericActions.run(`${ID}#item`, me, orc);
          assert.isTrue(result.done, result.reason);
          assert.ok(await waitFor(() => me.actor.items.some((i: any) => i.name === "W8 ring"), 5000), "the ring lifted");
          assert.notOk(orc.actor.items.some((i: any) => i.name === "W8 ring"), "gone from Orc2");
          assert.ok(orc.actor.items.some((i: any) => i.name === "W8 worn plate") && orc.actor.items.some((i: any) => i.name === "W8 anvil"), "the worn and the heavy stay");
        });

        it("8.4 a failure moves nothing: the target catches the thief and is offered its reaction against it; the hook reports it", async function (this: any) {
          await testMessage("8.4", "caught");
          this.timeout(20000);
          keep();
          await orc.actor.update({ "system.currency": { pp: 0, gp: 10, ep: 0, sp: 0, cp: 0 } });
          const gp = me.actor.system.currency.gp;
          dice(0.999);
          const reports: any[] = [];
          const hook = Hooks.on("midi-qol-world.pickpocket" as any, ((attempt: any) => { reports.push(attempt); }) as any);
          cleanup.push(() => Hooks.off("midi-qol-world.pickpocket" as any, hook));
          // The reaction offer itself is midi's (its prompt): here only who is offered against whom
          const offers: any[][] = [];
          const offer = MQ().reactions.offerOpportunity;
          MQ().reactions.offerOpportunity = async (...args: any[]) => { offers.push(args); return { taken: false }; };
          cleanup.push(() => { MQ().reactions.offerOpportunity = offer; });
          const before = new Set(game.messages!.map((m: any) => m.id));
          await MQ().genericActions.run(`${ID}#coins`, me, orc);
          assert.ok(await waitFor(() => said(before).includes("catches"), 5000), "caught");
          assert.ok(await waitFor(() => offers.length === 1, 5000), "the target is offered its reaction");
          assert.equal(offers[0][0], orc, "Orc2 reacts");
          assert.equal(offers[0][1], me, "against the thief");
          assert.equal(orc.actor.system.currency.gp, 10, "nothing taken");
          assert.equal(me.actor.system.currency.gp, gp);
          assert.equal(reports.length, 1);
          assert.isFalse(reports[0].success);
          assert.equal(reports[0].target, orc);
        });
      });
    },
    { displayName: "Midi QOL World 8. Pickpocket Tests" }
  );
}
