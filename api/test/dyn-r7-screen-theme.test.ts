import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { module as play } from "../src/admin/leadgen/studio/play";
import { openCatalogue } from "./helpers/catalogue-store";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { styleCatalogue, styleControls } from "../src/admin/leadgen/inspector/spec/exact-style";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { effectiveFrame, type FrameConfig } from "../src/public/leadgen/designs/frames";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { dynFrameCss } from "../src/public/leadgen/designs/dyn-frame";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { targets } from "../src/public/leadgen/dynamic/exact-style/targets/screen-theme";
import type { Styles } from "../src/public/leadgen/dynamic/exact-style/fields";
import { withDynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { sample, type Data } from "./helpers/catalogue-edits";

function flatten(rows: readonly CatalogueControl[]): CatalogueControl[] {
  return rows.flatMap(c => [c, ...flatten(c.items ?? [])]);
}

it("keeps all new screen and theme controls short, inside More style and free of notes and units in labels", () => {
  function plain(label: string) {
    expect(label.trim()).not.toBe("");
    expect(label.trim().split(/\s+/).length, label).toBeLessThanOrEqual(3);
    expect(label).not.toMatch(/%|\b(px|ms|rem|em|pixels?|seconds?)\b/i);
  }
  for (const entry of Object.keys(targets)) {
    const before = new Set(flatten(CATALOGUE.find(e => e.id === entry)!.controls).map(c => c.id));
    const rows = flatten(styleCatalogue.find(e => e.id === entry)!.controls);
    const added = rows.filter(c => !before.has(c.id));
    expect(added.filter(c => c.t !== "group").map(c => c.id)).toEqual([styleControls[entry]!.row.id]);
    for (const c of added) {
      plain(c.label);
      expect(c.t).not.toBe("note");
      if (c.t === "group") expect(c.open).toBe(false);
      else expect(c.groupPath).toEqual(["More style"]);
    }
    for (const c of rows) if (c.t === "num" && c.isNew) expect(c.unit ?? "").not.toMatch(/\(|replaces/i);
    for (const t of styleControls[entry]!.targets) plain(t.label);
  }
});

const design = getFunnelDesign();
const tokens = resolveTokens(design);
const ink = { hex: "#345678", alpha: 100 };
const blue = "rgb(52, 86, 120)";
const body = [{ type: "QuestionHeadline", question_id: "one", props: { text: "Sample" } }] satisfies LeadgenComponentNode[];
const button = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } } satisfies LeadgenComponentNode;
const clean: FrameConfig = {
  header: { enabled: false }, footer: { enabled: false }, back: { style: "hidden" },
  section_slot: { card: "bare", padding: "none", max_width_px: 420 },
};
let page: Page, browser: Browser;

function section(exactStyle: Styles, nodes: LeadgenComponentNode[] = body, below = false, hidden = false) {
  const rendered = renderSectionComponents(nodes, design, {
    classic_studio: false, picture_branding: null, headline_text: "Sample", subheadline_text: null,
    continue_mode: "button", continue_placement: below ? "below_unit" : "inside_unit", design_overrides: { exactStyle },
  });
  return '<section data-lg-section data-lg-index="' + Number(hidden) + '"' + (hidden ? ' hidden' : '') + '>' + rendered + '</section>';
}

async function draw(sectionsHtml: string, patch: FrameConfig = {}, theme: Styles = {}) {
  await page.goto("about:blank");
  const { frame, problems } = effectiveFrame("centered", { ...clean, ...patch });
  expect(problems).toEqual([]);
  const html = renderQuoteFrame({
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    effectiveTokens: resolveTokens(design, { dyn: { exact_frame: theme } }),
    frame, sectionsHtml, sectionCount: 2, bannersMountHtml: LG_BANNERS_MOUNT_HTML,
    siteBranding: { site_name: "Sample", logo_url: "/logo.svg", tagline: null, legal_links: [{ label: "Terms", href: "/terms" }], trust_logos: null },
  });
  const css = funnelChromeCss(design, '[data-funnel-design="' + design.id + '"]', { frameRegions: true }) +
    dynFrameCss(frame, design.breakpoints, tokens.design) + dynThemeCss(null, tokens.roles, { exact_frame: theme });
  const preview = withDynProgressPreview(html, { sections: {
    segments: [{ label: "Start", screens: ["first"] }, { label: "Finish", screens: ["last"] }],
    hide_on: [], hide_unmapped: false,
  } }, ["first", "last"], "first");
  await page.setContent('<!doctype html><style>body{margin:0}' + css + '</style>' + preview);
}

