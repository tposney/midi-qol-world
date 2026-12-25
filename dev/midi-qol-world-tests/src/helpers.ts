export const MOD = 'midi-qol-world';
/** Foundry's and midi's globals, untyped (test code) */
export const globals = (): any => globalThis;
export const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
export const api = (): any => globals().game.modules.get(MOD).api;
export const doc = (name: string): any => globals().canvas.scene.tokens.find((t: any) => t.name === name);

export async function testMessage(id: string, title: string) {
    await ChatMessage.create({ content: `Midi QOL World Test ${id}: ${title}` });
}

export async function until(fn: () => any, { timeout = 5000 } = {}): Promise<any> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
        const value = await fn();
        if (value) return value;
        await wait(100);
    }
    return null;
}

/** An open application whose element contains `selector` */
export const openApp = (selector: string): any => [...globals().foundry.applications.instances.values()].find((a: any) => a.rendered && a.element?.querySelector?.(selector));

export const actor1Name = 'actor1';
export const actor2Name = 'actor2';
export const target1Name = 'Orc1';
export const target2Name = 'Orc2';
export const target3Name = 'Skeleton1';

export const getToken = (name: string): any => globals().canvas.tokens?.placeables.find((t: any) => t.name === name);

/** Resolves true as soon as `condition()` is truthy, polling every `interval` ms, or false after `timeout` ms. */
export async function waitFor(condition: () => unknown, timeout = 5000, interval = 50): Promise<boolean> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
        try { if (await condition()) return true; } catch { /* keep polling */ }
        await wait(interval);
    }
    return false;
}

/**
 * Creates documents and returns them in the order asked for (Foundry doesn't promise a create's result is in request
 * order). `parent`: a parent document (embedded) or a document class.
 */
export async function createOrdered(parent: any, type: string | null, data: any[], options: any = {}): Promise<any[]> {
    const { foundry } = globals();
    const tagged = data.map((d, i) => foundry.utils.mergeObject(foundry.utils.deepClone(d), { flags: { 'midi-qol-world-tests': { order: i } } }));
    const docs: any[] = type ? await parent.createEmbeddedDocuments(type, tagged, options) : await parent.createDocuments(tagged, options);
    const order = (d: any) => d.flags?.['midi-qol-world-tests']?.order ?? 0;
    return [...docs].sort((a, b) => order(a) - order(b));
}

/** completeItemUse with fumbles off (flags.midi-qol.noFumble.all on the attacker) */
export async function completeItemUseNoFumble(item: any, options: any = {}, dialogOptions: any = {}, messageOptions: any = {}): Promise<any> {
    const actor = item.parent;
    if (actor) await actor.setFlag('midi-qol', 'noFumble.all', true);
    try { return await globals().MidiQOL.completeItemUse(item, options, dialogOptions, messageOptions); }
    finally { if (actor) await actor.unsetFlag('midi-qol', 'noFumble.all'); }
}

/** A setting of the module set for the test; returns what puts the old value back */
export async function withSetting(key: string, value: unknown): Promise<() => Promise<unknown>> {
    const { game } = globals();
    const was = game.settings.get(MOD, key);
    await game.settings.set(MOD, key, value);
    return () => game.settings.set(MOD, key, was);
}

/** The Player2 user (logged in on http://127.0.0.5:30004 with midi-qol-tests-next's scripts/player-helper.js run there) */
export const player2 = (): any => globals().game.users.getName("Player2");
let playerRequests = 0;
/** Asks Player2's client to run one of player-helper.js's actions; its result, or a thrown error */
export async function playerDo(action: string, args: Record<string, unknown> = {}, timeout = 20000): Promise<any> {
  const { foundry } = globals();
  const id = `${Date.now().toString(36)}-w${++playerRequests}`;
  await player2().update({ "flags.world.midiTestDo": new foundry.data.operators.ForcedDeletion() });
  await player2().update({ "flags.world.midiTestDo": { id, action, args } });
  let done: any;
  await waitFor(() => (done = player2().getFlag("world", "midiTestDone"))?.id === id, timeout);
  if (done?.id !== id) throw new Error(`Player2's client didn't answer ${action} within ${timeout / 1000} s (is player-helper.js running there?)`);
  if (done.error) throw new Error(`Player2's client: ${done.error}`);
  return done.result;
}

/** A document's Midi QOL settings window (midi's ObjectSettings): the open one, else opened */
export const settingsFor = (doc: any): any =>
  globals().foundry.applications.instances.get(`midi-qol-object-settings-${doc.uuid.replace(/\./g, "-")}`) ?? globals().MidiQOL.genericActions.config.open(doc);

/**
 * A connected player owns the actor: its saves and prompts go to that player's client, where the test's fixed dice don't
 * reach. A test that depends on them skips: `if (skipForOwner(this, "3.11", me.actor)) return;`
 */
export function skipForOwner(test: { skip(): void }, id: string, actor: any): boolean {
  const owner = game.users?.find((user: any) => user.active && !user.isGM && actor?.testUserPermission(user, "OWNER"));
  if (!owner) return false;
  console.warn(`midi-qol-world-tests | ${id} skipped: ${owner.name}, who owns ${actor.name}, is connected (run with the GM alone)`);
  test.skip();
  return true;
}
