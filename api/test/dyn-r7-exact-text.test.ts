import { existsSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { styleCatalogue, styleControls } from "../src/admin/leadgen/inspector/spec/exact-style";
import { text } from "../src/admin/leadgen/inspector/style-matrix/text";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { exactPartMarkup } from "../src/public/leadgen/dynamic/exact-style/css";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { loadFunnelShellInputs, serveFunnelShell } from "../src/public/leadgen/serve";
import { openCatalogue } from "./helpers/catalogue-store";
import { parts, sample, type Data } from "./helpers/catalogue-edits";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

const entries = [...new Set(text.map(row => row.entry))];
const flatten = (rows: readonly CatalogueControl[]): CatalogueControl[] => rows.flatMap(c => [c, ...flatten(c.items ?? [])]);

it("adds only short, unit-free controls in More style and trims existing text units", () => {
  for (const entry of entries) {
    const original = flatten(CATALOGUE.find(e => e.id === entry)!.controls);
    const rows = flatten(styleCatalogue.find(e => e.id === entry)!.controls);
    const added = rows.filter(c => !original.some(o => o.id === c.id));
    expect(added.map(c => c.label)).toContain("Element");
    for (const c of added) {
      expect(c.t).not.toBe("note");
      expect(c.placeholder).toBeUndefined();
      if (c.t !== "group") expect(c.groupPath).toEqual(["More style"]);
    }
    for (const title of [...added.map(c => c.label), ...styleControls[entry]!.targets.map(t => t.label)]) {
      expect(title.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
      expect(title).not.toMatch(/%|\b(px|em|rem|ms|vh|vw|pt|seconds?|pixels?)\b/i);
    }
    for (const c of rows.filter(c => c.isNew && c.t === "num" && c.tab === "Style")) {
      expect(c.unit).toMatch(/^(px|%)$/);
    }
  }
});

it("leaves tags, entities, variable keys and styles intact while marking signed numbers", () => {
  const html = '<p data-component-type="TextBlock" title="12">It&#39;s -1,234.56 &amp; RV1TXT {{v:42}}</p><style>p{width:20px}</style>';
  const marked = exactPartMarkup({ "part-text": { number: { weight: 600 } } }, html);
  expect(marked).toContain('title="12"');
  expect(marked).toContain('It&#39;s <span data-lg-number>-1,234.56</span> &amp; RV1TXT {{v:42}}');
  expect(marked).toContain('<style>p{width:20px}</style>');
  expect(exactPartMarkup(undefined, html)).toBe(html);
});

let db: Awaited<ReturnType<typeof openCatalogue>>;
let browser: Browser, page: Page;
let documentHtml = "";
const white = { hex: "#ffffff", alpha: 75 };
const ink = { hex: "#102030", alpha: 60 };
const scripts = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
scripts.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);

function part(type: string, entry: string, props: Data, styles: Data) {
  return { ...sample(type, entry), props: { ...props, dyn: { ...props.dyn, exact_style: { [entry]: styles } } } };
}

// All three documents come from the local handlers. Let the real optional
// packs replace the server fallback markup in the visitor and Play.
async function draw(parts: Data[], check: (surface: string) => Promise<void>) {
  const { site_id, variant_public_id } = db.db.prepare(
    "SELECT sq.site_id, v.public_id AS variant_public_id FROM leadgen_site_quotes sq " +
    "JOIN leadgen_funnels f ON f.quote_id=sq.quote_id JOIN leadgen_funnel_variants v ON v.funnel_id=f.id " +
    "WHERE sq.enabled=1 AND f.status='active' AND v.status='active' AND v.variant_label='A' ORDER BY f.id DESC LIMIT 1",
  ).get() as Data;
  const components = parts.map((p, i) => ({ ...p, question_id: "copy" + i }));
  const draft = { public_id: db.section.public_id, headline_text: "Sample", subheadline_text: "Caption",
    continue_mode: "button" as const, content_json: JSON.stringify({ components }), design_overrides_json: "{}" };
  const resolved = (await resolveActivatedFunnelByVariant(db.environment, site_id, variant_public_id))!;
  const first = resolved.sections[0]!;
  resolved.sections = [{ ...first, section: { ...first.section, ...draft } }];
  const shell = await loadFunnelShellInputs(db.environment, resolved);
  const visitor = await serveFunnelShell({
    env: db.environment, get: () => ({ siteId: site_id, hostname: "visitor.invalid" }), req: { header: () => undefined },
  } as unknown as Parameters<typeof serveFunnelShell>[0], null, { resolved, shell });
  expect(visitor.status).toBe(200);
  const body = { ...draft, section_public_id: draft.public_id, viewport: "mobile", design_overrides: {} };
  const canvas = (await db.request("POST", "/sections/preview", { ...body, studio_canvas: true })).preview;
  const play = (await db.request("POST", "/sections/preview", { ...body, runtime: true, studio_play: true })).preview;
  const surfaces = { visitor: await visitor.text(), canvas: "<!doctype html><style>" + canvas.css + "</style>" + canvas.html, Play: play.events_html };
  for (const [name, html] of Object.entries(surfaces)) {
    documentHtml = html;
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("https://visitor.invalid/");
    try { await check(name); } catch (error) { throw Error(name + " " + String(error), { cause: error }); }
  }
}

function css(selector: string, pseudo?: string) {
  return page.locator(selector).first().evaluate((el: any, pseudo) => {
    const s = (globalThis as Data).getComputedStyle(el, pseudo);
    return { size: s.fontSize, weight: s.fontWeight, ink: s.color, line: s.lineHeight, spacing: s.letterSpacing,
      capitals: s.textTransform, align: s.textAlign, above: s.marginTop, below: s.marginBottom, fill: s.backgroundColor,
      corners: s.borderRadius, padding: s.padding, max: s.maxWidth, height: s.height, gap: s.gap, border: s.borderTopColor };
  }, pseudo);
}

describe.skipIf(!existsSync(chromium.executablePath()))("text in Chromium", () => {
  beforeAll(async () => {
    db = await openCatalogue();
    db.store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
    browser = await chromium.launch({ args: ["--single-process"] });
    page = await browser.newPage({ reducedMotion: "reduce" });
    page.setDefaultTimeout(1800);
    await page.route("**/*", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/") return route.fulfill({ contentType: "text/html", body: documentHtml });
      const js = scripts.get(path.split("/").at(-1)!);
      return js ? route.fulfill({ contentType: "text/javascript", body: js }) : route.abort();
    });
  }, 20000);
  afterAll(async () => { await browser?.close(); db?.close(); });

  it("opens every text panel without edits and reuses the original weight, exact size and colour rows", async () => {
    await page.goto("about:blank");
    await page.setContent(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries }));
    await page.addScriptTag({ content: inspectorClientScript() });
    for (const entry of entries) {
      for (const kind of parts(entry, {})) {
        const record = sample(kind, entry);
        const dirty = await page.evaluate(({ entry, record }) => {
          const api = (globalThis as Data).__LG_INSPECTOR__;
          api.populate(entry, record, { owner: "part" });
          return api.collect(record).changed;
        }, { entry, record });
        expect(dirty, kind).toBe(false);
      }
    }
    const body = part("TextBlock", "part-text", { role: "body", text: "Example" }, { emphasis: { weight: 600 } });
    const edited = await page.evaluate(body => {
      const w = globalThis as Data;
      const api = w.__LG_INSPECTOR__;
      api.populate("part-text", body, { owner: "part" });
      function field(id: string) {
        return w.document.querySelector('[data-insp-control="part-text/style/' + id + '"]');
      }
      function change(input: any, value: string) {
        input.value = value;
        input.dispatchEvent(new w.Event("input", { bubbles: true }));
        input.dispatchEvent(new w.Event("change", { bubbles: true }));
      }
      field("weight").querySelector('[data-exact-custom="weight"]').click();
      if (api.collect(body).changed) throw Error("Custom changed the part on open");
      change(field("weight").querySelector('input[aria-label="Weight"]'), "425");
      field("size").querySelector('[data-exact-custom="size"]').click();
      change(field("size").querySelector('[data-inline-key="size"]'), "15.25");
      change(field("text-colour").querySelector("[data-insp-hex]"), "#ffffff");
      change(field("text-colour").querySelector('[aria-label="Colour opacity"]'), "75");
      return api.collect(body).record;
    }, body);
    expect(edited.props.dyn.exact_style["part-text"]).toEqual({
      root: { weight: 425, size: 15.25, colour: white }, emphasis: { weight: 600 },
    });
    const saved = await db.save("part", edited, "props.dyn.exact_style");
    expect(saved.props.dyn.exact_style).toEqual(edited.props.dyn.exact_style);
  }, 15000);

  it("keeps custom legal size clean on open and clears only that size on a preset click", async () => {
    await page.goto("about:blank");
    await page.setContent(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: ["part-legal"] }));
    await page.addScriptTag({ content: inspectorClientScript() });
    const record = part("LegalNote", "part-legal", { html: "Example" }, { root: { weight: 350 } });
    const result = await page.evaluate(record => {
      const w = globalThis as Data;
      const api = w.__LG_INSPECTOR__;
      api.populate("part-legal", record, { owner: "part" });
      const row = w.document.querySelector('[data-insp-control="part-legal/style/size"]');
      row.querySelector('[data-exact-custom="size"]').click();
      const clean = !api.collect(record).changed;
      const size = row.querySelector('[aria-label="Text size"]');
      size.value = "11.5";
      size.dispatchEvent(new w.Event("change", { bubbles: true }));
      const edited = api.collect(record).record;
      api.populate("part-legal", edited, { owner: "part" });
      const loaded = row.querySelector('[aria-label="Text size"]').value;
      row.querySelector('[data-insp-option="Small"]').click();
      return { clean, edited, loaded, preset: api.collect(edited).record };
    }, record);
    expect(result.clean).toBe(true);
    expect(result.loaded).toBe("11.5");
    expect(result.edited.props.dyn.exact_style["part-legal"].root).toEqual({ size: 11.5, weight: 350 });
    expect(result.preset.props.dyn.exact_style["part-legal"].root).toEqual({ weight: 350 });
    expect(result.preset.props.dyn.text_look.size).toBe("small");
  });

  it("measures independent titles, kicker, body, highlights, quote, numbers and responsive box", async () => {
    await draw([
      part("QuestionHeadline", "part-headline", { text: "Save 25", dyn: { highlight: { words: ["Save"] } } },
        { root: { size: 28 }, emphasis: { weight: 575 }, value: { size: 33 } }),
      part("Subheadline", "part-subheadline", { text: "Details", dyn: { text_look: { look: "strong" } } },
        { root: { size: 14, weight: 300, colour: white, lineHeight: 21, spacing: -0.35, capitals: "uppercase", align: "right" } }),
      part("TextBlock", "part-text", { role: "category_label", text: "Step" }, { eyebrow: { capitals: "none", size: 13, weight: 450 } }),
      part("TextBlock", "part-text", { role: "body", text: "Sample “quote” and 15 points",
        dyn: { highlight: { words: ["Sample"] } } }, {
        body: { size: 15, weight: 400, background: ink, corners: 9, padding: 7, above: 6, below: 8, maxWidth: "210px", maxWidthDesktop: "370px" },
        emphasis: { size: 15, weight: 600, colour: white }, number: { weight: 730 }, quote: { spacing: 1.5 },
      }),
    ], async name => {
      expect(await css(".lg-headline"), name).toMatchObject({ size: "28px" });
      expect(await css(".lg-headline strong"), name).toMatchObject({ weight: "575" });
      expect(await css(".lg-headline [data-lg-number]"), name).toMatchObject({ size: "33px" });
      expect(await css(".lg-subheadline"), name).toMatchObject({ size: "14px", weight: "300", ink: "rgba(255, 255, 255, 0.75)",
        line: "21px", spacing: "-0.35px", capitals: "uppercase", align: "right" });
      expect(await css(".lg-category"), name).toMatchObject({ size: "13px", weight: "450", capitals: "none" });
      expect(await css(".lg-text-body"), name).toMatchObject({ size: "15px", weight: "400", fill: "rgba(16, 32, 48, 0.6)",
        corners: "9px", padding: "7px", above: "6px", below: "8px", max: "210px" });
      expect(await css(".lg-text-body strong"), name).toMatchObject({ size: "15px", weight: "600", ink: "rgba(255, 255, 255, 0.75)" });
      expect(await css("[data-lg-quote]"), name).toMatchObject({ spacing: "1.5px" });
      expect(await css(".lg-text-body [data-lg-number]"), name).toMatchObject({ weight: "730" });
      await page.setViewportSize({ width: 1280, height: 900 });
      expect(await css(".lg-text-body"), name).toMatchObject({ max: "370px" });
    });
  }, 20000);

  it("styles both legal renderers and linked words independently", async () => {
    await draw([
      part("LegalNote", "part-legal", { html: "Read details", dyn: { legal: { links: [{ label: "details", to: "text_popup", text: "Example" }] } } },
        { root: { size: 11 }, link: { weight: 640, colour: white } }),
      part("TextBlock", "part-legal", { role: "legal", text: "Terms", dyn: { linked_words: { links: [{ words: "Terms", url: "/terms" }] } } },
        { root: { size: 13 }, link: { weight: 590 } }),
      part("TextBlock", "part-text", { role: "body", text: "Read more", dyn: { linked_words: { links: [{ words: "more", url: "/more" }] } } },
        { root: { weight: 400 }, link: { weight: 620, size: 14 } }),
      part("LegalNote", "part-legal", { html: "<p><strong>Read</strong> details</p>",
        dyn: { legal: { links: [{ label: "details", to: "site_page", url: "https://example.org/details" }] } } },
        { emphasis: { weight: 550 }, link: { size: 12.5 } }),
    ], async name => {
      expect(await css(".lg-legal"), name).toMatchObject({ size: "11px" });
      expect(await css(".lg-legal summary"), name).toMatchObject({ weight: "640", ink: "rgba(255, 255, 255, 0.75)" });
      expect(await css(".lg-legal :is(a,[data-l2-link],span.lg-legal-link)"), name).toMatchObject({ weight: "590", size: "13px" });
      expect(await css(".lg-text-body :is(a,[data-l2-link])"), name).toMatchObject({ weight: "620", size: "14px" });
      expect(await css(".lg-legal p strong"), name).toMatchObject({ weight: "550" });
      expect(await css(".lg-legal p .lg-legal-link"), name).toMatchObject({ size: "12.5px" });
    });
  }, 20000);

  it("preserves values on refill, plain-role highlights, logo titles and default list rows", async () => {
    await draw([
      part("TextBlock", "part-text", { role: "body", text: "Total {{v:s1}}",
        dyn: { vars: { spans: { s1: { var: "ready:questions_answered" } } } } }, { value: { weight: 660, colour: white } }),
      part("TextBlock", "part-text", { role: "helper", text: "Check A & B",
        dyn: { highlight: { words: ["A & B"] } } }, { root: { size: 12 }, emphasis: { weight: 570 } }),
      part("TextBlock", "part-iconlist", { role: "body", text: "One",
        dyn: { icon_list: { items: [{ title: "One", line: "Extra" }] } } },
        { root: { weight: 370 }, line: { size: 11 } }),
      part("LogoStrip", "part-trust", { logos: [{ mediaId: "hero.webp", alt: "Sample" }],
        dyn: { trust_look: { logos_title: "A & B" } } }, { title: { weight: 570 }, logo: { height: "31px" } }),
    ], async name => {
      const value = name === "canvas" ? "[data-lg-value]" : "[data-lg-var]";
      expect(await css(value), name).toMatchObject({ weight: "660", ink: "rgba(255, 255, 255, 0.75)" });
      expect(await css(".lg-helper strong"), name).toMatchObject({ size: "12px", weight: "570" });
      expect(await css(".lg-text-li strong"), name).toMatchObject({ weight: "370" });
      expect(await css(".lg-text-li br + span"), name).toMatchObject({ size: "11px" });
      expect(await css(".lg-trust-logo-title"), name).toMatchObject({ weight: "570" });
      expect(await page.locator(".lg-trust-logo-title").first().textContent()).toBe("A & B");
      expect(await css(".lg-logo-strip-img"), name).toMatchObject({ height: "31px" });
    });
  }, 20000);

  it("measures multiline and structured lists, icons and the second line", async () => {
    await draw([
      part("TextBlock", "part-text", { role: "body", text: "First\nSecond" }, { list: { gap: 11 }, item: { size: 18 } }),
      part("TextBlock", "part-iconlist", { role: "body", text: "Start", dyn: { icon_list_style: { look: "cards", marker: "number" },
        icon_list: { items: [{ title: "Start", line: "Here" }] } } }, {
        root: { gap: 6 }, item: { padding: 9 }, icon: { size: 23, colour: white }, label: { size: 17, weight: 530 }, line: { size: 12.5 },
      }),
    ], async name => {
      expect(await css("[data-lg-list]"), name).toMatchObject({ gap: "11px" });
      expect(await css("[data-lg-list] > :nth-child(2)"), name).toMatchObject({ size: "18px" });
      expect(await css(".lg-text-list"), name).toMatchObject({ gap: "6px" });
      expect(await css(".lg-text-li"), name).toMatchObject({ padding: "9px" });
      expect(await css(".lg-text-li", "::before"), name).toMatchObject({ size: "23px", ink: "rgba(255, 255, 255, 0.75)" });
      expect(await css(".lg-text-li strong"), name).toMatchObject({ size: "17px", weight: "530" });
      expect(await css(".lg-text-li br + span"), name).toMatchObject({ size: "12.5px" });
    });
  }, 20000);

  it("keeps statistic, tile, caption, badge and divider typography independent", async () => {
    await draw([
      part("BigNumber", "part-highlight", { number: { num: 12 }, label: "Items", small_line: "Total", look: "number_and_tiles",
        tiles_under_number: [{ label: "Count", value: "34" }] }, {
        root: { size: 16 }, panel: { weight: 510 }, number: { size: 35, weight: 650 }, label: { weight: 610 }, small: { size: 11 },
        tiles: { gap: 17 }, tile: { padding: 5 }, tileLabel: { weight: 350 }, tileNumber: { weight: 720 },
      }),
      part("TextBlock", "part-trust", { role: "secure_badge", text: "Secure" }, { icon: { size: 21 }, label: { weight: 540 } }),
      part("Spacer", "part-divider", { variant: "line", dyn: { divider_look: { word_middle_line: "or" } } },
        { root: { height: "49px" }, rule: { border: ink }, word: { weight: 490, colour: white } }),
    ], async name => {
      expect(await css("figure > strong"), name).toMatchObject({ size: "35px", weight: "650" });
      expect(await css("figcaption > div"), name).toMatchObject({ weight: "610" });
      expect(await css("figcaption small"), name).toMatchObject({ size: "11px" });
      expect(await css("[data-hl-tile-row]"), name).toMatchObject({ gap: "17px" });
      expect(await css("[data-hl-tile]"), name).toMatchObject({ padding: "5px" });
      expect(await css("[data-hl-tile-label]"), name).toMatchObject({ weight: "350" });
      expect(await css("[data-hl-tile-value]"), name).toMatchObject({ weight: "720" });
      expect(await css(".lg-secure-badge-icon"), name).toMatchObject({ size: "21px" });
      expect(await css(".lg-secure-badge-text"), name).toMatchObject({ weight: "540" });
      expect(await css(".lg-spacer-line"), name).toMatchObject({ height: "49px" });
      const canvas = name === "canvas";
      expect(await css(canvas ? ".lg-spacer-line > span" : ".lg-divider-stroke"), name).toMatchObject({ border: "rgba(16, 32, 48, 0.6)" });
      expect(await css(canvas ? ".lg-spacer-line" : ".lg-divider-word", canvas ? "::before" : undefined), name)
        .toMatchObject({ weight: "490", ink: "rgba(255, 255, 255, 0.75)" });
    });
  }, 20000);
});
