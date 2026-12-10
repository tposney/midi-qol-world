/**
 * 9 - Send Item Tests
 *
 * Sending an item from actor1 to another player character (a character Player2 owns, made for the batch): offered in
 * dnd5e's item context menu for a physical item; the recipients are player characters other than the sender; all of
 * an item moves (a container with its contents), some of a stack splits it, a matching stack is added to; the GM
 * refuses a count over the quantity or a recipient that isn't a player character; the players and GM are told.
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

        it("9.2 the recipients: player characters other than the sender, never an NPC", async function (this: any) {
          await testMessage("9.2", "recipients");
          this.timeout(5000);
          const list = send().recipients(me);
          assert.include(list, friend);
          assert.notInclude(list, me);
          assert.isTrue(list.every((a: any) => a.type === "character"), "characters only");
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

        it("9.7 refused: more than the stack holds, or a recipient that isn't a player character", async function (this: any) {
          await testMessage("9.7", "refused");
          this.timeout(10000);
          const [gem] = await give(me, [gems(2)]);
          assert.isFalse(await send().item(gem, friend, 3), "too many");
          assert.isFalse(await send().item(gem, getToken(target2Name)!.document.actor), "an NPC");
          assert.equal(me.items.get(gem.id)?.system.quantity, 2, "kept");
          assert.lengthOf(onFriend(), 0);
        });
      });
    },
    { displayName: "Midi QOL World 9. Send Item Tests" }
  );
}
