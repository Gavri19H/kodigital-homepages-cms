import { existsSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Frame, type Page } from "playwright";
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
function grid() {
  const node = stored("ImageCardAnswerGrid", p => p.design_overrides?.columns === 2 && !p.props?.dyn?.after_answer);
  node.props.dyn.answer_media = { tile_size: "small" };
  return node;
}
function list() {
  const node = stored("MultiChoiceCardGroup", p => p.design_overrides?.columns === 1);
  const items = Object.fromEntries(node.choices.map((c: Data) => [c.value, { kind: "picture", media: "hero.webp", alt: c.label }]));
  node.props.dyn = { choice_look: { look: "list_circles" }, answer_media: { place: "background", size: "m", items } };
  return node;
}

let db: Awaited<ReturnType<typeof openCatalogue>>;
let browser: Browser, editor: Page, page: Page;
const scripts = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
scripts.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
beforeAll(async () => {
  if (!existsSync(chromium.executablePath())) return;
  db = await openCatalogue();
  db.store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
  browser = await chromium.launch({ args: ["--single-process"] });
  const context = await browser.newContext();
  editor = await context.newPage();
  page = await context.newPage();
  await setupPages();
  await editor.setViewportSize({ width: 1440, height: 1000 });
  editor.setDefaultTimeout(4000);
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
    await request.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? "text/plain",
      body: Buffer.from(await response.arrayBuffer()) });
  });
}, 15000);
afterAll(async () => { await browser?.close(); db?.close(); });

