import { MOD, api, doc, globals, openApp, testMessage, until, wait, withSetting } from '../helpers.js';

const LOOT = 'midi-qol-world.loot';
const IN_SIGHT = 'midi-qol-world.lootInSight';
const PREFIX = 'World 1 ';

export function registerLootTests(quench: any) {
    quench.registerBatch('quench.midi-qol-world.loot', (context: any) => {
        const { game, canvas, ui, CONFIG, Item, MidiQOL, foundry, fromUuidSync } = globals();
        const { describe, it, before, after, beforeEach, afterEach, assert } = context;
        const cleanup: (() => any)[] = [];
        let me: any, saved: any;
        const grid = () => canvas.grid.size;
        const offered = (subject: any, target: any) => MidiQOL.genericActions.available(subject, target);
        const lootOffer = (subject: any, target: any) => offered(subject, target).find((o: any) => o.id === LOOT);

        /** A body: a new token of Orc2's (unlinked) actor, squares to the east of actor1, with things to take */
        async function body({ squares = 1, hp = 0, gp = 12, name = 'body' } = {}) {
            const orc = doc('Orc2');
            const data: any = orc.toObject();
            delete data._id;
            Object.assign(data, { name: `${PREFIX}${name}`, x: me.x + squares * grid(), y: me.y, hidden: false });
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
                saved = { loot: game.settings.get(MOD, 'loot'), inSight: game.settings.get(MOD, 'lootInSight'), provider: game.settings.get(MOD, 'lootProvider'), currency: foundry.utils.deepClone(me.actor.system.currency) };
            });
            after(async function (this: any) {
                await game.settings.set(MOD, 'loot', saved.loot);
                await game.settings.set(MOD, 'lootProvider', saved.provider);
                await game.settings.set(MOD, 'lootInSight', saved.inSight);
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
                const result = await MidiQOL.genericActions.run(LOOT, me, corpse, { items: 'all', currency: { gp: 5 } });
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
                const running = MidiQOL.genericActions.run(LOOT, me, corpse);
                const dialog = await until(() => openApp('.midi-qol-world-loot'));
                assert.ok(dialog, 'the loot window');
                const sword = corpse.actor.items.find((i: any) => i.name === `${PREFIX}Sword`);
                assert.notOk(dialog.element.querySelector(`input[name='item'][value='${corpse.actor.items.find((i: any) => i.name === `${PREFIX}Bite`).id}']`), 'no natural weapon listed');
                assert.notOk(dialog.element.querySelector("input[name='item']:checked"), 'nothing ticked to begin with');
                dialog.element.querySelector('[data-select="all"]').click();
                dialog.element.querySelector(`input[name='item'][value='${sword.id}']`).checked = false;
                dialog.element.querySelector('[data-action="take"]').click();
                assert.isTrue((await running).done);
                assert.ok(await until(() => mine('Bag')), 'the bag taken');
                assert.notOk(mine('Sword'), 'the unticked sword left');
                assert.isTrue(carries(corpse, 'Sword'));
            });

            it('1.4 with Item Piles: the body becomes a pile, Item Piles\' window opens for the looter, and a pile is a pile (no creature generic actions)', async function (this: any) {
                await testMessage('1.4', 'Item Piles provider');
                this.timeout(30000);
                if (!game.modules.get('item-piles')?.active) this.skip();
                await game.settings.set(MOD, 'lootProvider', 'auto');
                const corpse = await body();
                assert.equal(MidiQOL.services.activeProviderId(LOOT), 'midi-qol-world.itemPiles', 'Item Piles chosen automatically');
                const result = await MidiQOL.genericActions.run(LOOT, me, corpse);
                assert.isTrue(result.done, result.reason);
                assert.isTrue(game.itempiles.API.isValidItemPile(corpse), 'a pile now');
                const windows = () => [...Object.values(ui.windows), ...foundry.applications.instances.values()].filter((a: any) => /ItemPile/i.test(a.constructor.name) && a.rendered);
                assert.ok(await until(() => windows().length), 'Item Piles\' window');
                for (const app of windows()) await app.close();
                assert.equal(MidiQOL.genericActions.targetKind(me, corpse), 'midi-qol-world.pile');
                const creatureOnly = MidiQOL.genericActions.list().filter((i: any) => i.targets.includes('creature') && !i.targets.includes('midi-qol-world.pile')).map((i: any) => i.id);
                assert.notOk(offered(me, corpse).some((o: any) => creatureOnly.includes(o.id)), 'no creature generic actions against a pile');
                assert.ok(lootOffer(me, corpse), 'Loot still offered');
                // Up again: a creature once more, no longer a pile to loot
                await corpse.actor.update({ 'system.attributes.hp.value': 5 });
                assert.ok(await until(() => !game.itempiles.API.isValidItemPile(canvas.scene.tokens.get(corpse.id))), 'revived: not a pile');
                assert.notOk(lootOffer(me, corpse), 'Loot not offered on the living');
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

            /** Loot's range on the GM's row, for the test */
            async function lootRange(range: number) {
                const stored = game.settings.get('midi-qol', 'genericActionReach')?.[LOOT];
                await MidiQOL.genericActions.reach.set(LOOT, { range });
                cleanup.push(async () => { await MidiQOL.genericActions.reach.set(LOOT, null); if (stored) await MidiQOL.genericActions.reach.set(LOOT, stored); });
            }
            /** Loot in sight on, with the module's own window, Loot's range 30 feet */
            async function inSight() {
                await lootRange(30);
                await game.settings.set(MOD, 'loot', true);
                await game.settings.set(MOD, 'lootProvider', 'midi-qol-world.own');
                cleanup.push(await withSetting('lootInSight', true));
            }
            const sightOffer = (subject: any) => offered(subject, undefined).find((o: any) => o.id === IN_SIGHT);
            const bodies = () => api().loot.targetsInReach(me).map((t: any) => t.name).filter((n: string) => n.startsWith(PREFIX));

            it('1.6 Loot in sight: offered on the creature itself when something with loot is within Loot\'s range and sight; the targeted Loot stays', async function (this: any) {
                await testMessage('1.6', 'Loot in sight offered');
                this.timeout(20000);
                await game.settings.set(MOD, 'loot', true);
                await game.settings.set(MOD, 'lootProvider', 'midi-qol-world.own');
                const corpse = await body({ squares: 3 });
                cleanup.push(await withSetting('lootInSight', true));
                assert.notOk(sightOffer(me), 'beyond Loot\'s 5 feet: not offered');
                await lootRange(30);
                const offer = sightOffer(me);
                assert.ok(offer, 'offered once Loot\'s range covers it');
                assert.notOk(offer.reason, 'it can be done');
                assert.notOk(lootOffer(me, corpse)?.reason, 'the targeted Loot too, under the same range');
                // In a fight that has started it isn't offered (the targeted Loot is)
                const [fight] = await Combat.createDocuments([{ scene: canvas.scene.id, active: true }]);
                cleanup.push(() => game.combats.get(fight.id)?.delete());
                await fight.createEmbeddedDocuments('Combatant', [{ tokenId: me.id, sceneId: canvas.scene.id, actorId: me.actor.id }]);
                assert.ok(sightOffer(me), 'in the tracker, not started: offered');
                await fight.startCombat();
                assert.ok(await until(() => !sightOffer(me)), 'combat started: not offered');
                assert.ok(lootOffer(me, corpse), 'the targeted Loot still is');
                await fight.delete();
                assert.ok(await until(() => !!sightOffer(me)), 'the fight over: offered again');
                await game.settings.set(MOD, 'lootInSight', false);
                assert.notOk(sightOffer(me), 'the setting off: not offered');
                assert.ok(lootOffer(me, corpse), 'the setting off: the targeted Loot');
                await game.settings.set(MOD, 'lootInSight', true);
                await corpse.actor.deleteEmbeddedDocuments('Item', corpse.actor.items.filter((i: any) => i.type !== 'weapon' || i.system.type.value !== 'natural').map((i: any) => i.id));
                await corpse.update({ 'delta.system.currency.gp': 0 });
                assert.ok(await until(() => !sightOffer(me)), 'nothing to take: not offered');
                await game.settings.set(MOD, 'loot', false);
                assert.notOk(sightOffer(me), 'Looting off: not offered');
            });

            it('1.7 Loot in sight: defeated and unconscious creatures in range and sight are listed; a living one, a hidden one, one out of range and one behind a wall are not', async function (this: any) {
                await testMessage('1.7', 'who is listed');
                this.timeout(30000);
                await inSight();
                await body({ squares: 2, name: 'dead' });
                const asleep = await body({ squares: 3, hp: 7, name: 'asleep' });
                await body({ squares: 2, hp: 7, name: 'living' });
                const hidden = await body({ squares: 3, name: 'hidden' });
                await hidden.update({ hidden: true });
                assert.deepEqual(bodies(), [`${PREFIX}dead`], 'the defeated one only');
                await asleep.actor.toggleStatusEffect('unconscious', { active: true });
                assert.ok(await until(() => bodies().length === 2), 'the unconscious one too');
                assert.sameMembers(bodies(), [`${PREFIX}dead`, `${PREFIX}asleep`]);
                await body({ squares: 6, name: 'walled' });
                assert.ok(await until(() => bodies().includes(`${PREFIX}walled`)), 'in sight before the wall');
                const x = me.x + 5.5 * grid();
                const [wall] = await canvas.scene.createEmbeddedDocuments('Wall', [{ c: [x, me.y - 3 * grid(), x, me.y + 4 * grid()] }]);
                cleanup.push(() => wall.delete());
                assert.ok(await until(() => !bodies().includes(`${PREFIX}walled`)), 'not behind a wall');
                assert.sameMembers(bodies(), [`${PREFIX}dead`, `${PREFIX}asleep`]);
                await body({ squares: 8, name: 'beyond' });
                await wait(300);
                assert.notInclude(bodies(), `${PREFIX}beyond`, 'not beyond Loot\'s range');
                assert.ok(lootOffer(me, asleep), 'the targeted Loot is offered on an unconscious creature too');
                // One with nothing left is still listed (it reads as looted, not overlooked), after those with something
                const dead = canvas.scene.tokens.find((t: any) => t.name === `${PREFIX}dead`);
                await dead.actor.deleteEmbeddedDocuments('Item', dead.actor.items.filter((i: any) => i.type !== 'weapon' || i.system.type.value !== 'natural').map((i: any) => i.id));
                await dead.update({ 'delta.system.currency.gp': 0 });
                assert.ok(await until(() => bodies()[1] === `${PREFIX}dead`), 'the emptied one is listed, last');
                assert.deepEqual(bodies(), [`${PREFIX}asleep`, `${PREFIX}dead`]);
                assert.ok(sightOffer(me), 'still offered: one of them has something');
            });

            it('1.8 Loot in sight: everything asked for is taken from each body in range', async function (this: any) {
                await testMessage('1.8', 'taking from several');
                this.timeout(30000);
                await inSight();
                const near = await body({ squares: 2, gp: 4, name: 'near' });
                const far = await body({ squares: 4, gp: 6, name: 'far' });
                const gp = me.actor.system.currency.gp;
                const result = await MidiQOL.genericActions.run(IN_SIGHT, me, undefined, { items: 'all' });
                assert.isTrue(result.done, result.reason);
                assert.ok(await until(() => me.actor.items.filter((i: any) => i.name === `${PREFIX}Sword`).length === 2), 'both swords taken');
                assert.equal(me.actor.items.filter((i: any) => i.name === `${PREFIX}Gem`).length, 2, 'both gems, in their bags');
                assert.isFalse(carries(near, 'Sword') || carries(far, 'Sword'), 'gone from the bodies');
                assert.isTrue(carries(near, 'Bite') && carries(far, 'Bite'), 'natural weapons stay');
                assert.equal(me.actor.system.currency.gp, gp + 10, 'all the coins');
            });

            it('1.9 Loot in sight: one window, a part for each body; only what is ticked in each is taken', async function (this: any) {
                await testMessage('1.9', 'the window');
                this.timeout(30000);
                await inSight();
                const near = await body({ squares: 2, gp: 4, name: 'near' });
                const far = await body({ squares: 4, gp: 6, name: 'far' });
                const gp = me.actor.system.currency.gp;
                const drawn = () => (globalThis as any).canvas.controls.children.length;
                const before = drawn();
                const running = MidiQOL.genericActions.run(IN_SIGHT, me);
                const dialog = await until(() => openApp('.midi-qol-world-loot'));
                assert.ok(dialog, 'the loot window');
                assert.equal(drawn(), before + 1, 'the bodies are ringed while the window is open');
                const parts = [...dialog.element.querySelectorAll('.midi-qol-world-loot-source')];
                const part = (token: any) => parts.find((p: any) => p.querySelector('legend')?.textContent === token.name) as any;
                assert.ok(part(near) && part(far), 'a part for each body, under its name');
                const item = (token: any, name: string) => token.actor.items.find((i: any) => i.name === `${PREFIX}${name}`);
                assert.notOk(part(near).querySelector(`input[name='item'][value='${item(near, 'Bite').id}']`), 'no natural weapon listed');
                assert.equal(part(far).querySelector("input[name='coin.gp']").value, '0', 'no coins to begin with');
                dialog.element.querySelector('[data-select="all"]').click();
                dialog.element.querySelector('[data-select="none"]').click();
                assert.notOk(dialog.element.querySelector("input[name='item']:checked"), 'none: nothing ticked');
                dialog.element.querySelector('[data-select="all"]').click();
                assert.equal(part(near).querySelector("input[name='coin.gp']").value, '4', 'all: every coin');
                part(near).querySelector(`input[name='item'][value='${item(near, 'Sword').id}']`).checked = false;
                part(far).querySelector(`input[name='item'][value='${item(far, 'Bag').id}']`).checked = false;
                part(far).querySelector("input[name='coin.gp']").value = 1;
                dialog.element.querySelector('[data-action="take"]').click();
                assert.isTrue((await running).done);
                assert.equal(drawn(), before, 'the rings go with the window');
                assert.ok(await until(() => mine('Bag') && mine('Sword')), 'a bag and a sword taken');
                assert.isTrue(carries(near, 'Sword') && !carries(near, 'Bag'), 'near: the bag taken, the sword left');
                assert.isTrue(carries(far, 'Bag') && !carries(far, 'Sword'), 'far: the sword taken, the bag left');
                assert.equal(me.actor.system.currency.gp, gp + 5, '4 gp from one, 1 from the other');
            });

            /** A group with actor1 in it, and one without */
            async function groups() {
                const { Actor } = globals();
                const made = await Actor.createDocuments([
                    { name: `${PREFIX}party`, type: 'group', system: { members: [{ actor: me.actor.id }] } },
                    { name: `${PREFIX}others`, type: 'group' }
                ]);
                cleanup.push(() => Actor.deleteDocuments(made.map((a: any) => a.id)));
                return { party: made.find((a: any) => a.name === `${PREFIX}party`), others: made.find((a: any) => a.name === `${PREFIX}others`) };
            }
            const has = (actor: any, name: string) => !!actor.items.find((i: any) => i.name === `${PREFIX}${name}`);

            it('1.10 the loot can go to a group the looter is in: its inventory gets the items and coins; a group it is not in gets nothing', async function (this: any) {
                await testMessage('1.10', 'looting to the group');
                this.timeout(30000);
                await game.settings.set(MOD, 'loot', true);
                await game.settings.set(MOD, 'lootProvider', 'midi-qol-world.own');
                const { party, others } = await groups();
                assert.sameMembers(api().loot.destinations(me.actor), [me.actor, party], 'the looter and its group');
                const corpse = await body();
                const gp = me.actor.system.currency.gp;
                await MidiQOL.genericActions.run(LOOT, me, corpse, { items: 'all', to: others.uuid });
                await wait(500);
                assert.isTrue(carries(corpse, 'Sword') && !has(others, 'Sword') && !mine('Sword'), 'not to a group the looter is not in');
                const result = await MidiQOL.genericActions.run(LOOT, me, corpse, { items: 'all', currency: { gp: 5 }, to: party.uuid });
                assert.isTrue(result.done, result.reason);
                assert.ok(await until(() => has(party, 'Sword') && has(party, 'Bag') && has(party, 'Gem')), 'sword, bag and gem in the group\'s inventory');
                assert.notOk(mine('Sword') || mine('Bag'), 'not on the looter');
                assert.equal(party.system.currency.gp, 5, '5 gp to the group');
                assert.equal(me.actor.system.currency.gp, gp, 'none to the looter');
                const line = game.messages.contents.at(-1).content;
                assert.include(line, party.name, 'the chat line names the group');
            });

            it('1.11 the windows ask who gets it when the looter is in a group (the looter by default); Loot in sight sends every body\'s to the one chosen', async function (this: any) {
                await testMessage('1.11', 'choosing who gets it');
                this.timeout(30000);
                await game.settings.set(MOD, 'loot', true);
                await game.settings.set(MOD, 'lootProvider', 'midi-qol-world.own');
                const corpse = await body();
                let running = MidiQOL.genericActions.run(LOOT, me, corpse);
                let dialog = await until(() => openApp('.midi-qol-world-loot'));
                assert.notOk(dialog.element.querySelector("select[name='to']"), 'in no group: not asked');
                dialog.element.querySelector('[data-select="all"]').click();
                dialog.element.querySelector('[data-action="take"]').click();
                assert.isTrue((await running).done);
                assert.ok(await until(() => mine('Sword')), 'to the looter');
                await corpse.delete();
                const { party } = await groups();
                await inSight();
                await body({ squares: 2, gp: 4, name: 'near' });
                await body({ squares: 4, gp: 6, name: 'far' });
                running = MidiQOL.genericActions.run(IN_SIGHT, me);
                dialog = await until(() => openApp('.midi-qol-world-loot'));
                const select = dialog.element.querySelector("select[name='to']");
                assert.ok(select, 'asked who gets it');
                assert.deepEqual([...select.options].map((o: any) => o.value), [me.actor.uuid, party.uuid], 'the looter first, then its group');
                select.value = party.uuid;
                dialog.element.querySelector('[data-select="all"]').click();
                dialog.element.querySelector('[data-action="take"]').click();
                assert.isTrue((await running).done);
                assert.ok(await until(() => party.items.filter((i: any) => i.name === `${PREFIX}Sword`).length === 2), 'both swords in the group\'s inventory');
                assert.equal(party.system.currency.gp, 10, 'both bodies\' coins');
                assert.equal(me.actor.items.filter((i: any) => i.name === `${PREFIX}Sword`).length, 1, 'nothing more on the looter');
            });

            it('1.13 two takes from one body at once: each thing is taken once, and the one who came second is told nothing is left', async function (this: any) {
                await testMessage('1.13', 'two takes at once');
                this.timeout(30000);
                await game.settings.set(MOD, 'loot', true);
                await game.settings.set(MOD, 'lootProvider', 'midi-qol-world.own');
                const corpse = await body();
                const gp = me.actor.system.currency.gp;
                const results = await Promise.all([
                    MidiQOL.genericActions.run(LOOT, me, corpse, { items: 'all' }),
                    MidiQOL.genericActions.run(LOOT, me, corpse, { items: 'all' })
                ]);
                await wait(500);
                const count = (name: string) => me.actor.items.filter((i: any) => i.name === `${PREFIX}${name}`).length;
                assert.deepEqual([count('Sword'), count('Bag'), count('Gem')], [1, 1, 1], 'one sword, one bag, one gem: nothing taken twice');
                assert.equal(me.actor.system.currency.gp, gp + 12, 'the 12 gp taken once');
                assert.equal(corpse.actor.system.currency.gp, 0, 'none left on the body');
                assert.equal(results.filter((r: any) => r.done).length, 1, 'one take done, the other not (nothing was left)');
            });

            it('1.14 the open window follows the body: what someone else takes goes from it, coins drop to what is left, other ticks stay', async function (this: any) {
                await testMessage('1.14', 'the open window follows the body');
                this.timeout(30000);
                await game.settings.set(MOD, 'loot', true);
                await game.settings.set(MOD, 'lootProvider', 'midi-qol-world.own');
                const corpse = await body();
                const running = MidiQOL.genericActions.run(LOOT, me, corpse);
                const dialog = await until(() => openApp('.midi-qol-world-loot'));
                assert.ok(dialog, 'the loot window');
                const id = (name: string) => corpse.actor.items.find((i: any) => i.name === `${PREFIX}${name}`)?.id;
                const [swordId, bagId] = [id('Sword'), id('Bag')];
                const row = (itemId: string) => dialog.element.querySelector(`input[name='item'][value='${itemId}']`);
                const gold = () => dialog.element.querySelector("input[name='coin.gp']");
                row(bagId).checked = true;
                gold().value = '10';
                // Someone else takes the sword and 8 of the 12 gp (put back as they were afterwards)
                const other = doc('actor2').actor;
                const theirGold = other.system.currency.gp;
                cleanup.push(async () => {
                    const theirs = other.items.filter((i: any) => i.name.startsWith(PREFIX)).map((i: any) => i.id);
                    if (theirs.length) await other.deleteEmbeddedDocuments('Item', theirs);
                    await other.update({ 'system.currency.gp': theirGold });
                });
                await api().loot.take({ subjectUuid: doc('actor2').uuid, targetUuid: corpse.uuid, itemIds: [swordId], currency: { gp: 8 } });
                assert.ok(await until(() => !row(swordId)), 'the sword\'s row is gone');
                assert.ok(await until(() => gold().max === '4'), 'the gold is down to the 4 left');
                assert.equal(gold().value, '4', 'the amount asked for is capped at what is left');
                assert.isTrue(row(bagId).checked, 'the bag is still ticked');
                dialog.element.querySelector('[data-action="take"]').click();
                assert.isTrue((await running).done);
                assert.ok(await until(() => mine('Bag')), 'the bag taken');
                assert.equal(corpse.actor.system.currency.gp, 0, 'the last 4 gp taken');
            });

            it('1.12 Generic action reach in the module\'s settings: its generic actions\' rows (lock actions one per group), saved to midi\'s rule; a row put back to its default is no longer stored', async function (this: any) {
                await testMessage('1.12', 'Generic action reach window');
                this.timeout(30000);
                const stored = () => game.settings.get('midi-qol', 'genericActionReach') ?? {};
                const was = foundry.utils.deepClone(stored());
                cleanup.push(() => game.settings.set('midi-qol', 'genericActionReach', was));
                const Menu = game.settings.menus.get(`${MOD}.reach`)?.type;
                assert.ok(Menu, 'the settings menu');
                const open = async () => { const app = new Menu(); await app.render({ force: true }); cleanup.push(() => app.close()); return app; };
                let app = await open();
                const rows = (a: any) => [...a.element.querySelectorAll('tbody tr')];
                const row = (a: any, id: string) => rows(a).find((r: any) => r.querySelector("input[type='hidden']").value === id) as any;
                const ids = rows(app).map((r: any) => r.querySelector("input[type='hidden']").value);
                assert.include(ids, LOOT, 'Loot');
                assert.notInclude(ids, IN_SIGHT, 'not Loot in sight: it follows Loot');
                assert.isTrue(ids.every((id: string) => id.startsWith(`${MOD}.`)), 'only this module\'s');
                assert.equal(ids.filter((id: string) => /\.pick$/.test(id)).length, 1, 'one row for Pick a lock, whatever holds the lock');
                const loot = row(app, LOOT);
                assert.equal(loot.querySelector('select').value, 'feet');
                loot.querySelector("input[type='number']").value = 30;
                app.element.requestSubmit();
                assert.ok(await until(() => MidiQOL.genericActions.reach.rule(LOOT).range === 30), 'Loot reaches 30 feet');
                assert.isTrue(MidiQOL.genericActions.reach.rule(LOOT).sight, 'still needs sight');
                app = await open();
                assert.equal(row(app, LOOT).querySelector("input[type='number']").value, '30', 'shown when reopened');
                row(app, LOOT).querySelector("input[type='number']").value = 0;
                app.element.requestSubmit();
                assert.ok(await until(() => MidiQOL.genericActions.reach.rule(LOOT).range === 'any'), '0 feet: no limit');
                app = await open();
                assert.equal(row(app, LOOT).querySelector('select').value, 'any', 'shown as any distance');
                row(app, LOOT).querySelector('select').value = 'feet';
                row(app, LOOT).querySelector("input[type='number']").value = 5;
                app.element.requestSubmit();
                assert.ok(await until(() => !(LOOT in stored())), 'back at its default: not stored');
            });
        });
    }, { displayName: 'Midi QOL World 1. Loot Tests' });
}
