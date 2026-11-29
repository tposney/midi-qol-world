export const MOD = 'midi-qol-world';
export const wait = (ms) => new Promise(r => setTimeout(r, ms));
export const api = () => game.modules.get(MOD).api;
export const doc = (name) => canvas.scene.tokens.find(t => t.name === name);

export async function testMessage(id, title) {
    await ChatMessage.create({ content: `Midi QOL World Test ${id}: ${title}` });
}

export async function until(fn, { timeout = 5000 } = {}) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
        const value = await fn();
        if (value) return value;
        await wait(100);
    }
    return null;
}

/** An open application whose element contains `selector` */
export const openApp = (selector) => [...foundry.applications.instances.values()].find(a => a.rendered && a.element?.querySelector?.(selector));
