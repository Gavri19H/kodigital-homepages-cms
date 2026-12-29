import { describe, afterAll, beforeAll, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { adminCall, THEMES_KEY, type Row } from "./helpers/dyn-look-b3";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env as makeEnv } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, unknown>;
const db = createDb();
const env = makeEnv(db);
const { kv, store } = makeKvStub();
env.CACHE = Object.assign(kv, {
  async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  async list(o?: { prefix?: string }) {
    return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
  },
});
env.LEADGEN_CONFIG_SIGNING_KEY = "reader-test-only";
let funnel: string, variant: string, quote: string, section: string;
const frame = { version: 1, template: "centered" };
const own = { version: 1, palette: { text_primary: "#623187" }, typography: { body: "manrope" } };
const content = { components: [
  { type: "QuestionHeadline", question_id: "title", bind: "section_headline", props: {} },
  { type: "TwoButtonYesNo", question_id: "check", question_key: "check_key", internal_field: "check_field", answer_type: "boolean" },
  { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
] };
async function request(method: string, path: string, body?: unknown, status = 200) {
  const r = await adminCall(env, method, path, body);
  expect(r.status, path + " " + r.text.slice(0, 350)).toBe(status);
  return JSON.parse(r.text);
}
function seed(theme: unknown) {
  db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify(theme), funnel);
  const records = store.get(THEMES_KEY);
  store.clear();
  if (records) store.set(THEMES_KEY, records);
}
const stored = () => (db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(funnel) as Row).theme_json;
beforeAll(async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No external requests"));
  addSite(db, "reader", "Reader", "finance");
  db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('reader','reader.example','active')").run();
  const q = await request("POST", "/quotes", { quote_name: "Reader", activity: "quote_funnel", verticals: ["finance"] }, 201);
  quote = q.public_id;
  funnel = q.funnels[0].public_id;
  variant = q.funnels[0].variants[0].public_id;
  section = mintPublicId("section");
  const insert = db.prepare("INSERT INTO leadgen_sections (public_id,section_name,activity,vertical,headline_text,content_json,continue_mode,status) VALUES (?,?,'quote_funnel','finance','Question',?,'button','active')");
  insert.run(section, "Question", JSON.stringify(content));
  await request("PUT", "/variants/" + variant, { pages: [{ slots: [{ kind: "fixed", section_id: section }] }] });
  db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE public_id=?").run(JSON.stringify(frame), funnel);
  const first = insert.run(mintPublicId("section"), "First", JSON.stringify(content).replaceAll("check", "start"));
  const shared = db.prepare("INSERT INTO leadgen_funnel_pages (public_id,quote_id,position) VALUES (?,?,0)").run(mintPublicId("funnel_page"), q.id);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id,section_id,position,page_id) VALUES (?,?,0,?)").run(q.id, first.lastInsertRowid, shared.lastInsertRowid);
  await request("PUT", `/quotes/${quote}/activation/reader`, { enabled: true, slug: "first" });
});
afterAll(() => { db.close(); vi.restoreAllMocks(); });

const cases = [
  ["controls", "button_size", "s", "Size", ".lg-btn", "min-height"],
  ["controls", "field_height", "large", "Field height", ".lg-input", "min-height"],
  ["controls", "field_look", "underline", "Field look", ".lg-input", "border-style"],
  ["controls", "field_label", "inside_field", "Label", ".lg-label:has(+ .lg-input)", "margin-bottom"],
  ["typography", "headline_weight", 500, "Heading weight", ".lg-headline", "font-weight"],
  ["typography", "base_px", 20.5, "Body text size, exact", ".lg-subheadline", "font-size"],
  ["typography", "headline_px", 48, "Heading size, exact", ".lg-headline", "font-size"],
  ["typography", "line_height", "airy", "Line height", ".lg-headline", "line-height"],
  ["typography", "small_labels", "as_written", "Small labels", ".lg-category", "text-transform"],
] as const;
const all = { ...own, controls: {}, typography: { ...own.typography } };
for (const [group, key, value] of cases) Object.assign(all[group], { [key]: value });

// P01-OWN-THEME's inline funnel and all nine settings in one Save.
describe("piece 2", () => {
  it("T468.1-22 P10:OM-14 saves every setting without a saved theme", async () => {
    seed(own);
    const response = await adminCall(env, "PUT", `/funnels/${funnel}/theme`, {theme_json: all});
    const row = JSON.parse(String(stored()));
    const reread = await request("GET", `/funnels/${funnel}/theme`);
    const missing = cases.filter(([group,key,value]) => row[group]?.[key] !== value).map(c => c[1]);
    expect(response.status, "Save inline theme → " + response.status + " missing " + missing.join(",") +
      " expected 200 and all nine stored. " + response.text.slice(0,180)).toBe(200);
    expect(row).toMatchObject(all);
    expect(reread.own ?? reread.theme_json ?? reread.theme).toMatchObject(all);
  });
});
import "./helpers/dyn-t468-p16";
