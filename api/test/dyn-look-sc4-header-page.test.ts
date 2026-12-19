import { afterEach, beforeEach, expect, it } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const site = "header-page";
const host = site + ".example";
const variant = mintPublicId("funnel_variant", 1);
const screens = ["lgs_first", "lgs_second"];
const header = { section: "lgs_header", slots: ["right", "left", "centre"] };
const action = { do: "popup_open", popup: "lgs_details" };
const parts = [
  { type: "ContinueButton", question_id: "details", props: { label: "Details", dyn: { button_action: action } } },
  { type: "ImageBlock", question_id: "logo", props: { source: "auto_logo" }, look: { picture: { "box.corners.all": 13 } } },
  { type: "InPageProgress", props: { look: "bar", current_step_from: "screens" } },
];
let db: SqliteDb;

beforeEach(() => {
  db = createDb();
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, host);
  db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES (?, 'site_name', 'Example site')").run(site);
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Test', 'quote_funnel', '[]', 'active')`).run(mintPublicId("quote", 1));
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 1, 1)").run(site);
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_config_json)
    VALUES (1, ?, 1, 'Test', 'active', ?)`).run(mintPublicId("funnel", 1),
    JSON.stringify({ version: 1, template: "centered", header: { sticky: true }, progress: { style: "numbered" } }));
  db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(variant);
  const section = db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, 'Test', 'quote_funnel', 'home', 'Test', ?, ?, 'active')`);
  screens.forEach((id, position) => {
    section.run(id, '{"components":[]}', null);
    db.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position)
      SELECT 1, id, ? FROM leadgen_sections WHERE public_id = ?`).run(position, id);
  });
  section.run(header.section, JSON.stringify({ components: parts }), "header");
  section.run(action.popup, '{"components":[]}', "popup");
});

afterEach(() => db.close());

function save(area: string, value: unknown) {
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, ?, ?)").run(area, JSON.stringify(value));
}

async function get(path: string) {
  const response = await leadgenPublicRouter.request("https://" + host + path, { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
  expect(response.status).toBe(200);
  return response.text();
}

async function page() {
  const html = await get("/lg");
  const doc = parseHtml(html);
  const config: LeadgenPublicConfig = JSON.parse(doc.querySelector("#lg-config")!.textContent);
  expect(config).toEqual(JSON.parse(await get("/lg/config/" + variant)));
  return { html, doc, config };
}

it("keeps the ordinary frame and config unchanged without a resolved header", async () => {
  await markNewerEngine(db);
  const plain = await page();
  expect(plain.doc.querySelector(".lg-frame-header")).not.toBeNull();
  expect(plain.doc.querySelector("[data-lg-header-slot]")).toBeNull();
  expect(plain.config).not.toHaveProperty("header");
  save("header", { ...header, section: "lgs_missing" });
  expect((await page()).html).toBe(plain.html);
});

it("never lets a header setting or its parts switch a classic page to the newer engine", async () => {
  const plain = await page();
  save("header", header);
  const { html, config } = await page();
  expect(html).not.toContain("/lg/runtime/dyn/");
  expect(config).not.toHaveProperty("header");
  expect(html).toBe(plain.html);

  // The frame's own progress style can select the newer engine independently.
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = json_set(frame_config_json, '$.progress.style', 'dyn_sections')").run();
  const newer = await page();
  expect(newer.doc.querySelectorAll("[data-lg-header-slot]")).toHaveLength(3);
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = json_set(frame_config_json, '$.header.enabled', json('false'))").run();
  const disabled = await page();
  expect(disabled.html).toContain("/lg/runtime/dyn/");
  expect(disabled.config).not.toHaveProperty("header");
  expect(disabled.doc.querySelector("[data-lg-header-slot]")).toBeNull();
});

it("draws normal parts in their slots and projects the action, progress id, looks and packs", async () => {
  await markNewerEngine(db);
  save("header", header);
  const { doc, config } = await page();
  expect(config.header?.components).toMatchObject([
    { type: "ContinueButton", question_id: "details", props: { label: "Details" }, dyn: { button_action: action } },
    parts[1],
    { type: "InPageProgress", dyn_id: "p2", props: parts[2]!.props },
  ]);
  expect(config.header!.components[0]!.props).not.toHaveProperty("dyn");
  const row = doc.querySelector(".lg-frame-header--sticky")!;
  const logo = row.querySelector('[data-lg-header-slot="left"] [data-question-id="logo"]')!;
  expect(logo.textContent).toBe("Example site");
  expect(logo.getAttribute("data-lg-look")).toBeTruthy();
  expect(doc.querySelector("#lg-dyn-theme")!.textContent).toContain(logo.getAttribute("data-lg-look"));
  expect(row.querySelector('[data-lg-header-slot="centre"] [data-lg-dyn="InPageProgress"]')?.getAttribute("data-lg-dyn-id")).toBe("p2");
  expect(row.querySelector('[data-lg-header-slot="right"] button[data-question-id="details"]')?.textContent).toBe("Details");
  const scripts = doc.querySelectorAll("script[src]").map(script => script.getAttribute("src"));
  for (const pack of ["l4", "inpage-progress"]) {
    expect(scripts.filter(src => src === "/lg/runtime/dyn/" + LG_DYN_PACKS[pack]!.file)).toHaveLength(1);
  }
});

it("keeps both screens, their order hash, progress total and the detached pop-up in place", async () => {
  save("popups", { rules: [{ id: "details", popup: action.popup, trigger: { kind: "manual" } }] });
  const before = await page();
  save("header", header);
  const { doc, config } = await page();
  expect(doc.querySelectorAll("[data-lg-header-slot]")).toHaveLength(3);
  expect(doc.querySelector(`script[src="/lg/runtime/dyn/${LG_DYN_PACKS.l7!.file}"]`)).not.toBeNull();
  expect(config.sections).toEqual(before.config.sections);
  expect(config.section_order_hash).toBe(before.config.section_order_hash);
  expect(config.sections.map(s => [s.section_public_id, s.section_index, s.display_mode])).toEqual([
    [screens[0], 0, undefined], [screens[1], 1, undefined], [action.popup, 2, "popup"],
  ]);
  expect(doc.querySelectorAll("[data-lg-section]").map(el => el.getAttribute("data-lg-section-id"))).toEqual([...screens, action.popup]);
  expect(doc.querySelector("[data-lg-progress-label]")?.textContent).toBe("Step 1 of 2");
});
