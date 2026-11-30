/**
 * 7 - Object Rules Tests
 *
 * What an object does, as midi entries on its record: a use entry is offered under its own label and runs its actions
 * for the creature using it (here a lever tile beside actor1: its state steps off/on, a door opens and closes, a light
 * is shown when it is on); an entry whose condition doesn't hold is not done and spends nothing; the rules field of
 * the config is saved as data, and invalid JSON is refused.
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
      });
    },
    { displayName: "Midi QOL World 7. Object Rules Tests" }
  );
}
