/**
 * 10 - Group Encumbrance Tests
 *
 * A group's encumbrance (a group made for the batch, actor1 and actor2 its members): its capacity is the sum of its
 * characters' and NPCs' thresholds, what it carries is theirs plus the group's own inventory; a vehicle member is left
 * out; it follows a member's change; the group sheet's inventory sidebar (dnd5e's and Tidy's) starts with its card; the setting turns it off; the group gets no
 * Encumbered status.
 */
import { testMessage, actor1Name, actor2Name, withSetting, until } from '../helpers.js';

export function registerGroupEncumbranceTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.groupEncumbrance",
    (context: any) => {
      const { describe, it, before, after, afterEach } = context;
      const assert: any = context.assert;
      const g: any = globalThis;
      let group: any, vehicle: any, members: any[];
      const made: any[] = [];
      const near = (a: number, b: number, message: string) => assert.approximately(a, b, 0.11, message);
      const sum = (pick: (e: any) => number) => members.reduce((n, a) => n + pick(a.system.attributes.encumbrance), 0);
      const stone = (weight: number, quantity = 1) => ({ name: "Group test stone", type: "loot", system: { quantity, weight: { value: weight, units: "lb" } } });

      describe("10. Group Encumbrance Tests", function (this: any) {
        before(async function (this: any) {
          members = [g.game.actors.getName(actor1Name), g.game.actors.getName(actor2Name)];
          vehicle = await g.Actor.create({ name: "Group test cart", type: "vehicle" });
          group = await g.Actor.create({ name: "Group test party", type: "group", system: { members: [...members, vehicle].map(a => ({ actor: a.id })) } });
        });
        after(async function (this: any) {
          await group?.sheet?.close();
          await group?.delete();
          await vehicle?.delete();
        });
        afterEach(async function (this: any) {
          for (const item of made.splice(0)) { try { await item.delete(); } catch { /* gone */ } }
        });

        it("10.1 the group can carry what its characters can between them; a vehicle is left out", async function (this: any) {
          await testMessage("10.1", "capacity summed");
          this.timeout(10000);
          const encumbrance = group.system.attributes.encumbrance;
          assert.ok(encumbrance, "the group has an encumbrance");
          near(encumbrance.thresholds.maximum, sum(e => e.thresholds.maximum), "maximum: the sum of the characters'");
          near(encumbrance.thresholds.encumbered, sum(e => e.thresholds.encumbered), "encumbered: the sum");
          near(encumbrance.thresholds.heavilyEncumbered, sum(e => e.thresholds.heavilyEncumbered), "heavily encumbered: the sum");
          near(encumbrance.value, sum(e => e.value), "what they carry, the group having nothing of its own");
          assert.equal(encumbrance.max, encumbrance.thresholds.maximum);
        });

        it("10.2 the group's own inventory is added; a member's load follows its change", async function (this: any) {
          await testMessage("10.2", "inventory and members");
          this.timeout(10000);
          const before = group.system.attributes.encumbrance.value;
          made.push(...await group.createEmbeddedDocuments("Item", [stone(10, 3)]));
          near(group.system.attributes.encumbrance.value, before + 30, "three 10 lb stones in the group's inventory");
          made.push(...await members[0].createEmbeddedDocuments("Item", [stone(20)]));
          near(group.system.attributes.encumbrance.value, before + 50, "and a 20 lb stone on a member");
        });

        it("10.3 the group sheet's inventory sidebar starts with the group's card (dnd5e's sheet, and Tidy's when active)", async function (this: any) {
          await testMessage("10.3", "sheet card");
          this.timeout(20000);
          const cardMax = (el: any) => Number(el?.querySelector('.midi-qol-world-group-load [role="meter"], .midi-qol-world-group-load .meter')?.getAttribute("aria-valuemax"));
          const sheets: [string, any][] = [["dnd5e", Object.values(g.CONFIG.Actor.sheetClasses.group).find((s: any) => s.id === "dnd5e.GroupActorSheet")]];
          if (g.game.modules.get("tidy5e-sheet")?.active) sheets.push(["Tidy", Object.values(g.CONFIG.Actor.sheetClasses.group).find((s: any) => /quadrone/i.test(s.id))]);
          for (const [label, entry] of sheets) {
            // The actor's own sheet: Tidy's inventory tab reads document.sheet
            await group.setFlag("core", "sheetClass", entry.id);
            await until(() => group.sheet instanceof entry.cls);
            const app = group.sheet;
            try {
              await app.render({ force: true, tab: "inventory" });
              app.element.querySelector('[data-tab-id="inventory"]')?.click();
              try { app.changeTab?.("inventory", "primary"); } catch { /* Tidy: its own tabs, clicked above */ }
              const card = await until(() => app.element.querySelector('.midi-qol-world-group-load'));
              assert.ok(card, `${label}: the card`);
              assert.equal(card.parentElement.firstElementChild, card, `${label}: first in the sidebar`);
              near(cardMax(app.element), group.system.attributes.encumbrance.max, `${label}: against the group's capacity`);
            } finally { await app.close(); }
          }
        });

        it("10.4 off, the group has no encumbrance; the group gets no Encumbered status", async function (this: any) {
          await testMessage("10.4", "setting and status");
          this.timeout(15000);
          const restore = await withSetting("groupEncumbrance", false);
          try { assert.isUndefined(group.system.attributes.encumbrance, "the setting off: none"); }
          finally { await restore(); }
          const restoreRule = g.game.settings.get("dnd5e", "encumbrance");
          await g.game.settings.set("dnd5e", "encumbrance", "variant");
          try {
            const { thresholds } = group.system.attributes.encumbrance;
            made.push(...await group.createEmbeddedDocuments("Item", [stone(Math.ceil(thresholds.maximum) + 10)]));
            await group.update({ name: "Group test party (over)" });
            assert.isAbove(group.system.attributes.encumbrance.value, thresholds.maximum, "over the group's capacity");
            assert.isFalse(group.effects.has("dnd5eencumbered0"), "no Encumbered status on the group");
          } finally { await g.game.settings.set("dnd5e", "encumbrance", restoreRule); }
        });
      });
    },
    { displayName: "10. Group Encumbrance Tests" }
  );
}
