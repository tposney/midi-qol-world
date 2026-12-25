import { MODULE_ID } from "../constants.js";
import type { ObjectAccess } from "@midi-qol/types";

/*
 * One record per object: everything the module keeps about a placeable's generic actions is at the same path on every kind of
 * document (a wall, tile, region, token, light...; a container item that brings its lock with it), a part each:
 *   flags.midi-qol-world.interactable: { search, lock, trap, object, access, entries, state }
 * search: found by searching (hidden.ts); lock and trap: locks.ts; object: attackable (objects.ts); access: who may
 * use it and from how far (midi's genericActionAccess service, hidden.ts); entries and state: what it does (behaviour.ts).
 * A module's holders use the same record.
 */
export const RECORD = `flags.${MODULE_ID}.interactable`;
export type RecordPart = "search" | "lock" | "trap" | "object" | "access" | "entries" | "state";

/** A part's path, or a field's in it */
export const partPath = (part: RecordPart, field?: string) => field ? `${RECORD}.${part}.${field}` : `${RECORD}.${part}`;
/** A document's part, as stored */
export const partOf = <T>(doc: unknown, part: RecordPart): T | undefined =>
  doc && typeof doc === "object" ? foundry.utils.getProperty(doc, partPath(part)) as T | undefined : undefined;
/** Whether a change key is in one of the parts */
export const inParts = (key: string, parts: readonly RecordPart[]) =>
  parts.some(part => key === partPath(part) || key.startsWith(`${partPath(part)}.`));

export const accessOf = (doc: unknown) => partOf<ObjectAccess>(doc, "access");
