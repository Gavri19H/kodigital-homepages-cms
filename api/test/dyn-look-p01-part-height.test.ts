// M-2 / m-1 · A part height competes with a stored partner, never with the
// card's built-in size. Read the tagged rules on the actual visitor grid.
import { createHash } from "node:crypto";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { afterAll, describe, expect, it, onTestFinished } from "vitest";
import { load, VIEWPORTS, WIDTHS, type Width as ViewportWidth } from "../scripts/dyn-look/check7";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import type { Looks, LookValues } from "../src/public/leadgen/look/shape";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { setup, teardown, type Check7Harness } from "./helpers/dyn-look-check7-pages";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, env } from "./helpers/x06-a2-sqlite";

const bp = getFunnelDesign().breakpoints;
const widths = ["", "@phone", "@desktop"] as const;
type Width = typeof widths[number];
const grid = ".lg-card-grid";
const choice = " > .lg-card[data-lg-choice]";

async function visitor(part: string, values: LookValues, saved?: Looks, funnel?: Looks,
  oldButton?: "theme" | "funnel") {
  const db = seed();
  onTestFinished(() => db.close());
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();
  const button = part === "part-button";
  const look = { [button ? "button" : "answer_card"]: values };
  const node = { ...makePart(part, 1), look };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [node] }), SEC.a);
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ theme_id: saved || oldButton === "theme" ? "sample" : undefined, looks: funnel,
      button_defaults: oldButton === "funnel" ? { min_height: "l" } : undefined }), FUNNEL);
  await markNewerEngine(db, FUNNEL);
  const { kv, store } = makeKvStub();
  if (saved || oldButton === "theme") store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: {
    id: "sample", name: "Sample", looks: saved,
    roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: oldButton === "theme" ? "l" : "m", corners: "rounded" },
  } }));
  const { ctx, promises } = ctxCapture();
  const response = await leadgenPublicRouter.request("https://visitor.example/lg", { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: kv, EDGE_INNER: "1" }, ctx);
  await Promise.all(promises);
  expect(response.status).toBe(200);
  const page = parseHtml(await response.text());
  if (oldButton) {
    const styles = page.querySelectorAll("style").map(el => el.textContent).join("\n");
    expect(styles.match(/\.lg-btn\{[^{}]*\}/)?.[0]).toContain("min-height:60px");
  }
  const root = button ? ".lg-btn.lg-continue" : grid;
  const target = button ? "" : choice;
  const element = page.querySelector(button ? root : ".lg-card-grid .lg-card[data-lg-choice]")!;
  if (!button) expect(element.classList.contains("lg-card-multi")).toBe(part === "part-multi-select");
  const id = element.closest("[data-lg-look]")!.getAttribute("data-lg-look");
  const tag = `[data-lg-look="${id}"]`;
  const css = page.querySelector("#lg-dyn-theme")!.textContent;
  const selector = root + tag + target;
  // Read each container independently, including repeated blocks for page and part.
  // Several part types share this grid selector. Read each distinct declaration once.
  const rules = { "": new Set<string>(), "@phone": new Set<string>(), "@desktop": new Set<string>() };
  const shared: Record<Width, string[]> = { "": [], "@phone": [], "@desktop": [] };
  function read(block: string, width: Width) {
    for (const [, selectors, body] of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (selectors!.includes(selector)) for (const decl of body!.split(";")) rules[width].add(decl);
      if (selectors!.includes(LOOK_SCOPE + " " + root + target) && !selectors!.includes(tag)) {
        shared[width].push(...body!.split(";"));
      }
    }
  }
  const base = css.replace(/@container lg-page \((max|min)-width: ([^)]+)\)\{((?:[^{}]+\{[^{}]*\})+)\}/g,
    (_, bound, size, block) => {
      if (bound === "max" && size === bp.mobileMax) read(block, "@phone");
      if (bound === "min" && size === bp.desktopMin) read(block, "@desktop");
      return "";
    });
  read(base, "");
  return { rules, shared, css, tag, look };
}

const choices = [
  ["size.height", "auto", "height:auto", "size.min_height", 96, "min-height:96px", "min-height:0"],
  ["size.height", "40px", "height:40px", "size.min_height", 96, "min-height:96px", "min-height:0"],
  ["size.min_height", 20, "min-height:20px", "size.height", "64px", "height:64px", "height:auto"],
  ["size.min_height", 120, "min-height:120px", "size.height", "64px", "height:64px", "height:auto"],
] as const;

