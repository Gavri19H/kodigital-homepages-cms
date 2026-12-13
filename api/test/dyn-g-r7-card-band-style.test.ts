// Round 3 R7: the card look gains a label style "Band" next to Plain and Pill - a full-width,
// square-edged strip under the photo, as on live walk screen 04
// (funnel-cms-plan/scout/funnel/vendor/aaron-v3/components/steps/AgeStep.tsx:62
// 'py-2 px-3 flex items-center justify-center gap-2 bg-navy|bg-gold', :63 'font-bold text-white',
// :59 the picture sits at the bottom of its area, right on the band). The selected band colour and
// the tick (R6) apply to it, and the tick never widens the band.
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { CARD_LOOK_OPTIONS, cardLookCss, validateCardLook } from "../src/public/leadgen/dynamic/l5/card-look";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, parseHtml } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_walk-band", name: "Walk band",
  roles: {
    brand_primary: "#0F1F3D", accent: "#F5C518", page_bg: "#FFFFFF", card: "#FFFFFF",
    text: "#0F1F3D", success: "#2BAE8E", error: "#B23A2C",
  },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

const grid = '.lg-card-grid[data-component-type="ImageCardAnswerGrid"]';
const card = `${grid} > .lg-card:has(> .lg-card-img)`;
const title = `${grid} > .lg-card > .lg-card-img + .lg-card-title`;
const selectedTitle = `${grid} > .lg-card:is(.lg-selected,[aria-checked="true"],[data-selected="true"]) > .lg-card-img + .lg-card-title`;
const pictures = [undefined, ...CARD_LOOK_OPTIONS.picture];

function rules(css: string): Array<{ selector: string; body: Record<string, string> }> {
  return [...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)].map(([, selector, body]) => ({
    selector: selector!.trim(),
    body: Object.fromEntries(body!.split(";").map(part => part.trim()).filter(Boolean).map(part => {
      const at = part.indexOf(":");
      return [part.slice(0, at).trim(), part.slice(at + 1).trim()];
    })),
  }));
}

it("offers Band as a third label style, valid with every picture shape", () => {
  expect(CARD_LOOK_OPTIONS.label).toEqual(["plain", "pill", "band"]);
  for (const picture of pictures) expect(validateCardLook({ picture, label: "band" }).filter(i => i.path === "label")).toEqual([]);
  expect(validateCardLook({ label: "band", selected_band: "accent", selected_tick: true })).toEqual([]);
  expect(validateCardLook({ label: "strip" }).map(issue => [issue.path, issue.code])).toEqual([["label", "invalid_card_look_setting"]]);
});

it("draws a full-width, square-edged strip under the photo with the live padding, gap and weight", () => {
  for (const picture of pictures) {
    const list = rules(cardLookCss({ picture, label: "band" }));
    const band = list.find(rule => rule.selector === title)?.body;
    expect(band, String(picture)).toMatchObject({
      // AgeStep.tsx:62 py-2 px-3 (0.5rem 0.75rem), flex items-center justify-center gap-2 (0.5rem).
      display: "flex", "align-items": "center", "justify-content": "center", gap: ".5rem", padding: ".5rem .75rem",
      // Full width, square edges.
      "align-self": "stretch", "justify-self": "stretch", width: "100%", "max-width": "100%", "box-sizing": "border-box",
      "border-radius": "0",
      // AgeStep.tsx:63 font-bold text-white on bg-navy: the theme's own roles, not typed colours.
      "font-weight": "700", "text-align": "center",
      background: "var(--lg-dyn-role-brand_primary, #1b3a5c)", color: "var(--lg-dyn-role-button_primary_text, #fff)",
    });
    expect(band!.transform).toBeUndefined();
    expect(band!.width).not.toBe("fit-content");
    // The card has no side or bottom padding, so the strip touches both sides and the bottom;
    // the picture sits right on top of it.
    const cardRule = list.filter(rule => rule.selector === card).map(rule => rule.body);
    expect(Object.assign({}, ...cardRule)).toMatchObject({
      "row-gap": "0", "padding-inline": "0", "padding-bottom": "0",
    });
    // No Pill bytes on a Band.
    expect(cardLookCss({ picture, label: "band" })).not.toMatch(/999px|fit-content|translateY/);
  }
});

it("scopes every Band rule to the real photo grid markup", () => {
  const node: LeadgenComponentNode = {
    type: "ImageCardAnswerGrid", question_id: "age", internal_field: "age",
    choices: ["30-39", "40-49"].map((label, i) => ({ label, value: label, analytics_id: `age_${i}`, imageMediaId: `age-${i}.png`, image_alt: label })),
  };
  const photos = parseHtml(renderSectionComponents([node], getFunnelDesign()));
  for (const picture of pictures) {
    for (const { selector } of rules(cardLookCss({ picture, label: "band", selected_band: "accent", selected_tick: true }))) {
      for (const part of selector.split(/,(?![^(]*\))/)) {
        expect(part.trim().startsWith(grid), part).toBe(true);
        for (const [cls] of part.matchAll(/\.[\w-]+/g)) {
          if (cls === ".lg-selected") continue;
          expect(photos.querySelector(cls), part).not.toBeNull();
        }
      }
    }
  }
});