function box(selector: string) {
  return page.locator(selector).first().evaluate((el: any) => {
    const s = (globalThis as Data).getComputedStyle(el);
    const { x, y, width, height, bottom } = el.getBoundingClientRect();
    return { x, y, width, height, bottom, ink: s.color, fill: s.backgroundColor, size: s.fontSize, weight: s.fontWeight,
      gap: s.gap, padding: s.padding, radius: s.borderRadius, position: s.position, fit: s.objectFit, opacity: s.opacity };
  });
}

async function hydrate(name: string, dyn: Data) {
  await page.evaluate(dyn => {
    const w = globalThis as Data;
    const config = w.document.createElement("script");
    config.id = "lg-config";
    config.type = "application/json";
    config.textContent = JSON.stringify({ sections: [{ components: [{ question_id: "parent", dyn }] }] });
    w.document.body.appendChild(config);
    w.hooks = [];
    w.__LG_DYN__ = { register: (_: string, h: unknown) => w.hooks.push(h), actions: {} };
  }, dyn);
  await page.addScriptTag({ content: LG_DYN_PACKS[name]!.js });
  // The deferred frame helper runs after the packs load, before engine boot.
  const helper = LG_DYN_PACKS["l3-exact-frame"]!;
  if (await page.locator('script[src="/lg/runtime/dyn/' + helper.file + '"]').count()) {
    await page.addScriptTag({ content: helper.js });
  }
  await page.evaluate(() => {
    const w = globalThis as Data;
    const host = w.document.querySelector('[data-question-id="parent"]');
    const [component] = JSON.parse(w.document.getElementById("lg-config").textContent).sections[0].components;
    for (const hook of w.hooks) {
      hook.decorateComponent?.(component, host);
      hook.screenEnter?.(0, {}, host.closest("[data-lg-section]"));
    }
  });
}

