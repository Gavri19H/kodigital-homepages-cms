import type { Context } from "hono";
import { idSelector, parseJsonColumn } from "../../../../admin/leadgen/offers-handlers";
import { leadgenPublicChange } from "../../../../edge/leadgen-change";
import type { Env } from "../../../../env";
import { cacheExecutionCtx } from "../../../html-pipeline";

const headerFields = ["quote_name", "activity", "verticals_json"] as const;
type Field = typeof headerFields[number];
type Header = Record<Field, string> & { id: number; public_id: string };
const columns = "id, public_id, quote_name, activity, verticals_json";

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// The quote API also accepts an encoded array and keeps its string entries in order.
function verticals(value: unknown): string[] {
  const list = typeof value === "string" ? parseJsonColumn(value) : value;
  return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
}

function view(row: Header) {
  return { public_id: row.public_id, quote_name: row.quote_name, activity: row.activity, verticals_json: verticals(row.verticals_json) };
}

export async function patchBoardHeader(c: Context<{ Bindings: Env }>) {
  const id = idSelector("quote", c.req.param("id") ?? "");
  if (!id) return c.json({ error: "Funnel not found." }, 404);
  const body: unknown = await c.req.json().catch(() => null);
  if (!isObject(body) || !isObject(body.changes) || !isObject(body.previous) ||
      Object.keys(body).some(key => key !== "changes" && key !== "previous")) {
    return c.json({ error: "Choose a funnel setting to save." }, 400);
  }
  const { changes, previous } = body;
  const keys = headerFields.filter(key => Object.hasOwn(changes, key));
  if (!keys.length || keys.length !== Object.keys(changes).length || keys.length !== Object.keys(previous).length ||
      keys.some(key => !Object.hasOwn(previous, key))) return c.json({ error: "Choose a valid funnel setting." }, 400);
  const row = await c.env.DB.prepare("SELECT " + columns + " FROM leadgen_quotes WHERE " + id.column + "=?")
    .bind(id.value).first<Header>();
  if (!row) return c.json({ error: "Funnel not found." }, 404);
  const shown = view(row);
  const invalid: Record<string, string> = {};
  const setters: string[] = [], values: string[] = [];
  let stale = false;
  const conflict = () => c.json({ error: "The funnel setting changed. Reload before saving." }, 409);
  for (const key of keys) {
    const raw = changes[key], before = previous[key];
    let next: string | string[];
    if (key === "verticals_json") {
      next = verticals(raw);
      if (!next.length) invalid.verticals = "At least one vertical is required";
      if (!Array.isArray(before) || !before.every(item => typeof item === "string")) {
        return c.json({ error: "Supply the previously shown verticals." }, 400);
      }
    } else {
      next = typeof raw === "string" ? raw.trim() + (raw.trim() ? "!" : "") : "";
      if (!next) invalid[key] = key === "quote_name" ? "Funnel name cannot be empty" : "activity cannot be empty";
      if (typeof before !== "string") return c.json({ error: "Supply the previously shown funnel setting." }, 400);
    }
    const current = JSON.stringify(shown[key]);
    if (current === JSON.stringify(next)) continue; // A retry of an acknowledged value needs no write.
    if (current !== JSON.stringify(before)) stale = true;
    setters.push(key + "=?");
    values.push(typeof next === "string" ? next : JSON.stringify(next));
  }
  if (Object.keys(invalid).length) return c.json({ error: "Validation failed", fields: invalid }, 400);
  if (stale) return conflict();
  if (!setters.length) return c.json(shown);

  // Compare just the requested fields at write time. Other editors can commit to
  // the same quote while this request validates, including changes to its status.
  const guards = keys.map(key => key + " IS ?").join(" AND ");
  const updated = await c.env.DB.prepare("UPDATE leadgen_quotes SET " + setters.join(", ") +
    ", updated_at=unixepoch() WHERE id=? AND " + guards + " RETURNING " + columns)
    .bind(...values, row.id, ...keys.map(key => row[key])).first<Header>();
  if (!updated) return conflict();
  await leadgenPublicChange(c.env, cacheExecutionCtx(c) as ExecutionContext | undefined,
    { quoteIds: [updated.id], reason: "leadgen.quote.update" });
  return c.json(view(updated));
}