it("paints the selected Band in the picked theme colour", () => {
  const list = rules(cardLookCss({ label: "band", selected_band: "accent" }));
  expect(list.filter(rule => rule.selector === selectedTitle)).toEqual([
    { selector: selectedTitle, body: { background: "var(--lg-dyn-role-accent)" } },
  ]);
  expect(cardLookCss({ label: "band", selected_band: "same" })).toBe(cardLookCss({ label: "band" }));
});

it("puts the tick inside the selected Band without widening it", () => {
  const base = rules(cardLookCss({ label: "band" }));
  const ticked = rules(cardLookCss({ label: "band", selected_tick: true }));
  const added = ticked.slice(base.length);
  expect(ticked.slice(0, base.length)).toEqual(base);
  expect(added).toEqual([{ selector: `${selectedTitle}::after`, body: { content: '"\\2713"', flex: "none" } }]);
  // Nothing on the selected band changes its box: no width, padding, margin or ::before.
  for (const rule of added) {
    for (const property of Object.keys(rule.body)) expect(property).not.toMatch(/width|padding|margin|font-size|letter-spacing/);
  }
  expect(ticked.some(rule => rule.selector.includes("::before"))).toBe(false);
  // The band itself is always the full card width, with or without the tick.
  expect(ticked.find(rule => rule.selector === title)?.body).toMatchObject({ width: "100%", "max-width": "100%" });
  // Band colour and tick together: one colour rule then the tick.
  const both = rules(cardLookCss({ picture: "round", label: "band", selected_band: "accent", selected_tick: true }))
    .filter(rule => rule.selector.startsWith(selectedTitle));
  expect(both.map(rule => rule.selector)).toEqual([selectedTitle, `${selectedTitle}::after`]);
  expect(cardLookCss({ label: "band", selected_tick: true })).not.toMatch(/[^\x00-\x7f]/);
});

it("keeps every Plain and Pill look byte-identical to before Band existed", () => {
  // sha256 of the 135 outputs below, measured on the R6 code before this change.
  const out: string[] = [];
  for (const picture of pictures)
    for (const label of [undefined, "plain", "pill"])
      for (const selected_band of [undefined, "same", "accent"])
        for (const selected_tick of [undefined, false, true])
          out.push(cardLookCss({ picture, label, selected_band, selected_tick }));
  expect([out.length, out.join("").length, createHash("sha256").update(out.join("\u0000")).digest("hex")])
    .toEqual([135, 107292, "69fec1d88a8d1721e3e3329178e1bc759fbc3d403d9db9282de80010b6727e49"]);
});

async function storedTheme() {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  return { ...sqliteEnv(db), CACHE: kv };
}

async function cardLookForm(env: Env) {
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {}, env);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  const form = document.getElementById("tm-panel-shapes")!.querySelector('form[data-tm-dyn="card_look"]')!;
  return { document, form };
}

it("picks Band in the theme's Card look, saves it, serves it, and reopens with Band picked", async () => {
  const env = await storedTheme();
  const { document, form } = await cardLookForm(env);
  const radios = form.querySelectorAll('input[name="label"][type="radio"]');
  expect(radios.map(input => [input.value, input.closest("label")?.textContent.trim()]))
    .toEqual([["plain", "Plain"], ["pill", "Pill"], ["band", "Band"]]);
  for (const radio of radios) radio.checked = radio.value === "band";
  form.querySelector('select[name="selected_band"]')!.value = "accent";
  form.querySelector('input[name="selected_tick"]')!.checked = true;
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env));
  const reload = vi.fn();
  const script = document.querySelectorAll("script").find(node => node.textContent.includes(THEME_MGR_SCRIPT))!;
  runInNewContext(script.textContent.slice(script.textContent.indexOf(THEME_MGR_SCRIPT)), {
    document, fetch, window: { location: { hash: "", reload }, addEventListener: vi.fn() },
  });
  form.fire("submit");
  await vi.waitFor(() => expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(["PATCH", "POST"]));
  expect(reload).not.toHaveBeenCalled(); // contract C6, L8b-01
  // contract §5 "Theme controls write only what you touch", L8b-07 (standing ruling 1)
  const settings = { label: "band", selected_band: "accent", selected_tick: true };
  expect(JSON.parse(String(fetch.mock.calls[0]![1].body))).toEqual({ dyn: { card_look: settings } });
  const stored = await getThemeRecord(env.CACHE, theme.id);
  expect(stored).toEqual({ ...theme, dyn: { card_look: settings } });
  const css = dynThemeCss(stored);
  expect(css).toContain(cardLookCss(settings));
  expect(css).toContain(`${selectedTitle}{background:var(--lg-dyn-role-accent)}`);
  expect(css).toContain(`${selectedTitle}::after{content:"\\2713";flex:none}`);

  const again = await cardLookForm(env);
  expect(again.form.querySelectorAll('input[name="label"]').filter(input => input.checked).map(input => input.value)).toEqual(["band"]);
});
