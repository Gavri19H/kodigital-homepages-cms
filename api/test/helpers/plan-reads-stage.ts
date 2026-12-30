import { afterEach, beforeEach, it, vi } from "vitest";
import type { Env } from "../../src/env";
import { part, state } from "./dyn-look-p01-drawn";
import { seed, SEC, FUNNEL } from "./dyn-look-s6-apply";
import { makeKvStub } from "./leadgen-analytics-harness";
import { env, hasSqlite, type SqliteDb } from "./x06-a2-sqlite";

const run = hasSqlite ? it : it.skip;
let db: SqliteDb, e: Env;
const json = JSON.stringify;
type Part = { type: string; question_id: string };
const button: Part = part("part-button");
const themes = json({ sample: state("part-button", {}, { looks: { button: { "box.fill.colour": "#BBCCAA" } } }).theme });
const edit = { "box.fill.colour": "#abc012" };
const request = (node = button, changes?: object, role = "button", components = [node]) => ({
  scope: "part", targetId: SEC.a, funnelId: FUNNEL, draft: { components }, role, changes,
  part: { partType: node.type, questionId: node.question_id, partIndex: 0 },
});
function store(...components: unknown[]) {
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 61").run(json({ components }));
}
function theme(value: object) {
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = 61").run(json(value));
}
beforeEach(async () => {
  if (!hasSqlite) return;
  db = seed();
  e = { ...env(db), CACHE: makeKvStub().kv };
  store(button);
  theme({ engine: "dyn", theme_id: "sample" });
  await e.CACHE.put("lg-funnel-themes", themes);
});
afterEach(() => { vi.restoreAllMocks(); db?.close(); });

function pages() {
  db.prepare("INSERT INTO leadgen_funnel_pages(id, public_id, variant_id, position) VALUES(1, 'lgpg_one', 61, 0)").run();
  db.prepare("INSERT INTO leadgen_funnel_pages(id, public_id, quote_id, position) VALUES(2, 'lgpg_two', 61, 0)").run();
  db.prepare("INSERT INTO leadgen_funnel_page_slots(id, page_id, position) VALUES(1,1,0),(2,2,0)").run();
  db.prepare("UPDATE leadgen_funnel_variant_sections SET page_id=1,slot_id=1 WHERE section_id=61").run();
  db.prepare("UPDATE leadgen_funnel_variant_sections SET variant_id=NULL,quote_id=61,page_id=2,slot_id=2 WHERE section_id=64").run();
}
function secondVersion() {
  db.prepare(`INSERT INTO leadgen_funnel_variants(id,public_id,funnel_id,variant_label,traffic_allocation_bp)
    VALUES(62,?,61,'B',100)`).run("lgn_" + "2".repeat(26));
  db.prepare("INSERT INTO leadgen_funnel_variant_sections(variant_id,section_id,position) VALUES(62,62,0)").run();
}
const api = "/api/admin/leadgen", sectionPath = api + "/sections/" + SEC.a;
function sendJson(method: string, body: object) {
  return { method, headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" }, body: json(body) };
}
const changed = { ...button, design_overrides: { buttonBackground: "own_113344" } };
const save = sendJson("PATCH", { content_json: { components: [changed] } });

export function wrongMembership() {
  const funnelId = "lgf_" + "2".repeat(26);
  db.prepare("INSERT INTO leadgen_funnels(id,public_id,quote_id,funnel_name,status) VALUES(62,?,61,'Other','active')").run(funnelId);
  return { ...request(button, edit), funnelId };
}

// Two equal versions, each with 42 own sections and a shared first screen. Five contain Checkout.
export function largeQuote(slotted: boolean) {
  theme({ engine: "dyn", theme_id: "sample", looks: { button: { "text.colour": "#223344" } } });
  secondVersion();
  db.prepare("DELETE FROM leadgen_funnel_variant_sections").run();
  db.prepare("UPDATE leadgen_funnel_variants SET traffic_allocation_bp=5000,frame_template_id=1").run();
  db.prepare("UPDATE leadgen_funnels SET frame_config_json=?").run(json({
    version: 1, template: "centered", progress: { style: "dyn_counter", position: "under_header" },
  }));
  db.prepare("INSERT INTO leadgen_dyn_quote_settings(quote_id,area,json) VALUES(61,'progress',?)")
    .run(json({ counter: { hide_on: [], format: "number", place: "header", total: 43 } }));
  db.prepare("INSERT INTO leadgen_quote_default_template SELECT public_id,1 FROM leadgen_quotes").run();
  for (let id = 65; id <= 103; id++) {
    const node = id <= 69 ? { type: "Checkout", question_id: "plans", props: { source: { offer: "sample" } } }
      : { ...button, question_id: "next_" + id };
    db.prepare(`INSERT INTO leadgen_sections(id,public_id,section_name,activity,vertical,headline_text,content_json)
      VALUES(?,?,?,'quote_funnel','life','Example',?)`).run(id, "lgs_" + String(id).padStart(26, "0"),
        "Section " + id, json({ components: [node] }));
  }
  let page = 0;
  for (const variant of [null, 61, 62]) {
    const shared = variant === null, quote = shared ? 61 : null;
    for (let i = 0; i < (shared ? 1 : 42); i++) {
      page++;
      db.prepare("INSERT INTO leadgen_funnel_pages(id,public_id,variant_id,quote_id,position) VALUES(?,?,?,?,?)")
        .run(page, "lgpg_" + String(page).padStart(26, "0"), variant, quote, i);
      const slot = shared && !slotted ? null : page;
      if (slot) db.prepare("INSERT INTO leadgen_funnel_page_slots(id,page_id,position) VALUES(?,?,0)").run(slot, page);
      db.prepare("INSERT INTO leadgen_funnel_variant_sections(variant_id,quote_id,section_id,position,page_id,slot_id) VALUES(?,?,?,?,?,?)")
        .run(variant, quote, shared ? 103 : 61 + i, i, page, slot);
    }
  }
}
export const phone = { "box.fill.colour@phone": "#abc012" };

export { run, db, e, button, edit, request, store, theme, pages, secondVersion, api, sectionPath, sendJson, changed, save, FUNNEL };
