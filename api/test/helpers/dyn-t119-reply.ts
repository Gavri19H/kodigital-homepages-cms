// T119: the shape of the checks' replies, the only place that knows it, read off the replies of ccb214d74. No expectation stands here.
// The funnel's check answers { findings: [...] }. The section's own check answers { ok: true } or, refused, { error, fields: { path: sentence } }:
// it knows only what blocks saving, so nothing else can be put into it.
export type Obj = Record<string, any>;
export interface Put { words: string; level?: "block" | "error" | "warning" | "pass"; key?: string; section?: string; part?: string; rule?: string }

/** The server's own words behind cases 12 to 15. */
export const SERVER = {
  email: "This offer pays with the visitor’s email, but no earlier screen asks for it: buyers see “Please enter your email before checking out” and cannot pay. Add an email question before this checkout.",
  waiting: "Version B of Bay has no visitors now. When an A/B test starts or version A is deleted, they get it as it stands then, so look through its screens first.",
  old: "Old finding on a live funnel: ", gone: "“dyn:l1:abc123” is not a known value in the text",
};
/** The rule and the key the server sends with those words. */
const RULES: Record<string, [string, string]> = {
  [SERVER.email]: ["email_identity_before_checkout", "email_identity_before_checkout.bay.t_one"], [SERVER.waiting]: ["live_change", "live_change.version.b"], [SERVER.gone]: ["unknown_value", "unknown_value.t_one.dyn:l1:abc123"],
};
const isOwn = (json: Obj) => !Array.isArray(json.findings);
export const rowsOf = (json: Obj): Obj[] => json.findings ?? (json.ok === true ? [] : Object.keys(json.fields ?? {}).length ? Object.entries(json.fields).map(([key, message]) => ({ level: "block", key, message })) : json.error ? [{ level: "block", key: "", message: json.error }] : []);
/** The parts of Bay's screens in their order: Title, Text, Continue. */
const AT = ["h_", "t_", "go_"];
export function withRows(json: Obj, rows: Obj[]): Obj {
  if (isOwn(json)) { if (!rows.length) return { ok: true }; if (rows.some(r => r.level !== "block")) throw new Error("the section's own check knows only blocks"); return { error: "Validation failed", fields: Object.fromEntries(rows.map(r => [`content.components[${Math.max(0, AT.findIndex(a => String(r.qid).startsWith(a)))}].props.${r.key}`, r.message])) }; }
  const { quote, quote_name } = json.findings.find((r: Obj) => r.quote) ?? {};
  return { ...json, findings: rows.map(r => r.quote || !quote ? r : { ...r, quote, quote_name, fix_url: `${r.fix_url}&quote_id=${quote}` }) };
}
/** The status that goes with a reply of the section's own check. */
export const statusOf = (json: Obj, was: number): number => !isOwn(json) ? was : json.ok === true ? 200 : was >= 400 ? was : 400;
export const wordsOf = (r: Obj): string => String(r.message ?? "");
export const levelOf = (r: Obj): string => String(r.level ?? "");
export const sectionOf = (r: Obj): string => String(r.section ?? "");
export const identity = (r: Obj) => [r.section, r.qid, r.rule, r.message, r.key, r.fix_url];
export const make = (p: Put): Obj => ({ rule: RULES[p.words]?.[0] ?? p.rule ?? "t119", key: RULES[p.words]?.[1] ?? p.key ?? "k1", level: p.level === "pass" ? "ok" : p.level ?? "warning", message: p.words, section: p.section, qid: p.part, tab: "content", fix_url: `/admin/leadgen/sections/${p.section}/edit?${p.part ? `q=${p.part}&` : ""}tab=content` });
/** The statement of "Walk's count of live funnels". */
export const COUNT = /count\(distinct f\.id\)[\s\S]*leadgen_site_quotes[\s\S]*as live_funnels[\s\S]*json_each/i;
export const UNCHECKED = /has not been checked yet \(offer (.+?)(?:, plan .*)?\)/;
