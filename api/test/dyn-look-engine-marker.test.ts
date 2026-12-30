import { withLogoChip } from "./helpers/no-logo-chip";
import { withNumber23, withoutFirstMoment } from "./helpers/recorded-page";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { dynamicControlCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { LG_DYN_ENGINE_FILE } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { readEngineMarker } from "../src/public/leadgen/look/engine";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { partLookRows } from "../src/public/leadgen/look/write-through";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const site = "marker";
const always = ["f-history", "l3-prefetch", "l12"];
const zip = { type: "ZIPInputQuestion", question_id: "postal", internal_field: "postal", answer_type: "string" };
let db: SqliteDb;

beforeEach(() => {
  db = seed();
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
  // Remove both legacy title sizes in the fixture so only the test's inputs can choose the engine.
  db.prepare("UPDATE leadgen_sections SET content_json = ?").run('{"components":[]}');
  setContent({ components: [zip] });
});
afterEach(() => db.close());

function setContent(content: object) {
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), SEC.a);
}

function marked() {
  const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string | null };
  return readEngineMarker(row.theme_json);
}

async function saveLastGroup() {
  const choice = {
    type: "ButtonAnswerGroup", question_id: "q", internal_field: "choice", answer_type: "enum",
    props: { label: "Choose", dyn: { answer_style: { look: "tall_cards" } } },
    choices: ["a", "b"].map(value => ({ value, label: value, analytics_id: value })),
  };
  const content = { components: [choice] };
  setContent(content);
  expect(marked()).toBe(false);
  const plan = planLookSave({ scope: "part", targetId: SEC.a, rows: partLookRows(choice),
    current: { section: { content_json: content }, nodePath: [0] }, role: "answer_card", changes: { "place.variant": "cards" } });
  const request = lookSaveRequests(plan)[0]!;
  const reply = await call(db, request.method, request.url, request.body);
  expect(reply.status, JSON.stringify(reply.json.fields)).toBe(200);
  expect(marked()).toBe(true);
  const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
  const saved = JSON.parse(row.content_json);
  expect(saved.components[0].props.dyn ?? {}).toEqual({});
  expect(saved.components[0].look).toEqual({ answer_card: { "place.variant": "cards" } });
  return saved;
}

async function get(path: string) {
  const response = await leadgenPublicRouter.request("https://" + site + ".example" + path, { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
  expect(response.status).toBe(200);
  return response.text();
}

async function page() {
  const html = await get("/lg");
  const config: LeadgenPublicConfig = JSON.parse(/id="lg-config">([^<]+)/.exec(html)![1]!);
  const { buildPublicConfig, loadAnswerMapVersions } = await import("../src/public/leadgen/config-dto");
  const { getFunnelDesign } = await import("../src/public/leadgen/designs/registry");
  const { resolveActivatedFunnelByVariant } = await import("../src/public/leadgen/resolver");
  const resolved = (await resolveActivatedFunnelByVariant(env(db), site, config.funnel_variant_id))!;
  const stored = buildPublicConfig(resolved, getFunnelDesign(resolved.variant.funnel_design_id),
    await loadAnswerMapVersions(env(db).DB, resolved.sections));
  expect(JSON.parse(await get("/lg/config/" + config.funnel_variant_id))).toEqual(stored);
  const scripts = Array.from(html.matchAll(/<script src="\/lg\/runtime\/dyn\/([^"]+)"/g), m => m[1]!).sort();
  return { html, config, scripts };
}

async function checkPreview(content: object, expectedPacks: string[]) {
  const reply = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
    section_public_id: SEC.a, content_json: content, theme_from: { funnel_public_id: FUNNEL },
    viewport: "mobile", runtime: true, studio_play: true, play_screen: true,
  });
  expect(reply.status).toBe(200);
  const { events_html } = reply.json.preview as { events_html: string };
  expect(events_html).toContain("<script data-lg-dyn-engine>");
  const packs = Array.from(events_html.matchAll(/<script data-lg-dyn-pack="([^"]+)"/g), m => m[1]);
  expect(packs).toEqual(expect.arrayContaining(expectedPacks));
  expect(events_html).toContain(dynamicControlCss);
}

const files = (...packs: string[]) => [LG_DYN_ENGINE_FILE, ...packs.map(name => LG_DYN_PACKS[name]!.file)].sort();
// Full response bytes captured before the marker fix at f8d47a229 with PARTPACKS applied.
// T455.2-10 and T455.2-11 added the line behind Back and the waiting of an early Continue: exactly these are taken out first.
const digest = (html: string) => createHash("sha256").update(html).digest("hex");

it("keeps the dynamic config and all five scripts when a look save clears the last answer style", async () => {
  const saved = await saveLastGroup();
  const { html, config, scripts } = await page();
  expect.soft(scripts).toEqual(files("r6-p01", ...always));
  expect(html).toContain('data-r6-answer-look="tall_cards"');
  const { look, props, ...choice } = saved.components[0];
  setContent({ components: [{ ...choice, props: { ...props, dyn: { answer_style: { look: "tall_cards" } } } }] });
  const old = await page();
  expect(config.sections[0]!.components[0]!.dyn).toEqual(old.config.sections[0]!.components[0]!.dyn);
  expect(config.dyn?.quote?.flow).toMatchObject({
    screens: expect.arrayContaining([expect.objectContaining({ section: SEC.a, report_name: "Synthetic 0" })]),
  });
});

it("loads maps and the keyboard controls for a ZIP question on the marker alone", async () => {
  await markNewerEngine(db, FUNNEL);
  // Report names would add dyn.quote.flow and hide a missing marker in both pack scans.
  db.prepare("UPDATE leadgen_sections SET section_name = ''").run();
  const { html, config, scripts } = await page();
  expect(config.dyn).toBeUndefined();
  expect(scripts).toEqual(files(...always, "l1-maps"));
  expect(html).toContain(dynamicControlCss);
  await checkPreview({ components: [zip] }, [...always, "l1-maps"]);
});

it("loads the required dynamic packs in the section runtime preview after the same save", async () => {
  const content = await saveLastGroup();
  await checkPreview(content, always);
});

it("preserves the served bytes when only the frame progress style selects the dynamic engine", async () => {
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?")
    .run(JSON.stringify({ version: 1, template: "centered", progress: { style: "dyn_sections" } }));
  expect(marked()).toBe(false);
  const { html, scripts } = await page();
  expect(scripts).toEqual(files("l1", "l6-text", "l6-progress"));
  expect(html).not.toContain(dynamicControlCss);
  const normalized = html.replace(/(\/lg\/runtime\/dyn\/[a-z0-9-]+)\.[a-f0-9]{8}\.js\b/g, "$1.js");
  expect(digest(withLogoChip(withoutFirstMoment(normalized)))).toBe("7f4d6bcd12874a2f88ad2f8d2622f8e7e854f319cf7c2cc790719a40ef0354a2");
});

it("preserves the served bytes of a classic funnel", async () => {
  expect(marked()).toBe(false);
  const { html, scripts } = await page();
  expect(scripts).toEqual([]);
  expect(html).not.toContain("/lg/runtime/dyn/");
  expect(digest(withoutFirstMoment(withNumber23(html)))).toBe("02ef50f5bacc80956dd701f15291dd754c542746173a27a140ed6522ebfcc2bf");
});
