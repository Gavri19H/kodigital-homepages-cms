import { readThemeRecords } from "../../../../public/leadgen/designs/theme-store";
import { L1_LOOK_AREA, RETURNING_RULE_FIELD, validateLook, type L1Look } from "../../../../public/leadgen/dynamic/l1/look";
import { registerDynAdminRoute, type DynIssue } from "../../../../public/leadgen/dynamic/registry";
import type { AdminContext } from "../../offers-handlers";
import type { RuleBuilderField } from "../../rule-fields";
import { quoteId } from "./variables-routes";

// Quote > Themes > "Use this other theme when" (public/leadgen/dynamic/l1/look.ts).
// GET: the saved rule, the saved theme presets to pick from and the rule fields.
// PUT { look }: save the rule (picked preset, picked fields), or { look: null } to turn it off.
export const LOOK_PATH = "l1/look";

// "Email is already a customer" is answered only by an App account connector,
// as in Flow > "Show this screen only when" (l12/flow-routes.ts).
const ALREADY_CUSTOMER_FIELD = "dyn:l11:already_customer";
async function hasAppAccountConnector(db: D1Database, id: number): Promise<boolean> {
  try {
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
      .bind(id).first<{ json: string }>();
    const area = row ? JSON.parse(row.json) as { connectors?: Array<{ kind?: unknown } | null> } | null : null;
    return Array.isArray(area?.connectors) && area.connectors.some(connector => connector?.kind === "app_account");
  } catch {
    return false;
  }
}

// The same picked fields a part's show-when and a screen rule offer (every answer
// of the quote, then the dynamic fields), plus "Returning visitor".
export async function lookRuleFields(db: D1Database, id: number): Promise<RuleBuilderField[]> {
  const [{ questionRuleFields }, { quoteSections }] = await Promise.all([
    import("../../rule-fields"), import("../../../../public/leadgen/dynamic/l1/samples"),
  ]);
  const [sections, appAccount] = await Promise.all([quoteSections(db, id), hasAppAccountConnector(db, id)]);
  const fields = (await questionRuleFields(sections, { db, quoteId: id }))
    .filter(field => appAccount || field.internal_field !== ALREADY_CUSTOMER_FIELD);
  return [...fields, RETURNING_RULE_FIELD];
}

async function readLook(db: D1Database, id: number): Promise<L1Look | null> {
  try {
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(id, L1_LOOK_AREA).first<{ json: string }>();
    const value: unknown = row ? JSON.parse(row.json) : null;
    return validateLook(value).length ? null : value as L1Look;
  } catch {
    // Older databases lack the table; an unreadable row reads as no rule.
    return null;
  }
}

async function themeOptions(c: AdminContext) {
  const records = await readThemeRecords(c.env.CACHE);
  return Object.values(records).map(({ id, name }) => ({ id, name }));
}

async function getLook(c: AdminContext, id: number): Promise<Response> {
  const [look, themes, ruleFields] = await Promise.all([readLook(c.env.DB, id), themeOptions(c), lookRuleFields(c.env.DB, id)]);
  return c.json({ look, themes, rule_fields: ruleFields });
}

async function putLook(c: AdminContext, id: number): Promise<Response> {
  const { readJsonBody } = await import("../../offers-handlers");
  const body = await readJsonBody(c);
  if (body === null || !("look" in body)) return c.json({ error: "Send { look } or { look: null }." }, 400);
  const db = c.env.DB;
  if (body.look === null) {
    await db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?").bind(id, L1_LOOK_AREA).run();
    return c.json({ look: null });
  }
  const issues: DynIssue[] = validateLook(body.look);
  if (issues.length) return c.json({ issues }, 400);
  const look = body.look as L1Look;
  const [themes, fields] = await Promise.all([themeOptions(c), lookRuleFields(db, id)]);
  if (!themes.some(theme => theme.id === look.theme_id)) {
    issues.push({ path: "theme_id", code: "unknown_look_theme", message: "Choose one of the saved themes." });
  }
  const offered = new Set(fields.map(field => field.internal_field));
  look.when.conditions.forEach((condition, index) => {
    if (!offered.has(condition.when)) {
      issues.push({ path: `when.conditions[${index}].when`, code: "unknown_look_field",
        message: `Condition ${index + 1} uses a field this quote no longer has. Choose another field.` });
    }
  });
  if (issues.length) return c.json({ issues }, 400);
  await db.prepare(`
    INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)
    ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json, updated_at = datetime('now')
  `).bind(id, L1_LOOK_AREA, JSON.stringify(look)).run();
  return c.json({ look });
}

function withQuote(handler: (c: AdminContext, id: number) => Promise<Response>) {
  return async (c: AdminContext) => {
    const id = await quoteId(c);
    return id === null ? c.json({ error: "Quote not found" }, 404) : handler(c, id);
  };
}

export function registerL1LookRoutes(): void {
  registerDynAdminRoute({ lane: "l1", method: "GET", path: LOOK_PATH, handler: withQuote(getLook) });
  registerDynAdminRoute({ lane: "l1", method: "PUT", path: LOOK_PATH, handler: withQuote(putLook), publicChange: { quoteId } });
}
