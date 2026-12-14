import { MODULE_ID, setting } from "./constants.js";
import { levelsForElevation } from "./logic.js";

/*
 * A token's level follows its elevation. Core changes a token's level only in a Change Level region or from the GM's
 * token HUD, so a creature that flies (climbs, is lifted) past its level's range stays a member of the level it left.
 * When a move ends with the token's elevation outside its level and inside another's, whoever moved it is asked, as
 * core's regions ask, and the token changes level at the height it has. Not offered through a floor: a surface of the
 * other level (core's Define Surface, restricting movement) between the token's own level and where it is.
 */

type Level = foundry.documents.Level.Stored;
type Movement = { id: string, passed: { waypoints: { action?: string }[] }, pending: { waypoints: unknown[] } };
type SurfaceScene = { testSurfaceCollision(origin: object, destination: object, config: { type: string, mode: "any", level: Level }): boolean };

/** The levels a token said no to (by its uuid), so it is asked once per place it could change level */
const declined = new Map<string, string>();

/** Whether a floor (or ceiling) of the level lies between the token's own level and its elevation */
function blocked(token: TokenDocument.Implementation, own: Level, level: Level): boolean {
  const { elevation } = token._source;
  const centre = token.getCenterPoint();
  const up = elevation >= own.elevation.top;
  // From just inside its own level, so a floor at the boundary itself counts
  const from = up ? own.elevation.top - 0.01 : own.elevation.bottom + 0.01;
  return (token.parent as unknown as SurfaceScene).testSurfaceCollision({ x: centre.x, y: centre.y, elevation: from }, { x: centre.x, y: centre.y, elevation }, { type: "move", mode: "any", level });
}

async function ask(token: TokenDocument.Implementation, own: Level, levels: Level[]): Promise<Level | undefined> {
  const core = "BEHAVIOR.TYPES.changeLevel";
  const content = document.createElement("div");
  const question = document.createElement("p");
  question.textContent = levels.length === 1
    ? game.i18n.format(`${core}.Confirm`, { token: token.name, level: levels[0].name })
    : game.i18n.format(`${core}.ConfirmSelect`, { token: token.name });
  content.append(question);
  if (levels.length > 1) {
    content.append(foundry.applications.fields.createFormGroup({
      label: game.i18n.localize(`${core}.Level`),
      input: foundry.applications.fields.createSelectInput({ name: "level", options: levels.map(level => ({ value: level.id, label: level.name })) })
    }));
  }
  const move = levels.length > 1 ? "Move" : levels[0].elevation.bottom > own.elevation.bottom ? "MoveUp" : "MoveDown";
  const chosen = await foundry.applications.api.DialogV2.wait({
    window: { title: "TYPES.RegionBehavior.changeLevel", icon: "fa-solid fa-stairs" },
    content,
    rejectClose: false,
    buttons: [
      { action: "yes", label: `${core}.${move}`, icon: "fa-solid fa-check", default: true,
        callback: (_event, button) => (button.form?.elements.namedItem("level") as HTMLSelectElement | null)?.value ?? levels[0].id },
      { action: "no", label: `${core}.DoNotMove`, icon: "fa-solid fa-xmark", callback: () => "" }
    ]
  });
  return levels.find(level => level.id === chosen);
}

async function follow(token: TokenDocument.Implementation, movement: Movement) {
  const scene = token.parent;
  const { id, uuid } = token;
  if (!scene || !id || !uuid || scene.levels.size < 2 || setting("levelFollowsElevation") !== true) return;
  // Still on its way, or pushed there
  if (movement.pending.waypoints.length || movement.passed.waypoints.at(-1)?.action === "displace") return;
  const own = scene.levels.get(token._source.level ?? "");
  if (!own) return;
  const ranges = scene.levels.map(level => ({ id: level.id, bottom: level.elevation.bottom, top: level.elevation.top }));
  const levels = levelsForElevation(ranges, own.id, token._source.elevation)
    .flatMap(id => scene.levels.get(id) ?? []).filter(level => !blocked(token, own, level));
  const key = levels.map(level => level.id).join();
  if (!levels.length) { declined.delete(uuid); return; }
  if (declined.get(uuid) === key) return;
  // Core's own region is asking
  if (token.regions?.some(region => region.behaviors.some(behavior => behavior.type === "changeLevel" && !behavior.disabled))) return;
  if (token.rendered && token.object?.movementAnimationPromise) await token.object.movementAnimationPromise;
  if (token.movement.id !== movement.id || token._source.level !== own.id) return;
  const level = await ask(token, own, levels);
  if (!level) { declined.set(uuid, key); return; }
  if (token.movement.id !== movement.id || token._source.level !== own.id) return;
  await token.move({ level: level.id, elevation: level.clampElevation(token._source.elevation, token._source.depth), action: token.movementAction ?? undefined },
    { animate: false, constrainOptions: { ignoreWalls: true } });
  // As core's region: a GM's view doesn't follow the token by itself
  if (game.user.isGM && scene.isView && canvas.level?.id === own.id) await scene.view({ level: level.id, controlledTokens: [id] });
}

export function registerLevelFollow() {
  Hooks.on("moveToken", (token, movement, _operation, user) => {
    if (user.isSelf) void follow(token, movement).catch(error => console.error(`${MODULE_ID} | level change`, error));
  });
}
