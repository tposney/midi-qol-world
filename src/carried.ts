import { MODULE_ID, t } from "./constants.js";
import { lockableFor, lockState, registerLockable } from "./genericActions/locks.js";
import { useObject } from "./genericActions/controls.js";

/*
 * A carried container keeps its lock (the lock part is on the container item, as on the ground). While it is locked,
 * players can't see what is in it (dnd5e's canViewContents, as for unidentified contents) and nothing goes in or comes
 * out but by the GM; Unlock, Pick, Force and the trap's generic actions act on it where it is carried, the creature
 * carrying it as the one trying. The container's sheet says it is locked and offers them.
 */

export const CARRIED_KIND = `${MODULE_ID}.carried`;
export const CARRIED_LOCK = `${MODULE_ID}.carriedContainer`;

type Container = Item.Implementation & { system: { container?: string | null, currency?: object } };
const isContainer = (doc: unknown): doc is Container => doc instanceof Item && (doc.type as string) === "container";
const carried = (doc: unknown): doc is Container => isContainer(doc) && doc.parent instanceof Actor;

/** Whether the container's lock is locked */
export function isLocked(item: unknown): boolean {
  const def = lockableFor(CARRIED_LOCK);
  return !!def && isContainer(item) && lockState(def, item) === "locked";
}

/** The locked container (any depth) an actor's item is in */
function lockedHolder(actor: Actor.Implementation | null | undefined, containerId: string | null | undefined): Container | undefined {
  const seen = new Set<string>();
  for (let id = containerId; id && !seen.has(id); ) {
    seen.add(id);
    const container = actor?.items.get(id) as Container | undefined;
    if (!container) return undefined;
    if (isLocked(container)) return container;
    id = container.system.container;
  }
  return undefined;
}

const refuse = (container: Container) => { ui.notifications?.warn(t("Carried.locked", { container: container.name })); return false; };

/** The creature carrying it, on this scene */
function carrier(item: Container): TokenDocument.Implementation | undefined {
  const actor = item.parent as Actor.Implementation;
  return (actor.token ?? canvas?.scene?.tokens.find(token => token.actor === actor)) as TokenDocument.Implementation | undefined;
}

/** The locked notice on a carried container's sheet, with the creature's generic actions on it */
function onRenderSheet(app: { document?: unknown }, html: HTMLElement) {
  const item = app.document;
  if (!carried(item) || !MidiQOL.genericActions.config.isOwnSheet(app, item) || html.querySelector("[data-midi-world-locked]") || !isLocked(item)) return;
  const line = document.createElement("p");
  line.className = "notification warning";
  line.dataset.midiWorldLocked = "true";
  line.append(Object.assign(document.createElement("i"), { className: "fa-solid fa-lock" }), ` ${t("Carried.locked", { container: item.name })} `);
  const token = carrier(item);
  if (token && !game.user?.isGM) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = game.i18n?.localize("midi-qol.GenericActions.Title") ?? "GenericActions";
    button.addEventListener("click", () => void useObject(item, token, { ask: true }));
    line.append(button);
  }
  (html.querySelector(".tab[data-tab='description']") ?? html.querySelector(".window-content") ?? html).prepend(line);
}

export function registerCarried() {
  MidiQOL.genericActions.registerTargetKind(CARRIED_KIND, { priority: 7,
    claim: (ref, subject) => carried(ref) && ref.parent === subject.actor ? ref : undefined,
    points: (_target, subject) => [subject.object?.center ?? { x: subject.x, y: subject.y }],
    distance: () => 0 });
  registerLockable(CARRIED_LOCK, { kind: CARRIED_KIND, holds: carried, all: () => [] });

  // dnd5e's own gate (unidentified contents): locked, players see nothing in it and drop nothing into it
  const { libWrapper } = globalThis as unknown as { libWrapper: { register(module: string, target: string, fn: unknown, type: string): void } };
  const model = "CONFIG.Item.dataModels.container.prototype";
  libWrapper.register(MODULE_ID, `${model}.canViewContents`, function (this: { parent: unknown }, wrapped: () => boolean) {
    return wrapped() && (!!game.user?.isGM || !isLocked(this.parent));
  }, "WRAPPER");
  libWrapper.register(MODULE_ID, `${model}.canDropContents`, function (this: { parent: unknown }, wrapped: () => unknown) {
    if (!game.user?.isGM && isLocked(this.parent)) return refuse(this.parent as Container);
    return wrapped();
  }, "MIXED");

  // Nothing in or out of a locked container but by the GM (moving, adding, removing, its coins)
  Hooks.on("preUpdateItem", (item, changes) => {
    if (game.user?.isGM) return true;
    const actor = item.parent as Actor.Implementation | null;
    const container = (item as Container).system.container;
    if (foundry.utils.hasProperty(changes, "system.container")) {
      const to = foundry.utils.getProperty(changes, "system.container") as string | null;
      const locked = lockedHolder(actor, container) ?? lockedHolder(actor, to);
      if (locked && to !== container) return refuse(locked);
    }
    if (isLocked(item) && foundry.utils.hasProperty(changes, "system.currency")) return refuse(item as Container);
    return true;
  });
  Hooks.on("preCreateItem", (item, data) => {
    if (game.user?.isGM) return true;
    const locked = lockedHolder(item.parent as Actor.Implementation | null, foundry.utils.getProperty(data, "system.container") as string | null);
    return locked ? refuse(locked) : true;
  });
  Hooks.on("preDeleteItem", item => {
    if (game.user?.isGM) return true;
    const locked = lockedHolder(item.parent as Actor.Implementation | null, (item as Container).system.container);
    return locked ? refuse(locked) : true;
  });
  Hooks.on("renderDocumentSheetV2" as never, ((app: { document?: unknown }, html: HTMLElement) => onRenderSheet(app, html)) as never);
}
