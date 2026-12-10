import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const path = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
// Walk 13, as exported in snapshot-3. Keep the bound nodes on checkouts without the evidence tree.
const example = {
  id: 71, public_id: "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2", section_name: "Walk 13 height",
  headline_text: "What's your height?", subheadline_text: "We'll use this to determine your ideal weight loss pace.",
  activity: "Walk challenge", vertical: "Walking", continue_mode: "button",
  content_json: JSON.stringify({ components: [
    { type: "QuestionHeadline", question_id: "q_bound_headline", bind: "section_headline" },
    { type: "Subheadline", question_id: "q_bound_subheadline", bind: "section_subheadline" },
  ] }),
};
const source = process.env.P06_TEST_SNAPSHOT || path;
const row = existsSync(source) ? (JSON.parse(readFileSync(source, "utf8")) as typeof example[]).find(r => r.id === 71)! : example;
const route = "/api/admin/leadgen/sections/" + row.public_id;

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
let db: SqliteDb;
beforeAll(() => {
  db = createDb();
  db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, headline_text, subheadline_text, activity, vertical, continue_mode, status, content_json) VALUES (?,?,?,?,?,?,?,?,'active',?)")
    .run(row.id, row.public_id, row.section_name, row.headline_text, row.subheadline_text, row.activity, row.vertical, row.continue_mode, row.content_json);
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status) VALUES (16, 'lgq_p06', 'Walk', ?, ?, 'active')")
    .run(row.activity, JSON.stringify([row.vertical]));
  db.prepare("INSERT INTO leadgen_funnels (id,public_id,quote_id,funnel_name,status) VALUES (41,'lgf_p06',16,'Walk A','active')").run();
  db.prepare("INSERT INTO leadgen_funnel_variants (id,public_id,funnel_id,variant_label,traffic_allocation_bp) VALUES (43,'lgn_p06',41,'A',10000)").run();
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id,section_id,position) VALUES (43,?,0)").run(row.id);
});
afterAll(() => { db?.close(); vi.unstubAllGlobals(); });

function saved() {
  return db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(row.id) as typeof row;
}
function request(path: string, method: string, body?: unknown) {
  return admin.request(path, {
    method, headers: { "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }),
  }, env(db));
}

it.each(["", "&quote_id=16"])("serves the P06 title controls and performs zero database writes for the loaded section %s", async query => {
  const before = saved();
  const changes = () => db.prepare("SELECT total_changes() AS n").get();
  const start = changes();
  const editor = await request("/admin/leadgen/sections/" + row.id + "/edit?inspector=2" + query, "GET");
  expect(editor.status).toBe(200);
  const html = await editor.text();
  const tag = html.match(/<div[^<>]*data-insp-control="part-headline\/style\/size"[^<>]*>/)?.[0];
  expect(tag).toBeDefined();
  expect(tag).not.toContain("data-insp-pending");
  const untouched = await request(route, "PATCH", { content_json: before.content_json, headline_text: before.headline_text,
    subheadline_text: before.subheadline_text, answer_maps: [], selected_offers: [] });
  expect(untouched.status).toBe(200);
  expect(saved()).toEqual(before);
  expect(changes()).toEqual(start);
});

it("validates, persists and previews a title appearance while keeping the other Walk 13 parts byte-identical", async () => {
  const before = saved();
  const content = JSON.parse(before.content_json);
  const title = content.components[0];
  title.props = { ...title.props, dyn: { ...title.props?.dyn, title_appearance: { size: "extra_large" } } };
  const body = { content_json: JSON.stringify(content) };
  const edit = await request(route, "PATCH", body);
  expect(edit.status, (await edit.clone().text()).slice(0, 240)).toBe(200);
  const next = saved();
  expect(JSON.parse(next.content_json)).toEqual(content);
  expect(next.headline_text).toBe(before.headline_text);
  expect(next.subheadline_text).toBe(before.subheadline_text);
  const baseline = JSON.parse(before.content_json);
  expect(JSON.stringify(JSON.parse(next.content_json).components.slice(1))).toBe(JSON.stringify(baseline.components.slice(1)));
  const preview = await request("/api/admin/leadgen/sections/preview", "POST", { ...body, headline_text: row.headline_text,
    subheadline_text: row.subheadline_text, viewport: "mobile", runtime: true });
  expect(preview.status).toBe(200);
  const rendered = (await preview.json() as { preview: { mobile: string; desktop: string; events_html: string } }).preview;
  for (const surface of [rendered.desktop, rendered.mobile, rendered.events_html]) {
    const heading = surface.match(/<h1\b[^>]*class="lg-headline"[^>]*>/)?.[0];
    expect(heading).toBeDefined();
    expect(heading).toContain("font-size:");
  }
  title.props.dyn.title_appearance.size = "unsupported";
  expect((await request(route, "PATCH", { content_json: content })).status).toBe(400);
  expect(saved()).toEqual(next);
});
