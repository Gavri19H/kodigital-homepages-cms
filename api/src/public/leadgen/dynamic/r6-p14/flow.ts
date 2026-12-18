import type { Context } from "hono";
import type { Env } from "../../../../env";
import type { RuleBuilderField } from "../../../../admin/leadgen/rule-fields";
import { forgetConnectorsArea } from "../l11/server/area-cache";
import { flowArea, readL12SettingsRow, type L12Screen } from "../l12/area";
import { dynAdminRoutes } from "../registry";

type FlowField = "report_name" | "show_when";
type ScreenField = RuleBuilderField & { screens?: string[]; known_on?: string[] };
export const FLOW_PATH = "r6-p14/flow";

// Both panels edit the canonical flow.screens row. Compare the specific opened values, then
// use a D1 compare-and-swap on the complete JSON so an intervening edit to a sibling survives.
export async function patchRegistrationFlow(c: Context<{ Bindings: Env }>): Promise<Response> {
  const quoteId = Number(c.req.query("quote_id"));
  const section = c.req.query("section") ?? "";
  if (!Number.isSafeInteger(quoteId) || quoteId < 1 || !/^lgs_[\w-]+$/.test(section)) return c.json({ error: "Choose a funnel section." }, 400);
  const changes = await c.req.json().catch(() => null);
  if (!changes || typeof changes !== "object" || Array.isArray(changes) || !Object.keys(changes).length ||
      !Object.entries(changes).every(([key, value]) => (key === "report_name" || key === "show_when") &&
        value !== null && typeof value === "object" && Object.hasOwn(value, "before") && Object.hasOwn(value, "after")))
    return c.json({ error: "Choose a registration field to edit." }, 400);
  const db = c.env.DB;
  const quote = await db.prepare("SELECT public_id FROM leadgen_quotes WHERE id=?").bind(quoteId).first<{ public_id: string }>();
  if (!quote) return c.json({ error: "Funnel not found." }, 404);
  // Use the flow editor's own list of sections, rule fields, saved answer choices and their
  // availability before this screen. These lookups already account for shared first pages.
  const flow = dynAdminRoutes().find(route => route.method === "GET" && route.path === "l12/flow");
  if (!flow) return c.json({ error: "Flow settings could not be loaded." }, 503);
  const reply = await flow.handler(c);
  if (!reply.ok) return reply;
  const lookups = await reply.json() as { screens: { public_id: string }[]; rule_fields: ScreenField[] };
  if (!lookups.screens.some(s => s.public_id === section)) return c.json({ error: "This funnel does not use the section." }, 409);
  for (let attempt = 0; attempt < 3; attempt++) {
    const stored = await readL12SettingsRow(db, quoteId);
    const settings = stored?.settings ?? { v: 1 };
    const screens = settings.screens ?? [];
    const row: L12Screen = screens.find(s => s.section === section) ?? { section };
    let changed = false;
    for (const name of Object.keys(changes) as FlowField[]) {
      const { before, after } = changes[name];
      const current = JSON.stringify(row[name] ?? null);
      if (current === JSON.stringify(after)) continue;
      if (current !== JSON.stringify(before)) return c.json({ error: "This setting changed elsewhere. Reopen the section." }, 409);
      if (after === null) delete row[name];
      else Object.assign(row, { [name]: after });
      changed = true;
    }
    if (!changed) return c.json({ saved: true });
    const rows = screens.filter(s => s !== row || Object.keys(row).length > 1);
    if (!rows.includes(row) && Object.keys(row).length > 1) rows.push(row);
    if (rows.length) settings.screens = rows;
    else delete settings.screens;
    const issue = flowArea.validate(settings)[0];
    if (issue) return c.json({ error: issue.message }, 400);
    if (Object.hasOwn(changes, "show_when")) {
      for (const condition of row.show_when?.conditions ?? []) {
        const field = lookups.rule_fields.find(f => f.internal_field === condition.when);
        if (!field || field.screens?.includes(section) || (field.screens && !field.known_on?.includes(section)))
          return c.json({ error: "Choose a field available before this screen." }, 400);
        const choices = field.stored_choices?.length ? field.stored_choices.map(x => x.stored) : field.choices?.map(x => x.value);
        const values = condition.op === "in" || condition.op === "not_in" ? condition.values ?? [] :
          condition.op === "eq" || condition.op === "neq" ? [condition.value] : [];
        if (choices?.length && values.some(value => !choices.some(choice => choice === value ||
          (typeof choice === "boolean" && String(choice) === value) || (typeof value === "boolean" && String(value) === choice))))
          return c.json({ error: "Choose one of the field’s stored answers." }, 400);
      }
    }
    const json = JSON.stringify(settings);
    if (new TextEncoder().encode(json).length > 65536) return c.json({ error: "Flow settings exceed 64 KB." }, 413);
    // Slice 3.1d: a save that would switch a funnel's engine is refused.
    const { engineSwitchRefusal } = await import("../../look/engine-guard");
    const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId, area: "flow", json }] });
    if (refused) return c.json(refused, 409);
    const result = stored
      ? await db.prepare("UPDATE leadgen_dyn_quote_settings SET json=?, updated_at=CURRENT_TIMESTAMP WHERE quote_id=? AND area='flow' AND json=?")
        .bind(json, quoteId, stored.json).run()
      : await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (?,'flow',?) ON CONFLICT DO NOTHING")
        .bind(quoteId, json).run();
    if (result.meta.changes) {
      forgetConnectorsArea(quote.public_id);
      c.set("l12SavedQuoteId", quoteId);
      return c.json({ saved: true });
    }
  }
  return c.json({ error: "Flow changed during this save. Try again." }, 409);
}