for (const part of ["part-picture-answers", "part-multi-select"]) {
  for (const [key, value, declaration, partner, farValue, farDeclaration, reset] of choices) {
    const label = `${part} · ${declaration}`;
    const own = declaration + "!important";
    for (const width of widths) {
      it(`${label}${width} alone preserves the card's other height property`, async () => {
        const { rules, css, tag, look } = await visitor(part, { [key + width]: value });
        expect.soft([...rules[width]]).toEqual([own]);
        // The single-key writer has no overlay resets. Compare the entire part
        // sheet, including every selector and any responsive container.
        const single = lookCss(LOOK_SCOPE, look, bp, { partScope: tag });
        expect(single).toContain(own);
        expect(css.endsWith(single), "visitor must end with exactly the single-key rules").toBe(true);
      });

      it(`${label} at all widths resets only at ${width || "base"}`, async () => {
        const values = Object.fromEntries(widths.map(pass => [key + pass, value]));
        const saved = { answer_card: { [partner + width]: farValue } };
        const { rules, shared } = await visitor(part, values, saved);
        expect(shared[width]).toContain(farDeclaration + "!important");
        for (const pass of widths) {
          expect(rules[pass], pass || "base").toEqual(new Set(pass === width ? [own, reset + "!important"] : [own]));
        }
      });

      for (const level of ["theme", "funnel"] as const) {
        it(`${label} resets only the ${level} partner at ${width || "base"}`, async () => {
          const farther = { answer_card: { [partner + width]: farValue } };
          const { rules, shared } = await visitor(part, { [key + width]: value },
            level === "theme" ? farther : undefined, level === "funnel" ? farther : undefined);
          expect(shared[width]).toContain(farDeclaration + "!important");
          for (const pass of widths) {
            expect(rules[pass], pass || "base").toEqual(new Set(pass === width ? [own, reset + "!important"] : []));
          }
        });
      }
    }

    it(`${label} ignores a partner on another role`, async () => {
      const { rules, css } = await visitor(part, { [key]: value }, { button: { [partner]: farValue } });
      expect(css.includes(".lg-btn.lg-continue{" + farDeclaration + "!important}")).toBe(true);
      expect([...rules[""]]).toEqual([own]);
    });

    it(`${label} ignores the theme partner replaced by the funnel and the surviving phone partner`, async () => {
      const saved = { answer_card: { [partner]: farValue, [partner + "@phone"]: farValue } };
      const funnel = { answer_card: { [key]: key === "size.height" ? "80px" : 80 } };
      const { rules, shared } = await visitor(part, { [key]: value }, saved, funnel);
      expect(shared[""]).not.toContain(farDeclaration + "!important");
      expect(shared["@phone"]).toContain(farDeclaration + "!important");
      expect([...rules[""]]).toEqual([own]);
      expect(rules["@phone"].size + rules["@desktop"].size).toBe(0);
    });
  }
}

for (const width of widths) {
  // Both old Large presets give Continue a 60px minimum. A 40px height
  // cannot shrink the button unless the tagged rule clears that minimum.
  for (const old of ["theme", "funnel", undefined] as const) {
    const source = old === "theme" ? "controls.button_size" : old === "funnel" ? "button_defaults.min_height" : "no old minimum";
    it(`Continue at ${width || "base"} · 40px with ${source}`, async () => {
      const { rules } = await visitor("part-button", { ["size.height" + width]: "40px" }, undefined, undefined, old);
      const expected = ["height:40px!important"];
      if (old) expected.push("min-height:0!important");
      for (const pass of widths) {
        expect(rules[pass], pass || "base").toEqual(new Set(pass === width ? expected : []));
      }
    });
  }

  it(`Picture answers · Height Auto at ${width || "base"} leaves the built-in 140px minimum intact`, async () => {
    const { rules, shared } = await visitor("part-picture-answers", { ["size.height" + width]: "auto" });
    for (const pass of widths) {
      const heights = [...shared[pass], ...rules[pass]].filter(decl => /^(min-)?height:/.test(decl));
      expect(heights, pass || "base").toEqual(pass === width ? ["height:auto!important"] : []);
    }
  });
}

// B7 · Outer spacing preserves the drawn box and its contents.
const TIMEOUT = 120_000;
const PARTS = ["name", "address", "amount", "dropdown", "email", "phone", "date",
  "button", "get-app", "card", "picture-answers"] as const;
type Part = typeof PARTS[number];

let browser: Promise<Browser> | undefined;
afterAll(async () => {
  await (await browser?.catch(() => undefined))?.close();
  await teardown();
}, TIMEOUT);

// Check 7 stores one Studio tile per section, preceded by a heading. Open just that
// section as the first screen so the visitor runtime decorates its actual controls.
function draw(h: Check7Harness, part: Part, looks?: Looks): string {
  const input = structuredClone(h.everyPart!.input);
  const screen = input.sections.find(s => s.section.section_name === `part-${part}`)!;
  input.sections = [{ ...screen, position: 0 }];
  delete input.pages;
  const content = JSON.parse(screen.section.content_json) as { components: LeadgenComponentNode[] };
  const node = content.components[1]!;
  if (part === "phone" || part === "date") {
    const dyn = part === "date" ? { input_look: { clear_button_box: true } }
      : { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states",
        countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "IL", pattern: "il" }] } } };
    node.props = { ...node.props, dyn };
    expect(validateSectionContent(content, "button").errors, part).toEqual([]);
    screen.section.content_json = JSON.stringify(content);
  }
  const record: ThemeRecord = {
    id: h.themeId, name: "Sample",
    roles: { brand_primary: "#284460", accent: "#294FB7", error: "#C53142", success: "#168248",
      page_bg: "#FFFFFF", card: "#FFFFFF", text: "#202030" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded", field_focus_role: "accent",
      ...(part === "email" && { field_look: "underline" }) },
  };
  input.funnel.theme_json = JSON.stringify({ theme_id: h.themeId, engine: "dyn", looks });
  return h.today.page(input, record);
}

