import { readFileSync } from "node:fs";
import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { parse } from "postcss";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { renderScreenHost, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { module as play } from "../src/admin/leadgen/studio/play";
import admin from "../src/admin/router";
import { dynFrameCss } from "../src/public/leadgen/designs/dyn-frame";
import { effectiveFrame, FRAME_TEMPLATE_IDS, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { computedLayers, parseDom, type Rule } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const seed = snapshotToSql(PROD_CONFIG_DIR);
const area = "theme-frame/background/content-area/";
const cardKey = '[data-frame-key="section_slot.card"]';
const properties: PropertyDescriptorMap = {
  firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
  options: { get(this: MiniNode) { return this.querySelectorAll("option"); } },
  type: {
    get(this: MiniNode) { return this.getAttribute("type") ?? ""; },
    set(this: MiniNode, value: string) { this.setAttribute("type", value); },
  },
  dispatchEvent: { value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; } },
};
beforeAll(() => {
  for (const [name, descriptor] of Object.entries(properties)) {
    Object.defineProperty(MiniNode.prototype, name, { configurable: true, ...descriptor });
  }
});
afterAll(() => { for (const name of Object.keys(properties)) Reflect.deleteProperty(MiniNode.prototype, name); });

function fixture(quote: number) {
  const db = createDb();
  onTestFinished(() => db.close());
  (db.exec as (sql: string) => void)(seed);
  const environment = env(db);
  const { kv, store } = makeKvStub();
  store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
  environment.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });
  const { site_id, hostname, slug, funnel_public_id, variant_public_id } = db.prepare(`
    SELECT sq.site_id, d.hostname, sq.slug, f.public_id AS funnel_public_id, v.public_id AS variant_public_id
    FROM leadgen_site_quotes sq JOIN domains d ON sq.site_id = d.site_id
    JOIN leadgen_funnels f ON f.quote_id = sq.quote_id JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE sq.quote_id = ? AND sq.enabled = 1 AND d.status = 'active' AND v.status = 'active' AND v.variant_label = 'A'
  `).get(quote) as { site_id: string; hostname: string; slug: string; funnel_public_id: string; variant_public_id: string };
  const framePath = "/api/admin/leadgen/funnels/" + funnel_public_id + "/frame";
  const versionPath = "/api/admin/leadgen/variants/" + variant_public_id + "/preview";
  const writes: StoredFrameConfig[] = [];
  async function request(url: string, init?: RequestInit) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    if (init?.method === "PUT" && url === framePath) writes.push(JSON.parse(String(init.body)).frame_config_json);
    const response = await admin.request(url, init, environment, ctx);
    await Promise.all(promises);
    return response;
  }
  async function json(path: string, body?: object, method = "POST") {
    const response = await request(path, body && { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const text = await response.text();
    expect(response.status, path + (response.ok ? "" : text.slice(0, 300))).toBe(200);
    return JSON.parse(text);
  }
  const frame = () => json(framePath);
  async function editor() {
    const boot = { funnel_public_id, selected_variant: variant_public_id, selected_variant_is_control: true,
      frame: await frame(), sections: [{ public_id: row.public_id, name: row.headline_text }] };
    const document = miniDocument(`<html><head></head><body>
      <div id="lg-quote-editor" data-funnel-public-id="${funnel_public_id}" data-variant-public-id="${variant_public_id}">
      <button id="lg-variant-save">Save</button><p id="lg-quote-ok" hidden></p><p id="lg-quote-error" hidden></p>
      ${renderTemplatesTabPanel(true, [], true)}
      <div data-insp-templates-host>${renderScreenHost({ live: true, sectionPublicId: null, quoteId: quote }, ["theme-frame"])}</div>
      <script id="lg-quote-data" type="application/json">${JSON.stringify(boot)}</script></div></body></html>`);
    let preview: () => void;
    const window = { Event, confirm: vi.fn(() => false), addEventListener() {}, clearTimeout() {},
      setTimeout(fn: () => void, ms: number) { if (ms === 300) preview = fn; return 1; },
      location: { hash: "#tab=templates", search: "?inspector=2&funnel=" + funnel_public_id } };
    const scope = { window, document, Event, FormData, URLSearchParams, setTimeout: window.setTimeout, fetch: request };
    const field = (selector: string) => document.querySelector(selector)!;
    runInNewContext(QUOTE_EDITOR_SCRIPT_V2, scope);
    runInNewContext(field('[data-panel="templates"] script').textContent, scope);
    runInNewContext([themeScreenClientScript("theme"), studioRecordsScript(), screenHostScript(false)].join("\n;\n"), scope);
    await settle();
    const card = field('[data-panel="templates"] ' + cardKey);
    const chips = field('[data-insp-control="' + area + 'card-around-the-questions"]');
    return {
      card, chips, field,
      edit(node: MiniNode, value: string) { node.value = value; node.fire("input"); node.fire("change"); },
      choose(value: string) { chips.querySelector('[data-insp-option="' + value + '"]')!.click(); },
      async canvas() {
        preview();
        await settle();
        expect(field("#lg-tpl-canvas-status").textContent).toBe("");
        return field("#lg-tpl-canvas-iframe").getAttribute("srcdoc")!;
      },
      async save(button: string) {
        field(button).click();
        await settle();
        expect(field("#lg-quote-error").textContent).toBe("");
        return (await frame()).frame_config as StoredFrameConfig;
      },
    };
  }
  const row = db.prepare("SELECT * FROM leadgen_sections WHERE section_name = ?")
    .get(quote === 16 ? "Walk 31 interstitial_rewards" : "WF 01 age") as { public_id: string; content_json: string; headline_text: string };
  const walkScreens = db.prepare("SELECT public_id FROM leadgen_sections WHERE section_name >= 'Walk 23 ' AND section_name < 'Walk 34 '")
    .all() as { public_id: string }[];
  async function pages() {
    const { preview } = await json("/api/admin/leadgen/sections/preview", {
      viewport: "mobile", section_public_id: row.public_id, content_json: row.content_json, headline: row.headline_text,
      frame_context: { site_id, funnel_public_id, variant_public_id },
    });
    const variant = await json(versionPath, { mode: "section", site_id, section_public_id: row.public_id });
    const response = await leadgenPublicRouter.request("https://" + hostname + "/lg/" + slug, {}, environment);
    expect(response.status).toBe(200);
    const html = await response.text();
    return [ { name: "visitor", html, css: "" }, { name: "Studio", ...preview }, { name: "Templates", ...variant.preview } ];
  }
  async function playScreen(inFrame: boolean) {
    const document = miniDocument(`<div data-play-root>${play.html({ sectionPublicId: row.public_id, quoteId: quote, live: true })}</div>
      <div data-studio-module="preview"><select data-preview-in><option value="${funnel_public_id}">Walk</option></select>
      <input type="checkbox" data-preview-frame><button data-preview-device="desktop" aria-pressed="true"></button></div>
      <div class="studio-cell-canvas"></div>`);
    document.querySelector("[data-preview-frame]")!.checked = inFrame;
    const studio = { on() {}, state: () => row, draftSection: () => ({ ...row, content: JSON.parse(row.content_json) }) };
    class DOMParser {
      parseFromString(text: string) {
        const doc = miniDocument(text);
        Object.defineProperty(doc.documentElement, "outerHTML", { get: () => doc.root.innerHTML });
        const mount = doc.querySelector("[data-lg-mount]");
        if (mount) Object.assign(mount, { insertBefore(node: MiniNode, before: MiniNode) {
          node.parentNode?.removeChild(node);
          mount.childNodes.splice(mount.childNodes.indexOf(before), 0, node);
          node.parentNode = mount;
        } });
        return doc;
      }
    }
    let receive!: (event: object) => void;
    runInNewContext(play.script, { document, AbortController, DOMParser, window: {
      fetch: request, addEventListener(name: string, fn: typeof receive) { if (name === "message") receive = fn; },
      __LG_INSPECTOR__: { on() {}, module(_name: string, impl: { mount(root: MiniNode, api: typeof studio): void }) {
        impl.mount(document.querySelector("[data-play-root]")!, studio);
      } },
    } });
    document.querySelector("[data-play-screen]")!.click();
    const host = () => document.querySelector(".studio-play-surface iframe");
    await vi.waitFor(() => expect(host(), document.querySelector("[data-play-status]")!.textContent).not.toBeNull(), { timeout: 5000 });
    const source = { postMessage: vi.fn() };
    Object.assign(host()!, { contentWindow: source });
    receive({ source, data: { type: "lg-play-ready" } });
    return source.postMessage.mock.calls[0]![0].html as string;
  }
  return { editor, frame, writes, pages, playScreen, walkScreens, put: (value: StoredFrameConfig) => json(framePath, { frame_config_json: value }, "PUT") };
}

// Resolve the actual sheets, including the inline slot sizes, at the two checked widths.
function paint(page: { html: string; css: string }, width: number) {
  const els = parseDom(page.html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ""));
  const sheets = [page.css, ...els.filter(el => el.tag === "style").map(el => el.text)];
  const rules: Rule[] = [];
  parse(sheets.join("\n")).walkRules(rule => {
    const media = rule.parent;
    if (media?.type === "atrule" && media.name === "media") {
      const bound = media.params.match(/(min|max)-width:\s*(\d+)px/);
      if (!bound || (bound[1] === "max" ? width > Number(bound[2]) : width < Number(bound[2]))) return;
    }
    const decls = new Map<string, string>();
    rule.walkDecls(decl => { decls.set(decl.prop, decl.value); });
    rules.push({ selectors: rule.selectors, decls });
  });
  const layers = (name: string) => computedLayers(rules, els.find(el => el.classes.has(name))!, els);
  const screenCard = (id: string) => {
    const screen = els.find(el => el.attrs.get("data-lg-section-id") === id);
    const unit = els.find(el => el.classes.has("lg-question-card") && screen && el.ancestors.includes(screen.index));
    return unit && computedLayers(rules, unit, els).own;
  };
  return { card: layers("lg-question-card").own, slot: layers("lg-frame-slot").own, bg: layers("lg-frame-background"), screenCard };
}

