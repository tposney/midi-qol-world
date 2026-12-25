/**
 * 6 - Hidden Things, Access and Canvas Control Tests (from midi-qol-tests 198.4 to 198.10; M9 stage 1)
 *
 * What the module gives midi's Search and generic actions: placeables with a find DC (a hidden tile, a secret door) found
 * under Search's reach rule and with the chosen skill, beside a module's own contributor; the shared lock and trap model
 * on a module's chest whose data is on a container item; the find DC fields in a placeable's config; an object's own
 * access; the canvas controls. actor1 starts 5 ft from Orc2, 20 ft from Orc1. Dice fixed with CONFIG.Dice.randomUniform;
 * rolls fast-forwarded.
 */
import { api, testMessage, actor1Name, target1Name, target2Name, getToken, waitFor, createOrdered, settingsFor, player2, playerDo, withSetting } from '../helpers.js';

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
        const result = await MQ().genericActions.run("midi-qol.search", me, undefined, options);
        assert.isTrue(result.done, `the search ran (${result.reason ?? ""})`);
        await settle(600);
      };

      describe("6. Hidden Things, Access and Canvas Control Tests", function (this: any) {
        // Search as a check for the batch's tests; 6.20 and 6.21 are the search that takes time
        let restoreSearch: () => Promise<unknown>;
        before(async function (this: any) { restoreSearch = await withSetting("searchTakesTime", false); });
        after(async function (this: any) { await restoreSearch(); });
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

        it("6.23 a found item on the ground is named in what is found and gets a card of its own with its picture and description", async function (this: any) {
          await testMessage("6.23", "search: found item card");
          this.timeout(30000);
          const [source] = await createOrdered(Item, null, [{ name: "Probe Gem 6.23", type: "loot", img: "icons/svg/chest.svg", system: { description: { value: "<p>A gem that hums faintly.</p>" } } }]);
          cleanup.push(() => game.items!.get(source.id)?.delete());
          const c = centre(far);
          const uuid = await api().ground.drop({ itemUuid: source.uuid, sceneId: scene().id, x: c.x, y: c.y + 30 });
          const tile: any = fromUuidSync(uuid);
          cleanup.push(() => scene().tiles.get(tile.id)?.delete());
          await tile.update({ "flags.midi-qol-world.interactable.search.dc": 12 });
          assert.isTrue(tile.hidden, "given a find DC: hidden");
          const before = new Set(game.messages!.map((m: any) => m.id));
          CONFIG.Dice.randomUniform = () => 0.001;
          await search();
          assert.isFalse(tile.hidden, "found and shown");
          const made = game.messages!.filter((m: any) => !before.has(m.id)).map((m: any) => m.content as string);
          const card = made.find(content => content.includes("A gem that hums faintly."));
          assert.ok(card, "a card with the item's description");
          assert.include(card!, "Probe Gem 6.23");
          assert.include(card!, "icons/svg/chest.svg", "and its picture");
          assert.ok(made.some(content => !content.includes("hums") && content.includes("Probe Gem 6.23")), "named in what the search found");
          // An unidentified item: its unidentified name and description only, in the card and in what was found
          const [secret] = await createOrdered(Item, null, [{ name: "Wand of Probing 6.23", type: "loot", img: "icons/svg/chest.svg",
            system: { identified: false, description: { value: "<p>Its true power.</p>" }, unidentified: { name: "Odd Stick 6.23", description: "<p>A stick that feels odd.</p>" } } }]);
          cleanup.push(() => game.items!.get(secret.id)?.delete());
          const tile2: any = fromUuidSync(await api().ground.drop({ itemUuid: secret.uuid, sceneId: scene().id, x: c.x + 60, y: c.y + 30 }));
          cleanup.push(() => scene().tiles.get(tile2.id)?.delete());
          await tile2.update({ "flags.midi-qol-world.interactable.search.dc": 12 });
          const seen = new Set(game.messages!.map((m: any) => m.id));
          await search();
          assert.isFalse(tile2.hidden, "the unidentified item found");
          const said = game.messages!.filter((m: any) => !seen.has(m.id)).map((m: any) => m.content as string).join(" ");
          assert.include(said, "Odd Stick 6.23");
          assert.include(said, "A stick that feels odd.");
          assert.notInclude(said, "Wand of Probing", "its real name isn't said");
          assert.notInclude(said, "Its true power.", "nor its real description");
        });

        const searching = () => me.actor.effects.find((e: any) => e.statuses.has("searching"));
        /** Searching takes time for the test, the world's clock put back after it */
        const timedSearch = async (dcs = [5, 30]) => {
          cleanup.push(await withSetting("searchTakesTime", true));
          const time = game.time.worldTime;
          cleanup.push(async () => { await searching()?.delete(); if (game.time.worldTime !== time) await game.time.advance(time - game.time.worldTime); });
          const c = centre(far);
          return create("Tile", dcs.map((dc, i) => ({ x: c.x - 25 + i * 60, y: c.y + 30, width: 50, height: 50, hidden: true, texture: { src: "icons/svg/chest.svg" },
            flags: { "midi-qol-world": { interactable: { search: { dc } } } } })));
        };

        it("6.20 Search thoroughly (take 20): offered out of combat; no check, Searching thoroughly for 20 minutes ; when the time has passed, what a 20 on the die finds is found", async function (this: any) {
          await testMessage("6.20", "thorough search (take 20)");
          this.timeout(30000);
          const bonus = me.actor.system.skills.prc.total;
          const [easy, hard] = await timedSearch([20 + bonus, 21 + bonus]);
          const thoroughly = () => me.actor.effects.find((e: any) => e.statuses.has("searchingThoroughly"));
          cleanup.push(() => thoroughly()?.delete());
          assert.ok(MQ().genericActions.available(me, me).some((o: any) => o.id === "midi-qol-world.searchThorough"), "offered");
          const messages = game.messages!.size;
          await MQ().genericActions.run("midi-qol-world.searchThorough", me, me);
          const effect = thoroughly();
          assert.ok(effect, "Searching thoroughly");
          assert.equal(effect.type, "base", "an ordinary effect: listed on the sheet");
          assert.equal(game.messages!.size, messages, "no check rolled");
          assert.deepInclude(effect._source.duration, { value: 20, units: "minutes" });
          await game.time.advance(19 * 60);
          await settle(1200);
          assert.ok(thoroughly(), "19 minutes: still searching");
          assert.isTrue(easy.hidden, "nothing found yet");
          await game.time.advance(60);
          assert.ok(await waitFor(() => !easy.hidden, 5000), "20 minutes: the thing a 20 on the die finds is found");
          assert.notOk(thoroughly(), "no longer searching");
          assert.isTrue(hard.hidden, "one more on the DC: beyond take 20");
          // A search in hand ends when the other kind is started
          await search();
          await MQ().genericActions.run("midi-qol-world.searchThorough", me, me);
          await settle(600);
          assert.ok(thoroughly() && !searching(), "the thorough search took the search's place");
        });

        it("6.22 Search out of combat, a check each minute: no check at once, unseen checks as its minutes pass, a find shown when it is made, the search going on to its end, when a line says it has finished", async function (this: any) {
          await testMessage("6.22", "search with a check each minute");
          this.timeout(30000);
          const [easy, hard] = await timedSearch();
          await search();
          assert.ok(searching(), "Searching");
          await game.time.advance(30);
          await settle(800);
          const messages = game.messages!.size;
          assert.isTrue(easy.hidden, "half a minute: no check yet");
          await game.time.advance(150);
          assert.ok(await waitFor(() => !easy.hidden, 5000), "3 minutes: the DC 5 thing found by one of 3 checks");
          await settle(600);
          assert.ok(searching(), "still searching");
          assert.equal(game.messages!.size, messages + 1, "the find announced; no check messages");
          await game.time.advance(7 * 60);
          assert.ok(await waitFor(() => !searching(), 5000), "10 minutes: no longer Searching");
          assert.ok(await waitFor(() => game.messages!.size === messages + 2, 5000), "one more message");
          const finished: any = game.messages!.contents.at(-1);
          assert.equal(finished.whisper.length, 0, "said to all");
          assert.include(finished.content, "finished searching");
          assert.isTrue(hard.hidden, "DC 30: not found");
        });

        it("6.21 a fight starting, or the searcher taking an action or moving, ends the search at once with nothing found", async function (this: any) {
          await testMessage("6.21", "search interrupted");
          this.timeout(40000);
          const [easy] = await timedSearch();
          await search();
          assert.ok(searching(), "Searching");
          const [combat] = await Combat.createDocuments([{ scene: scene().id, active: true }] as any);
          cleanup.push(() => game.combats!.get((combat as any).id)?.delete());
          await (combat as any).createEmbeddedDocuments("Combatant", [{ tokenId: me.id, sceneId: scene().id, actorId: me.actor.id }]);
          assert.ok(await waitFor(() => !searching(), 5000), "joining a fight ends it");
          await (combat as any).delete();
          await settle(800);
          assert.isTrue(easy.hidden, "nothing found");
          // Taking an action: another Search ends the first (its time lost) and starts again
          await search();
          const first = searching().id;
          await search();
          await settle(600);
          assert.ok(searching() && searching().id !== first, "the first search ended, a new one started");
          assert.isTrue(easy.hidden, "nothing found by the interrupted one");
          // Moving off: the search ends
          const at = { x: me.x, y: me.y };
          cleanup.push(() => me.update(at, { animate: false }));
          await me.move({ x: at.x + scene().grid.size, y: at.y }, { animate: false });
          assert.ok(await waitFor(() => !searching(), 5000), "moving ends it");
          assert.isTrue(easy.hidden, "nothing found");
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
          await MQ().genericActions.reach.set("midi-qol.search", { range: 10 });
          cleanup.push(() => MQ().genericActions.reach.set("midi-qol.search", null));
          await search();
          assert.isTrue(tile.hidden, "20 ft away with a 10 ft search: not found");
          const p = centre(me);
          const [secret] = await create("Wall", [{ c: [p.x + 75, p.y - 50, p.x + 75, p.y + 50], door: 2, flags: { "midi-qol-world": { interactable: { search: { dc: 10 } } } } }]);
          await search();
          assert.equal(secret.door, 1, "the secret door within 10 ft found: now a door");
        });

        it("6.10 a creature's own Search item (check activities, as CPR's) finds a secret door when Search is carried out by the creature's own item", async function (this: any) {
          await testMessage("6.10", "search item: secret door");
          this.timeout(40000);
          const [item] = await me.actor.createEmbeddedDocuments("Item", [{ name: "Search (own)", type: "feat", system: { identifier: "search",
            activities: { ownSearchPrc0000: { _id: "ownSearchPrc0000", type: "check", name: "Perception", activation: { type: "action" }, check: { associated: ["prc"] }, target: { affects: { type: "self" } } } } } }]);
          cleanup.push(() => me.actor.deleteEmbeddedDocuments("Item", [item.id]));
          await MQ().genericActions.providers.set("midi-qol.search", "midi-qol.item");
          cleanup.push(() => MQ().genericActions.providers.set("midi-qol.search", null));
          const p = centre(me);
          const [secret] = await create("Wall", [{ c: [p.x + 75, p.y - 50, p.x + 75, p.y + 50], door: 2, flags: { "midi-qol-world": { interactable: { search: { dc: 10 } } } } }]);
          dice(0.001);
          await MQ().economy.reset(me.actor, "action");
          const result = await MQ().genericActions.run("midi-qol.search", me, undefined, { skill: "prc" });
          assert.isTrue(result.done, `the search ran (${result.reason ?? ""})`);
          assert.equal(result.result?.activity?.id, "ownSearchPrc0000", "with the item's Perception check");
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
          const offered = () => MQ().genericActions.available(me, tile).map((o: any) => o.id);
          assert.includeMembers(offered(), ["testW6.chest.pick", "testW6.chest.findTrap"], JSON.stringify(MQ().genericActions.available(me, tile)));
          assert.notInclude(offered(), "testW6.chest.open", "locked: not opened");
          dice(0.001);
          assert.isTrue((await MQ().genericActions.run("testW6.chest.pick", me, tile)).done, "picked");
          assert.equal(lock().state, "closed", "unlocked: the item's state");
          await search();
          assert.include(trap().found, me.disposition, "Search found its trap");
          assert.include(offered(), "testW6.chest.disarm");
          await MQ().genericActions.run("testW6.chest.open", me, tile);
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

        it("6.6 an object's own access: its range replaces each generic action's; saved from its config (the Access part)", async function (this: any) {
          await testMessage("6.6", "per-object access");
          this.timeout(20000);
          const tile = await box();
          const open = () => MQ().genericActions.available(me, tile).find((o: any) => o.id === "testW6.box.open");
          assert.match(open()?.reason ?? "", /range/i, "20 ft: out of Open's 5 ft");
          await tile.update({ "flags.midi-qol-world.interactable.access.range": 30 });
          assert.notOk(open()?.reason, `the object's range lets it be used from 20 ft (${open()?.reason})`);
          assert.deepEqual(MQ().genericActions.reach.rule("testW6.box.open"), { range: 5, sight: false }, "the generic action's own rule is unchanged");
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