// load serves the local engine and packs (including the country picker and date
// controls). All remaining requests stay offline, including fonts and pictures.
async function visit<T>(width: ViewportWidth, part: Part, looks: Looks | undefined, read: (page: Page) => Promise<T>) {
  const html = draw(await setup(), part, looks);
  const page = await (await (browser ??= chromium.launch())).newPage({ viewport: VIEWPORTS[width] });
  try {
    page.setDefaultTimeout(5_000);
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    await load(page, html, Object.keys(looks ?? {})[0] ?? "");
    return await read(page);
  } finally { await page.close(); }
}

async function visible(page: Page, selector: string) {
  const element = page.locator(`[data-lg-section] ${selector}`).first();
  await element.waitFor({ state: "visible" });
  return element;
}

// The API TypeScript project has no DOM lib. Read only resolved CSS on the visible element.
function style(element: Locator, ...properties: string[]): Promise<string[]> {
  return element.evaluate((el: any, names) => {
    const css = el.ownerDocument.defaultView.getComputedStyle(el);
    return names.map(name => css.getPropertyValue(name));
  }, properties);
}

const DROPDOWN = "select.lg-dropdown";
const SPACE = { "place.above": 23, "place.below": 29 };

for (const width of WIDTHS) {
  describe(`B7-3 · space above and below at ${width} (2208, 2210)`, () => {
    for (const [part, role, selector, padding, list] of [
      ["button", "button", "button.lg-continue", "14px", null],
      ["get-app", "button", ".lg-get-app-badge", "8px", ".lg-get-app"],
      ["card", "info_card", ".lg-card-panel", "24px", null],
      // Ruling: the space of a question with a field stands around the whole question, no longer on the field.
      ["dropdown", "input", DROPDOWN, "15px", ".lg-field-boxed:has(> select.lg-dropdown)"],
    ] as const) {
      it(`${part} keeps its ${padding} top and bottom padding and its height`, async () => {
        const measure = (spaced: boolean) => visit(width, part, spaced ? { [role]: SPACE } : undefined, async page => {
          const box = await visible(page, selector);
          if (spaced) await checkSpace(page, box, list, part === "dropdown");
          return { padding: await style(box, "padding-top", "padding-bottom"),
            height: Math.round((await box.boundingBox())!.height) };
        });
        const before = await measure(false);
        const after = await measure(true);
        const height = before.height;
        const expected = { padding: [padding, padding], height };
        expect({ before, after }).toEqual({ before: expected, after: expected });
      }, TIMEOUT);
    }
  });

  it(`B7-4 · answer_card keeps its inner space and picture drawing at ${width}`, async () => {
    const measure = (spaced: boolean) => visit(width, "picture-answers", spaced ? { answer_card: SPACE } : undefined, async page => {
      const card = await visible(page, ".lg-card-grid > .lg-card");
      if (spaced) await checkSpace(page, card, ".lg-card-grid");
      const box = (await card.boundingBox())!;
      const inside = async (selector: string) => {
        const child = (await card.locator(selector).boundingBox())!;
        return [child.x - box.x, child.y - box.y, child.width, child.height];
      };
      return {
        padding: await style(card, "padding-top", "padding-right", "padding-bottom", "padding-left"),
        paint: await style(card, "border", "border-radius", "background-color", "box-shadow"),
        size: [box.width, box.height], picture: await inside(".lg-card-img"), label: await inside(".lg-card-title"),
      };
    });
    const before = await measure(false);
    expect(parseFloat(before.padding[0]!)).toBeGreaterThan(0);
    expect(parseFloat(before.padding[2]!)).toBeGreaterThan(0);
    expect(await measure(true)).toEqual(before);
  }, TIMEOUT);
}

// Listed elements put the space above on the list. Check both sides so dropping
// the whole look cannot pass an inner-space comparison.
async function checkSpace(page: Page, box: Locator, list: string | null, question = false) {
  const top = list ? await visible(page, list) : box;
  expect(await style(top, "margin-top")).toEqual(["23px"]);
  expect(await style(question ? top : box, "margin-bottom")).toEqual(["29px"]);
}

it("B7-6 · without a stored look the same parts emit byte-identical CSS", async () => {
  const h = await setup();
  const sheets = PARTS.map(part => {
    const html = draw(h, part);
    return [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(match => match[1]);
  });
  // Full, unnormalised visitor sheets on 83b999355. Preserve sheet and part boundaries.
  expect(createHash("sha256").update(JSON.stringify(sheets)).digest("hex"))
    .toBe("59afadd48f78315e271f3b2ae0d50ed35d89b2d8e004ab54bce02ba434ebef37");
}, TIMEOUT);