it.each([16, 17])("A45 · quote %i · Templates None survives top Save and reload, untouched Save writes nothing", async quote => {
  const app = fixture(quote);
  const original = (await app.frame()).frame_config;
  const ui = await app.editor();
  expect(ui.card.value).toBe("card");
  await ui.save("#lg-variant-save");
  expect(app.writes).toEqual([]);
  ui.edit(ui.card, "bare");
  const note = ui.card.parentNode!.querySelector('[role="status"]')!;
  expect(note.hidden).toBe(false);
  expect(note.textContent).toContain("Choose Save");
  expect(app.writes).toEqual([]);
  const saved = await ui.save("#lg-variant-save");
  expect(note.hidden).toBe(true);
  expect(saved).toEqual({ ...original, section_slot: { card: "bare" } });
  expect(app.writes).toEqual([saved]);
  const reload = await app.editor();
  expect(reload.card.value).toBe("bare");
  expect(reload.chips.querySelector('[aria-pressed="true"]')?.textContent).toBe("None");
  await reload.save("#lg-variant-save");
  expect(app.writes).toHaveLength(1);
  for (const page of await app.pages()) {
    expect(paint(page, 390).card.get("padding")?.value, page.name).toBe("0");
    expect(paint(page, 1280).card.get("padding")?.value, page.name).toBe("0");
  }
});

