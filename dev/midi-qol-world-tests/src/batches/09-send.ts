/**
 * 9 - Send Item Tests
 *
 * Sending an item from actor1 to another character (a character Player2 owns, made for the batch): offered in
 * dnd5e's item context menu for a physical item; the recipients are the user's other characters (a GM: those players
 * own) and every member of the party and of a group the sender is in; all of an item moves (a container with its
 * contents), some of a stack splits it, a matching stack is added to; the GM refuses a count over the quantity or an
 * actor that isn't a recipient; the players and GM are told. Dragging an item between creatures' sheets moves it.
 */
import { testMessage, actor1Name, target2Name, getToken, waitFor, player2, withSetting } from '../helpers.js';

export function registerSendTests(quench: any) {
  quench.registerBatch(
    "quench.midi-qol-world.send",
    (context: any) => {
      const { describe, it, before, after, afterEach } = context;
      const assert: any = context.assert;
      const send = () => (game.modules.get("midi-qol-world") as any).api.send;
      let me: any, friend: any;
      const give = (actor: any, data: any[]): Promise<any[]> => actor.createEmbeddedDocuments("Item", data);
      const gems = (quantity: number) => ({ name: "Send test gem", type: "loot", img: "icons/commodities/gems/gem-faceted-round-white.webp", system: { quantity, identifier: "send-test-gem" } });
      const onFriend = () => friend.items.filter((i: any) => i.name.startsWith("Send test"));
      const said = (before: Set<string>) => game.messages!.filter((m: any) => !before.has(m.id)).map((m: any) => m.content as string).join(" ");
      const chatBefore = () => new Set(game.messages!.map((m: any) => m.id));

      describe("9. Send Item Tests", function (this: any) {
        before(async function (this: any) {
          me = getToken(actor1Name)!.document.actor;
          friend = await Actor.create({ name: "Send test friend", type: "character", ownership: { default: 0, [player2().id]: 3 } } as any);
        });
        after(async function (this: any) { await friend?.delete(); });
        afterEach(async function (this: any) {
          // Top-level ones only: a container's contents go with it
          for (const actor of [me, friend]) {
            const left = actor.items.filter((i: any) => i.name.startsWith("Send test") && !i.system.container).map((i: any) => i.id);
            if (left.length) await actor.deleteEmbeddedDocuments("Item", left, { deleteContents: true });
          }
          for (const m of game.messages!.filter((m: any) => (m.content as string).includes("Send test"))) await m.delete();
        });

        it("9.1 offered in the item context menu for a physical item; not for a spell, nor with the setting off", async function (this: any) {
          await testMessage("9.1", "menu");
          this.timeout(10000);
          // Created together, returned in any order
          const items = await give(me, [gems(1), { name: "Send test spell", type: "spell", system: { level: 1 } }]);
          const gem = items.find((i: any) => i.type === "loot"), spell = items.find((i: any) => i.type === "spell");
          const menu = (item: any) => { const options: any[] = []; (Hooks as any).callAll("dnd5e.getItemContextOptions", item, options); return options.some(o => o.label === "midi-qol-world.Send.label"); };
          assert.isTrue(menu(gem), "a gem");
          assert.isFalse(menu(spell), "a spell");
          const restore = await withSetting("sendItems", false);
          try { assert.isFalse(menu(gem), "setting off"); } finally { await restore(); }
        });

        it("9.2 the recipients: the user's other characters (a GM: those players own), every member of the party and the sender's groups; never the sender, nor an NPC outside them", async function (this: any) {
          await testMessage("9.2", "recipients");
          this.timeout(10000);
          const made: any[] = await Actor.createDocuments([
            { name: "Send test alt", type: "character", ownership: { default: 0, [player2().id]: 3 } },
            { name: "Send test pet", type: "npc", ownership: { default: 0, [player2().id]: 3 } },
            { name: "Send test member", type: "character" },
            { name: "Send test hireling", type: "npc" },
            { name: "Send test stranger", type: "character" }
          ] as any);
          const [alt, pet, member, hireling, stranger] = ["alt", "pet", "member", "hireling", "stranger"].map(n => made.find(a => a.name === `Send test ${n}`));
          const [group]: any[] = await Actor.createDocuments([{ name: "Send test group", type: "group", system: { members: [{ actor: me.id }, { actor: member.id }, { actor: hireling.id }] } }] as any);
          try {
            const gm = send().recipients(me);
            assert.includeMembers(gm, [friend, alt, member, hireling], "a GM: players' characters and the group's members, an NPC too");
            assert.notInclude(gm, me, "never the sender");
            assert.notInclude(gm, pet, "a player's NPC outside the group: no");
            assert.notInclude(gm, stranger, "nobody's character outside the group");
            assert.notInclude(gm, group, "never a group");
            const player = send().recipients(friend, player2());
            assert.includeMembers(player, [alt], "a player: their other characters");
            assert.notInclude(player, pet, "not their NPC");
            assert.notInclude(player, friend, "never the sender");
            assert.notInclude(player, member, "not a group the sender isn't in");
            assert.notInclude(player, hireling, "nor its NPC");
            await group.update({ "system.members": [{ actor: friend.id }, { actor: member.id }, { actor: hireling.id }] });
            assert.includeMembers(send().recipients(friend, player2()), [member, hireling], "the sender's group's members, its NPC too");
          } finally {
            await Actor.deleteDocuments([...made.map(a => a.id), group.id]);
          }
        });

        it("9.3 all of an item: it leaves the sender and the recipient has it; the players and GM are told", async function (this: any) {
          await testMessage("9.3", "whole item");
          this.timeout(10000);
          const [gem] = await give(me, [gems(3)]);
          const before = chatBefore();
          assert.isTrue(await send().item(gem, friend));
          assert.notOk(me.items.get(gem.id), "gone from the sender");
          assert.equal(onFriend()[0]?.system.quantity, 3);
          assert.ok(await waitFor(() => said(before).includes("sends Send test gem"), 3000), "told");
          const message: any = game.messages!.find((m: any) => !before.has(m.id));
          assert.include(message.whisper, player2().id, "the recipient's player told");
        });

        it("9.4 some of a stack: the sender keeps the rest", async function (this: any) {
          await testMessage("9.4", "part of a stack");
          this.timeout(10000);
          const [gem] = await give(me, [gems(5)]);
          assert.isTrue(await send().item(gem, friend, 2));
          assert.equal(me.items.get(gem.id)?.system.quantity, 3);
          assert.equal(onFriend()[0]?.system.quantity, 2);
        });

        it("9.5 added to the recipient's matching stack", async function (this: any) {
          await testMessage("9.5", "stacks");
          this.timeout(10000);
          await give(friend, [gems(4)]);
          const [gem] = await give(me, [gems(2)]);
          assert.isTrue(await send().item(gem, friend));
          assert.lengthOf(onFriend(), 1, "one stack");
          assert.equal(onFriend()[0].system.quantity, 6);
          assert.notOk(me.items.get(gem.id));
        });

        it("9.6 a container goes with its contents", async function (this: any) {
          await testMessage("9.6", "container");
          this.timeout(10000);
          const [bag] = await give(me, [{ name: "Send test bag", type: "container", system: { quantity: 1 } }]);
          await give(me, [{ ...gems(2), system: { ...gems(2).system, container: bag.id } }]);
          assert.isTrue(await send().item(bag, friend));
          const sent = onFriend().find((i: any) => i.type === "container");
          assert.ok(sent, "the bag");
          assert.equal(onFriend().find((i: any) => i.type === "loot")?.system.container, sent.id, "the gems inside it");
          // dnd5e deletes a container's contents after the container
          assert.ok(await waitFor(() => !me.items.some((i: any) => i.name.startsWith("Send test")), 3000), "nothing left on the sender");
        });

        it("9.7 refused: more than the stack holds, or an NPC", async function (this: any) {
          await testMessage("9.7", "refused");
          this.timeout(10000);
          const [gem] = await give(me, [gems(2)]);
          assert.isFalse(await send().item(gem, friend, 3), "too many");
          assert.isFalse(await send().item(gem, getToken(target2Name)!.document.actor), "an NPC");
          assert.equal(me.items.get(gem.id)?.system.quantity, 2, "kept");
          assert.lengthOf(onFriend(), 0);
        });

        it("9.8 dragging an item from another creature's sheet moves it, a container with its contents; a spell, the Copy key and the setting off copy", async function (this: any) {
          await testMessage("9.8", "dragging moves");
          this.timeout(15000);
          const [bag, spell] = await give(me, [{ name: "Send test bag", type: "container", system: { quantity: 1 } }, { name: "Send test spell", type: "spell", system: { level: 1 } }])
            .then(items => [items.find((i: any) => i.type === "container"), items.find((i: any) => i.type === "spell")]);
          await give(me, [{ ...gems(2), system: { ...gems(2).system, container: bag.id } }]);
          const sheet: any = friend.sheet;
          const target = document.createElement("div");
          const behavior = (item: any, keys = {}) => sheet._dropBehavior({ target, ...keys }, item.toDragData());
          const restore = await withSetting("dragMovesItems", true);
          try {
            assert.equal(behavior(bag), "move", "another creature's item moves");
            assert.equal(behavior(spell), "copy", "a spell is copied");
            assert.equal(behavior(bag, { ctrlKey: true }), "copy", "the Copy key copies");
            await game.settings!.set("midi-qol-world" as never, "dragMovesItems" as never, false as never);
            assert.equal(behavior(bag), "copy", "the setting off: copied");
            await game.settings!.set("midi-qol-world" as never, "dragMovesItems" as never, true as never);
            await sheet._onDropItem({ target, _behavior: behavior(bag) }, bag);
            assert.ok(await waitFor(() => !me.items.some((i: any) => i.name.startsWith("Send test") && i.type !== "spell"), 5000), "the bag and its gems gone from the sender");
            const moved = onFriend().find((i: any) => i.type === "container");
            assert.ok(moved, "the bag on the recipient");
            assert.equal(onFriend().find((i: any) => i.type === "loot")?.system.container, moved.id, "with its gems inside");
          } finally { await restore(); }
        });
      });
    },
    { displayName: "Midi QOL World 9. Send Item Tests" }
  );
}
