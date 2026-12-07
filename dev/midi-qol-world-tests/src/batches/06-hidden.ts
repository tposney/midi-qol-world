/**
 * 6 - Hidden Things, Access and Canvas Control Tests (from midi-qol-tests 198.4 to 198.10; M9 stage 1)
 *
 * What the module gives midi's Search and interactions: placeables with a find DC (a hidden tile, a secret door) found
 * under Search's reach rule and with the chosen skill, beside a module's own contributor; the shared lock and trap model
 * on a module's chest whose data is on a container item; the find DC fields in a placeable's config; an object's own
 * access; the canvas controls. actor1 starts 5 ft from Orc2, 20 ft from Orc1. Dice fixed with CONFIG.Dice.randomUniform;
 * rolls fast-forwarded.
 */
import { api, testMessage, actor1Name, target1Name, target2Name, getToken, waitFor, createOrdered, settingsFor, player2, playerDo } from '../helpers.js';

export function registerHiddenTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.hidden",
    (context: any) => {
      const { describe, it, before, after, afterEach } = context;
      const assert: any = context.assert;
      const MQ = () => (globalThis as any).MidiQOL;
      const cleanup: (() => Promise<unknown> | unknown)[] = [];
      const settle = (ms = 400) => new Promise(r => setTimeout(r, ms));
      let me: any, near: any, far: any;
      let savedFastForward: string[] = [];
      let savedConfirm: boolean;
      const dice = (value: number) => {
        const random = CONFIG.Dice.randomUniform;
        CONFIG.Dice.randomUniform = () => value;
        cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
      };
      const scene = () => canvas!.scene as any;
      const size = () => scene().grid.size;
      const centre = (t: any) => ({ x: t.x + (t.width * size()) / 2, y: t.y + (t.height * size()) / 2 });
      const create = async (type: string, data: any[]) => {
        const docs = await createOrdered(scene(), type, data);
        cleanup.push(() => scene().deleteEmbeddedDocuments(type, docs.map((d: any) => d.id).filter((id: string) => scene()[type === "Wall" ? "walls" : type === "Tile" ? "tiles" : "lights"].has(id))));
        await settle(300);
        return docs;
      };
      /** A sight-blocking wall across the line between two tokens, halfway */
      const wallBetween = (a: any, b: any) => {
        const p = centre(a), q = centre(b);
        const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len * size(), ny = dx / len * size();
        return create("Wall", [{ c: [mx - nx, my - ny, mx + nx, my + ny], sight: 20, light: 20, move: 20, sound: 20 }]);
      };
      // A search costs an action in a running combat (the world may have one with actor1 in it): each starts with its action
      const search = async (options: any = {}) => {
        await MQ().economy.reset(me.actor, "action");
        const result = await MQ().interactions.run("midi-qol.search", me, undefined, options);
        assert.isTrue(result.done, `the search ran (${result.reason ?? ""})`);
        await settle(600);
      };

      describe("6. Hidden Things, Access and Canvas Control Tests", function (this: any) {
        before(function (this: any) {
          const cs = MQ().configSettings();
          savedFastForward = [...(cs.gmAutoFastForward ?? [])];
          cs.gmAutoFastForward = [...new Set([...savedFastForward, "check", "skill", "tool"])];
          // What a Search finds is revealed at once (the GM's confirmation is midi's batch 74)
          savedConfirm = cs.searchConfirm;
          cs.searchConfirm = false;
          me = getToken(actor1Name)!.document;
          near = getToken(target2Name)!.document;
          far = getToken(target1Name)!.document;
        });
        after(async function (this: any) {
          MQ().configSettings().gmAutoFastForward = savedFastForward;
          MQ().configSettings().searchConfirm = savedConfirm;
        });
        afterEach(async function (this: any) {
          for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
          await MQ().economy.reset(me.actor, "action");
          await settle(300);
        });

        it("6.1 Search finds a hidden tile with a find DC (shown, the finder's side recorded); a low roll misses it", async function (this: any) {
          await testMessage("6.1", "search: hidden placeable");
          this.timeout(30000);
          const c = centre(far);
          const [tile] = await create("Tile", [{ x: c.x - 25, y: c.y + 30, width: 50, height: 50, hidden: true, texture: { src: "icons/svg/chest.svg" },
            flags: { "midi-qol-world": { interactable: { search: { dc: 12 } } } } }]);
          dice(0.999);
          await search();
          assert.isTrue(tile.hidden, "a 1: not found");
          CONFIG.Dice.randomUniform = () => 0.001;
          await search();
          assert.isFalse(tile.hidden, "a 20: found and shown");
          assert.include(tile.flags["midi-qol-world"].interactable.search.found, me.disposition, "the finder's side recorded");
        });

        it("6.2 Search is held to its reach: a hidden thing behind a wall isn't found; its range row limits it; a secret door becomes a door", async function (this: any) {
          await testMessage("6.2", "search: reach");
          this.timeout(40000);
          const c = centre(far);
          const [tile] = await create("Tile", [{ x: c.x - 25, y: c.y + 30, width: 50, height: 50, hidden: true, texture: { src: "icons/svg/chest.svg" },
            flags: { "midi-qol-world": { interactable: { search: { dc: 5 } } } } }]);
          await wallBetween(me, far);
          dice(0.001);
          await search();
          assert.isTrue(tile.hidden, "behind a wall: not found even with a 20");
          for (const undo of cleanup.splice(1).reverse()) await undo();
          await settle(300);
          dice(0.001);
          await MQ().interactions.reach.set("midi-qol.search", { range: 10 });
          cleanup.push(() => MQ().interactions.reach.set("midi-qol.search", null));
          await search();
          assert.isTrue(tile.hidden, "20 ft away with a 10 ft search: not found");
          const p = centre(me);
          const [secret] = await create("Wall", [{ c: [p.x + 75, p.y - 50, p.x + 75, p.y + 50], door: 2, flags: { "midi-qol-world": { interactable: { search: { dc: 10 } } } } }]);
          await search();
          assert.equal(secret.door, 1, "the secret door within 10 ft found: now a door");
        });

        it("6.10 midi's Search item (Midi QOL Content) finds a secret door, and the Token HUD's Search uses it", async function (this: any) {
          await testMessage("6.10", "search item: secret door");
          if (!game.modules.get("midi-qol-content")?.active) return this.skip();
          this.timeout(40000);
          const source = await fromUuid("Compendium.midi-qol-content.midiqol-sample-items.Item.epactSearch00000") as any;
          const [item] = await me.actor.createEmbeddedDocuments("Item", [source.toObject()]);
          cleanup.push(() => me.actor.deleteEmbeddedDocuments("Item", [item.id]));
          const p = centre(me);
          const [secret] = await create("Wall", [{ c: [p.x + 75, p.y - 50, p.x + 75, p.y + 50], door: 2, flags: { "midi-qol-world": { interactable: { search: { dc: 10 } } } } }]);
          dice(0.001);
          await MQ().economy.reset(me.actor, "action");
          const result = await MQ().interactions.run("midi-qol.search", me, undefined, { skill: "prc" });
          assert.isTrue(result.done, `the search ran (${result.reason ?? ""})`);
          assert.equal(result.result?.activity?.id, "epActSearchprc00", "with the item's Perception check");
          assert.isTrue(await waitFor(() => secret.door === 1, 5000), "the secret door found: now a door");
        });

        it("6.3 Search's skill: a find a skill can't make is missed; one listing that skill is found; a module's contributor is asked", async function (this: any) {
          await testMessage("6.3", "search: skill and contributors");
          this.timeout(30000);
          const c = centre(near);
          const [prcOnly, insight] = await create("Tile", [
            { x: c.x + 30, y: c.y, width: 50, height: 50, hidden: true, texture: { src: "icons/svg/chest.svg" }, flags: { "midi-qol-world": { interactable: { search: { dc: 5 } } } } },
            { x: c.x - 80, y: c.y, width: 50, height: 50, hidden: true, texture: { src: "icons/svg/book.svg" }, flags: { "midi-qol-world": { interactable: { search: { dc: 5, skills: ["inv"] } } } } }
          ]);
          const found: string[] = [];
          MQ().services.register("searchables", "testW6.contributor", { candidates: () => [{ id: "testW6.clue", label: "a clue", dc: 8, skills: ["inv"], found: () => { found.push("clue"); } }] });
          cleanup.push(() => MQ().services.unregister?.("searchables", "testW6.contributor"));
          dice(0.001);
          await search({ skill: "inv" });
          assert.isTrue(prcOnly.hidden, "Perception only: Insight doesn't find it");
          assert.isFalse(insight.hidden, "Insight listed: found");
          assert.deepEqual(found, ["clue"], "the module's candidate found");
        });

        it("6.4 the lock and trap model on a module's chest (data on its container item): picked, its trap found by Search, opening sets it off", async function (this: any) {
          await testMessage("6.4", "lockable chest");
          this.timeout(40000);
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          const cs = MQ().configSettings();
          const autoApply = cs.autoApplyDamage;
          cs.autoApplyDamage = "yes";
          cleanup.push(() => { cs.autoApplyDamage = autoApply; });
          const [effect] = await Item.createDocuments([{ name: "W6 trap fire", type: "feat", system: { activities: { t198trapdamage00: { _id: "t198trapdamage00",
            type: "damage", activation: { type: "special" }, damage: { parts: [{ custom: { enabled: true, formula: "3" }, types: ["fire"] }] } } } } }] as any);
          cleanup.push(() => (effect as any).delete());
          const hadTrapActor = !!game.actors!.find((a: any) => a.flags?.["midi-qol-world"]?.trapActor);
          cleanup.push(async () => { if (!hadTrapActor) await game.actors!.find((a: any) => a.flags?.["midi-qol-world"]?.trapActor)?.delete(); });
          const [chest, tools] = await createOrdered(me.actor, "Item", [
            { name: "W6 Chest", type: "container", flags: { "midi-qol-world": { interactable: { lock: { lockDC: 10, state: "locked" }, trap: { findDC: 10, item: (effect as any).uuid } } } } },
            { name: "W6 Thieves' Tools", type: "tool", system: { type: { value: "", baseItem: "thief" }, ability: "dex", proficient: 1 } }
          ]);
          cleanup.push(() => me.actor.deleteEmbeddedDocuments("Item", [chest.id, tools.id]));
          const p = centre(me);
          const [tile] = await create("Tile", [{ x: p.x - 25, y: p.y - 25, width: 50, height: 50, texture: { src: "icons/svg/chest.svg" }, flags: { testW6: { chest: chest.uuid } } }]);
          const isChest = (doc: any) => doc instanceof TileDocument && !!(doc as any).flags?.testW6?.chest;
          cleanup.push(api().locks.register("testW6.chest", { kind: "tile", holds: isChest,
            all: (scene: any) => scene.tiles.filter(isChest), source: (t: any) => fromUuidSync(t.flags.testW6.chest) }));
          const lock = () => chest.flags["midi-qol-world"].interactable.lock;
          const trap = () => chest.flags["midi-qol-world"].interactable.trap;
          const offered = () => MQ().interactions.available(me, tile).map((o: any) => o.id);
          assert.includeMembers(offered(), ["testW6.chest.pick", "testW6.chest.findTrap"], JSON.stringify(MQ().interactions.available(me, tile)));
          assert.notInclude(offered(), "testW6.chest.open", "locked: not opened");
          dice(0.001);
          assert.isTrue((await MQ().interactions.run("testW6.chest.pick", me, tile)).done, "picked");
          assert.equal(lock().state, "closed", "unlocked: the item's state");
          await search();
          assert.include(trap().found, me.disposition, "Search found its trap");
          assert.include(offered(), "testW6.chest.disarm");
          await MQ().interactions.run("testW6.chest.open", me, tile);
          assert.equal(lock().state, "open");
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value === hp - 3, 6000), "the trap went off on the opener");
          assert.isTrue(trap().disarmed, "spent");
        });

        it("6.8 a find DC hides what it is given to: set in its settings (none before), the tile is hidden; the GM may show it again; created with one, it starts hidden", async function (this: any) {
          await testMessage("6.8", "find DC hides");
          this.timeout(20000);
          const p = centre(me);
          const [tile, made] = await create("Tile", [{ x: p.x + 50, y: p.y + 50, width: 50, height: 50, texture: { src: "icons/svg/chest.svg" } },
            { x: p.x + 150, y: p.y + 50, width: 50, height: 50, texture: { src: "icons/svg/book.svg" }, flags: { "midi-qol-world": { interactable: { search: { dc: 11 } } } } }]);
          assert.isTrue(made.hidden, "created with a find DC: hidden");
          assert.isFalse(tile.hidden, "visible to start");
          const app = settingsFor(tile);
          await app.render({ force: true });
          cleanup.push(() => app.close());
          await waitFor(() => !!app.element?.querySelector("[name='flags.midi-qol-world.interactable.search.dc']"), 3000);
          (app.element.querySelector("[name='flags.midi-qol-world.interactable.search.dc']") as HTMLInputElement).value = "14";
          await app.submit();
          assert.ok(await waitFor(() => tile.hidden === true, 3000), "given a find DC: hidden");
          await tile.update({ hidden: false });
          await settle(300);
          assert.isFalse(tile.hidden, "the GM showed it: it stays shown");
          assert.equal(tile.flags["midi-qol-world"].interactable.search.dc, 14, "its DC kept");
        });

        it("6.9 (Player2) a search that misses something hidden tells the searcher nothing: the GM alone has what was missed", async function (this: any) {
          await testMessage("6.9", "missed search, as the player");
          if (!player2()?.active) return this.skip();
          this.timeout(40000);
          const p = centre(me);
          await create("Tile", [{ x: p.x + 50, y: p.y - 50, width: 50, height: 50, hidden: true, texture: { src: "icons/svg/chest.svg" },
            flags: { "midi-qol-world": { interactable: { search: { dc: 40 } } } } }]);
          const since = Date.now();
          const result = await playerDo("search", { subject: me.uuid, skill: "prc" });
          assert.isTrue(result.done, result.reason ?? "searched");
          assert.notOk(result.seen.some((m: any) => /misses/i.test(m.content) || m.content === "(hidden)"), `the player sees nothing of it (${JSON.stringify(result.seen)})`);
          const gmLog = game.messages!.contents.filter((m: any) => m.timestamp >= since && /misses/i.test(m.content));
          assert.lengthOf(gmLog, 1, "the GM has the missed list");
          assert.isTrue(gmLog[0].author?.isGM, "made by the GM");
          await gmLog[0].delete();
        });

        it("6.5 a placeable's config has its find DC and skills (the Hidden part, on), saved with the form", async function (this: any) {
          await testMessage("6.5", "find DC fields");
          this.timeout(20000);
          const p = centre(me);
          const [tile] = await create("Tile", [{ x: p.x + 50, y: p.y + 50, width: 50, height: 50, hidden: true, texture: { src: "icons/svg/chest.svg" },
            flags: { "midi-qol-world": { interactable: { search: { dc: 12, skills: ["inv"] } } } } }]);
          await settingsFor(tile).render({ force: true });
          cleanup.push(() => settingsFor(tile).close());
          await settle(600);
          const fieldset = settingsFor(tile).element.querySelector("[data-midi-search]");
          assert.ok(fieldset, "the fieldset");
          const dc = fieldset.querySelector("[name='flags.midi-qol-world.interactable.search.dc']");
          assert.equal(dc.value, "12");
          assert.deepEqual([...fieldset.querySelector("multi-select").value], ["inv"]);
          assert.isFalse(fieldset.hidden, "shown: the Hidden toggle on");
          assert.isTrue(settingsFor(tile).element.querySelector("[data-midi-part-toggle='10']").checked);
          dc.value = "15";
          await settingsFor(tile).submit();
          await settle(400);
          assert.equal(tile.flags["midi-qol-world"].interactable.search.dc, 15, "saved");
          assert.deepEqual(tile.flags["midi-qol-world"].interactable.search.skills, ["inv"], "skills kept");
        });

        // A tile chest 20 ft away (at the far orc), a lock holder with its data on the tile itself
        const box = async (interactable: any = {}) => {
          const p = centre(far);
          const [tile] = await create("Tile", [{ x: p.x - 25, y: p.y - 25, width: 50, height: 50, texture: { src: "icons/svg/chest.svg" },
            flags: { testW6: { box: true }, "midi-qol-world": { interactable } } }]);
          const isBox = (doc: any) => doc instanceof TileDocument && !!(doc as any).flags?.testW6?.box;
          cleanup.push(api().locks.register("testW6.box", { kind: "tile", holds: isBox, all: (scene: any) => scene.tiles.filter(isBox) }));
          return tile;
        };

        it("6.6 an object's own access: its range replaces each interaction's; saved from its config (the Access part)", async function (this: any) {
          await testMessage("6.6", "per-object access");
          this.timeout(20000);
          const tile = await box();
          const open = () => MQ().interactions.available(me, tile).find((o: any) => o.id === "testW6.box.open");
          assert.match(open()?.reason ?? "", /range/i, "20 ft: out of Open's 5 ft");
          await tile.update({ "flags.midi-qol-world.interactable.access.range": 30 });
          assert.notOk(open()?.reason, `the object's range lets it be used from 20 ft (${open()?.reason})`);
          assert.deepEqual(MQ().interactions.reach.rule("testW6.box.open"), { range: 5, sight: false }, "the interaction's own rule is unchanged");
          await settingsFor(tile).render({ force: true });
          cleanup.push(() => settingsFor(tile).close());
          await settle(600);
          const fieldset = settingsFor(tile).element.querySelector("[data-midi-access]");
          assert.ok(fieldset, "the Access part");
          assert.isFalse(fieldset.hidden, "on: a range is set");
          const range = fieldset.querySelector("[name='flags.midi-qol-world.interactable.access.range']");
          assert.equal(range.value, "30");
          range.value = "10";
          fieldset.querySelector("[name='flags.midi-qol-world.interactable.access.gmOnly']").checked = true;
          await settingsFor(tile).submit();
          await settle(400);
          assert.deepEqual(tile.flags["midi-qol-world"].interactable.access, { gmOnly: true, range: 10 }, "saved");
          assert.match(open()?.reason ?? "", /range/i, "20 ft: out of its 10 ft (the GM is still offered a GM only object)");
        });

        it("6.7 a control on the canvas for an object the acting token can use; using it lists what can be done and does the choice; none without a token", async function (this: any) {
          await testMessage("6.7", "canvas controls");
          this.timeout(20000);
          // Controls are drawn on the token layer: the user's layer put back afterwards
          const layer = canvas!.activeLayer;
          canvas!.tokens!.activate();
          cleanup.push(() => { if (layer && layer !== canvas!.tokens) (layer as any).activate(); });
          canvas!.tokens!.releaseAll();
          me.object.control({ releaseOthers: true });
          cleanup.push(() => canvas!.tokens!.releaseAll());
          const tile = await box({ access: { range: 30 } });
          const controls = () => { api().controls.draw(); return api().controls.list(); };
          const mine = () => controls().find((c: any) => c.midiTarget === tile);
          assert.ok(mine(), "a control on the chest");
          assert.closeTo(mine().midiCentre.x, tile.object.bounds.x + 25, 1, "at its centre");
          const plain = (await create("Tile", [{ x: tile.x, y: tile.y + 100, width: 50, height: 50, texture: { src: "icons/svg/book.svg" } }]))[0];
          assert.notOk(controls().find((c: any) => c.midiTarget === plain), "none on a tile with nothing to do");
          // Open and Search for traps (offered on any holder): the click asks which
          const using = api().use(tile);
          const button = () => document.querySelector("dialog button[data-action='testW6.box.open'], .application button[data-action='testW6.box.open']") as HTMLButtonElement | null;
          assert.ok(await waitFor(() => !!button(), 4000), "the list, with Open");
          assert.ok(document.querySelector("button[data-action='testW6.box.findTrap']"), "and Search for traps");
          button()!.click();
          const result = await using;
          assert.isTrue(result?.done, `Open was done (${result?.reason ?? ""})`);
          assert.equal(tile.flags["midi-qol-world"].interactable.lock.state, "open");
          assert.ok(mine(), "still a control: it can be closed");
          canvas!.tokens!.releaseAll();
          const character = game.user!.character;
          // No acting token: no control on it (the GM keeps one only on items on the ground, to move and edit them)
          if (!character) assert.notOk(mine(), "no acting token: no control");
        });
      });
    },
    { displayName: "Midi QOL World 6. Hidden Things, Access and Canvas Control Tests" }
  );
}