it("A45 · Templates previews a return to the opening choice before the second Save", async () => {
  const app = fixture(16);
  await app.put({ ...(await app.frame()).frame_config, section_slot: { card: "card" } });
  const ui = await app.editor();
  ui.edit(ui.card, "bare");
  expect((await ui.canvas()).includes("lg-frame-slot lg-frame-slot--bare")).toBe(true);
  await ui.save("#lg-variant-save");
  ui.edit(ui.card, "card");
  expect((await ui.canvas()).includes("lg-frame-slot lg-frame-slot--card")).toBe(true);
  expect((await app.frame()).frame_config.section_slot.card).toBe("bare");
});

it("A45 · Walk 23–33 · None removes the outer border and inset at 390 and 1280 and keeps the inner Card on 31", async () => {
  const app = fixture(16);
  const ui = await app.editor();
  ui.edit(ui.field('[data-insp-control="' + area + 'width-on-desktop"] input'), "430");
  ui.edit(ui.field('[data-insp-control="' + area + 'side-margin-on-phones"] input'), "0");
  await ui.save("[data-insp-host-save]");
  ui.edit(ui.card, "bare");
  expect((await ui.save("#lg-variant-save")).section_slot).toEqual({ card: "bare", max_width_px: 430 });
  expect(app.walkScreens).toHaveLength(11);
  for (const page of await app.pages()) {
    expect(page.html.includes("lg-frame-slot--bare"), page.name).toBe(true);
    expect(page.html.includes("lg-card-panel"), page.name).toBe(true);
    for (const width of [390, 1280]) {
      const { card, bg, screenCard } = paint(page, width);
      const units = page.name === "visitor" ? app.walkScreens.map(s => screenCard(s.public_id)) : [card];
      for (const unit of units) {
        expect(unit?.get("padding")?.value, page.name + width).toBe("0");
        expect(unit?.get("border")?.value).toBe("0");
        expect(unit?.get("box-shadow")?.value).toBe("none");
      }
      if (width === 1280) expect(bg.pseudos.get("::after")?.get("background")?.value).toBe("var(--lg-dyn-role-page_background)");
    }
  }
});

