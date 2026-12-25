import { MOD, api, doc, globals, openApp, testMessage, until, wait, settingsFor, player2, playerDo, withSetting } from '../helpers.js';

const PREFIX = 'World 2 ';
const PICK_UP = 'midi-qol-world.pickUp';
const TAKE = 'midi-qol-world.take';
const LOCK = 'midi-qol-world.container';
const CARRIED = 'midi-qol-world.carriedContainer';

export function registerGroundTests(quench: any) {
    quench.registerBatch('quench.midi-qol-world.ground', (context: any) => {
        const { game, canvas, ui, CONFIG, Item, MidiQOL, foundry, fromUuidSync } = globals();
        const { describe, it, before, after, beforeEach, afterEach, assert } = context;
        const cleanup: (() => any)[] = [];
        let me: any, savedCurrency: any, savedDragDrop: any;
        const grid = () => canvas.grid.size;
        const ground = () => api().ground;
        const offered = (target: any) => MidiQOL.genericActions.available(me, target);
        const offer = (target: any, id: any) => offered(target).find((o: any) => o.id === id);
        const mine = (name: any) => me.actor.items.find((i: any) => i.name === `${PREFIX}${name}`);
        const worldItem = (name: any) => game.items.find((i: any) => i.name === `${PREFIX}${name}`);
        const tileOf = (uuid: any) => fromUuidSync(uuid);

        /** Drops `item` one square east of actor1 (as the GM), the module's way (no Item Piles) */
        async function dropBeside(item: any, squares = 1) {
            const uuid = await ground().drop({ itemUuid: item.uuid, sceneId: canvas.scene.id, x: me.x + (squares + 0.5) * grid(), y: me.y + 0.5 * grid() });
            assert.ok(uuid, 'dropped');
            const tile = tileOf(uuid);
            // Deleting the tile deletes its item (the module's hook): wait for that before the items' own cleanup
            cleanup.push(async () => { await tile?.delete(); await wait(300); });
            await wait(200);
            return tile;
        }
        /** A world container with a gem and a rope inside and coins */
        async function chest(lock = {}) {
            const [box] = await Item.createDocuments([{ name: `${PREFIX}Chest`, type: 'container', system: { currency: { gp: 30 } },
                flags: { 'midi-qol-world': { interactable: { lock } } } }]);
            await Item.createDocuments([
                { name: `${PREFIX}Gem`, type: 'loot', system: { container: box.id } },
                { name: `${PREFIX}Rope`, type: 'equipment', system: { container: box.id } }]);
            cleanup.push(async () => { const left = game.items.filter((i: any) => i.name.startsWith(PREFIX)).map((i: any) => i.id); if (left.length) await Item.deleteDocuments(left); });
            return box;
        }

        /** A container actor1 carries, a gem and a rope in it, 30 gp */
        async function carriedChest(lock = {}) {
            const [box] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Strongbox`, type: 'container', system: { currency: { gp: 30 } },
                flags: { 'midi-qol-world': { interactable: { lock } } } }]);
            await me.actor.createEmbeddedDocuments('Item', [
                { name: `${PREFIX}Gem`, type: 'loot', system: { container: box.id } },
                { name: `${PREFIX}Rope`, type: 'equipment', system: { container: box.id } }]);
            return box;
        }
        describe('2. Items on the Ground Tests', function (this: any) {
            before(async function (this: any) {
                me = doc('actor1');
                savedCurrency = foundry.utils.deepClone(me.actor.system.currency);
                savedDragDrop = game.settings.get('midi-qol', 'DragDropTarget');
            });
            after(async function (this: any) {
                await game.settings.set('midi-qol', 'DragDropTarget', savedDragDrop);
                const folder = game.folders.find((f: any) => f.getFlag(MOD, 'groundFolder'));
                if (folder && !folder.contents.length) await folder.delete();
            });
            /** actor1's items before each test: anything a test leaves on it goes after it */
            let held: Set<string> = new Set();
            beforeEach(function (this: any) { held = new Set(me.actor.items.map((i: any) => i.id)); });
            afterEach(async function (this: any) {
                this.timeout(15000);
                for (const undo of cleanup.splice(0).reverse()) { try { await undo(); } catch { /* gone */ } }
                const taken = me.actor.items.filter((i: any) => i.name.startsWith(PREFIX) || !held.has(i.id)).map((i: any) => i.id);
                if (taken.length) await me.actor.deleteEmbeddedDocuments('Item', taken);
                await me.actor.update({ 'system.currency': savedCurrency });
                await wait(200);
            });

            it('2.1 a sidebar item dropped on the map: a copy in the world\'s Items (its folder) and a tile on its square pointing at it', async function (this: any) {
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
                assert.equal(MidiQOL.genericActions.targetKind(me, tile), 'midi-qol-world.ground');
            });

            it('2.2 dropped off a character: moved, not copied; picking it up (the object interaction) puts it back and removes the tile and world item', async function (this: any) {
                await testMessage('2.2', 'drop from an actor, pick up');
                this.timeout(20000);
                const [dagger] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Dagger`, type: 'weapon', system: { type: { value: 'simpleM', baseItem: 'dagger' }, equipped: true } }]);
                const tile = await dropBeside(dagger);
                assert.notOk(mine('Dagger'), 'off the character');
                assert.ok(worldItem('Dagger'), 'in the world');
                assert.ok(offer(tile, PICK_UP), 'Pick up offered');
                const result = await MidiQOL.genericActions.run(PICK_UP, me, tile);
                assert.isTrue(result.done, result.reason);
                assert.ok(await until(() => mine('Dagger')), 'back on the character');
                assert.isFalse(mine('Dagger').system.equipped, 'not equipped');
                assert.ok(await until(() => !canvas.scene.tiles.get(tile.id) && !worldItem('Dagger')), 'the tile and world item gone');
            });

            it('2.3 a locked chest: its lock is on the item; picked (thieves\' tools), opened, and its contents and coins taken; Take only once open', async function (this: any) {
                await testMessage('2.3', 'a locked chest');
                this.timeout(40000);
                const box = await chest({ lockDC: 5, state: 'locked' });
                const tile = await dropBeside(box);
                const placed = ground().groundItem(tile);
                assert.equal(api().locks.state(LOCK, tile), 'locked', 'locked: the item brought its lock');
                assert.notOk(offer(tile, TAKE), 'not open: no Take');
                assert.ok(offer(tile, `${LOCK}.pick`), 'Pick the lock offered');
                const [tools] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Thieves' Tools`, type: 'tool', system: { type: { value: '', baseItem: 'thief' }, ability: 'dex', proficient: 1 } }]);
                const random = CONFIG.Dice.randomUniform;
                CONFIG.Dice.randomUniform = () => 0.001;
                cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
                const fastForward = [...(MidiQOL.configSettings().gmAutoFastForward ?? [])];
                MidiQOL.configSettings().gmAutoFastForward = [...new Set([...fastForward, 'tool', 'skill', 'check'])];
                cleanup.push(() => { MidiQOL.configSettings().gmAutoFastForward = fastForward; });
                assert.isTrue((await MidiQOL.genericActions.run(`${LOCK}.pick`, me, tile)).done, 'picked');
                assert.ok(await until(() => api().locks.state(LOCK, tile) === 'closed'), 'unlocked');
                assert.isTrue((await MidiQOL.genericActions.run(`${LOCK}.open`, me, tile)).done, 'opened');
                assert.ok(await until(() => offer(tile, TAKE)), 'open: Take offered');
                const gp = me.actor.system.currency.gp;
                const result = await MidiQOL.genericActions.run(TAKE, me, tile, { items: 'all', currency: { gp: 10 } });
                assert.isTrue(result.done, result.reason);
                assert.ok(await until(() => mine('Gem') && mine('Rope')), 'the contents taken');
                assert.equal(me.actor.system.currency.gp, gp + 10, '10 gp taken');
                assert.equal(placed.system.currency.gp, 20, '20 gp left in the chest');
                assert.ok(canvas.scene.tiles.get(tile.id), 'the chest stays');
                await me.actor.deleteEmbeddedDocuments('Item', [tools.id]);
            });

            it('2.4 the drop handler: the module\'s only without Item Piles and off any token; deleting the tile deletes its item and contents', async function (this: any) {
                await testMessage('2.4', 'drop handler, cleanup');
                this.timeout(20000);
                await game.settings.set('midi-qol', 'DragDropTarget', false);
                const [torch] = await Item.createDocuments([{ name: `${PREFIX}Torch`, type: 'consumable' }]);
                cleanup.push(() => torch.delete());
                const point = { x: me.x + 3.5 * grid(), y: me.y + 0.5 * grid() };
                const tiles = () => canvas.scene.tiles.filter((t: any) => ground().isGround(t) && ground().groundItem(t)?.name === `${PREFIX}Torch`);
                assert.isTrue(ground().onDropCanvasData(canvas, { type: 'Item', uuid: torch.uuid, ...point }, { itemPiles: true }), 'Item Piles active: left to it');
                assert.isTrue(ground().onDropCanvasData(canvas, { type: 'Item', uuid: torch.uuid, x: me.x + 10, y: me.y + 10 }, { itemPiles: false }), 'on a token: not ours');
                assert.isFalse(ground().onDropCanvasData(canvas, { type: 'Item', uuid: torch.uuid, ...point }, { itemPiles: false }), 'on the ground: ours');
                assert.ok(await until(() => tiles().length === 1), 'a tile');
                const [tile] = tiles();
                const placed = ground().groundItem(tile);
                await tile.delete();
                assert.ok(await until(() => !game.items.get(placed.id)), 'its item deleted with it');
            });

            it('2.5 a container\'s item sheet has the Midi QOL settings button in its Midi rules tab, opening its lock and trap parts (GM)', async function (this: any) {
                await testMessage('2.5', 'container sheet');
                this.timeout(20000);
                const box = await chest({ lockDC: 12 });
                await box.sheet.render({ force: true });
                cleanup.push(() => box.sheet.close());
                await wait(800);
                const tab = box.sheet.element.querySelector(".tab[data-tab='midiRules']");
                const button = tab?.querySelector('[data-midi-object-settings] button');
                assert.ok(button, 'the Midi QOL settings button in the Midi rules tab');
                button.click();
                cleanup.push(() => settingsFor(box).close());
                assert.ok(await until(() => settingsFor(box).element?.querySelector(`[data-midi-lock='${LOCK}']`)), 'its settings open');
                const lock = settingsFor(box).element.querySelector(`[data-midi-lock='${LOCK}']`);
                assert.equal(lock.querySelector("[name='flags.midi-qol-world.interactable.lock.lockDC']")?.value, '12');
                assert.ok(settingsFor(box).element.querySelector(`[data-midi-trap='${LOCK}']`), 'the trap part');
            });

            it('2.6 dropping a shield: offered for an equipped shield; it goes on the ground on a square beside the creature (an Item Piles pile, or the module\'s ground item without Item Piles\' dropping) and out of its inventory; Utilize, or the object interaction with the house rule', async function (this: any) {
                await testMessage('2.6', 'drop shield');
                this.timeout(30000);
                const DROP = 'midi-qol-world.dropShield';
                const giveShield = async () => {
                    const [shield] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Shield`, type: 'equipment', system: { type: { value: 'shield' }, equipped: true, armor: { value: 2 } } }]);
                    return shield;
                };
                const shield = await giveShield();
                const offers = () => offered(me).filter((o: any) => o.id.startsWith(DROP));
                assert.deepEqual(offers().map((o: any) => o.label), [`Drop ${PREFIX}Shield`], 'offered for the equipped shield');
                const pilesBefore = new Set(canvas.scene.tokens.map((t: any) => t.id));
                const itemPiles = game.modules.get('item-piles')?.active && game.settings.get('item-piles', 'enableDroppingItems');
                const result = await MidiQOL.genericActions.run(`${DROP}#${shield.id}`, me, me);
                assert.isTrue(result.done, result.reason);
                assert.notOk(mine('Shield'), 'out of its inventory');
                if (itemPiles) {
                    const pile = canvas.scene.tokens.find((t: any) => !pilesBefore.has(t.id));
                    assert.ok(pile, 'an Item Piles pile');
                    cleanup.push(() => pile.delete());
                    await until(() => pile.actor?.items.size, { timeout: 5000 });
                    assert.deepEqual(pile.actor.items.map((i: any) => i.name), [`${PREFIX}Shield`], 'the shield in it');
                    assert.equal(Math.max(Math.abs(pile.x - me.x), Math.abs(pile.y - me.y)), grid(), 'on a square beside it');
                    // Without Item Piles' dropping: the module's own ground item
                    await game.settings.set('item-piles', 'enableDroppingItems', false);
                    cleanup.push(() => game.settings.set('item-piles', 'enableDroppingItems', true));
                    const second = await giveShield();
                    assert.isTrue((await MidiQOL.genericActions.run(`${DROP}#${second.id}`, me, me)).done);
                }
                const tile = canvas.scene.tiles.find((t: any) => ground().groundItem(t)?.name === `${PREFIX}Shield`);
                assert.ok(tile, 'a ground item');
                cleanup.push(async () => { await tile.delete(); await wait(300); });
                assert.notOk(mine('Shield'), 'out of its inventory');
                assert.isFalse(ground().groundItem(tile).system.equipped, 'no longer equipped');
            });

            it('2.7 in combat dropping a shield takes the Utilize action; with the house rule, the free object interaction instead', async function (this: any) {
                await testMessage('2.7', 'drop shield cost');
                this.timeout(30000);
                const DROP = 'midi-qol-world.dropShield';
                const { Combat } = globals();
                const saved = game.settings.get(MOD, 'shieldDropFree');
                cleanup.push(() => game.settings.set(MOD, 'shieldDropFree', saved));
                const before = new Set(canvas.scene.tokens.map((t: any) => t.id));
                const beforeTiles = new Set(canvas.scene.tiles.map((t: any) => t.id));
                cleanup.push(async () => {
                    for (const t of canvas.scene.tokens.filter((t: any) => !before.has(t.id))) await t.delete();
                    for (const t of canvas.scene.tiles.filter((t: any) => !beforeTiles.has(t.id))) await t.delete();
                    await wait(300);
                });
                const fight = async () => {
                    const [combat] = await Combat.createDocuments([{ scene: canvas.scene.id, active: true }]);
                    await combat.createEmbeddedDocuments('Combatant', [{ tokenId: me.id, sceneId: canvas.scene.id, actorId: me.actorId }]);
                    await combat.startCombat();
                    await wait(400);
                    return combat;
                };
                const drop = async () => {
                    const [shield] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Shield`, type: 'equipment', system: { type: { value: 'shield' }, equipped: true } }]);
                    return MidiQOL.genericActions.run(`${DROP}#${shield.id}`, me, me);
                };
                await game.settings.set(MOD, 'shieldDropFree', false);
                let combat = await fight();
                assert.isTrue((await drop()).done);
                let turn = MidiQOL.economy.budget(me.actor, 'action');
                assert.isTrue(turn.exhausted, 'the Utilize action');
                assert.notOk(turn.counters.objectInteraction, 'not the object interaction');
                await combat.delete();
                await game.settings.set(MOD, 'shieldDropFree', true);
                combat = await fight();
                cleanup.push(() => combat.delete());
                assert.isTrue((await drop()).done);
                turn = MidiQOL.economy.budget(me.actor, 'action');
                assert.isTrue(!!turn.counters.objectInteraction, 'the free object interaction');
                assert.isFalse(turn.exhausted, 'the action not');
            });

            it('2.8 a carried container keeps its lock: Pick and Force offered on it where it is carried; picked, it is closed; the GM sees inside; its Lock tab has a State choice', async function (this: any) {
                await testMessage('2.8', 'carried container lock');
                this.timeout(40000);
                const box = await carriedChest({ lockDC: 5, forceDC: 15, state: 'locked' });
                assert.equal(api().locks.state(CARRIED, box), 'locked', 'its lock travelled with it');
                assert.isTrue(box.system.canViewContents, 'the GM sees inside');
                assert.ok(offer(box, `${CARRIED}.pick`), 'Pick the lock offered on the carried container');
                assert.ok(offer(box, `${CARRIED}.force`), 'Force offered');
                const [tools] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Thieves' Tools`, type: 'tool', system: { type: { value: '', baseItem: 'thief' }, ability: 'dex', proficient: 1 } }]);
                const random = CONFIG.Dice.randomUniform;
                CONFIG.Dice.randomUniform = () => 0.001;
                cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
                const fastForward = [...(MidiQOL.configSettings().gmAutoFastForward ?? [])];
                MidiQOL.configSettings().gmAutoFastForward = [...new Set([...fastForward, 'tool', 'skill', 'check'])];
                cleanup.push(() => { MidiQOL.configSettings().gmAutoFastForward = fastForward; });
                assert.isTrue((await MidiQOL.genericActions.run(`${CARRIED}.pick`, me, box)).done, 'picked');
                assert.ok(await until(() => api().locks.state(CARRIED, box) === 'closed'), 'unlocked');
                const app = settingsFor(box);
                await app.render({ force: true });
                cleanup.push(() => app.close());
                assert.ok(await until(() => app.element?.querySelector("[name='flags.midi-qol-world.interactable.lock.state']")), 'the State choice');
                const state = app.element.querySelector("[name='flags.midi-qol-world.interactable.lock.state']") as HTMLSelectElement;
                assert.deepEqual(Array.from(state.options).map(o => o.value), ['closed', 'open', 'locked']);
                assert.equal(state.value, 'closed');
                state.value = 'locked';
                await app.submit();
                assert.ok(await until(() => api().locks.state(CARRIED, box) === 'locked'), 'locked again from the settings');
                await me.actor.deleteEmbeddedDocuments('Item', [tools.id]);
            });

            it('2.9 (Player2) a locked carried container: its owner can\'t see or reach its contents, its sheet says so; unlocked with the key, it can', async function (this: any) {
                await testMessage('2.9', 'locked contents, as the player');
                if (!player2()?.active) return this.skip();
                this.timeout(60000);
                const box = await carriedChest({ key: `${PREFIX}Key`, state: 'locked' });
                await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Key`, type: 'loot' }]);
                const gem = mine('Gem');
                await wait(500);
                assert.isFalse(await playerDo('canViewContents', { uuid: box.uuid }), 'the player sees nothing in it');
                assert.isFalse(await playerDo('docUpdate', { uuid: gem.uuid, changes: { 'system.container': null } }), 'taking the gem out refused');
                assert.equal(mine('Gem').system.container, box.id, 'still inside');
                assert.isFalse(await playerDo('docDelete', { uuid: gem.uuid }), 'deleting it refused');
                assert.isFalse(await playerDo('docUpdate', { uuid: box.uuid, changes: { 'system.currency.gp': 0 } }), 'its coins refused');
                const sheet = await playerDo('sheetCheck', { uuid: box.uuid, selector: '[data-midi-world-locked]' });
                assert.isTrue(sheet.has, 'the sheet says it is locked');
                assert.notInclude(sheet.tabs, 'contents', 'no Contents tab');
                const unlocked = await playerDo('interact', { id: `${CARRIED}.unlock`, subject: me.uuid, target: box.uuid });
                assert.isTrue(unlocked.done, unlocked.reason ?? 'unlocked');
                assert.ok(await until(() => api().locks.state(CARRIED, box) === 'closed'), 'unlocked with the key');
                assert.isTrue(await playerDo('canViewContents', { uuid: box.uuid }), 'now the player sees inside');
                assert.isTrue(await playerDo('docUpdate', { uuid: gem.uuid, changes: { 'system.container': null } }), 'and takes the gem out');
            });

            it('2.10 the GM\'s control on an item on the ground, with no token selected: a click opens its sheet; dragged, it moves to the square it is let go on; with a token, Edit is offered beside its generic actions', async function (this: any) {
                await testMessage('2.10', 'GM moves and edits a ground item');
                this.timeout(30000);
                const [gem] = await Item.createDocuments([{ name: `${PREFIX}Loose Gem`, type: 'loot' }]);
                cleanup.push(() => gem.delete());
                const tile = await dropBeside(gem);
                const placed = ground().groundItem(tile);
                canvas.tokens.releaseAll();
                canvas.tokens.activate();
                api().controls.draw();
                const mine = () => api().controls.list().find((c: any) => c.midiTarget === tile);
                assert.ok(await until(() => mine()), 'a control on it with no token selected');
                const fake = (x: number, y: number) => ({ button: 0, stopPropagation() {}, getLocalPosition: () => ({ x, y }) });
                const at = mine().midiCentre;
                // A click: no token acting, the item's sheet
                mine().emit('pointerdown', fake(at.x, at.y));
                canvas.stage.emit('pointerup', fake(at.x, at.y));
                assert.ok(await until(() => placed.sheet?.rendered), 'its sheet opened');
                await placed.sheet.close();
                // A drag one square south (still beside actor1)
                const before = { x: tile.x, y: tile.y };
                mine().emit('pointerdown', fake(at.x, at.y));
                canvas.stage.emit('pointermove', fake(at.x, at.y + grid()));
                canvas.stage.emit('pointerup', fake(at.x, at.y + grid()));
                assert.ok(await until(() => tile.x === before.x && tile.y === before.y + grid()), `moved a square (${tile.x},${tile.y} from ${before.x},${before.y})`);
                // With a token acting: Edit beside its generic actions
                me.object.control({ releaseOthers: true });
                cleanup.push(() => canvas.tokens.releaseAll());
                const asked = api().use(tile, { ask: true });
                assert.ok(await until(() => openApp("[data-action='midi-qol-world.edit']")), 'Edit offered');
                const dialog = openApp("[data-action='midi-qol-world.edit']");
                assert.ok(dialog.element.querySelector("[data-action='midi-qol-world.pickUp']"), 'beside Pick up');
                (dialog.element.querySelector("[data-action='midi-qol-world.edit']") as HTMLButtonElement).click();
                await asked;
                assert.ok(await until(() => placed.sheet?.rendered), 'Edit opened its sheet');
                await placed.sheet.close();
            });

            it('2.11 a chest on the ground: its tile\'s Midi QOL settings have the chest\'s Lock and Trap tabs, saved to the chest item (not the tile)', async function (this: any) {
                await testMessage('2.11', 'ground chest settings on its tile');
                this.timeout(30000);
                const box = await chest({ lockDC: 12, state: 'locked' });
                const tile = await dropBeside(box);
                const placed = ground().groundItem(tile);
                const app = settingsFor(tile);
                await app.render({ force: true });
                cleanup.push(() => app.close());
                const field = (path: string) => app.element?.querySelector(`[data-midi-lock='${LOCK}'] [name='flags.midi-qol-world.interactable.lock.${path}']`) as HTMLInputElement | null;
                assert.ok(await until(() => field('lockDC')), 'the Lock tab on the tile');
                assert.ok(app.element.querySelector(`[data-midi-trap='${LOCK}']`), 'and the Trap tab');
                assert.equal(field('lockDC')!.value, '12', "the chest's DC");
                assert.equal((field('state') as unknown as HTMLSelectElement).value, 'locked');
                field('lockDC')!.value = '17';
                (field('state') as unknown as HTMLSelectElement).value = 'closed';
                await app.submit();
                assert.ok(await until(() => placed.flags['midi-qol-world']?.interactable?.lock?.lockDC === 17), 'saved on the chest item');
                assert.equal(placed.flags['midi-qol-world'].interactable.lock.state, 'closed');
                assert.notOk(tile.flags['midi-qol-world']?.interactable?.lock, 'nothing on the tile');
            });

            it('2.12 a chest on the ground is breakable from its item: its record (on the item) read for the tile, set from either\'s settings, and an attack\'s damage taken off the item', async function (this: any) {
                await testMessage('2.12', 'breakable ground chest');
                this.timeout(40000);
                const box = await chest({});
                await box.update({ 'flags.midi-qol-world.interactable.object': { material: 'custom', ac: 12, hp: { max: 20 } } });
                const tile = await dropBeside(box);
                const placed = ground().groundItem(tile);
                assert.equal(api().objects.profile(tile)?.ac, 12, "the tile's profile is the item's");
                const app = settingsFor(tile);
                await app.render({ force: true });
                cleanup.push(() => app.close());
                const hpField = () => app.element?.querySelector("[data-midi-object] [name='flags.midi-qol-world.interactable.object.hp.max']") as HTMLInputElement | null;
                assert.ok(await until(() => hpField()), 'Breakable on the tile');
                assert.equal(hpField()!.value, '20');
                hpField()!.value = '25';
                await app.submit();
                assert.ok(await until(() => placed.flags['midi-qol-world']?.interactable?.object?.hp?.max === 25), 'saved on the item');
                assert.notOk(tile.flags['midi-qol-world']?.interactable?.object, 'nothing on the tile');
                const itemApp = settingsFor(placed);
                await itemApp.render({ force: true });
                cleanup.push(() => itemApp.close());
                assert.ok(await until(() => itemApp.element?.querySelector('[data-midi-object]')), "the item's own settings have Breakable");
                // An attack on it: the damage off the item's hit points
                const saved = game.settings.get(MOD, 'attackObjects');
                await game.settings.set(MOD, 'attackObjects', true);
                cleanup.push(() => game.settings.set(MOD, 'attackObjects', saved));
                const [maul] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Maul`, type: 'weapon',
                    system: { type: { value: 'simpleM', baseItem: '' }, equipped: true, proficient: 1, range: { reach: 5, units: 'ft' },
                        activities: { w2attack00000000: { _id: 'w2attack00000000', type: 'attack', activation: { type: 'action' },
                            attack: { ability: 'str', bonus: '20', type: { value: 'melee', classification: 'weapon' } },
                            damage: { includeBase: false, parts: [{ custom: { enabled: true, formula: '5' }, types: ['bludgeoning'] }] } } } } }]);
                await api().targets.world.set(tile);
                cleanup.push(() => api().targets.world.clear());
                canvas.tokens.setTargets([], { mode: 'replace' });
                const random = CONFIG.Dice.randomUniform;
                CONFIG.Dice.randomUniform = () => 0.5;
                cleanup.push(() => { CONFIG.Dice.randomUniform = random; });
                await MidiQOL.completeItemUse(await fromUuid(maul.uuid), {}, { configure: false });
                assert.ok(await until(() => placed.flags['midi-qol-world']?.interactable?.object?.hp?.value === 20), `25 - 5 on the item (${placed.flags['midi-qol-world']?.interactable?.object?.hp?.value})`);
                assert.notOk(tile.flags['midi-qol-world']?.interactable?.object, 'still nothing on the tile');
            });
            it('2.13 a container\'s rules are the GM\'s: a player who owns the carried container can\'t edit them (nor its activities\' or effects\'), though the world lets players edit rules; another item\'s they can', async function (this: any) {
                await testMessage('2.13', 'container rules GM only');
                this.timeout(20000);
                const box = await carriedChest({ lockDC: 5, state: 'locked' });
                const [sword] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX} Rules Sword`, type: 'weapon' }]);
                cleanup.push(() => me.actor.items.get(sword.id)?.delete());
                const [effect] = await box.createEmbeddedDocuments('ActiveEffect', [{ name: `${PREFIX} Box Effect` }]);
                const players = game.settings.get('midi-qol', 'EntryEditorPlayers');
                await game.settings.set('midi-qol', 'EntryEditorPlayers', true);
                cleanup.push(() => game.settings.set('midi-qol', 'EntryEditorPlayers', players));
                const can = MidiQOL.internals.canEditEntries;
                assert.isTrue(can(box), 'the GM edits them');
                // As a player owning the creature (nothing awaited while the user reads as one)
                Object.defineProperty(game.user, 'isGM', { get: () => false, configurable: true });
                let seen: boolean[];
                try { seen = [can(box), can(effect), can({ isOwner: true, item: box }), can(sword)]; }
                finally { delete game.user.isGM; }
                assert.isTrue(game.user.isGM, 'the GM again');
                assert.deepEqual(seen, [false, false, false, true], 'the container, its effect and its activity: no; a sword: yes');
            });

            it('2.14 a chest on the ground as the world target: opening it (its state is on its item) updates the creature\'s turn model, so the hub offers Close and Take', async function (this: any) {
                await testMessage('2.14', 'turn model follows the chest');
                this.timeout(20000);
                const tile = await dropBeside(await chest({ state: 'closed' }));
                await api().targets.world.set(tile);
                cleanup.push(() => api().targets.world.clear());
                const ids = async () => ((await MidiQOL.turnModel.get(me))?.genericActions.target ?? []).map((o: any) => o.id);
                assert.ok(await until(async () => (await ids()).includes(`${LOCK}.open`)), 'Open offered');
                assert.isTrue((await MidiQOL.genericActions.run(`${LOCK}.open`, me, tile)).done, 'opened');
                await wait(300);
                const now = await ids();
                assert.includeMembers(now, [`${LOCK}.close`, TAKE], `after opening: ${now.join(', ')}`);
                assert.notInclude(now, `${LOCK}.open`);
            });

            it('2.15 a chest with a lock and no Breakable settings: a wooden chest from the settings (AC 15, Chest hit points, Chest damage threshold); one with no lock: not attackable; Chest hit points 0: none', async function (this: any) {
                await testMessage('2.15', 'chest object defaults');
                this.timeout(20000);
                const locked = await dropBeside(await chest({ state: 'locked' }));
                const profile = api().objects.profile(locked);
                assert.equal(profile?.ac, 15, 'wood');
                assert.equal(profile?.hp?.max, 15, 'Chest hit points');
                assert.equal(profile?.dt, 5, 'Chest damage threshold');
                const restore = await withSetting('containerHP', 0);
                try { assert.notOk(api().objects.profile(locked), 'no default'); } finally { await restore(); }
                const [bag] = await Item.createDocuments([{ name: `${PREFIX}Sack`, type: 'container' }]);
                const open = await dropBeside(bag, 2);
                assert.notOk(api().objects.profile(open), 'no lock: no default');
            });

            it('2.16 midi\'s itemDrop service is the module\'s: a rule\'s drop puts the creature\'s item on the ground on a free square beside it (boxed in: its own space), unequipped and out of its inventory; with no token, only unequipped', async function (this: any) {
                await testMessage('2.16', 'itemDrop provider');
                this.timeout(30000);
                if (game.modules.get('item-piles')?.active && game.settings.get('item-piles', 'enableDroppingItems')) {
                    await game.settings.set('item-piles', 'enableDroppingItems', false);
                    cleanup.push(() => game.settings.set('item-piles', 'enableDroppingItems', true));
                }
                assert.ok(MidiQOL.services.providers('itemDrop').some((p: any) => p.id === `${MOD}.ground` && p.active), 'the module provides it');
                const [axe, knife] = ['Axe', 'Knife'].map(name => ({ name: `${PREFIX}${name}`, type: 'weapon', system: { type: { value: 'simpleM' }, equipped: true } }));
                await me.actor.createEmbeddedDocuments('Item', [axe, knife]);
                assert.isTrue(await MidiQOL.items.drop([mine('Axe')], { actor: me.actor, token: me }), 'dropped');
                const tile = canvas.scene.tiles.find((t: any) => ground().groundItem(t)?.name === `${PREFIX}Axe`);
                assert.ok(tile, 'a ground item');
                cleanup.push(async () => { await tile.delete(); await wait(300); });
                const cx = me.x + me.width * grid() / 2, cy = me.y + me.height * grid() / 2;
                assert.equal(Math.max(Math.abs(tile.x - cx), Math.abs(tile.y - cy)), grid(), 'on a free square beside it');
                assert.notOk(mine('Axe'), 'out of its inventory');
                assert.isFalse(ground().groundItem(tile).system.equipped, 'no longer equipped');
                // Boxed in by tokens on every side: in its own space
                const ring = [-1, 0, 1].flatMap(dx => [-1, 0, 1].filter(dy => dx || dy).map(dy => ({ ...me.toObject(), _id: undefined, name: `${PREFIX}Wall`,
                    x: me.x + dx * grid(), y: me.y + dy * grid(), actorLink: false })));
                const blockers = await canvas.scene.createEmbeddedDocuments('Token', ring);
                const [spare] = await me.actor.createEmbeddedDocuments('Item', [{ name: `${PREFIX}Club`, type: 'weapon', system: { type: { value: 'simpleM' }, equipped: true } }]);
                try { assert.isTrue(await MidiQOL.items.drop([spare], { actor: me.actor, token: me }), 'dropped boxed in'); }
                finally { await canvas.scene.deleteEmbeddedDocuments('Token', blockers.map((t: any) => t.id)); }
                const own = canvas.scene.tiles.find((t: any) => ground().groundItem(t)?.name === `${PREFIX}Club`);
                assert.ok(own, 'a ground item');
                cleanup.push(async () => { await own.delete(); await wait(300); });
                assert.deepEqual([own.x, own.y], [cx, cy], 'in its own space');
                assert.isTrue(await MidiQOL.items.drop([mine('Knife')], { actor: me.actor }), 'let go of');
                assert.ok(mine('Knife'), 'no token: kept');
                assert.isFalse(mine('Knife').system.equipped, 'unequipped');
            });
            it('2.17 the open Take window follows the chest: contents taken meanwhile go from it, coins drop to what is left, other ticks stay', async function (this: any) {
                await testMessage('2.17', 'the open Take window follows the chest');
                this.timeout(30000);
                const tile = await dropBeside(await chest({ state: 'open' }));
                const placed = ground().groundItem(tile);
                assert.ok(await until(() => offer(tile, TAKE)), 'open: Take offered');
                const running = MidiQOL.genericActions.run(TAKE, me, tile);
                const dialog = await until(() => openApp('.midi-qol-world-loot'));
                assert.ok(dialog, 'the Take window');
                // The dropped chest is a copy with copies of its contents: those are the ones listed
                const contents = [...await placed.system.contents];
                const [gem, rope] = ['Gem', 'Rope'].map(name => contents.find((i: any) => i.name === `${PREFIX}${name}`));
                const row = (item: any) => dialog.element.querySelector(`input[name='item'][value='${item.id}']`);
                const gold = () => dialog.element.querySelector("input[name='coin.gp']");
                assert.ok(row(gem) && row(rope), 'both contents listed');
                row(rope).checked = true;
                gold().value = '25';
                // Taken by someone else meanwhile, as the GM's take does it: the gem gone, 20 of the 30 gp gone
                await Item.deleteDocuments([gem.id]);
                await placed.update({ 'system.currency.gp': 10 });
                assert.ok(await until(() => !row(gem)), 'the gem\'s row is gone');
                assert.ok(await until(() => gold().max === '10'), 'the gold is down to the 10 left');
                assert.equal(gold().value, '10', 'the amount asked for is capped at what is left');
                assert.isTrue(row(rope).checked, 'the rope is still ticked');
                const gp = me.actor.system.currency.gp;
                dialog.element.querySelector('[data-action="take"]').click();
                await running;
                assert.ok(await until(() => mine('Rope')), 'the rope taken');
                assert.equal(me.actor.system.currency.gp, gp + 10, 'the last 10 gp taken');
                assert.equal(placed.system.currency.gp, 0, 'none left in the chest');
            });
        });
    }, { displayName: 'Midi QOL World 2. Items on the Ground Tests' });
}
