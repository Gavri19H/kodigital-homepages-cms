import { studioControl } from "./helpers/part-style";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { existsSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Frame, type Page } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { afterAll, beforeAll, expect, it } from "vitest";
import { VEHICLE_LIVE_KEY, vehicleMakeKey, vehicleMakesKey, vehicleMakeUrl } from "../src/leadgen/vehicles/format";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import admin from "../src/admin/router";
import { module as play } from "../src/admin/leadgen/studio/play";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { sidePicturePixels, TILE_SIZE_PX } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { PICTURE_LOOKS } from "../src/public/leadgen/dynamic/r6-p01/answer-style-css";
import { valueCanvasScript } from "../src/public/leadgen/dynamic/r6-p06/preview-values";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { loadFunnelShellInputs, serveFunnelShell } from "../src/public/leadgen/serve";
import { sample, type Data } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

const rows: Data[] = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
const parts: Data[] = rows.flatMap(r => JSON.parse(r.content_json ?? "{}")?.components ?? []);
function stored(type: string, matches = (_p: Data) => true) {
  const node = structuredClone(parts.find(p => p.type === type && matches(p))!);
  node.props ??= {};
  node.props.dyn ??= {};
  return node;
}
let db: Awaited<ReturnType<typeof openCatalogue>>;
let browser: Browser, editor: Page, page: Page;
const scripts = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
scripts.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
beforeAll(async () => {
  db = await openCatalogue();
  db.store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
  browser = await chromium.launch({ args: browserArgs });
  const context = await browser.newContext();
  editor = await context.newPage();
  page = await context.newPage();
  await setupPages();
  await editor.setViewportSize({ width: 1440, height: 1000 });
  editor.setDefaultTimeout(4000);
  editor.setDefaultNavigationTimeout(15_000);
  page.setDefaultTimeout(3500);
  await editor.route("**/*", async request => {
    const req = request.request(), url = new URL(req.url());
    if (url.origin !== "https://editor.invalid" || !url.pathname.includes("/admin/leadgen/")) return request.abort();
    if (["PATCH", "PUT", "DELETE"].includes(req.method())) writes.push(url.pathname);
    const background: Promise<unknown>[] = [];
    const response = await admin.request(url.pathname + url.search, {
      method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
    }, db.environment, {
      waitUntil: promise => { background.push(promise); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
    });
    await Promise.all(background);
    await request.fulfill({ status: response.status, headers: Object.fromEntries(response.headers.entries()),
      body: Buffer.from(await response.arrayBuffer()) });
  });
}, 60_000);
afterAll(async () => { await browser?.close(); db?.close(); });

const writes: string[] = [];
async function open(node: Data, entry: string, neighbour?: Data) {
  writes.length = 0;
  await db.request("PATCH","/sections/" + db.section.public_id, {content_json:{components:neighbour ? [node,neighbour] : [node]},answer_maps:[]});
  const path = "/sections/" + db.section.public_id;
  await editor.goto("https://editor.invalid/admin/leadgen" + path + "/edit");
  const panel = editor.locator('[data-insp-entry="' + entry + '"]');
  const button = editor.locator("#lg-section-save");
  async function select() {
    await editor.locator('[data-outline-path="components[0]"]:visible [data-outline-row]').first().click();
    await panel.locator('[data-insp-tab-btn="Style"]').click();
    expect(await button.isDisabled()).toBe(true);
  }
  await select();
  expect(writes).toEqual([]);
  const field = (name: string) => panel.locator('[data-insp-control="' + entry + '/style/' + name + '"]');
  const number = (name: string) => field(name).locator('input[type="number"]');
  const set = async (name: string, value: number | "") => {
    expect(await number(name).count(), name).toBe(1);
    await studioControl(number(name)).fill(String(value));
  };
  const choose = (name: string, label: string) => studioControl(field(name)).pick(label);
  const colour = async (name: string, hex: string) => {
    const row = field(name);
    expect(await row.count(), name).toBe(1);
    await studioControl(row.locator("[data-insp-hex]")).fill(hex);
  };
  async function save() {
    writes.length = 0;
    const [result] = await Promise.all([
      editor.waitForResponse(r => r.request().method() === "PATCH"), waitForSectionSaved(editor), button.click(),
    ]);
    expect(result.status()).toBe(200);
    await select();
    expect(writes).toEqual(["/api/admin/leadgen" + path]);
    const saved: Data = (await db.request("GET", path)).content_json.components[0];
    return saved;
  }
  const readNumber = async (name: string) => {
    const box = await studioControl(number(name)).reveal();
    return box.inputValue();
  };
  return { field, readNumber, set, choose, colour, save };
}

// Run the actual Play island (including frame assembly), the script-free
// canvas response and the public shell. Every request stays in the fixture DB.
const column = 438;
let route: { site_id: string; funnel_public_id: string; variant_public_id: string; quote_id: number };
let documentHtml = "";
let playPage: Page;
async function setupPages() {
  route = db.db.prepare(`SELECT sq.site_id, f.public_id AS funnel_public_id, v.public_id AS variant_public_id, f.quote_id
    FROM leadgen_site_quotes sq JOIN leadgen_funnels f ON f.quote_id = sq.quote_id
    JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE sq.enabled=1 AND f.status='active' AND v.status='active' AND v.variant_label='A'
    AND json_extract(f.theme_json,'$.theme_id') IS NOT NULL ORDER BY f.id DESC LIMIT 1`).get() as typeof route;
  db.db.prepare(`UPDATE leadgen_funnels SET frame_config_json=json_set(frame_config_json,
    '$.section_slot',json_object('card','card','max_width_px',?), '$.mobile', json_object('side_margin_px',0))
    WHERE public_id=?`).run(column, route.funnel_public_id);
  await page.route("**/*", request => {
    const url = new URL(request.request().url());
    if (url.pathname === "/") return request.fulfill({ contentType: "text/html", body: documentHtml });
    const js = scripts.get(url.pathname.split("/").at(-1)!);
    if (js) return request.fulfill({ contentType: "text/javascript", body: js });
    return request.abort();
  });
  playPage = await page.context().newPage();
  playPage.setDefaultTimeout(5000);
  await playPage.route("**/*", async request => {
    const req = request.request();
    const url = new URL(req.url());
    if (url.pathname === "/") return request.fulfill({ contentType: "text/html", body: '<!doctype html><body></body>' });
    if (!url.pathname.startsWith("/api/admin/leadgen/")) return request.abort();
    const path = url.pathname.slice("/api/admin/leadgen".length) + url.search;
    const json = await db.request(req.method(), path, req.postData() ? req.postDataJSON() : undefined);
    await request.fulfill({ json });
  });
  await playPage.goto("https://editor.invalid/");
  await playPage.setContent('<iframe name="canvas" id="lg-studio-canvas-frame" height="960"></iframe><div data-play>' + play.html({ sectionPublicId: db.section.public_id, quoteId: route.quote_id, live: false }) +
    '</div><div data-studio-module="preview"><select data-preview-in><option value="' + route.funnel_public_id + '">Sample</option></select>' +
    '<button data-preview-device="mobile" aria-pressed="true"></button></div>' +
    '<div class="studio-cell-canvas" style="height:900px"></div><textarea id="lg-dependency-answers"></textarea>');
  await playPage.addScriptTag({ content: `
    window.__LG_INSPECTOR__ = { on(){}, module(key, impl) {
      impl.mount(document.querySelector('[data-play]'), {on(){}, state:()=>window.draft, draftSection:()=>window.draft});
    }};
    ${play.script}
    (function(inspector) { ${valueCanvasScript} })({studio:{state:()=>window.draft}});` });
}

async function screens(components: Data[], check: (frame: Frame, width: number, source: string) => Promise<void>, next?: Data, size = 390) {
  const { variant_public_id, funnel_public_id, site_id } = route;
  const resolved = (await resolveActivatedFunnelByVariant(db.environment, site_id, variant_public_id))!;
  const draft = { public_id: db.section.public_id, content: { components }, headline_text: "Headline", subheadline_text: "Subheadline",
    continue_mode: "button" as const, design_overrides: {} };
  const first = resolved.sections[0]!, second = resolved.sections[1]!;
  resolved.sections = [{ ...first, section: { ...first.section, ...draft, content_json: JSON.stringify(draft.content) } }];
  if (next) resolved.sections.push({ ...second, section: { ...second.section, content_json: JSON.stringify({ components: [next] }) } });
  const shell = await loadFunnelShellInputs(db.environment, resolved);
  const visitor = await serveFunnelShell({
    env: db.environment, get: () => ({ siteId: site_id, hostname: "visitor.invalid" }), req: { header: () => undefined },
  } as unknown as Parameters<typeof serveFunnelShell>[0], null, { resolved, shell });
  expect(visitor.status).toBe(200);
  const html = await visitor.text();
  for (const width of [size]) {
    const viewport = width === 390 ? "mobile" : "desktop";
    const { preview } = await db.request("POST", "/sections/preview", {
      ...previewRequestBody({ content: draft.content, viewport, funnelPublicId: funnel_public_id, variantPublicId: variant_public_id }),
      section_public_id: draft.public_id, headline: draft.headline_text, subheadline: draft.subheadline_text, continue_mode: draft.continue_mode,
    });
    await page.setViewportSize({ width, height: 960 });
    documentHtml = html;
    await page.goto("https://visitor.invalid/");
    await check(page.mainFrame(), width, "visitor");
    const canvas = '<!doctype html><style>body{margin:0}' + preview.css + '</style><div id="lg-studio-canvas-render">' + preview.html + '</div>';
    await playPage.evaluate(({ draft, viewport, canvas, width }) => {
      const w = globalThis as Data;
      w.draft = draft;
      w.document.querySelector("[data-preview-device]").setAttribute("data-preview-device", viewport);
      const frame = w.document.getElementById("lg-studio-canvas-frame");
      frame.width = String(width);
      return new Promise<void>(resolve => {
        frame.addEventListener("load", () => resolve(), { once: true });
        frame.srcdoc = canvas;
      });
    }, { draft, viewport, canvas, width });
    await check(playPage.frame("canvas")!, width, "canvas");
    await playPage.locator("[data-play-screen]").click();
    await playPage.locator('[data-play-status]').filter({ hasText: "Playing" }).waitFor({ state: "attached" });
    const frame = playPage.frames().find(f => f.name() === "" && f.parentFrame()?.parentFrame() === playPage.mainFrame())!;
    expect(await frame.evaluate(() => (globalThis as Data).innerWidth)).toBe(width);
    await check(frame, width, "Play");
  }
}


import { describe } from "vitest";

describe("piece 4", () => {
  for (const width of [390,1280]) {
    const walk = () => JSON.parse(rows.find(s => s.id === 108)!.content_json).components[7];
    it(`T475.1-20 P10:R7-135 Walk 02 Women walking together → 24px corners ${width}`, async () => {
      const node = walk();
      expect(node.props.alt).toBe("Women walking together");
      await editor.setViewportSize({width,height:1000});
      const ui = await open(node,"part-picture");
      await ui.set("corner-radius",24);
      const saved = await ui.save();
      expect(saved.props.dyn.picture_radius_px).toBe(24);
      expect(await ui.readNumber("corner-radius")).toBe("24");
      await screens([saved], async (frame, _, where) => {
        const radius = await frame.locator('[data-component-type="ImageBlock"]').first().evaluate((el:any) => {
          const w = globalThis as Data;
          return [el,...el.querySelectorAll("img")].map(e => w.getComputedStyle(e).borderRadius);
        });
        expect.soft(radius, where + " after radius Save").toContain("24px");
      }, undefined, width);
    },20000);

    it(`T475.1-21 P10:R7-166 Custom width then Small preserves height, corners and neighbour ${width}`, async () => {
      await editor.setViewportSize({width,height:1000});
      const node = walk(), neighbour = {...walk(), question_id:"photo_two", design_overrides:{size:{width:{custom_px:147}}}};
      node.design_overrides = {size:{height:{custom_px:181},width:"full"}};
      node.props.dyn = {picture_radius_px:17};
      const ui = await open(node, "part-picture", neighbour);
      for (const pick of ["Custom","Small"]) {
        await ui.choose("width", pick);
        const saved = await ui.save();
        const pair = (await db.request("GET", "/sections/" + db.section.public_id)).content_json.components;
        expect.soft(pair[1], pick + " changed second picture").toEqual(neighbour);
        expect.soft(saved.design_overrides.size.height, pick + " cleared height").toEqual({custom_px:181});
        expect.soft(saved.props.dyn.picture_radius_px, pick + " cleared corners").toBe(17);
        const value = saved.design_overrides.size.width;
        if (pick === "Custom") expect(value.custom_px).toBeGreaterThan(0);
        else expect(typeof value).toBe("string");
        await screens(pair, async (frame, _, where) => {
          const sizes = await frame.locator('[data-component-type="ImageBlock"] img').evaluateAll((els:any[]) =>
            els.map(el => [el.getBoundingClientRect().width, el.getBoundingClientRect().height]));
          expect.soft(sizes[1]?.[0], pick + " neighbour in " + where).toBe(147);
          expect.soft(sizes[0]?.[1], pick + " height in " + where).toBe(181);
          if (pick === "Custom") expect.soft(sizes[0]?.[0], where).toBeCloseTo(Math.min(value.custom_px,column,width),0);
        }, undefined, width);
      }
    },20000);
  }
});
