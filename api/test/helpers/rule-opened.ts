// Contract X86: a rule save names in `opened` what its page had read. A test that is not about two windows reads the stored
// rule right before its save, as a freshly loaded page does.
type Row = Record<string, unknown>;
const RULE_PATH = /\/(?:(routing-rules)|variants\/[^/]+\/rules)\/([^/?]+)$/;

export async function withOpened(db: unknown, method: string, path: string, body: unknown): Promise<unknown> {
  const rule = method === "PATCH" ? RULE_PATH.exec(path) : null;
  if (!rule || body === null || typeof body !== "object" || "opened" in body) return body;
  const table = rule[1] ? "leadgen_quote_routing_rules" : "leadgen_funnel_rules", id = decodeURIComponent(rule[2]!);
  const row = await (db as D1Database).prepare(`SELECT * FROM ${table} WHERE ${/^\d+$/.test(id) ? "id" : "public_id"} = ? LIMIT 1`).bind(id).first<Row>();
  if (!row) return body;
  const read: Row = { ...row, conditions_json: JSON.parse(String(row.conditions_json)), redirect_url_allowlisted: row.redirect_url_allowlisted !== 0 };
  return { ...body, opened: Object.fromEntries(Object.keys(body).map(key => [key, read[key] ?? null])) };
}
