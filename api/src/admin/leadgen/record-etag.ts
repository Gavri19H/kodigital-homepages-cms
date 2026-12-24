import { sha256Hex } from "../../leadgen/meta-hash";
import type { AdminContext } from "./offers-handlers";

const header = "X-Look-Version";
export const LOOK_VERSION = { [header]: "1" } as const;

export function wantsLookVersion(c: AdminContext): boolean {
  return c.req.header(header) === LOOK_VERSION[header];
}

const undoHeader = "X-Look-Undo";
export const lookUndo = async (read: object) => ({ [undoHeader]: await snapshotVersion(read) });

/** Is this write a batch taking its own save back, and is `result` what the batch read before it? */
export async function undoesTo(c: AdminContext, result: object): Promise<boolean> {
  const mark = c.req.header(undoHeader);
  return mark !== undefined && mark === await snapshotVersion(result);
}

export function snapshotJson(body: object): string {
  return JSON.stringify(body, (_, v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v);
}

/** The revision of a record as it was read, whatever the order of its keys. */
export async function snapshotVersion(body: object): Promise<string> {
  return `"look-${await sha256Hex(snapshotJson(body))}"`;
}

type StoredRecord = string | null | object;

// Like a section revision, a frame revision covers both columns its PUT can change.
export async function recordTag(stored: StoredRecord, theme?: string | null): Promise<string> {
  const json = typeof stored === "string" ? stored : JSON.stringify(stored ?? null);
  if (theme === undefined) return `"r-${await sha256Hex(json)}"`;
  const hashes = await Promise.all([sha256Hex(json), sha256Hex(theme ?? "null")]);
  return `"f-${hashes.join(".")}"`;
}

const frameParts = /^(?:W\/)?("f-[a-f0-9]{64}\.)([a-f0-9]{64})"$/;

export function frameThemeTag(frame: string): string | undefined {
  const parts = frameParts.exec(frame);
  return parts ? `"r-${parts[2]}"` : undefined;
}

// Advance only the theme component we just saved. Never replace a stale frame revision.
export function advanceFrameTag(frame: string, previous: string, saved: string): string {
  if (frameThemeTag(frame) !== previous.replace(/^W\//, "")) return frame;
  const hash = /^(?:W\/)?"r-([a-f0-9]{64})"$/.exec(saved);
  return hash ? frame.replace(frameParts, (_, prefix) => prefix + hash[1] + '"') : frame;
}

// Ordinary Studio requests must neither hash a record nor wait on an extra promise.
export function recordJson(c: AdminContext, stored: StoredRecord, payload: Record<string, unknown>, theme?: string | null): Response | Promise<Response> {
  if (!wantsLookVersion(c)) return c.json(payload);
  return recordTag(stored, theme).then(tag => {
    c.header("ETag", tag);
    return c.json(payload);
  });
}

export function staleRecord(c: AdminContext): Response {
  return c.json({ error: "Someone else made changes, so nothing was saved. Reload and retry." }, 412);
}

// As for sections, only a specific matching revision needs an in-write guard.
export async function guardRecord(c: AdminContext, stored: StoredRecord, theme?: string | null): Promise<boolean | Response> {
  const match = c.req.header("If-Match")?.trim();
  if (match === undefined || match === "*") return false;
  const current = await recordTag(stored, theme);
  if (!match.split(",").some(tag => tag.trim().replace(/^W\//, "") === current)) return staleRecord(c);
  return true;
}
