import { MODULE_ID } from "./constants.mjs";

// GM-side work a player's client can't do (a body the player doesn't own), through socketlib

const handlers = new Map();
let socket;

export function registerGMHandler(name, fn) {
  handlers.set(name, fn);
  socket?.register(name, fn);
}

export function setupSocket() {
  Hooks.once("socketlib.ready", () => {
    socket = socketlib.registerModule(MODULE_ID);
    for (const [name, fn] of handlers) socket.register(name, fn);
  });
}

/** On this client when it is a GM, else on the active GM */
export async function asGM(name, ...args) {
  if (game.user.isGM) return handlers.get(name)(...args);
  if (!game.users.activeGM) throw new Error(`${MODULE_ID} | no GM is connected`);
  return socket.executeAsGM(name, ...args);
}

/** The user who sent a socket request (socketlib's this.socketdata), or this user for a local call */
export function requester(context) {
  return game.users.get(context?.socketdata?.userId) ?? game.user;
}
