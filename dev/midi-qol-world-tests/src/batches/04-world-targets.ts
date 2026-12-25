/**
 * 4 - World Target Tests (from midi-qol-tests batch 199; M9 stage 1b; plan ~/Documents/midi-next-M9-world-interactions-plan-2026-11-29.md, 3e)
 *
 * One world target per user (a door, tile or region), on the user's flag so every client sees it: set, toggled and
 * cleared; it releases the token targets unless asked not to; the placeable at a point (a hovered door, the top tile, a
 * region); its reticle drawn; the turn model's generic actions follow it; deleting it clears it.
 */
import { api, testMessage, actor1Name, target2Name, getToken, createOrdered, waitFor, withSetting } from '../helpers.js';

export function registerWorldTargetTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.worldTarget",
    (context: any) => {
      const { describe, it, before, after, afterEach } = context;
      const assert: any = context.assert;
      const MQ = () => (globalThis as any).MidiQOL;
      const world = () => api().targets.world;
      const cleanup: (() => Promise<unknown> | unknown)[] = [];
      const settle = (ms = 400) => new Promise(r => setTimeout(r, ms));
      const scene = () => canvas!.scene as any;
      const size = () => scene().grid.size;
      let me: any, restoreDoors: () => Promise<unknown>;
      const centre = (t: any) => ({ x: t.x + (t.width * size()) / 2, y: t.y + (t.height * size()) / 2 });
      const create = async (type: string, data: any[]) => {
        const docs = await createOrdered(scene(), type, data);
        cleanup.push(() => scene().deleteEmbeddedDocuments(type, docs.map((d: any) => d.id).filter((id: string) => scene().getEmbeddedCollection(type).has(id))));
        await settle(300);
        return docs;
      };
      const doorBeside = async () => {
        const p = centre(me);
        const [door] = await create("Wall", [{ c: [p.x + 75, p.y - 50, p.x + 75, p.y + 50], door: 1 }]);
        return door;
      };

      describe("4. World Target Tests", function (this: any) {
        before(async function (this: any) {
          me = getToken(actor1Name)!.document;
          restoreDoors = await withSetting("doors", true);
        });
        after(async function (this: any) {
          await restoreDoors();
          await world().clear();
        });
        afterEach(async function (this: any) {
          for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
          await world().clear();
          (canvas!.tokens as any).setTargets([], { mode: "replace" });
          await settle(300);
        });

        it("4.1 set, toggle and clear; kept on the user's flag; the hook fires; token targets released unless asked to keep them", async function (this: any) {
          await testMessage("4.1", "set and clear");
          this.timeout(20000);
          const door = await doorBeside();
          const orc = getToken(target2Name)!;
          const changes: any[] = [];
          const hook = Hooks.on("midi-qol-world.worldTargetChanged" as any, (user: any, target: any) => { changes.push([user, target]); });
          cleanup.push(() => Hooks.off("midi-qol-world.worldTargetChanged" as any, hook));
          (canvas!.tokens as any).setTargets([orc.id], { mode: "replace" });
          await world().set(door);
          assert.equal(world().get(), door);
          assert.equal(game.user!.getFlag("midi-qol-world" as any, "worldTarget" as any), door.uuid, "on the user's flag");
          assert.equal(game.user!.targets.size, 0, "the token target released");
          assert.ok(await waitFor(() => changes.some(([u, t]) => u === game.user && t === door)), "the hook");
          await world().toggle(door);
          assert.isUndefined(world().get(), "toggled off");
          (canvas!.tokens as any).setTargets([orc.id], { mode: "replace" });
          await world().set(door, { releaseOthers: false });
          assert.equal(game.user!.targets.size, 1, "kept with releaseOthers false");
          await world().clear();
          assert.isUndefined(world().get());
          assert.isNull(game.user!.getFlag("midi-qol-world" as any, "worldTarget" as any) ?? null);
        });

        it("4.2 the placeable at a point: a hovered door, else the top tile, else a region", async function (this: any) {
          await testMessage("4.2", "placeable at a point");
          this.timeout(20000);
          const p = centre(me);
          const at = { x: p.x + 200, y: p.y };
          const [region] = await create("Region", [{ name: "W4 region", visibility: CONST.REGION_VISIBILITY.ALWAYS, shapes: [{ type: "rectangle", x: at.x - 50, y: at.y - 50, width: 100, height: 100 }] }]);
          assert.equal(world().at(at), region, "the region");
          const [low, high] = await create("Tile", [
            { x: at.x - 25, y: at.y - 25, width: 50, height: 50, sort: 1, texture: { src: "icons/svg/chest.svg" } },
            { x: at.x - 25, y: at.y - 25, width: 50, height: 50, sort: 5, texture: { src: "icons/svg/book.svg" } }]);
          assert.equal(world().at(at), high, "the top tile");
          assert.notEqual(world().at(at), low);
          const door = await doorBeside();
          const walls: any = canvas!.walls;
          const was = walls.hover;
          walls.hover = door.object;
          cleanup.push(() => { walls.hover = was; });
          assert.equal(world().at(at), door, "a hovered door first");
        });

        it("4.3 its reticle is drawn; the turn model offers the world target's generic actions, then the token target's again", async function (this: any) {
          await testMessage("4.3", "reticle and turn model");
          this.timeout(20000);
          const door = await doorBeside();
          await world().set(door);
          assert.equal(world().draw(), 1, "one reticle");
          assert.ok((canvas as any).interface.children.find((c: any) => c.name === "midiWorldTargets")?.children.length, "on the interface");
          let model: any;
          assert.ok(await waitFor(async () => { model = await MQ().turnModel.get(me); return model?.genericActions.targetUuid === door.uuid; }, 4000), "the model's target is the door");
          assert.include(model.genericActions.target.map((o: any) => o.id), "midi-qol-world.door.open");
          await world().clear();
          (canvas!.tokens as any).setTargets([getToken(target2Name)!.id], { mode: "replace" });
          assert.ok(await waitFor(async () => { model = await MQ().turnModel.get(me); return model?.genericActions.targetUuid === getToken(target2Name)!.document.uuid; }, 4000), "back to the token target");
        });

        it("4.4 deleting the target clears it", async function (this: any) {
          await testMessage("4.4", "deleted");
          this.timeout(20000);
          const door = await doorBeside();
          await world().set(door);
          await door.delete();
          assert.ok(await waitFor(() => !game.user!.getFlag("midi-qol-world" as any, "worldTarget" as any)), "cleared");
          assert.isUndefined(world().get());
        });

        it("4.5 the generic actions list (a right click on a door) has Target: it makes the door the world target; listed again, Stop targeting clears it", async function (this: any) {
          await testMessage("4.5", "Target entry");
          this.timeout(20000);
          cleanup.push(await withSetting("doors", true));
          const door = await doorBeside();
          me.object.control({ releaseOthers: true });
          cleanup.push(() => canvas!.tokens!.releaseAll());
          // The newest list's (an earlier one may still be closing)
          const button = (action: string) => (Array.from(document.querySelectorAll(`.application button[data-action='${action}']`)).at(-1) ?? null) as HTMLButtonElement | null;
          cleanup.push(async () => { for (const app of foundry.applications.instances.values()) if ((app as any).constructor.name === "DialogV2" && (app as any).rendered) await (app as any).close(); });
          const listed = api().use(door, { ask: true });
          assert.ok(await waitFor(() => !!button("midi-qol-world.target"), 4000), "the list, with Target");
          assert.include(button("midi-qol-world.target")!.textContent, "Target");
          assert.ok(button("midi-qol-world.door.open"), "with the door's own generic actions");
          button("midi-qol-world.target")!.click();
          assert.isTrue((await listed)?.done);
          assert.ok(await waitFor(() => world().get() === door, 3000), "the door is the world target");
          await waitFor(() => !button("midi-qol-world.target"), 3000);
          const again = api().use(door, { ask: true });
          assert.ok(await waitFor(() => !!button("midi-qol-world.target"), 4000), "listed again");
          assert.include(button("midi-qol-world.target")!.textContent, "Stop targeting");
          button("midi-qol-world.target")!.click();
          await again;
          assert.ok(await waitFor(() => world().get() === undefined, 3000), "cleared");
        });
      });
    },
    { displayName: "Midi QOL World 4. World Target Tests" }
  );
}