it("A46 · Page frame stores both choices with the desktop width and shows the saved choice on reload", async () => {
  const app = fixture(16);
  const ui = await app.editor();
  const save = "[data-insp-host-save]";
  expect(ui.field(save).disabled).toBe(true);
  ui.edit(ui.field('[data-insp-control="' + area + 'width-on-desktop"] input'), "430");
  ui.choose("Card");
  expect((await ui.save(save)).section_slot).toEqual({ max_width_px: 430, card: "card" });
  const reload = await app.editor();
  expect(reload.chips.querySelector('[aria-pressed="true"]')?.textContent).toBe("Card");
  reload.choose("None");
  const note = reload.chips.querySelector('[role="status"]')!;
  expect(note.hidden).toBe(false);
  reload.choose("Card");
  expect(note.hidden).toBe(true);
  expect(reload.field(save).disabled).toBe(true);
  reload.choose("None");
  expect((await reload.save(save)).section_slot).toEqual({ max_width_px: 430, card: "bare" });
  expect(note.hidden).toBe(true);
  expect((await app.editor()).card.value).toBe("bare");
});

it("A46 · Walk · a 430 px desktop Card fills the viewport behind the screen even with progress hidden", async () => {
  const app = fixture(16);
  const original = (await app.frame()).frame_config;
  await app.put({ ...original, progress: { ...original.progress, style: "hidden" }, background: { role: "surface_wash", style: "flat" },
    section_slot: { card: "card", max_width_px: 430 }, mobile: { side_margin_px: 0 } });
  for (const page of await app.pages()) {
    const { slot, bg, card } = paint(page, 1280);
    expect((page.css + page.html).toLowerCase().includes("--lg-dyn-role-card_background:#ffffff"), page.name).toBe(true);
    expect(slot.get("max-width")?.value, page.name).toBe("430px");
    expect(bg.own.get("position")?.value).toBe("fixed");
    expect(bg.own.get("background")?.value.toUpperCase()).toBe("#EDF4FB");
    const column = bg.pseudos.get("::after");
    expect(column?.get("max-width")?.value, page.name).toBe("430px");
    expect(column?.get("inset")?.value).toBe("0");
    expect(column?.get("margin")?.value).toBe("auto");
    expect(column?.get("background")?.value).toBe("var(--lg-dyn-role-card_background)");
    expect(card.get("box-shadow")?.value).toBe("none");
    expect(paint(page, 390).bg.pseudos.has("::after")).toBe(false);
  }
});

it("A45/A46 · built-in cards and bare slots keep their existing layout until a choice is saved", () => {
  const bp = getFunnelDesign().breakpoints;
  for (const id of FRAME_TEMPLATE_IDS) {
    const { frame } = effectiveFrame(id, { section_slot: { max_width_px: 430 } });
    const css = dynFrameCss(frame, bp);
    expect(css, id).not.toContain(".lg-question-card");
    expect(css, id).not.toContain(".lg-frame-background::after");
  }
  const { frame } = effectiveFrame("centered", null, { section_slot: { card: "bare" } });
  expect(dynFrameCss(frame, bp)).toContain(".lg-frame-slot--bare .lg-question-card{border:0;padding:0}");
});

it("A45/A46 · pending edits in both panels survive either save order", async () => {
  const app = fixture(16);
  const ui = await app.editor();
  const width = ui.field('[data-insp-control="' + area + 'width-on-desktop"] input');
  const margin = ui.field('[data-insp-control="' + area + 'side-margin-on-phones"] input');
  ui.edit(margin, "8");
  expect((await ui.save("[data-insp-host-save]")).mobile?.side_margin_px).toBe(8);
  ui.edit(width, "430");
  ui.edit(ui.card, "bare");
  const first = await ui.save("#lg-variant-save");
  expect(first.section_slot).toEqual({ card: "bare", max_width_px: 430 });
  expect(first.mobile?.side_margin_px).toBe(8);
  expect(width.value).toBe("430");
  expect(ui.chips.querySelector('[aria-pressed="true"]')?.textContent).toBe("None");
  expect((await ui.save("[data-insp-host-save]")).section_slot).toEqual({ card: "bare", max_width_px: 430 });
  ui.edit(ui.card, "card");
  ui.edit(width, "480");
  ui.edit(margin, "12");
  expect((await ui.save("[data-insp-host-save]")).section_slot).toEqual({ card: "bare", max_width_px: 480 });
  expect(ui.card.value).toBe("card");
  const saved = await ui.save("#lg-variant-save");
  expect(saved.section_slot).toEqual({ card: "card", max_width_px: 480 });
  expect(saved.mobile?.side_margin_px).toBe(12);
});

