import type { Context } from "hono";
import type { Env } from "../../../../env";
import { validateAccountLook, type AccountLook } from "./settings";

// "Look for the whole funnel": the funnel's default registration-form look, one quote area row
// (leadgen_dyn_quote_settings area "create_account"). A form's own look keys win over it.
export const ACCOUNT_AREA = "create_account";
export const FUNNEL_LOOK_PATH = "r6-p14/funnel-default";
// "Saved looks": named registration-form looks, one admin-scoped KV list beside the component presets.
export const SAVED_LOOKS_KV_KEY = "lg-r6-p14-account-looks";
export const SAVED_LOOKS_PATH = "r6-p14/saved";
const SAVED_LOOKS_MAX = 200;

type SavedLook = { name: string; look: AccountLook };

function quoteIdOf(c: Context): number | null {
  const id = Number(c.req.query("quote_id"));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function readArea(db: D1Database, quoteId: number): Promise<string | null> {
  const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .bind(quoteId, ACCOUNT_AREA).first<{ json: string }>();
  return row?.json ?? null;
}

function parsed(json: string | null): AccountLook | null {
  if (json === null) return null;
  try {
    const value: unknown = JSON.parse(json);
    return validateAccountLook(value).length ? null : value as AccountLook;
  } catch { return null; }
}

export async function getFunnelLook(c: Context<{ Bindings: Env }>): Promise<Response> {
  const quoteId = quoteIdOf(c);
  if (quoteId === null) return c.json({ error: "Choose a funnel." }, 400);
  return c.json({ look: parsed(await readArea(c.env.DB, quoteId)) });
}

// Body { before, after }: `before` is the look the person saw, `after` the new default (null = no default).
// A concurrent change returns 409, never overwrites it.
export async function putFunnelLook(c: Context<{ Bindings: Env }>): Promise<Response> {
  const quoteId = quoteIdOf(c);
  if (quoteId === null) return c.json({ error: "Choose a funnel." }, 400);
  const body = await c.req.json().catch(() => null) as { before?: unknown; after?: unknown } | null;
  if (!body || typeof body !== "object" || !("before" in body) || !("after" in body))
    return c.json({ error: "Choose a registration form look." }, 400);
  if (body.after !== null) {
    const issue = validateAccountLook(body.after)[0];
    if (issue) return c.json({ error: issue.message }, 400);
  }
  const db = c.env.DB;
  const quote = await db.prepare("SELECT id FROM leadgen_quotes WHERE id = ?").bind(quoteId).first();
  if (!quote) return c.json({ error: "Funnel not found." }, 404);
  const stored = await readArea(db, quoteId);
  const current = parsed(stored);
  if (JSON.stringify(current) === JSON.stringify(body.after)) return c.json({ saved: true, look: current });
  if (JSON.stringify(current) !== JSON.stringify(body.before ?? null))
    return c.json({ error: "The funnel's look changed elsewhere. Reopen the section." }, 409);
  const result = body.after === null
    ? await db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ? AND json = ?")
      .bind(quoteId, ACCOUNT_AREA, stored).run()
    : stored === null
      ? await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
        .bind(quoteId, ACCOUNT_AREA, JSON.stringify(body.after)).run()
      : await db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ?, updated_at = CURRENT_TIMESTAMP WHERE quote_id = ? AND area = ? AND json = ?")
        .bind(JSON.stringify(body.after), quoteId, ACCOUNT_AREA, stored).run();
  if (!result.meta.changes) return c.json({ error: "The funnel's look changed elsewhere. Reopen the section." }, 409);
  return c.json({ saved: true, look: body.after });
}

async function readSaved(kv: KVNamespace): Promise<SavedLook[]> {
  try {
    const value: unknown = JSON.parse(await kv.get(SAVED_LOOKS_KV_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is SavedLook => !!item && typeof item === "object" &&
      typeof item.name === "string" && !validateAccountLook(item.look).length) : [];
  } catch { return []; }
}

export async function listSavedLooks(c: Context<{ Bindings: Env }>): Promise<Response> {
  return c.json({ looks: await readSaved(c.env.CACHE) });
}

export async function saveLook(c: Context<{ Bindings: Env }>): Promise<Response> {
  const body = await c.req.json().catch(() => null) as { name?: unknown; look?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 64) return c.json({ error: "Name the look (up to 64 characters)." }, 400);
  const issue = validateAccountLook(body?.look)[0];
  if (issue) return c.json({ error: issue.message }, 400);
  const looks = (await readSaved(c.env.CACHE)).filter(item => item.name !== name);
  if (looks.length >= SAVED_LOOKS_MAX) return c.json({ error: "Up to 200 saved looks. Remove one first." }, 400);
  looks.push({ name, look: body!.look as AccountLook });
  await c.env.CACHE.put(SAVED_LOOKS_KV_KEY, JSON.stringify(looks));
  return c.json({ saved: true, looks });
}
