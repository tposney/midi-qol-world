import { MODULE_ID } from "./constants.js";

// GM-side work a player's client can't do (a body the player doesn't own), through socketlib

/** socketlib's handler context (this.socketdata); nothing for a local call */
export type SocketContext = { socketdata?: { userId?: string } } | void;
type Handler = (this: SocketContext, ...args: unknown[]) => unknown;
/** socketlib (no types): the parts used here */
interface ModuleSocket {
  register(name: string, fn: Handler): void;
  executeAsGM(name: string, ...args: unknown[]): Promise<unknown>;
}
declare const socketlib: { registerModule(moduleId: string): ModuleSocket };

const handlers = new Map<string, Handler>();
let socket: ModuleSocket | undefined;

export function registerGMHandler<D>(name: string, fn: (this: SocketContext, data: D) => unknown) {
  handlers.set(name, fn as Handler);
  socket?.register(name, fn as Handler);
}

/** Registers with socketlib: at once when it is ready already (it is readied in its own init, before this module's) */
export function setupSocket() {
  const register = () => {
    if (socket) return;
    socket = socketlib.registerModule(MODULE_ID);
    for (const [name, fn] of handlers) socket.register(name, fn);
  };
  if (typeof socketlib !== "undefined" && typeof socketlib.registerModule === "function") register();
  else Hooks.once("socketlib.ready", register);
}

/** On this client when it is a GM, else on the active GM */
export async function asGM<R = unknown>(name: string, ...args: unknown[]): Promise<R> {
  if (game.user.isGM) return handlers.get(name)!(...args) as R;
  if (!game.users.activeGM) throw new Error(`${MODULE_ID} | no GM is connected`);
  return socket!.executeAsGM(name, ...args) as Promise<R>;
}

/** The user who sent a socket request (socketlib's this.socketdata), or this user for a local call */
export function requester(context: SocketContext): User.Implementation {
  return game.users.get((context ?? undefined)?.socketdata?.userId as string) ?? game.user;
}
