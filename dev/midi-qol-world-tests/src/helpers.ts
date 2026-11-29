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
