// T119: the shape of the checks' replies, the only place that knows it. Written blind as a guess; after the blind commit only THIS file
// (names of fields, the server's own long sentences) is put right from the real replies. No expectation stands here.
export type Obj = Record<string, any>;
export interface Put { words: string; level?: "block" | "error" | "warning" | "pass"; key?: string; section?: string; part?: string; rule?: string }

export const rowsOf = (json: Obj): Obj[] => (json.items ?? json.problems ?? json.issues ?? []) as Obj[];
export const withRows = (json: Obj, rows: Obj[]): Obj => ({ ...json, [json.items ? "items" : json.problems ? "problems" : "issues"]: rows });
export const wordsOf = (r: Obj): string => String(r.message ?? r.text ?? "");
export const levelOf = (r: Obj): string => String(r.severity ?? r.level ?? "");
export const sectionOf = (r: Obj): string => String(r.section_id ?? r.section ?? "");
export const make = (p: Put): Obj => ({ severity: p.level ?? "warning", message: p.words, path: p.key ?? "k1", section_id: p.section, question_id: p.part, code: p.rule ?? "t119" });
/** The server's own words behind cases 12 to 15. */
export const SERVER = { email: "", waiting: "", old: "Old finding on a live funnel: ", gone: "“dyn:l1:abc123” is not a known value in the condition" };
/** The statement of "Walk's count of live funnels". */
export const COUNT = /count\([\s\S]*leadgen_site_quotes|leadgen_site_quotes[\s\S]*count\(/i;
export const UNCHECKED = /has not been checked yet \(offer (.+?), plan/;
