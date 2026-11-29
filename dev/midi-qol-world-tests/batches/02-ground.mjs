import { MOD, api, doc, openApp, testMessage, until, wait } from '../helpers.mjs';

const PREFIX = 'World 2 ';
const PICK_UP = 'midi-qol-world.pickUp';
const TAKE = 'midi-qol-world.take';
const LOCK = 'midi-qol-world.container';

export function registerGroundTests(quench) {
    quench.registerBatch('quench.midi-qol-world.ground', (context) => {
        const { describe, it, before, after, afterEach, assert } = context;
        const cleanup = [];
        let me, savedCurrency, savedDragDrop;
        const grid = () => canvas.grid.size;
        const ground = () => api().ground;
        const offered = (target) => MidiQOL.interactions.available(me, target);
        const offer = (target, id) => offered(target).find(o => o.id === id);
        const mine = (name) => me.actor.items.find(i => i.name === `${PREFIX}${name}`);
        const worldItem = (name) => game.items.find(i => i.name === `${PREFIX}${name}`);
        const tileOf = (uuid) => fromUuidSync(uuid);

        /** Drops `item` one square east of actor1 (as the GM), the module's way (no Item Piles) */
        async function dropBeside(item, squares = 1) {
            const uuid = await ground().drop({ itemUuid: item.uuid, sceneId: canvas.scene.id, x: me.x + (squares + 0.5) * grid(), y: me.y + 0.5 * grid() });
            assert.ok(uuid, 'dropped');
            const tile = tileOf(uuid);
            cleanup.push(() => tile?.delete());
            await wait(200);
            return tile;
        }
        /** A world container with a gem and a rope inside and coins */
        async function chest(lock = {}) {
            const [box] = await Item.createDocuments([{ name: `${PREFIX}Chest`, type: 'container', system: { currency: { gp: 30 } },
                flags: { 'midi-qol': { interactable: { lock } } } }]);
            await Item.createDocuments([
                { name: `${PREFIX}Gem`, type: 'loot', system: { container: box.id } },
                { name: `${PREFIX}Rope`, type: 'equipment', system: { container: box.id } }]);
            cleanup.push(async () => { const left = game.items.filter(i => i.name.startsWith(PREFIX)).map(i => i.id); if (left.length) await Item.deleteDocuments(left); });
            return box;
        }

        describe('2. Items on the Ground Tests', function () {
            before(async function () {
                me = doc('actor1');
                savedCurrency = foundry.utils.deepClone(me.actor.system.currency);
                savedDragDrop = game.settings.get('midi-qol', 'DragDropTarget');
            });
            after(async function () {
                await game.settings.set('midi-qol', 'DragDropTarget', savedDragDrop);
                const folder = game.folders.find(f => f.getFlag(MOD, 'groundFolder'));
                if (folder && !folder.contents.length) await folder.delete();
            });
            afterEach(async function () {
                for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
                const taken = me.actor.items.filter(i => i.name.startsWith(PREFIX)).map(i => i.id);
                if (taken.length) await me.actor.deleteEmbeddedDocuments('Item', taken);
                await me.actor.update({ 'system.currency': savedCurrency });
                await wait(200);
            });

            it('2.1 a sidebar item dropped on the map: a copy in the world\'s Items (its folder) and a tile on its square pointing at it', async function () {
                await testMessage('2.1', 'drop a world item');
                this.timeout(20000);
                const [sword] = await Item.createDocuments([{ name: `${PREFIX}Sword`, type: 'weapon', system: { type: { value: 'martialM', baseItem: 'longsword' } } }]);
                cleanup.push(() => sword.delete());
                const tile = await dropBeside(sword);
                const placed = ground().groundItem(tile);
                assert.ok(placed, 'the tile points at a world item');
                assert.notEqual(placed.id, sword.id, 'a copy: the sidebar item stays');
                assert.ok(game.items.get(sword.id), 'the original kept');
                assert.isTrue(game.folders.get(placed.folder?.id)?.getFlag(MOD, 'groundFolder'), 'in the ground folder');
                assert.equal(tile.texture.src, placed.img, 'shows the item');
                assert.equal(tile.x, me.x + 1.5 * grid(), 'centred on its square');
                assert.equal(MidiQOL.interactions.targetKind(me, tile), 'midi-qol-world.ground');
            });

            it('2.2 dropped off a character: moved, not copied; picking it up (the object interaction) puts it back and removes the tile and world item', async function () {
                await testMessage('2.2', 'drop from an actor, pick up');
                this.timeout(20000);
                const [dagger] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Dagger`, type: 'weapon', system: { type: { value: 'simpleM', baseItem: 'dagger' }, equipped: true } }]);
                const tile = await dropBeside(dagger);
                assert.notOk(mine('Dagger'), 'off the character');
                assert.ok(worldItem('Dagger'), 'in the world');
                assert.ok(offer(tile, PICK_UP), 'Pick up offered');
                const result = await MidiQOL.interactions.run(PICK_UP, me, tile);
                assert.isTrue(result.done, result.reason);
                assert.ok(await until(() => mine('Dagger')), 'back on the character');
                assert.isFalse(mine('Dagger').system.equipped, 'not equipped');
                assert.ok(await until(() => !canvas.scene.tiles.get(tile.id) && !worldItem('Dagger')), 'the tile and world item gone');
            });

            it('2.3 a locked chest: its lock is on the item; picked (thieves\' tools), opened, and its contents and coins taken; Take only once open', async function () {
                await testMessage('2.3', 'a locked chest');
                this.timeout(40000);
                const box = await chest({ lockDC: 5, state: 'locked' });
                const tile = await dropBeside(box);
                const placed = ground().groundItem(tile);
                assert.equal(MidiQOL.interactions.locks.state(LOCK, tile), 'locked', 'locked: the item brought its lock');
                assert.notOk(offer(tile, TAKE), 'not open: no Take');
                assert.ok(offer(tile, `${LOCK}.pick`), 'Pick the lock offered');
                const [tools] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Thieves' Tools`, type: 'tool', system: { type: { value: '', baseItem: 'thief' }, ability: 'dex', proficient: 1 } }]);
                const random = CONFIG.Dice.randomUniform;
                CONFIG.Dice.randomUniform = () => 0.001;
                cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
                const fastForward = [...(MidiQOL.configSettings().gmAutoFastForward ?? [])];
                MidiQOL.configSettings().gmAutoFastForward = [...new Set([...fastForward, 'tool', 'skill', 'check'])];
                cleanup.push(() => { MidiQOL.configSettings().gmAutoFastForward = fastForward; });
                assert.isTrue((await MidiQOL.interactions.run(`${LOCK}.pick`, me, tile)).done, 'picked');
                assert.ok(await until(() => MidiQOL.interactions.locks.state(LOCK, tile) === 'closed'), 'unlocked');
                assert.isTrue((await MidiQOL.interactions.run(`${LOCK}.open`, me, tile)).done, 'opened');
                assert.ok(await until(() => offer(tile, TAKE)), 'open: Take offered');
                const gp = me.actor.system.currency.gp;
                const result = await MidiQOL.interactions.run(TAKE, me, tile, { items: 'all', currency: { gp: 10 } });
                assert.isTrue(result.done, result.reason);
                assert.ok(await until(() => mine('Gem') && mine('Rope')), 'the contents taken');
                assert.equal(me.actor.system.currency.gp, gp + 10, '10 gp taken');
                assert.equal(placed.system.currency.gp, 20, '20 gp left in the chest');
                assert.ok(canvas.scene.tiles.get(tile.id), 'the chest stays');
                await me.actor.deleteEmbeddedDocuments('Item', [tools.id]);
            });

            it('2.4 the drop handler: the module\'s only without Item Piles and off any token; deleting the tile deletes its item and contents', async function () {
                await testMessage('2.4', 'drop handler, cleanup');
                this.timeout(20000);
                await game.settings.set('midi-qol', 'DragDropTarget', false);
                const [torch] = await Item.createDocuments([{ name: `${PREFIX}Torch`, type: 'consumable' }]);
                cleanup.push(() => torch.delete());
                const point = { x: me.x + 3.5 * grid(), y: me.y + 0.5 * grid() };
                const tiles = () => canvas.scene.tiles.filter(t => ground().isGround(t) && ground().groundItem(t)?.name === `${PREFIX}Torch`);
                assert.isTrue(ground().onDropCanvasData(canvas, { type: 'Item', uuid: torch.uuid, ...point }, { itemPiles: true }), 'Item Piles active: left to it');
                assert.isTrue(ground().onDropCanvasData(canvas, { type: 'Item', uuid: torch.uuid, x: me.x + 10, y: me.y + 10 }, { itemPiles: false }), 'on a token: not ours');
                assert.isFalse(ground().onDropCanvasData(canvas, { type: 'Item', uuid: torch.uuid, ...point }, { itemPiles: false }), 'on the ground: ours');
                assert.ok(await until(() => tiles().length === 1), 'a tile');
                const [tile] = tiles();
                const placed = ground().groundItem(tile);
                await tile.delete();
                assert.ok(await until(() => !game.items.get(placed.id)), 'its item deleted with it');
            });

            it('2.5 a container\'s item sheet has its lock and trap parts in the details tab (GM)', async function () {
                await testMessage('2.5', 'container sheet');
                this.timeout(20000);
                const box = await chest({ lockDC: 12 });
                await box.sheet.render({ force: true });
                cleanup.push(() => box.sheet.close());
                await wait(800);
                box.sheet.changeTab?.('details', 'primary');
                await wait(300);
                const details = box.sheet.element.querySelector(".tab[data-tab='details']");
                const lock = details?.querySelector(`[data-midi-lock='${LOCK}']`);
                assert.ok(lock, 'the lock part');
                assert.equal(lock.querySelector("[name='flags.midi-qol.interactable.lock.lockDC']")?.value, '12');
                assert.ok(details.querySelector(`[data-midi-trap='${LOCK}']`), 'the trap part');
            });
        });
    }, { displayName: 'Midi QOL World 2. Items on the Ground Tests' });
}