describe.skipIf(!existsSync(chromium.executablePath()))("exact screen and theme on rendered parts", () => {
  beforeAll(async () => {
    browser = await chromium.launch({ args: ["--single-process"] });
    page = await (await browser.newContext()).newPage();
    page.setDefaultTimeout(1500);
    await page.route("**/*", r => r.abort());
  });
  afterAll(async () => { await browser?.close(); });

  it("sums a progress row and a full-height column and places the first part once, including empty bound text", async () => {
    const html = section({ "screen-settings": {
      progress: { height: "62px", position: "sticky", background: ink }, column: { minHeight: "100%", width: "100%", widthDesktop: "752px" },
      content: { paddingTop: 24, paddingLeft: 20, paddingRight: 20, gap: 13 }, track: { height: "7px" },
    } }, [{ type: "Subheadline", question_id: "empty", props: { text: "" } }, ...body, { ...body[0]!, question_id: "two" }]);
    for (const [width, height, column] of [[390, 844, 390], [1280, 800, 752]] as const) {
      await page.setViewportSize({ width, height });
      await draw(html);
      const measures = await Promise.all([".lg-frame-progress",".lg-frame-slot",".lg-content",".lg-question-card",".lg-headline",".lg-headline:last-child"].map(box));
      expect(measures[0]).toMatchObject({ height: 62, y: 0, position: "sticky", fill: blue });
      expect(measures[1]).toMatchObject({ width: column, height, y: 62, x: (width - column) / 2 });
      expect(measures[4]).toMatchObject({ y: 86, x: (width - column) / 2 + 20, width: column - 40 });
      expect(measures[5]!.y - measures[4]!.bottom).toBe(13);
      expect((await box(".lg-progress-track")).height).toBe(7);
      expect(await page.evaluate(() => (globalThis as Data).document.documentElement.scrollHeight)).toBe(height + 62);
    }
  });

  it("shows the active screen over theme defaults and restores them on navigation", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await draw(section({ "screen-settings": { logo: { width: "143px", height: "39px" }, header: { height: "65px" },
      stepLabel: { size: 14 }, selected: { colour: ink, weight: 825 }, track: { height: "9px" } } }) + section({}, body, false, true),
      { header: { enabled: true }, progress: { style: "dyn_sections" }, back: { style: "button", position: "in_header" } }, {
        "theme-header": { logo: { width: "122px", height: "32px" }, header: { height: "81px", background: ink }, back: { width: "84px", height: "41px" } },
        "theme-progress": { track: { height: "3px" }, fill: { background: ink }, bar: { gap: 23 } },
      });
    expect(await box(".lg-frame-header")).toMatchObject({ height: 65, fill: blue });
    expect(await box(".lg-logo-img")).toMatchObject({ width: 143, height: 39 });
    expect(await box(".lg-back")).toMatchObject({ width: 84, height: 41 });
    expect(await box("[data-lg-dyn-seg]>div:first-child")).toMatchObject({ size: "14px", weight: "825", ink: blue });
    expect(await box("[data-lg-dyn-seg]>div:last-child")).toMatchObject({ height: 9 });
    expect(await box("[data-lg-dyn-seg]>div:last-child>div")).toMatchObject({ fill: blue });
    await page.locator("[data-lg-section]").evaluateAll(els => els.forEach((el: any) => { el.hidden = !el.hidden; }));
    expect(await box(".lg-frame-header")).toMatchObject({ height: 81, fill: blue });
    expect(await box(".lg-logo-img")).toMatchObject({ width: 122, height: 32 });
    expect(await box("[data-lg-dyn-seg]>div:last-child")).toMatchObject({ height: 3 });
  });

  it("distinguishes a sticky, in-flow button area from a viewport-fixed one", async () => {
    for (const position of ["stickyBottom", "bottom"]) {
      const html = section({ "screen-settings": {
        column: { width: "100%", widthDesktop: "430px", minHeight: "100%" }, content: { padding: 0, paddingLeft: 20, paddingRight: 20 },
        pinned: { height: "94px", width: "100%", widthDesktop: "430px", position, padding: 16, paddingLeft: 20, paddingRight: 20, background: ink },
        continue: { height: "62px", width: "100%" },
      } }, [...body, button], true);
      for (const [width, height, area] of [[390, 844, 390], [1280, 800, 430]] as const) {
        await page.setViewportSize({ width, height });
        await draw(html);
        const fixed = position === "bottom";
        expect(await box(".lg-continue-slot")).toMatchObject({ width: area, height: 94, position: fixed ? "fixed" : "sticky",
          bottom: height, x: (width - area) / 2, fill: blue });
        expect(await box(".lg-continue")).toMatchObject({ width: area - 40, height: 62, bottom: height - 16 });
        await page.evaluate(() => (globalThis as Data).scrollTo(0, 1000));
        expect((await box(".lg-continue-slot")).bottom).toBe(height);
        // A sticky area moves with its own section at the end, leaving
        // the next region visible. A fixed area stays on the viewport.
        await page.evaluate(() => {
          const w = globalThis as Data;
          w.document.querySelector(".lg-frame-slot").insertAdjacentHTML("afterend", '<div style="height:140px"></div>');
          w.scrollTo(0, 10000);
        });
        expect((await box(".lg-continue-slot")).bottom).toBe(fixed ? height : height - 140);
      }
    }
  });

  it("uses the theme's column width and individual insets when only the desktop width is overridden", async () => {
    const html = section({ "screen-settings": { column: { widthDesktop: "72%" }, content: { paddingLeft: 14 }, card: { corners: 7 } } });
    const theme = { "theme-frame": {
      column: { width: "90%", widthDesktop: "690px" }, content: { paddingLeft: 16, paddingRight: 18 },
      card: { background: ink, corners: 17 }, page: { background: ink },
    } };
    for (const [width, column] of [[400, 360], [1000, 720]] as const) {
      await page.setViewportSize({ width, height: 700 });
      await draw(html, {}, theme);
      expect(await box(".lg-frame-slot")).toMatchObject({ width: column, x: (width - column) / 2 });
      expect(await box(".lg-question-card")).toMatchObject({ radius: "7px", fill: blue, x: (width - column) / 2 + 14, width: column - 32 });
      expect(await box(".lg-frame-background")).toMatchObject({ fill: "rgba(0, 0, 0, 0)" });
    }
  });

  it("applies the same style to numbered steps and counters without painting unrelated content", async () => {
    const html = section({ "screen-settings": {
      step: { width: "33px", height: "33px" }, stepLabel: { size: 16 }, selected: { background: ink, weight: 815 },
      label: { size: 17, colour: ink }, fill: { background: ink }, track: { height: "8px" },
    } });
    await draw(html, { progress: { style: "numbered" } });
    expect(await box(".lg-step")).toMatchObject({ width: 33, height: 33, fill: blue, weight: "815", size: "16px" });
    expect((await box(".lg-step:last-child")).fill).not.toBe(blue);
    expect(await box("[data-lg-progress-label]")).toMatchObject({ ink: blue, size: "17px" });
    await draw(html, { progress: { style: "dyn_counter" } });
    expect(await box("[data-lg-dyn-counter] span:last-child")).toMatchObject({ ink: blue, size: "17px" });
    expect(await box("[data-lg-dyn-progress]>div:last-child>div")).toMatchObject({ fill: blue, height: 8 });
    expect((await box(".lg-question-card")).fill).not.toBe(blue);
  });

  it("styles each pop-up after the section moves, without changing the screen below it", async () => {
    const popup = section({ "part-popup": {
      panel: { width: "315px", widthDesktop: "647px", background: ink, padding: 17 }, shade: { opacity: 63 },
      title: { size: 31, colour: ink }, close: { height: "33px", width: "33px" },
      action: { height: "57px", colour: ink, size: 18 },
    }, "screen-settings": { progress: { height: "140px" } } }, [...body,button], false, true);
    for (const [width, panel] of [[390,315],[1200,647]] as const) {
      await page.setViewportSize({ width, height: 860 });
      await draw(section({ "screen-settings": { progress: { height: "53px" } } }) + popup, {}, {
        "theme-popups": { panel: { corners: 16, width: "85%" }, shade: { background: ink }, close: { colour: ink } },
      });
      await page.evaluate(() => {
        const doc = (globalThis as Data).document;
        const host = doc.createElement("div");
        host.className = "lg-dyn-popup-host";
        host.innerHTML = '<div class="lg-dyn-popup-backdrop"></div>';
        const unit = doc.querySelector("[data-lg-section][hidden]");
        unit.hidden = false;
        unit.innerHTML += '<button data-lg-dyn-popup-x>×</button>';
        host.appendChild(unit);
        doc.getElementById("lg-funnel-root").appendChild(host);
      });
      expect(await box(".lg-dyn-popup-host section")).toMatchObject({ width: panel, fill: blue, radius: "16px", padding: "17px" });
      expect(await box(".lg-dyn-popup-backdrop")).toMatchObject({ fill: blue, opacity: "0.63" });
      expect(await box(".lg-dyn-popup-host .lg-headline")).toMatchObject({ ink: blue, size: "31px" });
      expect(await box(".lg-dyn-popup-host .lg-btn-label")).toMatchObject({ ink: blue, size: "18px" });
      expect(await box("[data-lg-dyn-popup-x]")).toMatchObject({ ink: blue, width: 33, height: 33 });
      expect((await box(".lg-frame-progress")).height).toBe(53);
    }
  });

  it("fits photographs to an exact frame and overrides parked image presets", async () => {
    const picture: LeadgenComponentNode = { type: "ImageBlock", question_id: "photo", props: {
      logoMediaId: "sample.webp", image_fit: "contain", dyn: { picture_radius_px: 23, exact_style: { "part-picture": {
        root: { width: "206px", height: "124px", widthDesktop: "321px", heightDesktop: "208px" },
        picture: { fit: "cover", corners: 8, place: { x: 29, y: 44 } },
      } } },
    } };
    for (const [width,w,h] of [[390,206,124],[1200,321,208]] as const) {
      await page.setViewportSize({ width, height: 800 });
      await draw(section({}, [picture]));
      expect(await box(".lg-image-block")).toMatchObject({ width: w, height: h });
      expect(await box(".lg-image-block img")).toMatchObject({ width: w, height: h, fit: "cover", radius: "8px" });
    }
  });

  it("separates groups, columns, grids and nested cards with their own spacing", async () => {
    for (const [type, entry] of [["Stack", "part-group"], ["GridContainer", "part-grid"], ["Columns", "part-columns"], ["CardPanel", "part-card"]] as const) {
      const group: LeadgenComponentNode = { type, question_id: "parent", props: {
        dyn: { exact_style: { [entry]: { root: { width: "282px", gap: 19, background: ink, padding: 11 } } } },
      }, children: [...body, { ...body[0]!, question_id: "two" }] };
      await draw(section({}, [group]));
      const selector = '[data-component-type="' + type + '"]';
      expect(await box(selector), entry).toMatchObject({ width: 282, fill: blue, gap: "19px", padding: "11px" });
      if (type === "CardPanel" || type === "Stack") {
        const a = await box(selector + ">.lg-headline"), b = await box(selector + ">.lg-headline:nth-of-type(2)");
        expect(b.y-a.bottom, entry).toBe(19);
      }
    }
  });

  it("lets a foldout style its title and body before and after the interactive pack mounts", async () => {
    const dyn = { show_as: { mode: "collapsible", opening: "instant" } };
    const fold: LeadgenComponentNode = { type: "Stack", question_id: "parent", props: {
      dyn: { ...dyn, exact_style: { "part-foldout": { toggle: { size: 21, colour: ink }, body: { padding: 13 } } } },
    }, children: [{ type: "Stack", question_id: "item", children: [...body, { type: "TextBlock", question_id: "detail", props: { text: "Details" } }] }] };
    await draw(section({}, [fold]));
    expect(await box(".lg-headline")).toMatchObject({ size: "21px", ink: blue });
    expect(await box('[data-question-id="detail"]')).toMatchObject({ padding: "13px" });
    await hydrate("l3-fold", dyn);
    expect(await box("[data-lg-fold-toggle] .lg-headline")).toMatchObject({ size: "21px", ink: blue });
    expect(await box("[data-lg-fold-body]")).toMatchObject({ padding: "13px" });
  });

  it("paints the scratch colour into the bitmap, leaving cleared pixels transparent", async () => {
    const dyn = { scratch: { cover: "accent", hint: true } };
    const node: LeadgenComponentNode = { type: "Stack", question_id: "parent", props: {
      dyn: { ...dyn, exact_style: { "part-scratch": {
        root: { width: "300px", height: "200px" }, cover: { background: ink, width: "280px", height: "180px" }, hint: { colour: ink, width: "29px", motion: "none" },
      } } },
    }, children: body };
    await draw(section({}, [node]));
    await hydrate("l3-scratch", dyn);
    expect(await box("[data-lg-scratch-hint]")).toMatchObject({ width: 29, ink: blue });
    const canvas = page.locator("canvas[data-lg-scratch-cover]");
    expect(await box("canvas")).toMatchObject({ width: 280, height: 180, fill: "rgba(0, 0, 0, 0)" });
    const pixel = () => canvas.evaluate((el: any) => Array.from(el.getContext("2d").getImageData(40, 45, 1, 1).data));
    expect(await pixel()).toEqual([52, 86, 120, 255]);
    await canvas.click({ position: { x: 40, y: 45 } });
    expect(await pixel()).toEqual([0, 0, 0, 0]);
  });

  it("loads the frame helper only for exact settings and keeps a neighbouring screen on the original packs", async () => {
    const stick = { to: "bottom" };
    const pin = { ...button, props: { ...button.props, dyn: { stick } } };
    const scratch = { cover: "accent" };
    const card: LeadgenComponentNode = { type: "Stack", question_id: "card", props: { dyn: { scratch } }, children: body };
    const plain = [card, pin];
    const custom = [{ ...card, props: { dyn: { scratch, exact_style: { "part-scratch": {
      cover: { background: ink, height: "85px" },
    } } } } }, pin];
    const render = (sectionsHtml: string) => renderQuoteFrame({
      root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
      effectiveTokens: tokens, frame: effectiveFrame("centered", clean).frame,
      sectionsHtml, sectionCount: 2, bannersMountHtml: LG_BANNERS_MOUNT_HTML,
      siteBranding: { site_name: "Sample", logo_url: null, tagline: null, legal_links: [], trust_logos: null },
    });
    const helper = LG_DYN_PACKS["l3-exact-frame"]!.file;
    expect(render(section({}, plain))).not.toContain(helper);
    const frame = render(section({ "screen-settings": { pinned: { position: "stickyBottom", height: "94px" } } }, custom)
      + section({}, plain, false, true));
    expect(frame.split(helper)).toHaveLength(2);
    const config = { funnel_variant_id: "v", sections: [custom, plain].map((parts, i) => ({
      section_public_id: String(i), section_index: i, continue_mode: "button", components: projectSectionComponents(parts, true),
    })) };
    const packs = [LG_DYN_PACKS["l3-scratch"]!, LG_DYN_PACKS["l3-stick"]!];
    const sources = new Map([ ...packs, LG_DYN_PACKS["l3-exact-frame"]! ].map(p => [p.file, p.js]));
    sources.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
    const scripts = [LG_DYN_ENGINE_FILE, ...packs.map(p => p.file)]
      .map(file => '<script defer src="/lg/runtime/dyn/' + file + '"></script>').join("");
    const html = '<!doctype html>' + scripts + '<body data-lg-preview="1">' + frame +
      '<script type="application/json" id="lg-config">' + JSON.stringify(config) + '</script>';
    const live = await page.context().newPage();
    try {
      await live.route("**/*", route => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/") return route.fulfill({ contentType: "text/html", body: html });
        const js = sources.get(path.split("/").at(-1)!);
        return js ? route.fulfill({ contentType: "text/javascript", body: js }) : route.abort();
      });
      await live.goto("https://visitor.invalid/");
      expect(await live.locator("[data-lg-scratch-cover]").count()).toBe(2);
      expect(await live.locator("[data-lg-index='0'] [data-lg-stick-active]").count()).toBe(1);
      expect(await live.locator("[data-lg-stick-fixed],[data-lg-stick-room]").count()).toBe(0);
      const after = JSON.parse((await live.locator("#lg-config").textContent())!);
      expect(after.sections[1]).toEqual(config.sections[1]);
      await live.locator('[data-lg-index="0"] .lg-continue').click({ timeout: 2000 });
      await live.locator('[data-lg-index="1"] [data-lg-stick-fixed]').waitFor({ timeout: 2000 });
      expect(await live.locator('[data-lg-index="1"] [data-lg-exact-cover]').count()).toBe(0);
    } finally { await live.close(); }
  });

  it("prevents the old stick pack from fixing or reserving the new in-flow footer twice", async () => {
    const dyn = { stick: { to: "bottom" } };
    const pinned = { width: "100%", height: "94px", position: "stickyBottom", padding: 16, background: ink };
    const group: LeadgenComponentNode = { type: "Stack", question_id: "parent", children: [button], props: { dyn } };
    await page.setViewportSize({ width: 390, height: 844 });
    await draw(section({ "screen-settings": { pinned, content: { padding: 0 } } }, [...body, group]));
    await hydrate("l3-stick", dyn);
    expect(await page.locator("[data-lg-stick-active]").count()).toBe(1);
    expect(await page.locator("[data-lg-stick-fixed],[data-lg-stick-room]").count()).toBe(0);
    expect(await box(".lg-stack")).toMatchObject({ width: 390, height: 94, bottom: 844, position: "sticky", fill: blue });
  });

  it("keeps an inline pinned button and its surrounding area independently editable", async () => {
    const dyn = { stick: { to: "bottom" } };
    const node: LeadgenComponentNode = { ...button, question_id: "parent", props: { ...button.props, dyn } };
    await page.setViewportSize({ width: 390, height: 844 });
    const html = section({ "screen-settings": {
      content: { padding: 0, paddingLeft: 20, paddingRight: 20 },
      pinned: { height: "94px", position: "stickyBottom", padding: 16, paddingLeft: 20, paddingRight: 20, background: ink },
      pinnedButton: { height: "62px", width: "100%" },
    } }, [...body, node]);
    await draw(html + section({}, [node], false, true));
    expect(await page.locator(".lg-pinned-area").count()).toBe(1);
    expect(await box(".lg-pinned-area")).toMatchObject({ width: 390, height: 94, position: "sticky", fill: blue });
    await hydrate("l3-stick", dyn);
    expect(await box(".lg-pinned-area")).toMatchObject({ x: 0, bottom: 844, width: 390, height: 94 });
    expect(await box(".lg-continue")).toMatchObject({ x: 20, width: 350, height: 62, position: "static" });
    expect(await page.locator("[data-lg-stick-fixed],[data-lg-stick-room]").count()).toBe(0);
  });

  it("applies a theme-only pinned area to a button without a screen override", async () => {
    const dyn = { stick: { to: "bottom" } };
    const node: LeadgenComponentNode = { ...button, question_id: "parent", props: { ...button.props, dyn } };
    await page.setViewportSize({ width: 1280, height: 800 });
    await draw(section({}, [node]), {}, { "theme-frame": {
      pinned: { width: "100%", widthDesktop: "430px", height: "94px", position: "bottom", background: ink },
    } });
    expect(await box(".lg-pinned-area")).toMatchObject({ x: 425, width: 430, bottom: 800, height: 94, fill: blue });
    await hydrate("l3-stick", dyn);
    expect(await box(".lg-continue")).toMatchObject({ position: "static" });
    expect(await page.locator("[data-lg-stick-fixed],[data-lg-stick-room]").count()).toBe(0);
  });

  it("keeps a pinned button at the edge when only the area colour changes", async () => {
    const node: LeadgenComponentNode = { ...button, props: { ...button.props, dyn: { stick: { to: "bottom" } } } };
    await page.setViewportSize({ width: 390, height: 844 });
    await draw(section({ "screen-settings": { pinned: { background: ink } } }, [node]));
    expect(await box(".lg-pinned-area")).toMatchObject({ position: "fixed", bottom: 844, fill: blue });
    expect((await box(".lg-pinned-area")).height).toBeGreaterThan(0);
    expect((await box(".lg-continue")).position).toBe("static");
  });

  it("shows only one Custom chip, keeps device changes clean and clears just the replaced size", async () => {
    const entries = ["part-picture", "part-card", "part-columns", "part-grid", "part-group", "theme-progress", "theme-header"];
    await page.goto("about:blank");
    await page.setContent(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries }));
    await page.addScriptTag({ content: inspectorClientScript() });
    for (const [id, type] of [["part-picture","ImageBlock"],["part-card","CardPanel"],["part-group","Stack"],["part-columns","Columns"],
      ["part-grid","GridContainer"],["theme-progress",""],["theme-header",""]] as const) {
      const record = type ? sample(type, id) : {};
      const result = await page.evaluate(({ id, record, type }) => {
        const w = globalThis as Data, api = w.__LG_INSPECTOR__;
        api.records("frame", { read: () => ({ version: 1, template: "centered" }) });
        api.populate(id, record, { owner: type ? "part" : "theme" });
        const panel = w.document.querySelector('[data-insp-entry="' + id + '"]');
        const customs = [...panel.querySelectorAll("[data-exact-custom]")];
        const duplicate = customs.some(chip => [...chip.parentElement.querySelectorAll("button")].filter(b =>
          b.textContent.startsWith("Custom") && w.getComputedStyle(b).display !== "none").length !== 1);
        const size = customs.find(chip => /^(dimensions|width|height)$/.test(chip.dataset.exactCustom));
        size.click();
        const editor = size.closest("[data-insp-control]").querySelector("[data-exact-editor]");
        const desktop = () => [...editor.querySelectorAll("button")].find(b => b.textContent === "Desktop");
        desktop().click();
        desktop().click();
        const clean = !api.collect(record).changed;
        // Exercise the desktop override independently of the legacy mobile pixels.
        desktop().click();
        const input = editor.querySelector("input");
        input.value = "176";
        input.dispatchEvent(new w.Event("change", { bubbles: true }));
        const stored = api.collect(record);
        size.parentElement.querySelector("[data-insp-option]").click();
        const reset = api.collect(record);
        const get = (item: Data) => (type ? item.record.props.dyn?.exact_style : item.record.dyn?.exact_frame)?.[id];
        return { duplicate, clean, saved: JSON.stringify(get(stored)), reset: get(reset) };
      }, { id, record, type });
      expect(result.duplicate, id).toBe(false);
      expect(result.clean, id).toBe(true);
      expect(result.saved, id).toContain("176px");
      expect(result.reset, id).toBeUndefined();
    }
  });

  it("uses the exact pop-up surfaces in the script-free inspector canvas and removes them on leaving", async () => {
    const card = section({ "part-popup": { panel: { width: "280px", background: ink },
      close: { width: "43px", height: "39px", colour: ink }, shade: { opacity: 42 } } });
    const html = card.replace("<section ", '<section data-lg-section-id="sample" ');
    await page.goto("about:blank");
    await page.setContent(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: "sample" },
      { entries: ["part-popup", "part-group"] }) + '<iframe title="Canvas"></iframe>');
    await page.addScriptTag({ content: inspectorClientScript() });
    await page.evaluate(html => {
      const w = globalThis as Data;
      const api = w.__LG_INSPECTOR__;
      const record = { public_id: "sample", display_mode: "popup", content: { components: [] }, dyn: {} };
      api.studio = { state: () => record };
      w.document.querySelector("iframe").contentDocument.body.innerHTML =
        '<div id="lg-funnel-root"><main class="lg-content">' + html + '</main></div>';
      api.populate("part-popup", record, { owner: "section" });
    }, html);
    const canvas = page.frameLocator('iframe[title="Canvas"]');
    const measurements = await canvas.locator("[data-p09-paint]").evaluateAll(els => els.map((el: any) => {
      const s = (globalThis as Data).getComputedStyle(el);
      return [s.width, s.height, s.color, s.opacity];
    }));
    expect(measurements).toHaveLength(2);
    expect(measurements).toContainEqual(["43px", "39px", blue, "1"]);
    expect(measurements.some(r => r[3] === "0.42")).toBe(true);
    await page.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.populate("part-group",
      { type: "Stack", question_id: "stack", props: {} }, { owner: "part" }));
    expect(await canvas.locator("[data-p09-paint]").count()).toBe(0);
  });

  it("styles the header extras, footer and earlier part types without changing their copy", async () => {
    const success: LeadgenComponentNode = { type: "SuccessState", question_id: "done", props: {
      heading: "Complete", message: "Finished", dyn: { exact_style: { "part-older": {
        heading: { size: 27, colour: ink }, message: { weight: 525 }, icon: { size: 23 },
      } } },
    } };
    await draw(section({ "screen-settings": { footerLink: { size: 16 } } }, [success]), {
      header: { enabled: true, tagline: "Sample line", secure_badge: { enabled: true, text: "Secure" },
        cta: { enabled: true, label: "Start", href: "/start" } },
      footer: { enabled: true, description: "Terms apply", trust_text: "Sample", show_logo: true },
    }, {
      "theme-frame": { footer: { background: ink }, footerLogo: { width: "72px", height: "24px" },
        footerText: { weight: 625 }, footerLink: { colour: ink, size: 13 } },
      "theme-header": { tagline: { size: 15, colour: ink }, cta: { height: "37px", width: "118px" }, secure: { size: 13, colour: ink } },
    });
    expect(await box(".lg-secure-badge-text")).toMatchObject({ size: "13px", ink: blue });
    expect(await box(".lg-frame-tagline")).toMatchObject({ size: "15px", ink: blue });
    expect(await box(".lg-frame-header-cta")).toMatchObject({ height: 37, width: 118 });
    expect(await box(".lg-frame-footer")).toMatchObject({ fill: blue });
    expect(await box(".lg-frame-footer-logo")).toMatchObject({ width: 72, height: 24 });
    expect(await box(".lg-footerbar-legal")).toMatchObject({ weight: "625" });
    expect(await box(".lg-footerbar-link")).toMatchObject({ size: "16px", ink: blue });
    expect(await box(".lg-success-heading")).toMatchObject({ size: "27px", ink: blue });
    expect(await box(".lg-success-message")).toMatchObject({ weight: "525" });
    expect(await box(".lg-success-icon")).toMatchObject({ size: "23px" });
    expect(await page.locator(".lg-success-heading").textContent()).toBe("Complete");
  });

  it("assembles the selected frame in Play for an exact draft with no custom header preset", async () => {
    const db = await openCatalogue();
    const requests: string[] = [];
    const errors: string[] = [];
    try {
      const id = db.section.public_id;
      const funnel = db.quote.funnels[0].public_id;
      await db.request("PUT", "/variants/" + db.variant.public_id, { sections: [{ section_id: db.section.id }] });
      await db.request("PUT", db.routes.frame!, { frame_config_json: { version: 1, template: "centered", ...clean } });
      const draft = { content: { components: body }, headline_text: "Sample", design_overrides: { exactStyle: {
        "screen-settings": { column: { width: "100%", widthDesktop: "676px", minHeight: "100%" },
          content: { paddingTop: 24 }, progress: { height: "62px", background: ink } },
      } } };
      const editor = await page.context().newPage();
      await editor.setViewportSize({ width: 1420, height: 950 });
      try {
        editor.on("pageerror", err => errors.push(err.message));
        await editor.route("**/*", async route => {
          const req = route.request(), url = new URL(req.url());
          if (url.origin !== "https://editor.invalid") return route.abort();
          if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<!doctype html><div data-studio-module="play">' +
            play.html({ sectionPublicId: id, quoteId: null, live: false }) + '</div><div data-studio-module="preview">' +
            '<select data-preview-in><option selected>' + funnel + '</option></select><button data-preview-device="desktop" aria-pressed="true"></button></div>' +
            '<div class="studio-cell-canvas" style="width:1300px;height:840px"><iframe></iframe></div><ol data-studio-events-list></ol>' });
          if (!url.pathname.startsWith("/api/admin/leadgen/")) return route.abort();
          const path = url.pathname.slice("/api/admin/leadgen".length);
          requests.push(path);
          try {
            const result = await db.request(req.method(), path + url.search, req.postDataJSON() ?? undefined);
            return route.fulfill({ json: result });
          } catch (err) {
            errors.push(String(err));
            return route.fulfill({ status: 400, json: { error: "Request failed" } });
          }
        });
        await editor.goto("https://editor.invalid/");
        await editor.evaluate(({ id, draft }) => {
          const w = globalThis as Data;
          w.__LG_INSPECTOR__ = {
            on() {},
            module: (key: string, impl: Data) => impl.mount(w.document.querySelector('[data-studio-module="' + key + '"]'), {
              state: () => ({ public_id: id, content: draft.content }), draftSection: () => structuredClone(draft), on() {},
            }),
          };
        }, { id, draft });
        await editor.addScriptTag({ content: play.script });
        await editor.locator("[data-play-screen]").evaluate((el: any) => el.click());
        const played = editor.frameLocator(".studio-play-surface iframe").frameLocator("iframe");
        await expect.poll(async () => errors.length ? errors : await played.locator(".lg-frame-progress").count(), { timeout: 5000 }).toBe(1);
        expect(requests).toContain("/sections/preview");
        expect(await played.locator(".lg-frame-progress").evaluate((el: any) => el.getBoundingClientRect().height)).toBe(62);
        expect(await played.locator(".lg-frame-slot").evaluate((el: any) => el.getBoundingClientRect().width)).toBe(676);
        expect(await played.locator(".lg-headline").evaluate((el: any) => el.getBoundingClientRect().y)).toBe(86);
        expect(errors).toEqual([]);
      } finally {
        await editor.close();
      }
    } finally {
      db.close();
    }
  }, 18000);
});
