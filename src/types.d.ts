/* Type declarations for Midi QOL World: midi's types (the MidiQOL global), the module's settings, hooks, flags and api,
 * and the dnd5e and Item Piles shapes it reads */
import "@midi-qol/types";

export type Coins = Record<string, number>;
/** A choice already made (macros, tests): "all" or item ids, "all" or amounts */
/** `to`: the uuid of the actor that gets it (the looter, or a group it is in); none: the looter */
export interface LootOptions { items?: string[] | "all"; currency?: Coins | "all"; to?: string }
export interface TakeChoice { itemIds: string[] | "all"; currency: Coins | "all"; to?: string }
export interface Taken { items: string[]; currency: Coins }
export interface LootProvider {
  /** Loots the targets (one targeted, or every one in reach) for the subject: true when done, false when not */
  loot(subject: TokenDocument.Implementation, targets: TokenDocument.Implementation[], options?: LootOptions): Promise<boolean> | boolean;
}

/** dnd5e's physical item data (the parts read here) */
export interface PhysicalSystem {
  quantity?: number;
  container?: string | null;
  currency?: Coins;
  contents?: (Iterable<Item.Implementation> | Promise<Iterable<Item.Implementation> | undefined>) & { size?: number };
}
/** An item's creation data from dnd5e's Item5e.createWithContents */
export interface ItemCreateData { _id?: string; folder?: string | null; system?: { container?: string | null } }
export interface ItemClass5e {
  createWithContents(items: Item.Implementation[], options?: { transformAll?: (item: Item.Implementation) => object }): Promise<ItemCreateData[] | undefined>;
}

export interface ItemPilesAPI {
  isValidItemPile(token: unknown): boolean;
  turnTokensIntoItemPiles(tokens: TokenDocument.Implementation[], options?: object): Promise<unknown>;
  revertTokensFromItemPiles(tokens: TokenDocument.Implementation[]): Promise<unknown>;
  renderItemPileInterface(pile: TokenDocument.Implementation, options?: object): Promise<unknown>;
}

type Locks = typeof import("./genericActions/locks.js");
type Targets = typeof import("./genericActions/worldTarget.js");
type Controls = typeof import("./genericActions/controls.js");
type WorldTarget = import("./genericActions/worldTarget.js").WorldTarget;

export interface WorldApi {
  logic: typeof import("./logic.js");
  loot: { service: () => LootProvider | undefined; lootOf: typeof import("./providers/own.js").lootOf; take: typeof import("./providers/own.js").take; targetsInReach: typeof import("./loot.js").lootTargets; destinations: typeof import("./providers/own.js").lootDestinations };
  itemPiles: { isPile: typeof import("./providers/itemPiles.js").isPile; onPreClickPile: typeof import("./providers/itemPiles.js").onPreClickPile };
  ground: {
    drop: typeof import("./ground.js").drop; onDropCanvasData: typeof import("./ground.js").onDropCanvasData;
    groundItem: typeof import("./ground.js").groundItem; isGround: typeof import("./ground.js").isGround; CONTAINER_LOCK: string;
  };
  locks: Locks["locksApi"];
  /** The traps actor (made on startup by the active GM when there isn't one) */
  traps: { actor: () => Actor.Implementation | undefined; animationFlags: (key: string, name: string) => Record<string, unknown> | undefined };
  /** What objects do: their entries and state (behaviour.ts) */
  behaviour: typeof import("./genericActions/behaviour.js").behaviourApi & {
    behaviours: typeof import("./genericActions/objectBehaviours.js").OBJECT_BEHAVIOURS; add: typeof import("./genericActions/objectBehaviours.js").addBehaviour };
  objects: typeof import("./genericActions/objects.js").objectsApi;
  targets: { world: Targets["worldTargetApi"] };
  use: (ref: unknown, options?: { ask?: boolean }) => ReturnType<Controls["useObject"]>;
  controls: { draw: Controls["drawObjectControls"]; list: Controls["objectControls"] };
  record: { RECORD: string; partPath: typeof import("./genericActions/record.js").partPath };
  /** Sending an item to another player character (send.ts) */
  send: { item: typeof import("./send.js").sendItem; recipients: typeof import("./send.js").recipients };
  groupEncumbrance: typeof import("./groupEncumbrance.js").groupEncumbrance;
}

declare module "fvtt-types/configuration" {
  interface AssumeHookRan {
    ready: never;
  }
  namespace Hooks {
    interface HookConfig {
      "socketlib.ready": () => void;
      /** dnd5e's item context menu on an actor sheet: its entries, added to */
      "dnd5e.getItemContextOptions": (item: Item.Implementation, options: { label: string, icon: string, group?: string, visible?: () => boolean, onClick: () => void }[]) => void;
      "item-piles-preClickItemPile": (pile: TokenDocument.Implementation, interactingActor: Actor.Implementation | null | undefined) => boolean | void;
      "midi-qol-world.objectBroken": (doc: WorldTarget, profile: import("./genericActions/objects.js").ObjectProfile) => void;
      "midi-qol-world.worldTargetChanged": (user: User.Implementation, target: WorldTarget | undefined) => void;
      "midi-qol-world.searchFound": (doc: foundry.abstract.Document.Any, finder: TokenDocument.Implementation, total: number) => void;
      /** An object's state changed by one of its actions (behaviour.ts) */
      "midi-qol-world.objectState": (change: { object: foundry.abstract.Document.Any | null, from?: string, to?: string, actor: Actor.Implementation }) => void;
      "midi-qol-world.pickpocket": (attempt: { subject: TokenDocument.Implementation, target: TokenDocument.Implementation, what: string, success: boolean, taken: { taken: string[], currency: Record<string, number> } }) => void;
    }
  }
  interface SettingConfig {
    "midi-qol-world.loot": boolean;
    "midi-qol-world.lootInSight": boolean;
    "midi-qol-world.lootProvider": string;
    "midi-qol-world.doors": boolean;
    "midi-qol-world.doorControls": boolean;
    "midi-qol-world.attackObjects": boolean;
    "midi-qol-world.oneAttempt": boolean;
    "midi-qol-world.shieldDropFree": boolean;
    "midi-qol-world.jamLocks": boolean;
    "midi-qol-world.defaultForceDC": number;
    "midi-qol-world.defaultLockDC": number;
    "midi-qol-world.doorHP": number;
    "midi-qol-world.doorThreshold": number;
    "midi-qol-world.doorAtZero": string;
    "midi-qol-world.containerHP": number;
    "midi-qol-world.containerThreshold": number;
    "midi-qol-world.sendItems": boolean;
    "midi-qol-world.dragMovesItems": boolean;
    "midi-qol-world.levelFollowsElevation": boolean;
    "midi-qol-world.groupEncumbrance": boolean;
    "midi-qol-world.ammoRecovery": boolean;
    "midi-qol-world.ammoRecoveryShare": number;
    "midi-qol-world.ammoRecoveryMessage": boolean;
    "midi-qol-world.masterKeys": string[];
    "midi-qol-world.searchTakesTime": boolean;
    "midi-qol-world.searchMinutes": number;
    "midi-qol-world.searchThoroughMinutes": number;
  }
  interface ModuleConfig {
    "midi-qol-world": { api: WorldApi };
  }
  interface FlagConfig {
    Folder: { "midi-qol-world"?: { groundFolder?: boolean } };
  }
}
