import { MOD, api, doc, globals, openApp, testMessage, until, wait } from '../helpers.js';

const LOOT = 'midi-qol-world.loot';
const PREFIX = 'World 1 ';

export function registerLootTests(quench: any) {
    quench.registerBatch('quench.midi-qol-world.loot', (context: any) => {
        const { game, canvas, ui, CONFIG, Item, MidiQOL, foundry, fromUuidSync } = globals();
        const { describe, it, before, after, beforeEach, afterEach, assert } = context;
        const cleanup: (() => any)[] = [];
        let me: any, saved: any;
        const grid = () => canvas.grid.size;
        const offered = (subject: any, target: any) => MidiQOL.interactions.available(subject, target);
        const lootOffer = (subject: any, target: any) => offered(subject, target).find((o: any) => o.id === LOOT);

        /** A body: a new token of Orc2's (unlinked) actor, squares to the east of actor1, with things to take */
        async function body({ squares = 1, hp = 0, gp = 12 } = {}) {
            const orc = doc('Orc2');
            const data: any = orc.toObject();
            delete data._id;
            Object.assign(data, { name: `${PREFIX}body`, x: me.x + squares * grid(), y: me.y, hidden: false });
            foundry.utils.setProperty(data, 'delta.system.attributes.hp.value', hp);
            foundry.utils.setProperty(data, 'delta.system.currency', { pp: 0, gp, ep: 0, sp: 0, cp: 0 });
            const [token] = await canvas.scene.createEmbeddedDocuments('Token', [data]);
            cleanup.push(() => token.delete());
            const [bag] = await token.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Bag`, type: 'container' }]);
            await token.actor.createEmbeddedDocuments('Item', [
                { name: `${PREFIX}Sword`, type: 'weapon', system: { type: { value: 'martialM', baseItem: 'longsword' }, equipped: true } },
                { name: `${PREFIX}Gem`, type: 'loot', system: { container: bag.id } },
                { name: `${PREFIX}Bite`, type: 'weapon', system: { type: { value: 'natural' } } }
            ]);
            await wait(300);
            return token;
        }
        const mine = (name: any) => me.actor.items.find((i: any) => i.name === `${PREFIX}${name}`);
        const carries = (token: any, name: any) => !!token.actor.items.find((i: any) => i.name === `${PREFIX}${name}`);

        describe('1. Loot Tests', function (this: any) {
            before(function (this: any) {
                me = doc('actor1');
                saved = { loot: game.settings.get(MOD, 'loot'), provider: game.settings.get(MOD, 'lootProvider'), currency: foundry.utils.deepClone(me.actor.system.currency) };
            });
            after(async function (this: any) {
                await game.settings.set(MOD, 'loot', saved.loot);
                await game.settings.set(MOD, 'lootProvider', saved.provider);
            });
            /** actor1's items before each test: anything a test leaves on it (the body's own Greataxe, Javelin and Hide Armor taken with "all") goes after it */
            let held: Set<string> = new Set();
            beforeEach(function (this: any) { held = new Set(me.actor.items.map((i: any) => i.id)); });
            afterEach(async function (this: any) {
                for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
                const taken = me.actor.items.filter((i: any) => i.name.startsWith(PREFIX) || !held.has(i.id)).map((i: any) => i.id);
                if (taken.length) await me.actor.deleteEmbeddedDocuments('Item', taken);
                await me.actor.update({ 'system.currency': saved.currency });
                await wait(200);
            });

            it('1.1 Loot is offered for a defeated creature, not a living one; out of reach it is refused with the reason', async function (this: any) {
                await testMessage('1.1', 'offered when defeated, held to reach');
                this.timeout(20000);
                await game.settings.set(MOD, 'loot', true);
                const living = await body({ hp: 7 });
                assert.notOk(lootOffer(me, living), 'not for a living creature');
                await living.update({ 'delta.system.attributes.hp.value': 0 });
                const offer = lootOffer(me, living);
                assert.ok(offer, 'offered once at 0 hit points');
                assert.notOk(offer.reason, 'adjacent: it can be done');
                const far = await body({ squares: 5 });
                assert.match(lootOffer(me, far)?.reason ?? '', /range|reach|ft|feet/i, 'too far: the reach reason');
                await game.settings.set(MOD, 'loot', false);
                assert.notOk(lootOffer(me, living), 'the setting off: not offered');
            });

            it('1.2 the module\'s own looting: the chosen items move with a container\'s contents, natural weapons stay, coins as asked', async function (this: any) {
                await testMessage('1.2', 'own provider');
                this.timeout(20000);
                await game.settings.set(MOD, 'loot', true);
                await game.settings.set(MOD, 'lootProvider', 'midi-qol-world.own');
                const corpse = await body();
                const gp = me.actor.system.currency.gp;
                const result = await MidiQOL.interactions.run(LOOT, me, corpse, { items: 'all', currency: { gp: 5 } });
                assert.isTrue(result.done, result.reason);
                assert.ok(await until(() => mine('Sword') && mine('Bag') && mine('Gem')), 'sword, bag and gem taken');
                assert.equal(mine('Gem').system.container, mine('Bag').id, 'the gem still in the bag');
                assert.isFalse(mine('Sword').system.equipped, 'not equipped');
                assert.isFalse(carries(corpse, 'Sword') || carries(corpse, 'Bag') || carries(corpse, 'Gem'), 'gone from the body');
                assert.isTrue(carries(corpse, 'Bite'), 'a natural weapon stays');
                assert.equal(me.actor.system.currency.gp, gp + 5, '5 gp taken');
                assert.equal(corpse.actor.system.currency.gp, 7, '7 left');
            });

            it('1.3 the module\'s own window: only what is ticked is taken', async function (this: any) {
                await testMessage('1.3', 'own window');
                this.timeout(20000);
                await game.settings.set(MOD, 'lootProvider', 'midi-qol-world.own');
                const corpse = await body();
                const running = MidiQOL.interactions.run(LOOT, me, corpse);
                const dialog = await until(() => openApp('.midi-qol-world-loot'));
                assert.ok(dialog, 'the loot window');
                const sword = corpse.actor.items.find((i: any) => i.name === `${PREFIX}Sword`);
                assert.notOk(dialog.element.querySelector(`input[name='item'][value='${corpse.actor.items.find((i: any) => i.name === `${PREFIX}Bite`).id}']`), 'no natural weapon listed');
                dialog.element.querySelector(`input[name='item'][value='${sword.id}']`).checked = false;
                dialog.element.querySelector('[data-action="take"]').click();
                assert.isTrue((await running).done);
                assert.ok(await until(() => mine('Bag')), 'the bag taken');
                assert.notOk(mine('Sword'), 'the unticked sword left');
                assert.isTrue(carries(corpse, 'Sword'));
            });

            it('1.4 with Item Piles: the body becomes a pile, Item Piles\' window opens for the looter, and a pile is a pile (no creature interactions)', async function (this: any) {
                await testMessage('1.4', 'Item Piles provider');
                this.timeout(30000);
                if (!game.modules.get('item-piles')?.active) this.skip();
                await game.settings.set(MOD, 'lootProvider', 'auto');
                const corpse = await body();
                assert.equal(MidiQOL.services.activeProviderId(LOOT), 'midi-qol-world.itemPiles', 'Item Piles chosen automatically');
                const result = await MidiQOL.interactions.run(LOOT, me, corpse);
                assert.isTrue(result.done, result.reason);
                assert.isTrue(game.itempiles.API.isValidItemPile(corpse), 'a pile now');
                const windows = () => [...Object.values(ui.windows), ...foundry.applications.instances.values()].filter((a: any) => /ItemPile/i.test(a.constructor.name) && a.rendered);
                assert.ok(await until(() => windows().length), 'Item Piles\' window');
                for (const app of windows()) await app.close();
                assert.equal(MidiQOL.interactions.targetKind(me, corpse), 'midi-qol-world.pile');
                const creatureOnly = MidiQOL.interactions.list().filter((i: any) => i.targets.includes('creature') && !i.targets.includes('midi-qol-world.pile')).map((i: any) => i.id);
                assert.notOk(offered(me, corpse).some((o: any) => creatureOnly.includes(o.id)), 'no creature interactions against a pile');
                assert.ok(lootOffer(me, corpse), 'Loot still offered');
            });

            it('1.5 a player\'s click on a pile goes through Loot (refused for Item Piles); the GM\'s is Item Piles\' own', async function (this: any) {
                await testMessage('1.5', 'Item Piles clicks');
                this.timeout(30000);
                if (!game.modules.get('item-piles')?.active) this.skip();
                await game.settings.set(MOD, 'lootProvider', 'auto');
                const corpse = await body({ squares: 5 });
                await game.itempiles.API.turnTokensIntoItemPiles([corpse]);
                const pile = await until(() => game.itempiles.API.isValidItemPile(canvas.scene.tokens.get(corpse.id)) && canvas.scene.tokens.get(corpse.id));
                assert.isTrue(api().itemPiles.onPreClickPile(pile, me.actor, { isGM: true }), 'the GM: Item Piles\' own');
                const warned: string[] = [];
                const warn = ui.notifications.warn;
                ui.notifications.warn = (message: any, ...rest: any[]) => { warned.push(String(message)); return warn.call(ui.notifications, message, ...rest); };
                cleanup.push(() => { ui.notifications.warn = warn; });
                assert.isFalse(api().itemPiles.onPreClickPile(pile, me.actor, { isGM: false }), 'a player: refused for Item Piles');
                assert.ok(await until(() => warned.some((m: any) => /range|reach|ft|feet/i.test(m))), `Loot refused out of reach (${warned.join(' | ')})`);
            });
        });
    }, { displayName: 'Midi QOL World 1. Loot Tests' });
}