const writes: string[] = [];
async function open(node: Data, entry: string) {
  writes.length = 0;
  await db.save("part", node, "");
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
  // The column controls now live in Width. Each original action is still a single click.
  const axis = (name: string) => /^(tile-size|answer-height|width|size)\/(width|height|inset|size)$/.exec(
    name === "column-side-space" ? "width/inset" : name);
  const number = (name: string) => axis(name)
    ? field(axis(name)![1]!).locator('[data-inline-key="' + axis(name)![2] + '"]')
    : field(name).locator('input[type="number"]');
  const set = async (name: string, value: number | "") => {
    if (axis(name) && !await number(name).count()) await field(axis(name)![1]!).locator("[data-exact-custom]").click();
    expect(await number(name).count(), name).toBe(1);
    await number(name).fill(String(value));
    await number(name).blur();
  };
  const choose = (name: string, label: string) => {
    if (name === "column-width") {
      if (label === "Use width setting") return field("width").locator('[data-exact-property="inset"]').getByText("Reset").click();
      return field("width").locator('[data-insp-option="' + (label === "Inside padding" ? "Full" : label) + '"]').click();
    }
    return field(name).locator('[data-insp-option="' + label + '"]').click();
  };
  const colour = async (name: string, hex: string) => {
    const row = field(name);
    expect(await row.count(), name).toBe(1);
    await row.locator("[data-insp-own] summary").click();
    await row.locator("[data-insp-hex]").fill(hex);
    await row.locator("[data-insp-hex]").blur();
  };
  async function save() {
    writes.length = 0;
    const [result] = await Promise.all([
      editor.waitForResponse(r => r.request().method() === "PATCH"), editor.waitForEvent("load"), button.click(),
    ]);
    expect(result.status()).toBe(200);
    await select();
    expect(writes).toEqual(["/api/admin/leadgen" + path]);
    const saved: Data = (await db.request("GET", path)).content_json.components[0];
    return saved;
  }
  return { field, number, set, choose, colour, save, panel };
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

async function screens(components: Data[], check: (frame: Frame, width: number, source: string) => Promise<void>, next?: Data) {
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
  for (const width of [390, 1280]) {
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

async function box(frame: Frame, selector: string) {
  return frame.locator(selector).first().evaluate((el: any) => {
    const w = globalThis as Data;
    const style = w.getComputedStyle(el);
    const { x, y, width, height, right } = el.getBoundingClientRect();
    return { x, y, width, height, right, size: style.fontSize, ink: style.color, background: style.backgroundColor,
      placeholder: w.getComputedStyle(el, "::placeholder").color, border: parseFloat(style.borderRightWidth) };
  });
}

const mediaGroup = "pictures-and-icons-on-the-answers";
it.skipIf(!existsSync(chromium.executablePath())).each(["first", "last"])(
  "switches Background to a right-edge XL picture with placement edited %s", async order => {
    const ui = await open(list(), "part-multi-select");
    await ui.panel.locator('[data-insp-group$="/' + mediaGroup + '"] > summary').click();
    const place = ui.field(mediaGroup + "/place");
    expect(await place.locator('[data-l2="media-place"][value="background"]').isChecked()).toBe(true);
    const right = place.locator('[data-l2="media-place"][value="right"]');
    if (order === "first") await right.check();
    await ui.choose(mediaGroup + "/size", "Extra large");
    await ui.field(mediaGroup + "/picture-reaches-the-card-edge").locator('input[type="checkbox"]').check();
    if (order === "last") await right.check();
    const saved = await ui.save();
    expect(saved.props.dyn.answer_media).toMatchObject({ place: "right", size: "xl", bleed: true });
    await screens([saved], async (frame, width, source) => {
      const card = await box(frame, "button[data-lg-choice]");
      const photo = await box(frame, "[data-l2-media=picture] img");
      expect.soft(photo, source + width).toMatchObject({ width: sidePicturePixels("xl"), height: sidePicturePixels("xl"), right: card.right - card.border });
    });
  }, 15000);

it.skipIf(!existsSync(chromium.executablePath()))("sizes the outer card independently of the exact photo", async () => {
  const base = grid();
  base.props.dyn.choice_look = { phone_cols: 2 };
  const ui = await open(base, "part-picture-answers");
  const missing = ui.panel.locator('[data-insp-tab="Style"] [data-insp-unavailable^="No funnel"]');
  await missing.first().waitFor({ state: "visible" });
  expect(await missing.count()).toBeGreaterThan(1);
  expect(await missing.locator("[data-insp-unavailable-reason]:visible").count()).toBe(1);
  expect(await missing.last().getAttribute("aria-description")).toBe(await missing.first().getAttribute("data-insp-unavailable"));
  await ui.set("tile-size/width", 91);
  await ui.set("tile-size/height", 117);
  await ui.set("answer-height/width", 175);
  await ui.set("answer-height/height", 183);
  const saved = await ui.save();
  expect(saved.props.dyn.choice_look).toMatchObject({ card_width: 175, card_height: 183 });
  expect(await ui.number("answer-height/width").inputValue()).toBe("175");
  const variants = PICTURE_LOOKS.map((look, index) => {
    const part = structuredClone(saved);
    part.question_id = part.internal_field = "photo_" + index;
    part.props.dyn.answer_style = { look };
    if (index % 2) {
      part.props.dyn.answer_media.items = { [part.choices[0].value]: { kind: "picture", media: "hero.webp", alt: "Picture" } };
    }
    return part;
  });
  const nodes = [saved, ...variants];
  await screens(nodes, async (frame, width, source) => {
    for (const part of nodes) {
      const selector = '[data-question-id="' + part.question_id + '"] > button[data-lg-choice]';
      const label = [source, width, part.props.dyn.answer_style?.look].join(" ");
      expect.soft(await box(frame, selector), label).toMatchObject({ width: 175, height: 183 });
      const pair = await frame.locator(selector).evaluateAll(cards => cards.slice(0, 2).map(c => (c as any).getBoundingClientRect().toJSON()));
      expect.soft(pair[0].x + pair[1].right, label).toBeCloseTo(width);
      expect.soft(pair[0].y, label).toBe(pair[1].y);
      expect.soft(pair[1].x, label).toBeGreaterThan(pair[0].right);
      const photo = part.props.dyn.answer_media.items ? "[data-l2-media=picture] img" : ".lg-card-img";
      expect.soft(await box(frame, selector + " " + photo), label).toMatchObject({ width: 91, height: 117 });
    }
  });
  await ui.set("answer-height/width", "");
  await ui.set("answer-height/height", "");
  const reset = await ui.save();
  expect(reset.props.dyn.choice_look).toEqual(base.props.dyn.choice_look);
  expect(reset.props.dyn.answer_media).toEqual(saved.props.dyn.answer_media);
}, 35000);

it.skipIf(!existsSync(chromium.executablePath()))("lets column width override a fixed width and keep the saved height", async () => {
  const node = stored("ImageBlock", p => !!p.props.logoMediaId);
  node.design_overrides = { size: { width: { custom_px: 267, exact: true }, height: { custom_px: 191, exact: true } } };
  node.props.dyn.picture = { extend_to_frame: true };
  const ui = await open(node, "part-picture");
  await ui.choose("width", "Edge to edge");
  const saved = await ui.save();
  expect(saved.props.dyn.picture.column_width).toBe("edge");
  expect(saved.design_overrides).toEqual(node.design_overrides);
  await screens([saved], async (frame, width, source) => {
    const target = Math.min(width, column);
    expect.soft(await box(frame, ".lg-image-block-img"), source + width).toMatchObject({ width: target, x: (width - target) / 2, height: 191 });
  });
  await ui.set("width/inset", 17);
  const inset = await ui.save();
  expect(inset.props.dyn.picture.column_inset).toBe(17);
  await screens([inset], async (frame, width, source) => {
    const target = Math.min(width, column) - 34;
    expect.soft(await box(frame, ".lg-image-block-img"), source + width).toMatchObject({ width: target, x: (width - target) / 2, height: 191 });
  });
  await ui.set("width/inset", "");
  await ui.field("width").locator('[data-exact-property="inset"]').getByText("Reset").click();
  const reset = await ui.save();
  expect(reset.props.dyn.picture).toEqual(node.props.dyn.picture);
  expect(reset.design_overrides).toEqual(node.design_overrides);
}, 35000);

it.skipIf(!existsSync(chromium.executablePath()))("styles the editable digits and zero placeholder independently from the unit and live value", async () => {
  const node = stored("NumberInputQuestion", p => p.props.dyn?.units?.pair === "cm_ftin" && p.props.dyn.units.start === "a");
  node.props.dyn.live_value = true;
  node.props.dyn.field_appearance = { unit_position: "beside", unit_size: 19, live_value_size: 26 };
  node.props.dyn.number_look = { look: "big" };
  const ui = await open(node, "part-number");
  await ui.set("number-size", 51);
  await ui.colour("number-colour", "#657184");
  const saved = await ui.save();
  expect(saved.props.dyn.field_appearance).toMatchObject({ number_size: 51, number_colour: "own_657184" });
  const split = structuredClone(saved);
  split.question_id = split.internal_field = "split";
  split.props.dyn.units.start = "b";
  const plain = structuredClone(saved);
  plain.question_id = plain.internal_field = "plain";
  delete plain.props.dyn.units;
  plain.props.dyn.field_appearance = { number_size: 39, number_colour: "own_657184" };
  await screens([saved, split, plain], async (frame, width, source) => {
    for (const selector of ["[data-l2-proxy=value]", "[data-l2-proxy=ft]", "[data-l2-proxy=in]", "input[data-question-id=plain]"]) {
      expect.soft(await box(frame, selector), source + width + selector).toMatchObject({
        size: selector.startsWith("input") ? "39px" : "51px", ink: "rgb(101, 113, 132)", placeholder: "rgb(101, 113, 132)",
      });
    }
    expect.soft((await box(frame, "[data-l2-live-value]")).size, source + width).toBe("26px");
    expect.soft((await box(frame, ".l2-unit-label")).size, source + width).toBe("19px");
  });
}, 35000);

it.skipIf(!existsSync(chromium.executablePath()))("keeps a list's own card colour local to that part", async () => {
  const ui = await open(list(), "part-multi-select");
  await ui.colour("card-colour", "#eadcbc");
  const saved = await ui.save();
  expect(saved.props.dyn.choice_look.card_colour).toBe("own_eadcbc");
  const other = grid();
  const clone = list();
  await screens([saved, other], async (frame, width, source) => {
    const fill = async (node: Data) => (await box(frame, '[data-question-id="' + node.question_id + '"] > button[data-lg-choice]')).background;
    expect.soft(await fill(saved), source + width).toBe("rgb(234, 220, 188)");
    expect.soft(await fill(other), source + width).not.toBe("rgb(234, 220, 188)");
    if (source === "visitor") {
      const later = await box(frame, '[data-lg-section][hidden] [data-question-id="' + clone.question_id + '"] > button[data-lg-choice]');
      expect.soft(later.background, "duplicated screen").not.toBe("rgb(234, 220, 188)");
    }
  }, clone);
}, 35000);

it.skipIf(!existsSync(chromium.executablePath()))("honours exact text, headline and subheadline sizes over presets", async () => {
  const nodes = [];
  for (const [type, entry, size] of [["Subheadline", "part-subheadline", 13], ["TextBlock", "part-text", 15],
    ["QuestionHeadline", "part-headline", 23]] as const) {
    const node = stored(type);
    const ui = await open(node, entry);
    await ui.set("size/size", size);
    const saved = await ui.save();
    expect((saved.props.dyn.title_appearance ?? saved.props.dyn.text_look).size_px).toBe(size);
    nodes.push(saved);
  }
  await screens(nodes, async (frame, width, source) => {
    for (const [type, size] of [["Subheadline", 13], ["TextBlock", 15], ["QuestionHeadline", 23]]) {
      expect.soft((await box(frame, '[data-component-type="' + type + '"]')).size, source + width + type).toBe(size + "px");
    }
  });
}, 35000);

it.skipIf(!existsSync(chromium.executablePath()))("colours the amount digits using a theme role", async () => {
  const ui = await open(sample("CurrencyInputQuestion", "part-amount"), "part-amount");
  await ui.set("number-size", 31);
  await ui.field("number-colour").locator("select").first().selectOption("success");
  const saved = await ui.save();
  expect(saved.props.dyn.field_appearance).toMatchObject({ number_size: 31, number_colour: "success" });
  await screens([saved], async (frame, width, source) => {
    const selector = "input.lg-input";
    const role = await frame.locator(selector).first().evaluate((input: any) => {
      const w = globalThis as Data;
      const probe = w.document.createElement("span");
      probe.style.color = "var(--lg-dyn-role-success)";
      input.parentNode.appendChild(probe);
      const colour = w.getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    expect.soft(await box(frame, selector), source + width).toMatchObject({ size: "31px", ink: role, placeholder: role });
  });
}, 20000);

it.skipIf(!existsSync(chromium.executablePath()))("applies column sizing to comparisons, nested pictures, moving pictures and video", async () => {
  const compare = stored("ImageBlock");
  compare.props.dyn.compare = { right: "hero.webp", height_px: 186 };
  const ui = await open(compare, "part-beforeafter");
  await ui.choose("width", "Edge to edge");
  const saved = await ui.save();
  expect(saved.props.dyn.picture.column_width).toBe("edge");
  const children = ["still", "moving", "video"].map(kind => {
    const node = stored("ImageBlock");
    node.question_id = kind;
    node.props.dyn.picture = { column_width: "edge" };
    if (kind === "moving") node.props.dyn.media = { kind };
    if (kind === "video") node.props.dyn.media = { kind, video: "sample.mp4" };
    return node;
  });
  const card = stored("CardPanel", p => !p.conditional);
  card.children = children;
  await screens([saved, card], async (frame, width, source) => {
    const target = Math.min(width, column);
    for (const selector of [source === "canvas" ? "[data-p06-compare-preview]" : "[data-lg-compare]", "[data-question-id=still] img", "[data-lg-media=moving]", "[data-lg-media=video]"]) {
      expect.soft(await box(frame, selector), source + width + selector).toMatchObject({ width: target, x: (width - target) / 2 });
    }
  });
}, 20000);

it("rejects malformed dimensions, unknown modes and invalid colour tokens on stored parts", () => {
  for (const [type, group, values] of [
    ["ImageCardAnswerGrid", "choice_look", { card_width: 641, card_height: 81.5, card_colour: "#abcdef" }],
    ["NumberInputQuestion", "field_appearance", { number_size: "50", number_colour: "own_bad" }],
    ["ImageBlock", "picture", { column_width: "window", column_inset: -1 }],
    ["Subheadline", "title_appearance", { size_px: 0 }],
  ] as const) {
    const node = stored(type);
    for (const [field, value] of Object.entries(values)) {
      node.props.dyn[group] = { [field]: value };
      const { errors } = validateSectionContent({ components: [node] });
      expect(errors.some(e => e.path.endsWith("." + field)), field).toBe(true);
    }
  }
});

it.skipIf(!existsSync(chromium.executablePath()))("keeps presets and single-axis picture edits independent of the outer box", async () => {
  const preset = grid(), tall = grid();
  preset.question_id = preset.internal_field = "preset";
  preset.props.dyn.choice_look = { card_width: 153 };
  tall.question_id = tall.internal_field = "tall";
  tall.props.dyn.choice_look = { card_height: 175, min_height: 193 };
  tall.props.dyn.answer_media.tile_width = 93;
  await screens([preset, tall], async (frame, width, source) => {
    const label = source + width;
    expect.soft((await box(frame, "[data-question-id=preset] button")).width, label).toBe(153);
    expect.soft((await box(frame, "[data-question-id=preset] .lg-card-img")).width, label).toBe(TILE_SIZE_PX.small);
    expect.soft((await box(frame, "[data-question-id=tall] button")).height, label).toBe(175);
    expect.soft((await box(frame, "[data-question-id=tall] .lg-card-img")).width, label).toBe(93);
  });
}, 20000);

it.skipIf(!existsSync(chromium.executablePath()))("uses the same outer dimensions and card fill on buttons, lists, icons, pictures and binary cards", async () => {
  const cards = ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup", "TwoButtonYesNo"].map(type => {
    const node = stored(type, p => !p.conditional && !p.props?.choice_source && !p.props?.dyn?.tick_box);
    node.question_id = node.internal_field = "part_" + type;
    node.design_overrides = { columns: 1 };
    const binary = type === "TwoButtonYesNo";
    if (binary) delete node.design_overrides;
    else node.choices = node.choices.slice(0, 2);
    const items = Object.fromEntries((node.choices ?? [{ value: true }, { value: false }])
      .map((choice: Data) => [choice.value, { kind: "picture", media: "hero.webp", alt: "Sample" }]));
    node.props.dyn = {
      choice_look: { look: binary ? "big_cards" : "picture_right", card_width: 147, card_height: 121, card_colour: "own_abd4da" },
      answer_media: { place: "right", size: "m", items },
    };
    return node;
  });
  await screens(cards, async (frame, width, source) => {
    for (const card of cards) {
      const selector = '[data-question-id="' + card.question_id + '"] > button[data-lg-choice]';
      const label = [source, width, card.type].join(" ");
      expect.soft(await box(frame, selector), label).toMatchObject({ width: 147, height: 121, background: "rgb(171, 212, 218)" });
      expect.soft((await box(frame, selector + " [data-l2-media=picture] img")).width, label).toBe(sidePicturePixels("m"));
    }
  });
}, 20000);

it.skipIf(!existsSync(chromium.executablePath()))("styles the large numeric value on sliders, steppers and dials", async () => {
  const ui = await open(stored("NumberRangeQuestion", p => !p.conditional), "part-slider");
  await ui.set("number-size", 33);
  await ui.colour("number-colour", "#363247");
  const saved = await ui.save();
  expect(saved.props.dyn.field_appearance).toMatchObject({ number_size: 33, number_colour: "own_363247" });
  const nodes = [saved, ...["radial", "stepper"].map(type => ({
    ...saved, internal_field: type, question_id: type, props: { ...saved.props, slider_type: type },
  }))];
  await screens(nodes, async (frame, width, source) => {
    for (const node of nodes) {
      expect.soft(await box(frame, '[data-question-id="' + node.question_id + '"] .lg-range-value'), source + width)
        .toMatchObject({ size: "33px", ink: "rgb(54, 50, 71)" });
    }
  });
}, 20000);

it.skipIf(!existsSync(chromium.executablePath()))("keeps standalone Card colour independent from the list in it", async () => {
  const panel = stored("CardPanel", p => !p.conditional);
  panel.children = [list()];
  const ui = await open(panel, "part-card");
  await ui.colour("card-colour", "#f5e8c1");
  await ui.choose("strength", "Solid");
  const saved = await ui.save();
  expect(saved.props.dyn.card_colour).toEqual({ colour: "own_f5e8c1", strength: "solid" });
  await screens([saved], async (frame, width, source) => {
    expect.soft((await box(frame, ".lg-card-panel")).background, source + width).toBe("rgb(245, 232, 193)");
    expect.soft((await box(frame, "button[data-lg-choice]")).background, source + width).not.toBe("rgb(245, 232, 193)");
  });
}, 20000);

it.skipIf(!existsSync(chromium.executablePath())).each(["Inside padding", "Use width setting"])(
  "clears only the dependent inset when switching a picture directly to %s", async mode => {
    const node = stored("ImageBlock", p => !!p.props.logoMediaId);
    node.props.dyn.picture = { column_width: "edge", column_inset: 17, shadow: "soft" };
    const ui = await open(node, "part-picture");
    expect(await ui.number("column-side-space").inputValue()).toBe("17");
    await ui.choose("column-width", mode);
    const saved = await ui.save();
    expect(saved.props.dyn.picture).toEqual({ shadow: "soft", ...(mode === "Inside padding" && { column_width: "content" }) });
    await ui.choose("column-width", "Edge to edge");
    expect(await ui.number("column-side-space").inputValue()).toBe("");
    expect((await ui.save()).props.dyn.picture).toEqual({ shadow: "soft", column_width: "edge" });
  }, 15000);

it.skipIf(!existsSync(chromium.executablePath()))("drops the emptied picture settings after a width reset", async () => {
  const node = stored("ImageBlock", p => !!p.props.logoMediaId);
  node.props.dyn = { picture: { column_width: "edge", column_inset: 14 } };
  const ui = await open(node, "part-picture");
  await ui.field("width").locator('[data-exact-property="inset"]').getByText("Reset").click();
  expect((await ui.save()).props.dyn).toBeUndefined();
}, 15000);

it.skipIf(!existsSync(chromium.executablePath()))("leaves untouched column settings alone on an unrelated save", async () => {
  const node = stored("ImageBlock", p => !!p.props.logoMediaId);
  node.props.dyn = { picture: { column_width: "content", column_inset: 13 } };
  const ui = await open(node, "part-picture");
  await ui.choose("shadow", "Soft");
  expect((await ui.save()).props.dyn.picture).toEqual({ ...node.props.dyn.picture, shadow: "soft" });
}, 15000);

const beige = "rgb(234, 220, 188)";
const layouts = {
  ButtonAnswerGroup: ["default", "tall_cards", "list_circles", "picture_right", "pills"],
  IconCardAnswerGrid: ["default", "tall_cards", "list_circles", "picture_right", "pills"],
  ImageCardAnswerGrid: ["default", ...PICTURE_LOOKS, "list_circles", "picture_right", "pills"],
  MultiChoiceCardGroup: ["default", "buttons", "list_ticks", "list_circles", "picture_right", "pills"],
  TwoButtonYesNo: ["default", "side_by_side", "stacked", "big_cards", "pills"],
};
function cardMatrix(marker: string) {
  return Object.entries(layouts).flatMap(([type, looks]) => looks.map(look => {
    const node = stored(type, p => !p.conditional && !p.props?.choice_source && !p.props?.dyn?.tick_box);
    node.question_id = node.internal_field = type.toLowerCase() + "_" + look;
    if (node.choices) node.choices = node.choices.slice(0, 2);
    const dyn: Data = { choice_look: { card_colour: "own_eadcbc" } };
    node.props = { dyn };
    if (look === "buttons") dyn.multi_style = { buttons: true };
    else if (look === "tall_cards" || PICTURE_LOOKS.some(l => l === look)) dyn.answer_style = { look };
    else if (look !== "default") dyn.choice_look.look = look;
    if (marker === "outline") {
      if (type === "MultiChoiceCardGroup") dyn.multi_style = { ...dyn.multi_style, picked_look: "outline" };
      else if (type === "TwoButtonYesNo") dyn.binary_look = { picked: "outline" };
      else dyn.answer_style = { ...dyn.answer_style, picked: "outline" };
    } else if (marker === "mark" || marker === "wash") node.props.selected_marker = marker;
    if (type === "ImageCardAnswerGrid" && look === "photo_band") {
      dyn.answer_style.picked_colour = "own_39527d";
    }
    return node;
  }));
}

// The canvas has no answer engine. Set the same ARIA state there and click the real buttons elsewhere.
async function pickCards(frame: Frame, source: string, ids: string[]) {
  await frame.addStyleTag({ content: "button{transition:none!important}" });
  return frame.evaluate(({ source, ids }) => {
    const w = globalThis as Data;
    return ids.map(id => {
      const [first, second] = w.document.querySelectorAll('[data-question-id="' + id + '"] > button[data-lg-choice]');
      const colour = (button: any) => w.getComputedStyle(button).backgroundColor;
      const before = colour(first);
      if (source === "canvas") first.setAttribute("aria-checked", "true");
      else first.click();
      return { before, checked: first.getAttribute("aria-checked"), picked: colour(first), other: colour(second) };
    });
  }, { source, ids });
}

it.skipIf(!existsSync(chromium.executablePath())).each([
  "mark", "outline", "wash", "theme mark", "theme outline", "theme wash", "theme tick", "photo tick",
])(
  "checks picked and resting card colours for every answer layout with %s", async marker => {
    const key = "lg-funnel-themes";
    const original = db.store.get(key)!;
    const themes: Record<string, Data> = JSON.parse(original);
    for (const theme of Object.values(themes)) {
      theme.button_style = { ...theme.button_style, selected: marker === "theme mark" ? "mark" : "wash" };
      const selected = marker === "theme outline" ? "outline" : marker === "theme tick" ? "tick" : "filled";
      theme.dyn = { ...theme.dyn, motion: { selected } };
      if (marker === "photo tick") theme.dyn.card_look = { label: "band", selected_tick: true };
    }
    db.store.set(key, JSON.stringify(themes));
    try {
      const nodes = cardMatrix(marker).filter(n => marker !== "photo tick" || n.type === "ImageCardAnswerGrid");
      // For a fill, compare to the exact picked paint of the same look without Card colour.
      const controls = marker.endsWith("wash") ? structuredClone(nodes) : [];
      for (const node of controls) {
        node.question_id = node.internal_field = "ref_" + node.question_id;
        delete node.props.dyn.choice_look.card_colour;
        if (!Object.keys(node.props.dyn.choice_look).length) delete node.props.dyn.choice_look;
      }
      const all = [...nodes, ...controls];
      await screens(all, async (frame, width, source) => {
        const colours = await pickCards(frame, source, all.map(n => n.question_id));
        for (const [i, node] of nodes.entries()) {
          const label = [source, width, node.question_id].join(" ");
          const picked = controls.length ? colours[i + nodes.length]!.picked : beige;
          if (controls.length) expect.soft(picked, label).not.toBe(beige);
          expect.soft(colours[i], label).toEqual({ before: beige, checked: "true", picked, other: beige });
        }
      });
    } finally { db.store.set(key, original); }
  }, 35000);

it.skipIf(!existsSync(chromium.executablePath()))("honours individual marks on filled lists and fills on marked or outlined lists", async () => {
  const nodes = ["wash", "mark", "outline"].flatMap(marker => cardMatrix(marker)
    .filter(n => n.question_id.endsWith("_default")).map(node => {
      node.question_id = node.internal_field = marker + "_" + node.question_id;
      const style = { selected_marker: marker === "wash" ? "mark" : "wash" };
      if (node.choices) node.choices[0].style = style;
      else node.props.yesStyle = style;
      return node;
    }));
  await screens(nodes, async (frame, width, source) => {
    const colours = await pickCards(frame, source, nodes.map(n => n.question_id));
    for (const [i, node] of nodes.entries()) {
      const label = [source, width, node.question_id].join(" ");
      expect.soft(colours[i], label).toMatchObject({ before: beige, checked: "true", other: beige });
      if (node.props.selected_marker === "wash") expect.soft(colours[i]!.picked, label).toBe(beige);
      else expect.soft(colours[i]!.picked, label).not.toBe(beige);
    }
  });
}, 20000);

it.skipIf(!existsSync(chromium.executablePath()))("sizes and colours Car makes, Other and runtime-filled year cards", async () => {
  const snapshot = "2020-01-01";
  const file = { snapshot, make_id: 448, models: [{ model_id: "m_0000000001", name: "Sample" }],
    years: [2020, 2019, 2018].map(year => ({ year, m: [0] })) };
  const files: Data = {
    [VEHICLE_LIVE_KEY]: { snapshot },
    [vehicleMakesKey(snapshot)]: { snapshot, makes: [
      { make_id: 474, slug: "honda", name: "Honda" }, { make_id: 448, slug: "toyota", name: "Toyota" },
    ] },
    [vehicleMakeKey(snapshot, 448)]: file,
  };
  const media = db.environment.MEDIA, original = media.get;
  resetVehicleStoreMemo();
  Object.assign(media, { get: async (key: string) => files[key] ? { text: async () => JSON.stringify(files[key]) } : null });
  const url = "**" + vehicleMakeUrl(snapshot, 448);
  await page.route(url, request => request.fulfill({ json: file }));
  try {
    const make = stored("ImageCardAnswerGrid", p => p.props?.choice_source === "vehicle" && p.props.vehicle_asks === "make");
    make.props.vehicle_featured_makes = [448];
    make.design_overrides = { columns: 2 };
    const ui = await open(make, "part-car");
    await ui.set("answer-height/width", 131);
    await ui.set("answer-height/height", 87);
    await ui.colour("card-colour", "#eadcbc");
    await ui.choose("picked-answer-looks", "Outline");
    const saved = await ui.save();
    expect(saved.props.dyn.choice_look).toMatchObject({ card_width: 131, card_height: 87, card_colour: "own_eadcbc" });
    expect(saved.props.dyn.field_appearance.marker).toBe("outline");
    const year = stored("ButtonAnswerGroup", p => p.props?.choice_source === "vehicle" && p.props.vehicle_asks === "year");
    year.design_overrides = { columns: 2 };
    Object.assign(year.props, { vehicle_make_field: saved.internal_field, vehicle_year_cards: 2, selected_marker: "mark",
      dyn: { choice_look: { car_look: "buttons", card_width: 123, card_height: 71, card_colour: "own_abd4da" } } });
    const looks = ["buttons", "logo_tiles", "list_circles", "dropdown"].flatMap(look =>
      ["outline", "tick", "filled", "mark", "wash"].map(marker => {
        const node = structuredClone(saved);
        node.question_id = node.internal_field = "make_" + look + "_" + marker;
        node.props.vehicle_featured_makes = [448, 474];
        node.props.dyn.choice_look.car_look = look;
        if (marker === "mark" || marker === "wash") {
          delete node.props.dyn.field_appearance;
          node.props.selected_marker = marker;
        } else node.props.dyn.field_appearance.marker = marker;
        return node;
      }));
    await screens([saved, year, ...looks], async (frame, width, source) => {
      const label = source + width;
      const makeRoot = '[data-lg-vehicle=make][data-question-id="' + saved.question_id + '"]';
      const makeCard = makeRoot + ' > button[data-lg-choice="448"]';
      const slots = frame.locator("button[data-lg-vslot]");
      expect(await slots.count(), label).toBe(2);
      if (source === "visitor") expect(await slots.filter({ visible: true }).count()).toBe(0);
      for (const selector of [makeCard, makeRoot + " > button[data-lg-other-trigger]"]) {
        expect(await box(frame, selector), label).toMatchObject({ width: 131, height: 87, background: beige });
      }
      if (source !== "canvas") {
        await frame.locator(makeCard).click();
        await frame.locator(makeCard + '[aria-checked=true]').waitFor();
        expect((await box(frame, makeCard)).background, label).toBe(beige);
      }
      await frame.locator('button[data-lg-vslot][data-lg-choice="2020"]').waitFor();
      expect(await slots.allTextContents(), label).toEqual(["2020", "2019"]);
      for (const selector of ['button[data-lg-vslot][data-lg-choice="2020"]', 'button[data-lg-vslot][data-lg-choice="2019"]',
        "[data-lg-vehicle=year] > button[data-lg-other-trigger]"]) {
        expect(await box(frame, selector), label).toMatchObject({ width: 123, height: 71, background: "rgb(171, 212, 218)" });
      }
      const colours = await pickCards(frame, source, [year, ...looks].map(n => n.question_id));
      expect(colours[0], label).toEqual({ before: "rgb(171, 212, 218)", checked: "true",
        picked: "rgb(171, 212, 218)", other: "rgb(171, 212, 218)" });
      for (const [i, node] of looks.entries()) {
        const result = colours[i + 1]!;
        const id = label + node.question_id;
        expect.soft(result, id).toMatchObject({ before: beige, checked: "true", other: beige });
        if (node.props.selected_marker === "wash" || node.props.dyn.field_appearance?.marker === "filled") {
          expect.soft(result.picked, id).not.toBe(beige);
        } else expect.soft(result.picked, id).toBe(beige);
      }
    });
  } finally {
    await page.unroute(url);
    media.get = original;
    resetVehicleStoreMemo();
  }
}, 25000);
