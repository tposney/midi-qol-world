/**
 * 3 - Door, Lock and Trap Tests (from midi-qol-tests batch 169)
 *
 * With the Doors, locks and traps setting: a door's lock DC (thieves' tools), force DC (Athletics), key and trap
 * (find DC, disarm DC, its save and damage) on its wall; the door generic actions offered for a door within reach; an armed
 * trap goes off when the door opens (any way) or a disarm fails by 5 or more; the free object interaction then the
 * action (midi's objectInteractions setting tracks it). A test door is made on actor1's west edge. Rolls fast-forwarded through the GM's fast-forward setting; dice:
 * randomUniform 0.001 rolls a 20, 0.999 a 1.
 */
import { MOD, api, testMessage, actor1Name, getToken, waitFor, withSetting, settingsFor, skipForOwner } from '../helpers.js';

export function registerDoorTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.doors",
    (context: any) => {
      const { describe, it, before, after, afterEach } = context;
      const assert: any = context.assert;
      const MQ = () => (globalThis as any).MidiQOL;
      const cleanup: (() => Promise<unknown> | unknown)[] = [];
      const settle = (ms = 500) => new Promise(r => setTimeout(r, ms));
      const STATES = () => CONST.WALL_DOOR_STATES;
      let me: any, saved: any;
      const run = (id: string, door: any, options: any = {}) => MQ().genericActions.run(`midi-qol-world.door.${id}`, me, door, options);
      const offered = (door: any) => MQ().genericActions.available(me, door).map((o: any) => o.id.replace("midi-qol-world.door.", ""));
      const dice = (value: number) => {
        const random = CONFIG.Dice.randomUniform;
        CONFIG.Dice.randomUniform = () => value;
        cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
      };

      // A door's lock data (its trap inside, as locks.data gives it) as the record's lock and trap parts
      const record = ({ trap, ...lock }: any) => ({ lock, ...(trap ? { trap } : {}) });
      async function makeDoor(door: any = {}, ds: number = STATES().CLOSED) {
        const g = canvas!.grid!.size;
        const x = me._source.x, y = me._source.y;
        const [wall] = await canvas!.scene!.createEmbeddedDocuments("Wall", [{ c: [x, y, x, y + g], door: CONST.WALL_DOOR_TYPES.DOOR, ds, flags: { "midi-qol-world": { interactable: record(door) } } }] as any);
        cleanup.push(() => (wall as any).delete());
        return wall as any;
      }
      async function giveItem(data: any) {
        const [item] = await me.actor.createEmbeddedDocuments("Item", [data]);
        cleanup.push(() => item.delete());
        return item;
      }
      /** A world feature with a damage activity: the trap's effect */
      async function trapItem(formula: string, type: string) {
        const [item] = await Item.createDocuments([{ name: `W3 trap ${formula} ${type}`, type: "feat",
          system: { activities: { t169trapdamage00: { _id: "t169trapdamage00", type: "damage", activation: { type: "special" },
            damage: { parts: [{ custom: { enabled: true, formula }, types: [type] }] } } } } }] as any);
        cleanup.push(() => (item as any).delete());
        return item as any;
      }
      const thievesTools = () => giveItem({ name: "W3 Thieves' Tools", type: "tool", system: { type: { value: "", baseItem: "thief" }, ability: "dex", proficient: 1 } });

      describe("3. Door, Lock and Trap Tests", function (this: any) {
        before(function (this: any) {
          me = getToken(actor1Name)!.document;
          const cs = MQ().configSettings();
          saved = { objectInteractions: cs.objectInteractions, gmAutoFastForward: [...(cs.gmAutoFastForward ?? [])], autoApplyDamage: cs.autoApplyDamage };
          cs.objectInteractions = true;
          cs.autoApplyDamage = "yes";
          cs.gmAutoFastForward = [...new Set([...saved.gmAutoFastForward, "check", "save", "skill", "tool"])];
        });
        let restoreSettings: (() => Promise<unknown>)[] = [];
        before(async function (this: any) { restoreSettings = [await withSetting("doors", true), await withSetting("oneAttempt", false), await withSetting("jamLocks", false)]; });
        after(async function (this: any) { for (const restore of restoreSettings.reverse()) await restore(); });
        let hadTrapActor = false;
        before(function (this: any) { hadTrapActor = !!game.actors!.find((a: any) => a.flags?.["midi-qol-world"]?.trapActor); });
        after(async function (this: any) {
          Object.assign(MQ().configSettings(), saved);
          if (!hadTrapActor) await game.actors!.find((a: any) => a.flags?.["midi-qol-world"]?.trapActor)?.delete();
        });
        afterEach(async function (this: any) {
          for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
          await settle(300);
        });

        it("3.1 a closed door within reach: Open, then Close; the setting off: no door generic actions", async function (this: any) {
          await testMessage("3.1", "open and close");
          this.timeout(20000);
          const door = await makeDoor();
          assert.include(offered(door), "open");
          assert.isTrue((await run("open", door)).done);
          assert.equal(door.ds, STATES().OPEN, "open");
          assert.include(offered(door), "close");
          await run("close", door);
          assert.equal(door.ds, STATES().CLOSED, "closed");
          cleanup.push(await withSetting("doors", false));
          assert.deepEqual(offered(door), [], "off: none");
        });

        it("3.2 a locked door: Pick the lock needs thieves' tools; a high roll against the lock DC unlocks it, a low one doesn't", async function (this: any) {
          await testMessage("3.2", "pick");
          this.timeout(30000);
          const door = await makeDoor({ lockDC: 12 }, STATES().LOCKED);
          const pick = () => MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.pick");
          assert.match(pick()?.reason ?? "", /thieves/i, "no tools");
          await thievesTools();
          dice(0.999);
          await run("pick", door);
          assert.equal(door.ds, STATES().LOCKED, "a 1: still locked");
          CONFIG.Dice.randomUniform = () => 0.001;
          await run("pick", door);
          assert.equal(door.ds, STATES().CLOSED, "a 20: unlocked");
        });

        it("3.3 the key unlocks and locks it; without it, refused", async function (this: any) {
          await testMessage("3.3", "key");
          this.timeout(20000);
          const door = await makeDoor({ key: "W3 brass key" }, STATES().LOCKED);
          assert.match(MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.unlock")?.reason ?? "", /key/i);
          await giveItem({ name: "W3 Brass Key", type: "loot" });
          await run("unlock", door);
          assert.equal(door.ds, STATES().CLOSED, "unlocked");
          await run("lock", door);
          assert.equal(door.ds, STATES().LOCKED, "locked");
        });

        it("3.31 a lock lists several keys, by name or identifier: any one unlocks it; a key inside a carried container (a keyring) counts", async function (this: any) {
          await testMessage("3.31", "several keys, keyring");
          this.timeout(20000);
          const door = await makeDoor({ key: "W3 brass key, w3-iron-key ,  W3 Master Key" }, STATES().LOCKED);
          const unlock = () => MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.unlock");
          assert.match(unlock()?.reason ?? "", /key/i, "none of them: refused");
          const other = await giveItem({ name: "W3 Other Key", type: "loot" });
          assert.match(unlock()?.reason ?? "", /key/i, "a key it doesn't list: refused");
          await other.delete();
          // The second key, by its identifier, inside a container the creature carries
          const ring = await giveItem({ name: "W3 Keyring", type: "container" });
          await giveItem({ name: "W3 Unnamed Key", type: "loot", system: { identifier: "w3-iron-key", container: ring.id } });
          assert.notOk(unlock()?.reason, "offered");
          await run("unlock", door);
          assert.equal(door.ds, STATES().CLOSED, "unlocked with the key on the ring");
        });

        it("3.32 master keys: a scene's, a level's and the world's open a door with no key of its own; another level's doesn't count", async function (this: any) {
          await testMessage("3.32", "master keys");
          this.timeout(30000);
          const scene = canvas!.scene as any;
          const level = scene.levels.contents[0].id;
          const unlock = (door: any) => MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.unlock");
          const master = async (keys: any) => scene.update({ "flags.midi-qol-world.masterKeys": keys }, { diff: false, recursive: false });
          cleanup.push(() => scene.unsetFlag(MOD, "masterKeys"));
          const door = await makeDoor({}, STATES().LOCKED);
          assert.notOk(unlock(door), "no key, no master key: Unlock isn't offered");
          await master({ levels: { noSuchLevel00000: ["w3-level-key"] } });
          assert.notOk(unlock(door), "a level the scene doesn't have");
          await master({ scene: ["w3-scene-key"] });
          assert.match(unlock(door)?.reason ?? "", /key/i, "the scene has a master key: offered, refused without it");
          await giveItem({ name: "W3 Unnamed", type: "loot", system: { identifier: "w3-scene-key" } });
          assert.notOk(unlock(door)?.reason, "with the scene's master key");
          await run("unlock", door);
          assert.equal(door.ds, STATES().CLOSED, "unlocked");
          await run("lock", door);
          assert.equal(door.ds, STATES().LOCKED, "and locked again");
          // A level's: the test door is on no level in particular, so it takes every level's
          await master({ levels: { [level]: ["w3 level key"] } });
          assert.match(unlock(door)?.reason ?? "", /key/i, "the scene's is gone: refused");
          await giveItem({ name: "W3 Level Key", type: "loot" });
          assert.notOk(unlock(door)?.reason, "with its level's master key, by name");
          // The world's
          await master({});
          const was = game.settings.get(MOD as any, "masterKeys" as any);
          await game.settings.set(MOD as any, "masterKeys" as any, ["w3-world-key"] as any);
          cleanup.push(() => game.settings.set(MOD as any, "masterKeys" as any, was as any));
          assert.match(unlock(door)?.reason ?? "", /key/i, "the world has a master key");
          await giveItem({ name: "W3 Skeleton Key", type: "loot", system: { identifier: "w3-world-key" } });
          assert.notOk(unlock(door)?.reason, "with the world's master key");
        });

        it("3.33 the Key property: on loot, tools, consumables, equipment and containers; a lock's key picker lists the world's key items by name and keeps keys already chosen", async function (this: any) {
          await testMessage("3.33", "key property and picker");
          this.timeout(20000);
          const valid = (CONFIG as any).DND5E.validProperties;
          for (const type of ["loot", "tool", "consumable", "equipment", "container"]) assert.isTrue(valid[type].has("midiKey"), `${type} can be a key`);
          assert.isFalse(valid.weapon.has("midiKey"), "a weapon can't");
          const [key, plain] = await (Item as any).createDocuments([
            { name: "W3 Picker Key", type: "loot", system: { identifier: "w3-picker-key", properties: ["midiKey"] } },
            { name: "W3 Not A Key", type: "loot", system: { identifier: "w3-not-a-key" } }]);
          cleanup.push(() => key.delete(), () => plain.delete());
          const door = await makeDoor({ key: "W3 Old Key, w3-picker-key" }, STATES().LOCKED);
          // On the page: a multi-select takes its chosen values from its options when it is attached
          const fieldset = api().locks.configParts("midi-qol-world.door", door).lock.fieldset;
          fieldset.hidden = true;
          document.body.append(fieldset);
          cleanup.push(() => fieldset.remove());
          const picker = fieldset.querySelector('[name="flags.midi-qol-world.interactable.lock.key"]');
          assert.ok(picker, "a key picker");
          assert.equal(picker.tagName, "MULTI-SELECT");
          const options = [...picker.querySelectorAll("option")].map((o: any) => [o.value, o.textContent.trim()]);
          assert.deepInclude(options, ["w3-picker-key", "W3 Picker Key"], "the key item, by name, stored by identifier");
          assert.notOk(options.some(([value]) => value === "w3-not-a-key"), "an item without the property isn't listed");
          assert.deepInclude(options, ["w3 old key", "w3 old key"], "a key already chosen that is no world item stays");
          assert.sameMembers([...picker.value], ["w3 old key", "w3-picker-key"], "both chosen");
        });

        it("3.4 forcing it (Athletics against the force DC) opens it and breaks the lock", async function (this: any) {
          await testMessage("3.4", "force");
          this.timeout(20000);
          const door = await makeDoor({ forceDC: 10 }, STATES().LOCKED);
          dice(0.001);
          await run("force", door);
          assert.equal(door.ds, STATES().OPEN, "forced open");
          assert.isTrue(door.flags["midi-qol-world"].interactable.lock.broken, "the lock broken");
        });

        it("3.5 a trap: found (Perception or Investigation against its find DC) for the finder's side; a disarm failed by 5 sets it off (its item's activity)", async function (this: any) {
          await testMessage("3.5", "find and disarm");
          this.timeout(30000);
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          const door = await makeDoor({ trap: { findDC: 10, disarmDC: 15, item: (await trapItem("7", "fire")).uuid } });
          assert.include(offered(door), "findTrap");
          assert.notInclude(offered(door), "disarm", "not found yet");
          dice(0.001);
          await run("findTrap", door);
          assert.include(door.flags["midi-qol-world"].interactable.trap.found, me.disposition, "found by its side");
          assert.include(offered(door), "disarm");
          await thievesTools();
          CONFIG.Dice.randomUniform = () => 0.999;
          await run("disarm", door);
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value < hp, 6000), "the trap went off");
          assert.isTrue(door.flags["midi-qol-world"].interactable.trap.disarmed, "spent (doesn't reset)");
        });

        it("3.6 opening an armed trapped door sets it off on the creature opening it", async function (this: any) {
          await testMessage("3.6", "trap on opening");
          this.timeout(30000);
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          const door = await makeDoor({ trap: { item: (await trapItem("4", "piercing")).uuid } });
          await run("open", door);
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value === hp - 4, 6000), "4 piercing");
        });

        it("3.10 the traps actor is made on startup with dnd5e's 8 SRD traps and the module's 5", async function (this: any) {
          await testMessage("3.10", "traps actor");
          this.timeout(30000);
          const actor = api().traps.actor();
          assert.ok(actor, "made on startup");
          assert.equal(game.actors!.filter((a: any) => a.flags?.["midi-qol-world"]?.trapActor).length, 1, "one");
          const keys = (actor.items.contents as any[]).map(i => i.flags["midi-qol-world"]?.trapKey).filter(Boolean);
          for (const id of ["dmgCollapsingRoo", "dmgFallingNet000", "dmgFirecastingSt", "dmgHiddenPit0000", "dmgPoisonedDarts", "dmgPoisonedNeedl", "dmgRollingStone0", "dmgSpikedPit0000"]) assert.include(keys, `dnd5e:${id}`);
          for (const id of ["mqwTrapArrow0000", "mqwTrapScythe000", "mqwTrapShock0000", "mqwTrapBolt00000", "mqwTrapGas000000"]) assert.include(keys, `own:${id}`);
        });

        it("3.11 a door trapped with the traps actor's Electric Shock: the band for the opener's level, its full damage on a failed save", async function (this: any) {
          await testMessage("3.11", "trap actor item");
          if (skipForOwner(this, "3.11", me.actor)) return;
          this.timeout(30000);
          const actor = api().traps.actor();
          const shock = actor.items.find((i: any) => i.flags["midi-qol-world"]?.trapKey === "own:mqwTrapShock0000");
          const level = me.actor.system.details.level ?? me.actor.system.details.cr ?? 1;
          // Its bands' dice: 1d10, 3d10, 5d10, 7d10; every die a 1 and the save a 1
          const dice = level <= 4 ? 1 : level <= 10 ? 3 : level <= 16 ? 5 : 7;
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          const door = await makeDoor({ trap: { item: shock.uuid } });
          const random = CONFIG.Dice.randomUniform;
          CONFIG.Dice.randomUniform = () => 0.999;
          cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
          const copies = actor.items.size;
          await run("open", door);
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value === Math.max(0, hp - dice), 8000), `${dice} lightning (hp ${me.actor.system.attributes.hp.value}, was ${hp})`);
          assert.equal(actor.items.size, copies, "used from the traps actor, not copied");
        });

        it("3.17 a trap's Automated Animations animation plays on the creature it goes off on (the traps actor has no token: the creature is its own source)", async function (this: any) {
          await testMessage("3.17", "trap animation");
          if (!game.modules.get("autoanimations")?.active || !(globalThis as any).Sequencer) this.skip();
          this.timeout(30000);
          const shock = api().traps.actor().items.find((i: any) => i.flags["midi-qol-world"]?.trapKey === "own:mqwTrapShock0000");
          if (!shock.flags.autoanimations?.isEnabled) {
            const flags = api().traps.animationFlags("own:mqwTrapShock0000", shock.name);
            await shock.update({ "flags.autoanimations": flags });
            cleanup.push(() => shock.update({ "flags.autoanimations": new (foundry.data as any).operators.ForcedDeletion() }));
          }
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          const played: string[] = [];
          const hook = Hooks.on("createSequencerEffect" as any, ((effect: any) => { played.push(effect?.data?.file ?? ""); }) as any);
          cleanup.push(() => Hooks.off("createSequencerEffect" as any, hook));
          const door = await makeDoor({ trap: { item: shock.uuid } });
          await run("open", door);
          assert.ok(await waitFor(() => played.some(f => f.startsWith("autoanimations.static.lightning.staticelectricity")), 8000), `static electricity played (${played.join(", ") || "nothing"})`);
          // The damage lands before the hit points are put back
          await waitFor(() => me.actor.system.attributes.hp.value < hp, 8000);
        });

        it("3.18 an item from elsewhere a trap used is copied to the traps actor once; deleting the item deletes its copy", async function (this: any) {
          await testMessage("3.18", "trap copies");
          this.timeout(30000);
          const actor = api().traps.actor();
          const [item] = await Item.createDocuments([{ name: "W3 copied trap", type: "feat", system: { activities: { w3copiedtrap0000: { _id: "w3copiedtrap0000", type: "damage",
            activation: { type: "special" }, damage: { parts: [{ custom: { enabled: true, formula: "1" }, types: ["fire"] }] } } } } }] as any);
          cleanup.push(() => (item as any).delete().catch(() => undefined));
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          const copies = () => actor.items.filter((i: any) => String(i.flags["midi-qol-world"]?.trapSource ?? "").startsWith(`${(item as any).uuid}@`));
          const door = await makeDoor({ trap: { item: (item as any).uuid, resets: true } });
          await run("open", door);
          assert.ok(await waitFor(() => copies().length === 1 && me.actor.system.attributes.hp.value === hp - 1, 8000), "copied once; its damage");
          await run("close", door);
          await run("open", door);
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value === hp - 2, 8000), "used again: its damage");
          assert.equal(copies().length, 1, "the same copy used again");
          await (item as any).delete();
          assert.ok(await waitFor(() => copies().length === 0, 5000), "deleting the item deleted its copy");
        });

        it("3.19 a trap's item on a traps actor that is gone (rebuilt): the current traps actor's item with that id; an item that is gone: the GM told, the trap still armed", async function (this: any) {
          await testMessage("3.19", "trap item gone");
          if (skipForOwner(this, "3.19", me.actor)) return;
          this.timeout(30000);
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          const random = CONFIG.Dice.randomUniform;
          CONFIG.Dice.randomUniform = () => 0.999;
          cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
          const rebuilt = await makeDoor({ trap: { item: "Actor.wGoneTrapsActr0.Item.mqwTrapShock0000", band: 1 } });
          await run("open", rebuilt);
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value === Math.max(0, hp - 1), 8000), `the current Electric Shock used (hp ${me.actor.system.attributes.hp.value}, was ${hp})`);
          CONFIG.Dice.randomUniform = random;
          const before = new Set(game.messages!.map((m: any) => m.id));
          const gone = await makeDoor({ trap: { item: "Item.wGoneTrapItem000" } });
          await run("open", gone);
          assert.ok(await waitFor(() => game.messages!.some((m: any) => !before.has(m.id) && m.whisper?.length && m.content.includes("no longer exists")), 5000), "the GM told");
          assert.notOk(gone.flags["midi-qol-world"].interactable.trap.disarmed, "still armed");
        });

        it("3.20 a trap that goes off when tampered with: a failed force sets it off; one that goes off when opened: a failed force doesn't; the config's Goes off when choice", async function (this: any) {
          await testMessage("3.20", "trap trigger");
          if (skipForOwner(this, "3.20", me.actor)) return;
          this.timeout(30000);
          const [item] = await Item.createDocuments([{ name: "W3 tamper trap", type: "feat", system: { activities: { w3tampertrap0000: { _id: "w3tampertrap0000", type: "damage",
            activation: { type: "special" }, damage: { parts: [{ custom: { enabled: true, formula: "2" }, types: ["fire"] }] } } } } }] as any);
          cleanup.push(() => (item as any).delete().catch(() => undefined));
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          dice(0.999);
          const opened = await makeDoor({ forceDC: 30, trap: { item: (item as any).uuid, resets: true } }, STATES().LOCKED);
          await run("force", opened);
          await settle(2500);
          assert.equal(me.actor.system.attributes.hp.value, hp, "goes off when opened: a failed force doesn't set it off");
          const tamper = await makeDoor({ forceDC: 30, trap: { item: (item as any).uuid, resets: true, trigger: "tamper" } }, STATES().LOCKED);
          await run("force", tamper);
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value === Math.max(0, hp - 2), 8000), `tampered with: the failed force set it off (hp ${me.actor.system.attributes.hp.value}, was ${hp})`);
          assert.equal(tamper.ds, STATES().LOCKED, "still locked");
          await settingsFor(tamper).render({ force: true });
          cleanup.push(() => settingsFor(tamper).close());
          await settle(600);
          const select = settingsFor(tamper).element.querySelector("[name='flags.midi-qol-world.interactable.trap.trigger']") as HTMLSelectElement;
          assert.deepEqual(Array.from(select.options).map(o => o.value), ["open", "tamper"], "Opened, Opened or tampered with");
          assert.equal(select.value, "tamper");
        });

        it("3.16 a trap set for a band uses it whoever opens the door; the config's Level band dropdown: automatic or a band, saved", async function (this: any) {
          await testMessage("3.16", "trap band");
          if (skipForOwner(this, "3.16", me.actor)) return;
          this.timeout(30000);
          const actor = api().traps.actor();
          const shock = actor.items.find((i: any) => i.flags["midi-qol-world"]?.trapKey === "own:mqwTrapShock0000");
          const level = me.actor.system.details.level ?? me.actor.system.details.cr ?? 1;
          // Set for a band other than the opener's: 11-16 (5d10) for a low-level opener, else 1-4 (1d10)
          const [band, dice] = level <= 10 ? [11, 5] : [1, 1];
          const hp = me.actor.system.attributes.hp.value;
          cleanup.push(() => me.actor.update({ "system.attributes.hp.value": hp }));
          const door = await makeDoor({ trap: { item: shock.uuid, band } });
          const random = CONFIG.Dice.randomUniform;
          CONFIG.Dice.randomUniform = () => 0.999;
          cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
          await run("open", door);
          assert.ok(await waitFor(() => me.actor.system.attributes.hp.value === Math.max(0, hp - dice), 8000), `the ${band} band: ${dice} lightning (hp ${me.actor.system.attributes.hp.value}, was ${hp})`);
          CONFIG.Dice.randomUniform = random;
          await settingsFor(door).render({ force: true });
          cleanup.push(() => settingsFor(door).close());
          await settle(600);
          const select = settingsFor(door).element.querySelector("[name='flags.midi-qol-world.interactable.trap.band']") as HTMLSelectElement;
          assert.ok(select, "the Level band dropdown");
          assert.deepEqual(Array.from(select.options).map(o => o.value), ["", "1", "5", "11", "17"], "automatic and the four bands");
          assert.equal(select.value, String(band), "showing the band it is set for");
          select.value = "5";
          await settingsFor(door).submit();
          await settle(400);
          assert.strictEqual(door.flags["midi-qol-world"].interactable.trap.band, 5, "a band saved as its level");
          await settingsFor(door).render({ force: true });
          await settle(400);
          (settingsFor(door).element.querySelector("[name='flags.midi-qol-world.interactable.trap.band']") as HTMLSelectElement).value = "";
          await settingsFor(door).submit();
          await settle(400);
          assert.notOk(door.flags["midi-qol-world"].interactable.trap.band, "automatic: no band");
        });

        it("3.7 in combat the first door generic action is the free object interaction, the second costs the action, the third is asked and, declined, refused", async function (this: any) {
          await testMessage("3.7", "object interaction");
          this.timeout(30000);
          const [combat] = await Combat.createDocuments([{ scene: canvas!.scene!.id, active: true }] as any);
          cleanup.push(() => (combat as any).delete());
          await (combat as any).createEmbeddedDocuments("Combatant", [{ tokenId: me.id, sceneId: canvas!.scene!.id, actorId: me.actorId }]);
          await (combat as any).startCombat();
          await settle();
          const door = await makeDoor();
          await run("open", door);
          let turn = MQ().economy.budget(me.actor, "action");
          assert.isTrue(!!turn.counters.objectInteraction, "the free object interaction used");
          assert.isFalse(turn.exhausted, "the action not");
          await run("close", door);
          assert.isTrue(MQ().economy.budget(me.actor, "action").exhausted, "the second: the action");
          // Both spent: asked whether to go on anyway when the action economy is acted on (the test world only displays
          // it); declined, the door stays
          const settings = MQ().configSettings();
          const was = settings.enforceActions;
          settings.enforceActions = "all";
          cleanup.push(() => { settings.enforceActions = was; });
          let asked = "";
          const hook = Hooks.on("renderDialogV2" as any, (app: any) => {
            if (!/proceed anyway/i.test(app.element?.textContent ?? "")) return;
            asked = app.element.textContent ?? "";
            setTimeout(() => (app.element.querySelector('button[data-action="no"]') as HTMLButtonElement)?.click(), 200);
          });
          cleanup.push(() => Hooks.off("renderDialogV2" as any, hook));
          const third = await run("open", door);
          assert.isFalse(third.done, `the third is refused (asked: ${asked.replace(/\s+/g, " ").slice(0, 80)}; reason: ${third.reason})`);
        });

        it("3.8 the wall's config has a Midi QOL settings button naming the parts in use; it opens the settings window with the door's lock fields", async function (this: any) {
          await testMessage("3.8", "wall config button");
          this.timeout(20000);
          const door = await makeDoor({ lockDC: 13 });
          await door.sheet.render({ force: true });
          cleanup.push(() => door.sheet.close());
          await settle(600);
          const row = door.sheet.element.querySelector("[data-midi-object-settings]");
          assert.ok(row, "the button row");
          assert.isNull(door.sheet.element.querySelector("[data-midi-lock]"), "no parts in the wall's own config");
          assert.ok(await waitFor(() => /Lock/.test(row.querySelector(".hint")?.textContent ?? ""), 3000), `the parts in use named (${row.querySelector(".hint")?.textContent})`);
          row.querySelector("button").click();
          cleanup.push(() => settingsFor(door).close());
          assert.ok(await waitFor(() => !!settingsFor(door).element?.querySelector("[data-midi-lock='midi-qol-world.door']"), 5000), "the settings window");
          const fieldset = settingsFor(door).element.querySelector("[data-midi-lock='midi-qol-world.door']");
          assert.equal(fieldset.querySelector("[name='flags.midi-qol-world.interactable.lock.lockDC']")?.value, "13");
          assert.isTrue(fieldset.closest(".tab").classList.contains("active"), "the first part in use is the open tab");
        });

        it("3.9 the Midi QOL settings window: tabs, toggles and parts Hidden, Access, Lock, Trap, Breakable, Rules in that order, only the used ones on; spiked and the trap's notes saved; a part turned off is cleared", async function (this: any) {
          await testMessage("3.9", "one config section");
          this.timeout(20000);
          const door = await makeDoor({ lockDC: 13 });
          await settingsFor(door).render({ force: true });
          cleanup.push(() => settingsFor(door).close());
          await settle(600);
          const sections = settingsFor(door).element.querySelectorAll("[data-midi-generic-actions]");
          assert.equal(sections.length, 1, "one section");
          const parts = Array.from(sections[0].querySelectorAll("fieldset.midi-qol-part")) as HTMLElement[];
          const which = parts.map(p => p.matches("[data-midi-search]") ? "search" : p.matches("[data-midi-access]") ? "access" : p.matches("[data-midi-lock]") ? "lock" : p.matches("[data-midi-trap]") ? "trap" : p.matches("[data-midi-object]") ? "object" : p.matches("[data-midi-world-rules]") ? "behaviour" : p.querySelector(".midi-qol-entries") ? "rules" : "?");
          // Behaviour: the object's ready-made behaviours and states; Rules: midi's own part, the entries form
          assert.deepEqual(which, ["search", "access", "lock", "trap", "object", "behaviour", "rules"]);
          assert.deepEqual(parts.map(p => !p.hidden), [false, false, true, false, false, false, true], "only the lock in use; midi's Rules has no toggle");
          const toggle = (order: number) => sections[0].querySelector(`[data-midi-part-toggle='${order}']`) as HTMLInputElement;
          assert.isTrue(toggle(20).checked, "the Lock toggle on");
          const lock = sections[0].querySelector("[data-midi-lock='midi-qol-world.door']");
          (lock.querySelector("[name='flags.midi-qol-world.interactable.lock.spiked']") as HTMLInputElement).checked = true;
          toggle(25).checked = true;
          toggle(25).dispatchEvent(new Event("change"));
          const trap = sections[0].querySelector("[data-midi-trap='midi-qol-world.door']") as HTMLElement;
          assert.isFalse(trap.hidden, "the trap shown");
          (trap.querySelector("[name='flags.midi-qol-world.interactable.trap.notes']") as HTMLTextAreaElement).value = "W3 gas trap";
          await settingsFor(door).submit();
          await settle(400);
          assert.isTrue(door.flags["midi-qol-world"].interactable.lock.spiked, "spiked saved");
          assert.equal(door.flags["midi-qol-world"].interactable.trap.notes, "W3 gas trap", "notes saved");
          await settingsFor(door).render({ force: true });
          await settle(400);
          const off = settingsFor(door).element.querySelector("[data-midi-part-toggle='20']") as HTMLInputElement;
          off.checked = false;
          off.dispatchEvent(new Event("change"));
          await settingsFor(door).submit();
          await settle(400);
          const data = door.flags["midi-qol-world"].interactable.lock ?? {};
          assert.notOk(data.lockDC ?? data.spiked ?? data.key, `the lock cleared (${JSON.stringify(data)})`);
          assert.equal(door.flags["midi-qol-world"].interactable.trap.notes, "W3 gas trap", "the trap kept");
        });

        it("3.10 a spiked door: Open refused, Force (Athletics) opens it and pulls the spikes, the lock intact; a found trap whispers its notes to the GM", async function (this: any) {
          await testMessage("3.10", "spiked; trap notes");
          this.timeout(30000);
          const door = await makeDoor({ forceDC: 10, spiked: true, trap: { findDC: 10, notes: "W3 needle: DC 12 Con" } });
          const open = MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.open");
          assert.match(open?.reason ?? "", /spiked/i, "Open refused");
          assert.isFalse((await run("open", door)).done);
          dice(0.001);
          const since = Date.now();
          await run("findTrap", door);
          assert.ok(await waitFor(() => game.messages!.contents.some((m: any) => m.timestamp >= since && m.whisper?.length && m.content.includes("W3 needle")), 4000), "the notes whispered");
          await run("force", door);
          assert.equal(door.ds, STATES().OPEN, "forced open");
          assert.isFalse(door.flags["midi-qol-world"].interactable.lock.spiked, "the spikes pulled");
          assert.notOk(door.flags["midi-qol-world"].interactable.lock.broken, "not locked: the lock intact");
          // Opening it set its trap off: wait for that, or the door is deleted under the trap's own update (an error toast)
          assert.ok(await waitFor(() => door.flags["midi-qol-world"].interactable.trap.disarmed === true, 4000), "the trap went off as it opened, and is spent");
        });

        it("3.11 Search for traps is offered on any door, trapped or not; no trap and a missed trap read the same; no DC on the roll", async function (this: any) {
          await testMessage("3.11", "find trap always offered");
          this.timeout(30000);
          const plain = await makeDoor();
          assert.include(offered(plain), "findTrap", "a door without a trap");
          const noTrap = async (door: any, what: string) => {
            const since = Date.now();
            await MQ().economy.reset(me.actor, "action");
            assert.isTrue((await run("findTrap", door)).done, `${what}: the search ran`);
            assert.ok(await waitFor(() => game.messages!.contents.some((m: any) => m.timestamp >= since && /finds no trap/i.test(m.content)), 4000), `${what}: finds no trap`);
            const rolls = game.messages!.contents.filter((m: any) => m.timestamp >= since && m.rolls?.length);
            assert.notOk(rolls.some((m: any) => m.rolls.some((r: any) => r.options?.target !== undefined)), `${what}: the roll carries no DC`);
          };
          await noTrap(plain, "no trap");
          dice(0.001);
          const trapped = await makeDoor({ trap: { findDC: 30 } });
          await noTrap(trapped, "a trap missed");
          assert.notOk(trapped.flags["midi-qol-world"].interactable.trap.found?.length, "not found");
          assert.include(offered(trapped), "findTrap", "still offered");
        });

        it("3.12 one attempt (the oneAttempt setting): a tried action is refused for that character, recorded on the door; the GM's reset and the rule off allow it again", async function (this: any) {
          await testMessage("3.12", "one attempt per character");
          this.timeout(30000);
          cleanup.push(await withSetting("oneAttempt", false));
          const door = await makeDoor({ forceDC: 30 }, STATES().LOCKED);
          const force = () => MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.force");
          dice(0.001);
          await MQ().economy.reset(me.actor, "action");
          assert.isTrue((await run("force", door)).done, "the attempt was made");
          assert.equal(door.ds, STATES().LOCKED, "and failed");
          assert.deepEqual(door.flags["midi-qol-world"].interactable.lock.tried.force, [me.actor.uuid], "recorded on the door, rule on or off");
          await MQ().economy.reset(me.actor, "action");
          assert.notOk(force()?.reason, "rule off: it may be tried again");
          await game.settings.set(MOD as any, "oneAttempt" as any, true as any);
          assert.match(force()?.reason ?? "", /tried/i, "rule on: refused");
          assert.isFalse((await run("force", door)).done);
          assert.notOk(MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.findTrap")?.reason, "another action is still open");
          await api().locks.clearTried("midi-qol-world.door", door);
          assert.notOk(force()?.reason, "reset: allowed again");
        });

        // Jam locks: a pick with thieves' tools against a DC set from the total the fixed die gives
        const pickOffer = (door: any) => MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.pick");
        const lockOf = (door: any) => door.flags["midi-qol-world"].interactable.lock;
        /** A pick that fails by `over`: a first pick (DC 99) tells the total the die gives, then the DC is set from it */
        async function failPickBy(over: number, door: any) {
          dice(0.5);
          const since = Date.now();
          await MQ().economy.reset(me.actor, "action");
          assert.isTrue((await run("pick", door)).done, "the measuring pick was rolled");
          const rolled = () => game.messages!.contents.filter((m: any) => m.timestamp >= since && m.rolls?.length);
          assert.ok(await waitFor(() => rolled().length > 0, 4000), "its roll");
          const total = (rolled().at(-1) as any).rolls[0].total;
          // The measuring pick missed by far more than 5: its jam (the setting on) is cleared before the real one
          await door.update({ "flags.midi-qol-world.interactable.lock": { lockDC: total + over, jammed: false } });
          await MQ().economy.reset(me.actor, "action");
          assert.isTrue((await run("pick", door)).done, "the pick was rolled");
          assert.equal(door.ds, STATES().LOCKED, "and failed");
        }

        it("3.13 jam locks on: a pick failing by 5 or more jams the lock; Pick is listed but refused, the key and forcing still work; locking doesn't clear it, forcing does", async function (this: any) {
          await testMessage("3.13", "jam locks: jammed");
          this.timeout(40000);
          cleanup.push(await withSetting("jamLocks", true));
          await thievesTools();
          await giveItem({ name: "W3 Brass Key", type: "loot" });
          const door = await makeDoor({ lockDC: 99, forceDC: 5, key: "W3 brass key" }, STATES().LOCKED);
          await failPickBy(5, door);
          assert.isTrue(lockOf(door).jammed, "failed by 5: jammed");
          assert.match(pickOffer(door)?.reason ?? "", /The lock is jammed/, "Pick listed, refused with the reason");
          await MQ().economy.reset(me.actor, "action");
          assert.isFalse((await run("pick", door)).done, "Pick refused");
          assert.includeMembers(offered(door), ["unlock", "force"], "Unlock and Force still offered");
          assert.notOk(MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.unlock")?.reason, "Unlock not refused");
          assert.notOk(MQ().genericActions.available(me, door).find((o: any) => o.id === "midi-qol-world.door.force")?.reason, "Force not refused");
          assert.isTrue((await run("unlock", door)).done, "unlocked with the key");
          assert.equal(door.ds, STATES().CLOSED, "unlocked");
          assert.isTrue(lockOf(door).jammed, "still jammed");
          await MQ().economy.reset(me.actor, "action");
          await run("lock", door);
          assert.equal(door.ds, STATES().LOCKED, "locked again");
          assert.isTrue(lockOf(door).jammed, "locking it doesn't clear it");
          CONFIG.Dice.randomUniform = () => 0.001;
          await MQ().economy.reset(me.actor, "action");
          assert.isTrue((await run("force", door)).done, "forced");
          assert.equal(door.ds, STATES().OPEN, "forced open");
          assert.isFalse(lockOf(door).jammed, "forcing it clears the jam");
        });

        it("3.14 jam locks on: a pick failing by less than 5 doesn't jam; the config shows a jammed lock with Repair, which clears it", async function (this: any) {
          await testMessage("3.14", "jam locks: a near miss; repair");
          this.timeout(40000);
          cleanup.push(await withSetting("jamLocks", true));
          await thievesTools();
          const door = await makeDoor({ lockDC: 99 }, STATES().LOCKED);
          await failPickBy(4, door);
          assert.notOk(lockOf(door).jammed, "failed by 4: not jammed");
          assert.notOk(pickOffer(door)?.reason, "Pick still allowed");
          await failPickBy(5, door);
          assert.isTrue(lockOf(door).jammed, "failed by 5: jammed");
          await settingsFor(door).render({ force: true });
          cleanup.push(() => settingsFor(door).close());
          await settle(600);
          const lines = Array.from(settingsFor(door).element.querySelectorAll("[data-midi-lock='midi-qol-world.door'] .midi-qol-status")) as HTMLElement[];
          const status = lines.find(line => line.textContent?.includes("The lock is jammed."));
          assert.ok(status, "the jammed status line");
          const repair = status!.querySelector("button") as HTMLButtonElement;
          assert.equal(repair.textContent, "Repair");
          repair.click();
          assert.ok(await waitFor(() => lockOf(door).jammed === false, 4000), "Repair clears it");
          assert.notOk(pickOffer(door)?.reason, "Pick allowed again");
        });

        it("3.15 jam locks off: a pick failing by 5 or more never jams", async function (this: any) {
          await testMessage("3.15", "jam locks off");
          this.timeout(30000);
          await thievesTools();
          const door = await makeDoor({ lockDC: 99 }, STATES().LOCKED);
          await failPickBy(10, door);
          assert.notOk(lockOf(door).jammed, "not jammed");
          assert.notOk(pickOffer(door)?.reason, "Pick still allowed");
        });

        it("3.21 the door as the world target: its state changing (however it changed) updates the creature's turn model, so the hub offers Close after Open", async function (this: any) {
          await testMessage("3.21", "turn model follows the door");
          this.timeout(20000);
          const door = await makeDoor();
          await api().targets.world.set(door);
          cleanup.push(() => api().targets.world.clear());
          const ids = async () => ((await MQ().turnModel.get(me))?.genericActions.target ?? []).map((o: any) => o.id.replace("midi-qol-world.door.", ""));
          assert.ok(await waitFor(async () => (await ids()).includes("open"), 5000), "Open offered");
          await door.update({ ds: STATES().OPEN });
          await settle(300);
          const now = await ids();
          assert.include(now, "close", `after opening: ${now.join(", ")}`);
          assert.notInclude(now, "open");
        });

        // Spikes: the test door is on actor1's west edge, a vertical wall, so actor1 is on its -1 side
        const spikes = (quantity = 2) => giveItem({ name: "Spikes, Iron", type: "loot", system: { quantity, identifier: "spikes-iron", type: { value: "gear" } } });

        const reason = (door: any, id: string) => MQ().genericActions.available(me, door).find((o: any) => o.id === `midi-qol-world.door.${id}`)?.reason ?? "";
        /** The DC the next Athletics roll is made against */
        const nextSkillTarget = () => new Promise<number | undefined>(resolve => {
          const hooks: [string, number][] = [];
          const done = (target: number | undefined) => { for (const [name, id] of hooks) (Hooks as any).off(name, id); resolve(target); };
          for (const name of ["dnd5e.preRollSkill", "dnd5e.preRollSkillV2"]) hooks.push([name, (Hooks as any).on(name, (config: any) => done(config?.target ?? config?.rolls?.[0]?.options?.target))]);
          setTimeout(() => done(undefined), 8000);
        });

        it("3.22 iron spikes: Spike needs them and uses one; spiked from this side, Open says to pull them out; Pull out the spikes (no roll) unspikes it and Open works", async function (this: any) {
          await testMessage("3.22", "spike and pull out");
          this.timeout(20000);
          const door = await makeDoor({});
          assert.match(reason(door, "spike"), /spikes/i, "without spikes: refused");
          const bundle = await spikes(2);
          assert.include(offered(door), "spike");
          assert.isTrue((await run("spike", door)).done, "spiked");
          assert.isTrue(lockOf(door).spiked, "the door is spiked");
          assert.equal(lockOf(door).spikedFrom, -1, "from actor1's side");
          assert.equal(bundle.system.quantity, 1, "one spike used");
          assert.match(reason(door, "open"), /this side/i, "Open: pull them out first");
          assert.notInclude(offered(door), "spike", "not spiked twice");
          assert.include(offered(door), "unspike");
          assert.isTrue((await run("unspike", door)).done, "pulled out");
          assert.isFalse(lockOf(door).spiked, "unspiked");
          assert.isNull(lockOf(door).spikedFrom ?? null, "the side cleared");
          assert.isTrue((await run("open", door)).done, "opens");
          assert.equal(door.ds, STATES().OPEN);
        });

        it("3.23 spiked from the other side: no Pull out the spikes; Force against its Force DC + 5 opens it and pulls the spikes", async function (this: any) {
          await testMessage("3.23", "other side: force +5");
          this.timeout(20000);
          const door = await makeDoor({ forceDC: 10, spiked: true, spikedFrom: 1 });
          assert.notInclude(offered(door), "unspike", "not from this side");
          assert.match(reason(door, "open"), /forced/i, "Open: it has to be forced");
          dice(0.001);
          const target = nextSkillTarget();
          await run("force", door);
          assert.equal(await target, 15, "Force DC 10 + 5");
          assert.equal(door.ds, STATES().OPEN, "forced open");
          assert.isFalse(lockOf(door).spiked, "the spikes pulled");
          assert.isNull(lockOf(door).spikedFrom ?? null, "the side cleared");
        });

        it("3.24 a spiked door with no Force DC: Force against the Default Force DC setting + 5; an unspiked closed door with a Force DC: no Force", async function (this: any) {
          await testMessage("3.24", "spiked: default force DC + 5");
          this.timeout(20000);
          const restore = await withSetting("defaultForceDC", 7);
          cleanup.push(restore);
          const plain = await makeDoor({ forceDC: 10 });
          assert.notInclude(offered(plain), "force", "closed, not spiked: nothing to force");
          await plain.delete();
          const door = await makeDoor({ spiked: true });
          assert.include(offered(door), "force");
          dice(0.001);
          const target = nextSkillTarget();
          await run("force", door);
          assert.equal(await target, 12, "the default 7 + 5");
          assert.equal(door.ds, STATES().OPEN);
        });

        it("3.25 the GM unticking Spiked clears the side it was spiked from", async function (this: any) {
          await testMessage("3.25", "unspiked by the GM");
          this.timeout(10000);
          const door = await makeDoor({ spiked: true, spikedFrom: -1 });
          await door.update({ "flags.midi-qol-world.interactable.lock.spiked": false });
          assert.isNull(lockOf(door).spikedFrom ?? null, "no side left behind");
        });

        it("3.30 the GM chooses the side a door is barred or spiked from: its config names the two sides by compass, saved as the side's number", async function (this: any) {
          await testMessage("3.30", "barred side in the config");
          this.timeout(10000);
          // makeDoor's wall runs north to south: its sides are west (1) and east (-1)
          const door = await makeDoor({ spiked: true, spikedFrom: -1 });
          const parts = () => api().locks.configParts("midi-qol-world.door", door).lock.fieldset;
          const select = parts().querySelector('select[name="flags.midi-qol-world.interactable.lock.spikedFrom"]');
          assert.ok(select, "a side select");
          assert.equal(select.dataset.dtype, "Number", "saved as a number");
          assert.deepEqual([...select.options].map((o: any) => o.value), ["", "1", "-1"], "neither side, then the two sides");
          assert.equal(select.value, "-1", "the side it is fastened from");
          const side = (key: string) => game.i18n!.localize(`midi-qol-world.Lock.Side.${key}`);
          assert.deepEqual([...select.options].slice(1).map((o: any) => o.text), [side("w"), side("e")], "west and east");
          assert.include(parts().textContent, side("e"), "the status line names the side");
          await door.update({ "flags.midi-qol-world.interactable.lock.spikedFrom": null });
          assert.equal(parts().querySelector("select[name$='spikedFrom']").value, "", "neither side: it can only be forced");
        });

        it("3.26 a locked door with no DCs of its own: Pick (with thieves' tools) and Force offered from the default settings; both settings 0: neither", async function (this: any) {
          await testMessage("3.26", "default pick and force DCs");
          this.timeout(20000);
          await thievesTools();
          const door = await makeDoor({}, STATES().LOCKED);
          assert.includeMembers(offered(door), ["pick", "force"], "from the defaults (15, 15)");
          const restores = [await withSetting("defaultForceDC", 0), await withSetting("defaultLockDC", 0)];
          cleanup.push(async () => { for (const restore of restores.reverse()) await restore(); });
          const none = offered(door);
          assert.notInclude(none, "pick", "no Pick DC anywhere");
          assert.notInclude(none, "force", "no Force DC anywhere");
        });

        it("3.27 a door with no Breakable settings: a wooden door from the settings (AC 15, the Door hit points, the Door damage threshold), deleted at 0 HP (or unlocked, the setting); Door hit points 0: not attackable; its own settings win", async function (this: any) {
          await testMessage("3.27", "door object defaults");
          this.timeout(20000);
          const door = await makeDoor({});
          const profile = api().objects.profile(door);
          assert.equal(profile?.ac, 15, "wood");
          assert.equal(profile?.hp?.max, 15, "Door hit points");
          assert.equal(profile?.dt, 5, "Door damage threshold");
          assert.equal(profile?.onZero, "destroy", "deleted at 0 HP by default");
          const unlock = await withSetting("doorAtZero", "unlock");
          try { assert.equal(api().objects.profile(door)?.onZero, "unlock", "the option: unlocked"); } finally { await unlock(); }
          await door.update({ "flags.midi-qol-world.interactable.object": { ac: 19, hp: { value: 30, max: 30 } } });
          assert.equal(api().objects.profile(door)?.ac, 19, "its own AC wins");
          await door.update({ "flags.midi-qol-world.interactable.object": new (foundry as any).data.operators.ForcedDeletion() });
          const restore = await withSetting("doorHP", 0);
          cleanup.push(restore);
          assert.notOk(api().objects.profile(door), "no default: not attackable");
        });

        it("3.28 a spiked door: the GM's click on its control doesn't open it, the GM's Alt-click does (the spikes stay in)", async function (this: any) {
          await testMessage("3.28", "GM click and Alt-click");
          this.timeout(20000);
          const door = await makeDoor({ spiked: true });
          await door.update({ ds: STATES().OPEN });
          assert.equal(door.ds, STATES().CLOSED, "the GM's click refused");
          const keys = (game as any).keyboard.downKeys as Set<string>;
          keys.add("AltLeft");
          try { await door.update({ ds: STATES().OPEN }); } finally { keys.delete("AltLeft"); }
          assert.equal(door.ds, STATES().OPEN, "Alt-click opens it");
          assert.isTrue(lockOf(door).spiked, "the spikes stay in");
        });

        it("3.29 picking without thieves' tools: refused unless proficient with them; proficient, the check is rolled with disadvantage", async function (this: any) {
          await testMessage("3.29", "pick without tools");
          this.timeout(20000);
          const door = await makeDoor({ lockDC: 10 }, STATES().LOCKED);
          const before = me.actor._source.system.tools?.thief ?? null;
          cleanup.push(() => me.actor.update({ "system.tools.thief": before ?? new (foundry as any).data.operators.ForcedDeletion() }));
          await me.actor.update({ "system.tools.thief": { value: 0, ability: "dex" } });
          assert.match(reason(door, "pick"), /thieves' tools/i, "no tools, not proficient: refused");
          await me.actor.update({ "system.tools.thief": { value: 1, ability: "dex" } });
          assert.equal(reason(door, "pick"), "", "proficient: offered");
          let disadvantage: boolean | undefined;
          const hook = (Hooks as any).on("dnd5e.preRollTool", (config: any) => { disadvantage = !!(config.disadvantage ?? config.rolls?.[0]?.options?.disadvantage); });
          cleanup.push(() => (Hooks as any).off("dnd5e.preRollTool", hook));
          dice(0.001);
          await run("pick", door);
          assert.isTrue(disadvantage, "rolled with disadvantage");
          assert.equal(door.ds, STATES().CLOSED, "picked (a 20)");
        });
      });
    },
    { displayName: "Midi QOL World 3. Door, Lock and Trap Tests" }
  );
}
