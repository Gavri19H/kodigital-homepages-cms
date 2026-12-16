import { existsSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { styleCatalogue, styleControls } from "../src/admin/leadgen/inspector/spec/exact-style";
import { answersFields } from "../src/admin/leadgen/inspector/style-matrix/answers-fields";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import admin from "../src/admin/router";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { loadFunnelShellInputs, serveFunnelShell } from "../src/public/leadgen/serve";
import { openCatalogue } from "./helpers/catalogue-store";
import { parts, sample, type Data } from "./helpers/catalogue-edits";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

const entries = new Set(answersFields.map(row => row.entry));
const flatten = (list: readonly CatalogueControl[]): CatalogueControl[] =>
  list.flatMap(row => [row, ...flatten(row.items ?? [])]);

it("adds only short labels in More style and leaves units in the suffix", () => {
  function check(label: string) {
    expect(label.trim().split(/\s+/).length, label).toBeLessThanOrEqual(3);
    expect(label).not.toMatch(/%|\b(?:px|pixels?|ms|s|em|rem|vh|vw|pt|seconds?)\b|[_()]/i);
  }
  for (const entry of styleCatalogue.filter(item => entries.has(item.id))) {
    const native = flatten(CATALOGUE.find(item => item.id === entry.id)!.controls);
    const known = new Set(native.map(row => row.id));
    // Check every approved numeric row in the catalogue the inspector renders.
    const rendered = new Map(flatten(entry.controls).map(row => [row.id, row]));
    for (const source of native.filter(item => item.isNew && item.t === "num")) {
      const row = rendered.get(source.id)!;
      expect(row.t, source.id).toBe("num");
      expect(row.unit, source.id).toMatch(/^(?:px|%|seconds|weeks)$/);
      expect(row.unit, source.id).not.toMatch(/\(|replaces/i);
    }
    for (const row of flatten(entry.controls).filter(item => !known.has(item.id))) {
      expect(row.t).not.toBe("note");
      expect(row.placeholder).toBeUndefined();
      check(row.label);
      if (row.t !== "group") expect(row.groupPath).toEqual(["More style"]);
    }
    for (const role of styleControls[entry.id]!.targets) check(role.label);
  }
});

const ink = { hex: "#325478", alpha: 100 };
const blue = "rgb(50, 84, 120)";
const pink = { hex: "#af4c55", alpha: 100 };
const red = "rgb(175, 76, 85)";
const chosen = (entry: string, values: Data) => ({ exact_style: { [entry]: values } });
function question(entry: string, values: Data, dyn: Data = {}, index = 0) {
  const node = sample(parts(entry, {})[index]!, entry);
  node.props.dyn = { ...dyn, ...chosen(entry, values) };
  return node;
}

it("loads the extra pack only for styles on runtime-created elements", () => {
  const number = sample("NumberInputQuestion", "part-number");
  const choice = sample("ButtonAnswerGroup", "part-choice");
  number.props.dyn = { units: { pair: "kg_lbs", start: "a" } };
  choice.props.dyn = {
    choice_units: { pair: "kg_lbs", start: "a", labels: {} },
    after_answer: { then: "message_stay", messages: { option_1: { text: "Done" } } },
  };
  function packs() {
    const components = projectSectionComponents(parseSectionComponents(JSON.stringify({ components: [number, choice] })));
    return packsFor({ sections: [{ components }] } as LeadgenPublicConfig).first;
  }
  const original = packs();
  expect(original).toEqual(expect.arrayContaining(["l2", "l2-units"]));
  expect(original).not.toContain("l2-exact");
  number.props.dyn.exact_style = { "part-number": { field: { size: 15 } } };
  choice.props.dyn.exact_style = { "part-choice": { answer: { width: "50%" } } };
  expect(packs()).toEqual(original);
  number.props.dyn.exact_style = { "part-number": { suffix: { size: 15 } } };
  expect(packs().filter(name => name === "l2-exact")).toHaveLength(1);
});

let db: Awaited<ReturnType<typeof openCatalogue>>;
let browser: Browser, page: Page;
let documentHtml = "";
const scripts = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
scripts.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);

async function measure(selector: string, pseudo?: string) {
  return page.locator(selector).first().evaluate((el: any, pseudo) => {
    const css = (globalThis as Data).getComputedStyle(el, pseudo);
    const { width, height, x, y, right, bottom } = el.getBoundingClientRect();
    return { width, height, x, y, right, bottom, size: css.fontSize, weight: css.fontWeight, colour: css.color,
      background: css.backgroundColor, corners: css.borderRadius, gap: css.gap, fit: css.objectFit, place: css.objectPosition,
      border: css.border, padding: css.padding, shadow: css.boxShadow, line: css.lineHeight };
  }, pseudo);
}

// Feed the same persisted record into the real visitor shell, canvas and Play.
// Only locally compiled packs are available to the page.
async function draw(node: Data, check: (where: string, wide: boolean, canvas: boolean) => Promise<void>, siblings: Data[] = []) {
  const saved = await db.save("part", node, "props.dyn.exact_style");
  const { site_id, variant_public_id, funnel_public_id } = db.db.prepare(
    "SELECT sq.site_id, f.public_id AS funnel_public_id, v.public_id AS variant_public_id " +
    "FROM leadgen_site_quotes sq JOIN leadgen_funnels f ON f.quote_id=sq.quote_id JOIN leadgen_funnel_variants v ON v.funnel_id=f.id " +
    "WHERE sq.enabled=1 AND f.status='active' AND v.status='active' AND v.variant_label='A' ORDER BY f.id DESC LIMIT 1",
  ).get() as Data;
  const resolved = (await resolveActivatedFunnelByVariant(db.environment, site_id, variant_public_id))!;
  const draft = { public_id: db.section.public_id, headline_text: "Sample", subheadline_text: "Caption", continue_mode: "button" as const,
    content_json: JSON.stringify({ components: [saved, ...siblings] }), design_overrides_json: "{}" };
  const first = resolved.sections[0]!;
  resolved.sections = [{ ...first, section: { ...first.section, ...draft } }];
  const shell = await loadFunnelShellInputs(db.environment, resolved);
  const result = await serveFunnelShell({
    env: db.environment, get: () => ({ siteId: site_id, hostname: "visitor.invalid" }), req: { header: () => undefined },
  } as unknown as Parameters<typeof serveFunnelShell>[0], null, { resolved, shell });
  expect(result.status).toBe(200);
  const visitor = await result.text();
  for (const viewport of ["mobile", "desktop"] as const) {
    await page.setViewportSize({ width: viewport === "mobile" ? 390 : 1280, height: 844 });
    const base = { ...draft, section_public_id: draft.public_id, design_overrides: {} };
    const canvas = (await db.request("POST", "/sections/preview", { ...base, studio_canvas: true,
      ...previewRequestBody({ content: draft.content_json, viewport, funnelPublicId: funnel_public_id, variantPublicId: variant_public_id }) })).preview;
    const play = (await db.request("POST", "/sections/preview", { ...base, runtime: true, studio_play: true, viewport })).preview;
    for (const [surface, html] of Object.entries({ visitor, canvas: "<!doctype html><style>" + canvas.css + "</style>" + canvas.html, Play: play.events_html })) {
      documentHtml = html;
      await page.goto("https://visitor.invalid/");
      await check(node.type + " " + viewport + " " + surface, viewport === "desktop", surface === "canvas");
    }
  }
}

describe.skipIf(!existsSync(chromium.executablePath()))("question styles in Chromium", () => {
  beforeAll(async () => {
    db = await openCatalogue();
    db.store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
    browser = await chromium.launch({ args: ["--single-process"] });
    page = await (await browser.newContext()).newPage();
    page.setDefaultTimeout(2500);
    await page.route("**/*", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/") return route.fulfill({ contentType: "text/html", body: documentHtml });
      const js = scripts.get(path.split("/").at(-1)!);
      return js ? route.fulfill({ contentType: "text/javascript", body: js }) : route.abort();
    });
  }, 20000);
  afterAll(async () => { await browser?.close(); db?.close(); });

  it("opens clean, saves a responsive card and its small line, and reads both back in the inspector", async () => {
    const node = sample("ImageCardAnswerGrid", "part-picture-answers");
    await db.save("part", node, "");
    const url = "/sections/" + db.section.public_id;
    const writes: string[] = [];
    const studio = await page.context().newPage();
    studio.setDefaultTimeout(4000);
    await studio.setViewportSize({ width: 1440, height: 1000 });
    await studio.route("**/*", async route => {
      const req = route.request(), address = new URL(req.url());
      if (address.origin !== "https://editor.invalid" || !address.pathname.includes("/admin/leadgen/")) return route.abort();
      if (req.method() !== "GET" && !/\/(preview|check-save)$/.test(address.pathname)) writes.push(address.pathname);
      const tasks: Promise<unknown>[] = [];
      const result = await admin.request(address.pathname + address.search, {
        method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
      }, db.environment, {
        waitUntil: p => { tasks.push(p); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
      });
      await Promise.all(tasks);
      await route.fulfill({ status: result.status, contentType: result.headers.get("content-type") ?? "text/plain",
        body: Buffer.from(await result.arrayBuffer()) });
    });
    try {
      await studio.goto("https://editor.invalid/admin/leadgen" + url + "/edit?inspector=2");
      const panel = studio.locator('[data-insp-entry="part-picture-answers"]');
      const style = async () => {
        await studio.locator('[data-outline-path="components[0]"]:visible [data-outline-row]').first().click();
        await panel.locator('[data-insp-tab-btn="Style"]').click();
      };
      await style();
      const save = studio.locator("#lg-section-save");
      expect(await panel.locator('[data-insp-control$="/style/exact-card-height"]').count()).toBe(0);
      const control = panel.locator('[data-insp-control$="/style/answer-height"]');
      const pair = control.locator("[data-exact-property=dimensions]");
      const desktop = pair.getByText("Desktop", { exact: true });
      expect(await panel.locator(".lg-insp-chips").evaluateAll(els =>
        els.every(el => (el.textContent?.match(/Custom/g)?.length ?? 0) <= 1))).toBe(true);
      await control.getByText("Custom", { exact: true }).click();
      expect(await control.textContent()).not.toContain("replaces");
      expect(await pair.locator('[data-inline-key="height"]').count()).toBe(1);
      await desktop.click();
      await desktop.click();
      expect(await save.isDisabled()).toBe(true);
      await save.evaluate((el: any) => el.click());
      expect(writes).toEqual([]);
      const width = pair.getByLabel("Width", { exact: true });
      await pair.getByLabel("Width unit").selectOption("%");
      await width.fill("50");
      await pair.getByLabel("Height", { exact: true }).fill("93");
      await desktop.click();
      await width.fill("189");
      await panel.locator('[data-insp-group$="/more-style"]>summary').click();
      const slot = panel.locator('[data-insp-widget-slot="exact-style"]');
      await slot.getByLabel("Element").selectOption("secondary");
      await slot.getByLabel("Property").selectOption("size");
      await slot.locator("input[type=number]").first().fill("13");
      const [response] = await Promise.all([studio.waitForResponse(r => r.request().method() === "PATCH"), studio.waitForEvent("load"), save.click()]);
      expect(response.status()).toBe(200);
      await style();
      expect(await save.isDisabled()).toBe(true);
      expect(writes).toEqual(["/api/admin/leadgen" + url]);
      expect(await width.inputValue()).toBe("50");
      expect(await pair.getByLabel("Width unit").inputValue()).toBe("%");
      await desktop.click();
      expect(await width.inputValue()).toBe("189");
      const saved = (await db.request("GET", url)).content_json.components[0];
      expect(saved.props.dyn.exact_style["part-picture-answers"]).toEqual({
        answer: { width: "50%", height: "93px", widthDesktop: "189px" }, secondary: { size: 13 },
      });
      await draw(saved, async (where, wide) => {
        const group = await measure(".lg-card-grid");
        expect((await measure("[data-lg-choice]")).width, where).toBeCloseTo(wide ? 189 : (group.width - parseFloat(group.gap)) / 2, 1);
      });
    } finally { await studio.close(); }
  }, 20000);

  it.each([
    ["part-picture-answers", "right", ".lg-card-img"],
    ["part-choice", "right", "[data-l2-media=picture] img"],
    ["part-multi-select", "left", "[data-l2-media=picture] img"],
    ["part-picture-answers", "top", ".lg-card-img"],
  ])("sizes a %s side picture on the %s inside its card", async (entry, place, selector) => {
    const injected = selector.startsWith("[");
    const node = question(entry, {
      answer: { width: "290px", height: "114px", padding: 12, borderWidth: 0, gap: 5 },
      answerImage: { width: "72px", height: "60px", corners: 11, fit: "contain" },
      answerLabel: { size: 16, colour: ink },
    }, {
      ...(place === "right" && { choice_look: { look: "picture_right" } }),
      answer_media: { place, size: "s", ...(injected && { items: { option_1: { kind: "picture", media: "hero.webp", alt: "Picture" } } }) },
    });
    node.design_overrides = { columns: 1 };
    await draw(node, async where => {
      const photo = await measure(selector);
      const card = await measure("[data-lg-choice]");
      const label = await measure("[data-lg-choice] :is(.lg-card-title,.lg-vlabel,.lg-tscard-title)");
      expect(photo, where).toMatchObject({ width: 72, height: 60, corners: "11px", fit: "contain" });
      expect(label.colour, where).toBe(blue);
      if (place === "right") {
        expect(card.right - photo.right, where).toBeCloseTo(12, 1);
        expect(label.right, where).toBeLessThanOrEqual(photo.x);
      } else if (place === "left") {
        expect(photo.x - card.x, where).toBeCloseTo(12, 1);
        expect(label.x, where).toBeGreaterThanOrEqual(photo.right);
      } else {
        expect(photo.bottom, where).toBeLessThanOrEqual(label.y);
      }
      if (place !== "top") expect(photo.y + 30, where).toBeCloseTo(card.y + card.height / 2, 1);
    });
  }, 20000);

  it("sizes the icon shape and keeps it on the right of the label", async () => {
    const node = question("part-choice", {
      answerIcon: { width: "58px", height: "42px", colour: ink },
      answer: { height: "82px", padding: 8 }, answerLabel: { size: 16 },
    }, { answer_media: { place: "right", size: "s", items: { option_1: { kind: "icon", icon: "signal-3" } } } });
    await draw(node, async where => {
      const svg = await measure("[data-l2-media=icon] svg");
      expect(svg, where).toMatchObject({ width: 58, height: 42, colour: blue });
      expect(svg.x, where).toBeGreaterThanOrEqual((await measure(".lg-vlabel")).right);
    });
  }, 20000);

  it.each(["email", "free-text", "phone", "zip", "date", "name", "address", "dropdown", "number"])(
    "sets the %s input box, label, and help independently", async type => {
      const node = question("part-" + type, {
        label: { size: 14.5, colour: ink, weight: 450 },
        field: { width: "121px", widthDesktop: "160px", height: "65px", borderWidth: 2, border: pink,
          background: ink, corners: 9, colour: pink, weight: 560, size: 17 },
        help: { size: 12, colour: pink },
      });
      node.props.label = "Title";
      node.props.helper = "Hint";
      await draw(node, async (where, wide) => {
        expect(await measure(".lg-input"), where).toMatchObject({ width: wide ? 160 : 121, height: 65,
          border: "2px solid " + red, background: blue, corners: "9px", colour: red, weight: "560", size: "17px" });
        expect(await measure(".lg-label"), where).toMatchObject({ size: "14.5px", colour: blue, weight: "450" });
        expect(await measure(".lg-field-help"), where).toMatchObject({ size: "12px", colour: red });
      });
    }, 20000,
  );

  it("styles a dropdown search and its list", async () => {
    const node = question("part-dropdown", {
      field: { height: "56px" }, option: { size: 17.5, colour: ink }, search: { size: 14, colour: pink, height: "43px" },
    }, {}, 1);
    await draw(node, async where => {
      expect(await measure("[data-lg-dropdown-search]"), where).toMatchObject({ size: "14px", height: 43, colour: red });
      expect(await measure("option"), where).toMatchObject({ size: "17.5px", colour: blue });
      expect((await measure("select")).height, where).toBe(56);
    });
  }, 20000);

  it("styles the amount and currency sign", async () => {
    const node = question("part-amount", {
      field: { width: "180px", height: "76px", background: pink }, number: { size: 21, weight: 600, colour: ink },
      suffix: { size: 15, weight: 500, colour: pink },
    });
    await draw(node, async where => {
      expect(await measure(".lg-currency-input"), where).toMatchObject({ width: 180, height: 76, background: red,
        size: "21px", colour: blue, weight: "600" });
      expect(await measure(".lg-currency-prefix"), where).toMatchObject({ size: "15px", colour: red, weight: "500" });
    });
  }, 20000);

  it("styles a range and both endpoint labels", async () => {
    const node = question("part-slider", {
      number: { size: 24, colour: ink }, ends: { size: 13, weight: 450, colour: pink },
      handle: { width: "29px", height: "32px", background: pink }, track: { background: ink, height: "9px" },
      fill: { background: pink },
    });
    await draw(node, async where => {
      expect(await measure(".lg-range-value"), where).toMatchObject({ size: "24px", colour: blue });
      expect(await measure(".lg-range-minmax > span"), where).toMatchObject({ size: "13px", weight: "450", colour: red });
      expect(await measure(".lg-range-handle"), where).toMatchObject({ width: 29, height: 32, background: red });
      expect(await measure(".lg-range-track"), where).toMatchObject({ height: 9, background: blue });
      expect((await measure(".lg-range-fill")).background, where).toBe(red);
    });
  }, 20000);

  it.each(["part-choice", "part-picture-answers", "part-multi-select"])(
    "uses one percentage across both viewports for a plain %s grid", async entry => {
      const node = question(entry, {
        root: { width: "350px", widthDesktop: "390px", gap: 12 },
        answer: { width: "50%" },
      });
      await draw(node, async (where, wide) => {
        const first = await measure("[data-lg-choice]");
        const next = await measure('[data-lg-choice="option_2"]');
        expect(first.width, where).toBe(wide ? 189 : 169);
        expect(next.width, where).toBe(first.width);
        expect(next.x - first.right, where).toBe(12);
        expect(next.y, where).toBe(first.y);
      });
    }, 20000,
  );

  it("reflows a fluid grid at the desktop override and keeps the theme gap", async () => {
    const node = question("part-multi-select", { answer: { width: "50%", widthDesktop: "25%" } });
    await draw(node, async (where, wide) => {
      const group = await measure(".lg-card-grid");
      const cols = wide ? 4 : 2;
      const gap = parseFloat(group.gap);
      const first = await measure("[data-lg-choice]");
      const last = await measure('[data-lg-choice="option_4"]');
      expect(first.width, where).toBeCloseTo((group.width - (cols - 1) * gap) / cols, 1);
      expect(last.right, where).toBeCloseTo(group.right, 1);
      expect(last.y === first.y, where).toBe(wide);
    });
  }, 20000);

  it("takes half the available row after the gap even with a fixed photo and older card width", async () => {
    const node = question("part-picture-answers", {
      root: { width: "350px", widthDesktop: "390px", gap: 12 },
      answer: { width: "50%", height: "180px", padding: 0, corners: 22 },
      answerImage: { width: "100px", height: "125px", fit: "contain", place: { x: 28, y: 77 }, corners: 9 },
    }, { choice_look: { phone_cols: 2, card_width: 169 }, answer_media: { tile_width: 100, tile_height: 125 } });
    node.design_overrides = { columns: 2 };
    await draw(node, async (where, wide) => {
      const first = await measure("[data-lg-choice]");
      expect(first, where).toMatchObject({ width: wide ? 189 : 169, height: 180, corners: "22px" });
      const next = await measure('[data-lg-choice="option_2"]');
      expect(next.x - first.right, where).toBeCloseTo(12, 1);
      expect(next.y, where).toBe(first.y);
      const photo = await measure(".lg-card-img");
      expect(photo, where).toMatchObject({ width: 100, height: 125, fit: "contain", place: "28% 77%", corners: "9px" });
      expect(photo.x + 50, where).toBeCloseTo(first.x + first.width / 2, 1);
    });
  }, 20000);

  it("keeps a plain label, small line and picked colours independent", async () => {
    const node = question("part-choice", {
      picked: { background: pink, colour: ink, border: ink },
      answer: { height: "80px", padding: 7, background: ink, borderWidth: 2, border: pink, corners: 18,
        shadow: { ...ink, x: 0, y: 2, blur: 4, spread: 0, inset: false } },
      answerLabel: { size: 15, weight: 600, colour: pink }, secondary: { size: 13, weight: 420, colour: pink },
      marker: { width: "21px", height: "21px", border: pink, borderWidth: 3 },
    }, { choice_look: { look: "list_circles", subtitles: true } });
    node.choices[0].label = "Blue & <green>";
    node.choices[0].subtitle = "Small line";
    node.props.selected_marker = "mark";
    await draw(node, async (where, _wide, canvas) => {
      const card = "[data-lg-choice]";
      expect(await measure(card), where).toMatchObject({ height: 80, padding: "7px", background: blue, corners: "18px",
        border: "2px solid " + red, shadow: blue + " 0px 2px 4px 0px" });
      expect((await measure(card, "::before")).border, where).toBe("3px solid " + red);
      expect(await page.locator(".lg-vlabel").first().textContent(), where).toBe("Blue & <green>");
      expect(await measure(".lg-vlabel"), where).toMatchObject({ size: "15px", weight: "600", colour: red });
      expect(await measure(".lg-l2-sub"), where).toMatchObject({ size: "13px", weight: "420", colour: red });
      if (canvas) await page.locator(card).first().evaluate(e => e.setAttribute("aria-checked", "true"));
      else await page.locator(card).first().click();
      await expect.poll(async () => (await measure(card)).background, { message: where }).toBe(red);
      expect((await measure(card)).border, where).toBe("2px solid " + blue);
      expect((await measure(".lg-vlabel")).colour, where).toBe(blue);
      expect((await measure(".lg-l2-sub")).colour, where).toBe(blue);
      expect((await measure('[data-lg-choice="option_2"]')).background, where).toBe(blue);
    });
  }, 20000);

  it.each(["default", "big"])("preserves both switch states and the suffix when rebuilding %s number inputs", async look => {
    const node = question("part-number", {
      field: { height: "71px", width: "94px", borderWidth: 1.5, border: ink },
      number: { size: 30, colour: ink }, suffix: { size: 15.5, colour: pink, weight: 440 },
      unit: { size: 13, weight: 700, colour: { hex: "#7a90ab", alpha: 100 } },
      pickedUnit: { size: 16, weight: 500, colour: ink, background: pink },
    }, { units: { pair: "cm_ftin", start: "a" }, ...(look === "big" && { number_look: { look } }) });
    await draw(node, async (where, _wide, canvas) => {
      async function check() {
        expect(await measure("[data-l2-proxy]"), where).toMatchObject({ width: 94, height: 71, size: "30px", colour: blue });
        expect(await measure(".l2-unit-label"), where).toMatchObject({ size: "15.5px", weight: "440", colour: red });
        expect(await measure("[data-l2-unit][aria-pressed=false]"), where).toMatchObject({ size: "13px", weight: "700", colour: "rgb(122, 144, 171)" });
        expect(await measure("[data-l2-unit][aria-pressed=true]"), where).toMatchObject({ size: "16px", weight: "500", colour: blue, background: red });
      }
      await check();
      if (canvas) return;
      await page.locator('[data-l2-unit="b"]').click();
      expect(await page.locator(".l2-unit-label").allTextContents(), where).toEqual(["ft", "in"]);
      await check();
    });
  }, 20000);

  it.each(["under_headline", "above_answers"])("scopes a choice switch %s to its own question", async switch_place => {
    const node = question("part-choice", {
      unit: { weight: 710, colour: pink }, pickedUnit: { weight: 420, colour: ink },
    }, { choice_units: { pair: "kg_lbs", start: "a", labels: {}, switch_place } });
    const other = { ...node, question_id: "other", question_key: "other", internal_field: "other",
      props: { dyn: { choice_units: node.props.dyn.choice_units } } };
    await draw(node, async (where, _wide, canvas) => {
      if (canvas) return; // The editor mounts choice switches in its own widget.
      const toggle = "[data-l2-units][data-lg-exact]";
      expect(await page.locator("[data-l2-units]").count(), where).toBe(2);
      expect(await page.locator(toggle).count(), where).toBe(1);
      expect(await measure(toggle + " [aria-pressed=false]"), where).toMatchObject({ weight: "710", colour: red });
      await page.locator(toggle + " [data-l2-unit=b]").click();
      expect(await measure(toggle + " [data-l2-unit=b]"), where).toMatchObject({ weight: "420", colour: blue });
    }, [other]);
  }, 20000);

  it("clears exact styling when a plain question reuses the same toast", async () => {
    const node = sample("ButtonAnswerGroup", "part-choice");
    const after_answer = { then: "message_stay", messages: { option_1: { text: "Done" } } };
    node.props.dyn = { after_answer, ...chosen("part-answer-toast", { toastText: { colour: pink } }) };
    const other = { ...node, question_id: "other", question_key: "other", internal_field: "other", props: { dyn: { after_answer } } };
    await draw(node, async (where, _wide, canvas) => {
      if (canvas) return;
      await page.locator("[data-lg-choice]").first().click();
      expect((await measure("[data-l2-toast] [data-lg-toast-text]")).colour, where).toBe(red);
      await page.locator('[data-question-id="other"] [data-lg-choice]').first().click();
      const toast = page.locator("[data-l2-toast]");
      expect(await toast.textContent(), where).toBe("Done");
      expect(await toast.getAttribute("data-lg-exact"), where).toBeNull();
      expect(await toast.locator("[data-lg-toast-text]").count(), where).toBe(0);
    }, [other]);
  }, 20000);

  it.each(["top", "inline"])("keeps a %s toast scoped when the visitor answers", async position => {
    const node = sample("ButtonAnswerGroup", "part-choice");
    node.props.dyn = {
      ...node.props.dyn, after_answer: { then: "message_stay", messages: { option_1: { text: "All done" } } },
      answer_toast: { position, leave: "stays" },
      exact_style: {
        "part-choice": { root: { gap: 11 }, answerLabel: { size: 17 } },
        "part-answer-toast": {
          toast: { width: "212px", height: "61px", background: ink, corners: 13 },
          toastIcon: { background: pink }, toastText: { size: 14.5, weight: 610, colour: pink },
        },
      },
    };
    await draw(node, async (where, _wide, canvas) => {
      if (!canvas) await page.locator("[data-lg-choice]").first().click();
      const toast = canvas ? "[data-r6-toast-preview]" : "[data-r6-toast]";
      expect(await measure(toast), where).toMatchObject({ width: 212, height: 61, background: blue, corners: "13px" });
      expect(await measure(toast + " [data-lg-toast-text]"), where).toMatchObject({ size: "14.5px", weight: "610", colour: red });
      expect((await measure(canvas ? toast + " span" : toast, canvas ? undefined : "::before")).background, where).toBe(red);
      expect((await measure(".lg-answer-group")).gap, where).toBe("11px");
    });
  }, 20000);
});
