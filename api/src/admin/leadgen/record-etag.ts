import { sha256Hex } from "../../leadgen/meta-hash";
import type { AdminContext } from "./offers-handlers";

// Each endpoint versions its own stored JSON, independent of the editor projection.
type StoredRecord = string | null | object;

async function recordTag(stored: StoredRecord): Promise<string> {
  const json = typeof stored === "string" ? stored : JSON.stringify(stored ?? null);
  return `"r-${await sha256Hex(json)}"`;
}

export async function recordJson(c: AdminContext, stored: StoredRecord, payload: Record<string, unknown>): Promise<Response> {
  c.header("ETag", await recordTag(stored));
  return c.json(payload);
}

export function staleRecord(c: AdminContext): Response {
  return c.json({ error: "Someone else saved changes. Reload and try again." }, 412);
}

// As for sections, only a specific matching revision needs an in-write guard.
export async function guardRecord(c: AdminContext, stored: StoredRecord): Promise<boolean | Response> {
  const match = c.req.header("If-Match")?.trim();
  if (match === undefined || match === "*") return false;
  const current = await recordTag(stored);
  if (!match.split(",").some(tag => tag.trim().replace(/^W\//, "") === current)) return staleRecord(c);
  return true;
}
