import { sha256Hex } from "../../leadgen/meta-hash";
import type { AdminContext } from "./offers-handlers";

const header = "X-Look-Version";
export const LOOK_VERSION = { [header]: "1" } as const;

export function wantsLookVersion(c: AdminContext): boolean {
  return c.req.header(header) === LOOK_VERSION[header];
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

export function staleRecord(c: AdminContext, more: Record<string, unknown> = {}): Response {
  return c.json({ error: "Someone else made changes, so nothing was saved. Reload and retry.", ...more }, 412);
}

// As for sections, only a specific matching revision needs an in-write guard.
export async function guardRecord(c: AdminContext, stored: StoredRecord, theme?: string | null): Promise<boolean | Response> {
  const match = c.req.header("If-Match")?.trim();
  if (match === undefined || match === "*") return false;
  const current = await recordTag(stored, theme);
  if (!match.split(",").some(tag => tag.trim().replace(/^W\//, "") === current)) return staleRecord(c);
  return true;
}

// An offer's tag: its contents, and its row's updated_at, which moves up at every write. So a late Save doesn't fit again
// when a change was set back.
export function numberedTag(stored: StoredRecord, number: number | string): Promise<string> {
  return recordTag(stored, String(number));
}

// Only the number moved, or what is stored is the page's `own` Save that got no answer: the refusal says `moved` and brings
// the tag of now, and the page sends the same Save once more. A late request has no page behind it.
export async function guardNumbered(c: AdminContext, stored: StoredRecord, number: number | string, own = false): Promise<boolean | Response> {
  const guarded = await guardRecord(c, stored, String(number));
  if (!(guarded instanceof Response)) return guarded;
  const etag = await numberedTag(stored, number);
  const contents = etag.slice(0, etag.indexOf(".") + 1);
  return own || c.req.header("If-Match")?.includes(contents) ? staleRecord(c, { moved: true, etag }) : guarded;
}

// A list saved whole: its reads and saves answer tagStored, the page sends that tag back, guardRecord refuses.
export async function tagStored(c: AdminContext, stored: StoredRecord): Promise<void> {
  c.header("ETag", await recordTag(stored));
}