it("A45/A46 · a later edit from the other open panel leaves the saved frame choice in place", async () => {
  const app = fixture(16);
  const ui = await app.editor();
  ui.edit(ui.card, "bare");
  await ui.save("#lg-variant-save");
  expect(ui.chips.querySelector('[aria-pressed="true"]')?.textContent).toBe("None");
  ui.edit(ui.field('[data-insp-control="' + area + 'width-on-desktop"] input'), "430");
  expect((await ui.save("[data-insp-host-save]")).section_slot).toEqual({ max_width_px: 430, card: "bare" });
  ui.choose("Card");
  await ui.save("[data-insp-host-save]");
  expect(ui.card.value).toBe("card");
  ui.edit(ui.card, "bare");
  expect((await ui.save("#lg-variant-save")).section_slot).toEqual({ max_width_px: 430, card: "bare" });
});

it("A45/A46 · Play keeps the selected frame around the draft only while previewing the funnel layout", async () => {
  const app = fixture(16);
  await app.put({ ...(await app.frame()).frame_config, background: { role: "surface_wash", style: "flat" },
    section_slot: { card: "bare", max_width_px: 430 }, mobile: { side_margin_px: 0 } });
  const html = await app.playScreen(true);
  const doc = miniDocument(html);
  expect(doc.querySelectorAll(".lg-frame-slot--bare [data-lg-mount]")).toHaveLength(1);
  expect(doc.querySelectorAll(".lg-frame-background")).toHaveLength(1);
  expect(doc.querySelector(".lg-frame-slot--bare .lg-question-card .lg-card-panel")).not.toBeNull();
  const page = { html: html.replace(/&gt;/g, ">"), css: "" };
  expect(paint(page, 390).card.get("padding")?.value).toBe("0");
  expect(paint(page, 1280).slot.get("max-width")?.value).toBe("430px");
  expect(paint(page, 1280).bg.pseudos.get("::after")?.get("max-width")?.value).toBe("430px");
  expect(miniDocument(await app.playScreen(false)).querySelector(".lg-frame-slot")).toBeNull();
});

it("X4 A46 Walk keeps the saved desktop Card's inset on phones without a second surface", async () => {
  const app = fixture(16);
  const original = (await app.frame()).frame_config;
  await app.put({ ...original, background: { role: "surface_wash", style: "flat" },
    section_slot: { card: "card", max_width_px: 430 } });
  const played = { name: "Play", html: (await app.playScreen(true)).replace(/&gt;/g, ">"), css: "" };
  for (const page of [...await app.pages(), played]) {
    const { card } = paint(page, 390);
    expect(card.get("border")?.value, page.name).toBe("0");
    expect(card.get("border-radius")?.value, page.name).toBe("0");
    expect(card.get("box-shadow")?.value, page.name).toBe("none");
    expect(card.get("background")?.value, page.name).toBe("transparent");
    expect(card.get("padding")?.value, page.name).toContain("20px");
    expect(paint(page, 1280).bg.pseudos.get("::after")?.get("max-width")?.value).toBe("430px");
  }
});

it("Y2 Walk frame removes Width on desktop when cleared, keeping the Card and untouched saves clean", async () => {
  const app = fixture(16);
  const width = '[data-insp-control="' + area + 'width-on-desktop"] input';
  const original = (await app.frame()).frame_config;
  await app.put({ ...original, section_slot: { card: "card", max_width_px: 430 } });
  const ui = await app.editor();
  expect(ui.field(width).value).toBe("430");
  ui.edit(ui.field(width), "");
  const saved = await ui.save("[data-insp-host-save]");
  expect(saved).toEqual({ ...original, section_slot: { card: "card" } });
  for (const page of await app.pages()) {
    expect(paint(page, 1280).slot.get("max-width")?.value, page.name).not.toBe("430px");
  }
  const reload = await app.editor();
  expect(reload.field(width).value).toBe("");
  const writes = app.writes.length;
  await reload.save("[data-insp-host-save]");
  expect(app.writes).toHaveLength(writes);
});
