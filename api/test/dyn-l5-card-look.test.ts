import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { CARD_LOOK_DEFAULTS, CARD_LOOK_OPTIONS, CARD_SELECTED_DEFAULTS, cardLookCss, validateCardLook } from "../src/public/leadgen/dynamic/l5/card-look";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { computedLayers, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { miniDocument, parseHtml } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_walk-tiles", name: "Walk tiles",
  roles: {
    brand_primary: "#DA494C", accent: "#F5C518", page_bg: "#FFFFFF", card: "#FBFAF8",
    text: "#242424", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

it("accepts all picture and label pairs, including either setting on its own", () => {
  expect(validateCardLook({})).toEqual([]);
  for (const picture of CARD_LOOK_OPTIONS.picture) {
    expect(validateCardLook({ picture })).toEqual([]);
    for (const label of CARD_LOOK_OPTIONS.label) expect(validateCardLook({ picture, label })).toEqual([]);
  }
  for (const label of CARD_LOOK_OPTIONS.label) expect(validateCardLook({ label })).toEqual([]);
});

it("reports each invalid or unknown field at its own key", () => {
  for (const invalid of [null, false, [], "round"]) {
    expect(validateCardLook(invalid).map(issue => issue.path)).toEqual([""]);
  }
  for (const invalid of ["oval", false, null, 0, {}]) {
    expect(validateCardLook({ picture: invalid, label: invalid, other: "pill" }).map(issue => issue.path))
      .toEqual(["picture", "label", "other"]);
  }
});

it("adds zero CSS bytes for Square and Plain, including a theme saved with those defaults", () => {
  expect(CARD_LOOK_DEFAULTS).toEqual({ picture: "square", label: "plain" });
  expect(cardLookCss(CARD_LOOK_DEFAULTS)).toBe("");
  expect(cardLookCss({})).toBe("");
  expect(dynThemeCss({ ...theme, dyn: { card_look: CARD_LOOK_DEFAULTS } })).toBe(dynThemeCss(theme));
});

const places = ["Lakeside", "Hilltop", "Old town"];
const photoGrid: LeadgenComponentNode = {
  type: "ImageCardAnswerGrid", question_id: "location", internal_field: "location",
  choices: places.map((label, i) => ({
    label, value: `place_${i}`, analytics_id: `location_${i}`, imageMediaId: `place-${i}.png`, image_alt: label,
  })),
};

it.each(CARD_LOOK_OPTIONS.picture)("scopes %s and Pill to the real photo grid and uses classes emitted by its preset", picture => {
  const design = getFunnelDesign();
  const photos = parseHtml(renderSectionComponents([photoGrid], design));
  const otherAnswers = parseHtml(renderSectionComponents([
    { ...photoGrid, type: "IconCardAnswerGrid" }, { ...photoGrid, type: "ButtonAnswerGroup" },
  ], design));
  const gridSelector = '.lg-card-grid[data-component-type="ImageCardAnswerGrid"]';
  expect(photos.querySelector(gridSelector)).not.toBeNull();
  expect(otherAnswers.querySelector(gridSelector)).toBeNull();

  const rules = [...cardLookCss({ picture, label: "pill" }).matchAll(/([^{}]+)\{[^{}]+\}/g)];
  expect(rules.length).toBeGreaterThan(0);
  for (const [, selector] of rules) {
    expect(selector!.trim().startsWith(gridSelector)).toBe(true);
    for (const [classSelector] of selector!.matchAll(/\.[\w-]+/g)) {
      expect(photos.querySelector(classSelector), selector).not.toBeNull();
    }
  }
});

it("crops Round, layers a taller bottom-aligned cut-out on the Round pop circle, and overlaps Pill", () => {
  const rounded = cardLookCss({ picture: "rounded" });
  expect(rounded).toContain("border-radius:16px");
  const round = cardLookCss({ picture: "round" });
  const pop = cardLookCss({ picture: "round_pop" });
  for (const css of [round, pop]) {
    expect(css).toContain("aspect-ratio:1");
    expect(css).toContain("border-radius:50%");
    expect(css).toContain("background:none;border:0;box-shadow:none");
    expect(css).not.toContain("border-radius:999px");
  }
  expect(round).toContain("object-fit:cover");
  expect(pop).toMatch(/::before\{[^}]*grid-area:1 \/ 1[^}]*var\(--lg-dyn-role-surface_wash, #eef1f5\)/);
  expect(pop).toMatch(/\.lg-card-img\{[^}]*grid-area:1 \/ 1[^}]*align-self:end[^}]*aspect-ratio:1 \/ 1\.1/);
  expect(pop).toContain("overflow:visible");
  expect(pop).toContain("object-fit:contain");
  expect(pop).toContain("object-position:center bottom");
  const pill = cardLookCss({ picture: "round", label: "pill" });
  for (const style of ["var(--lg-dyn-role-brand_primary, #1b3a5c)", "var(--lg-dyn-role-button_primary_text, #fff)",
    "border-radius:999px", "translateY(-50%)", "text-align:center", "font-weight:700"]) {
    expect(pill).toContain(style);
  }
});

// A plain picture is a theme with the picture setting omitted.
const cardLooks = ["plain", ...CARD_LOOK_OPTIONS.picture].flatMap(picture =>
  CARD_LOOK_OPTIONS.label.map(label => ({ picture, label })),
);

describe.each([1, 2, 3])("%i-column photo grid", columns => {
  const dom = parseDom(renderSectionComponents([{ ...photoGrid, props: { columns } }], getFunnelDesign()));
  const grid = dom.find(el => el.classes.has("lg-card-grid"));
  const titles = dom.filter(el => el.classes.has("lg-card-title"));

  it.each(cardLooks)("$picture picture with $label labels", ({ picture, label }) => {
    expect(grid?.inline.get("--lg-cols")).toBe(String(columns));
    expect(titles.map(el => el.text)).toEqual(places);
    const css = cardLookCss(picture === "plain" ? { label } : { picture, label });
    expect(css).not.toMatch(/--lg-(?:cols|tracks)/);
    if (label === "plain") {
      expect(css).not.toMatch(/\.lg-card-title|translateY\(-50%\)/);
      return;
    }

    expect(css).toMatch(/\.lg-card:has\(> \.lg-card-img\)\{[^}]*padding-inline:0/);
    expect(css).toContain(".lg-card-img + .lg-card-title{");
    // rulesFor reads one complete rule per line.
    const rules = rulesFor(css.replaceAll("\n", " ").replaceAll("}", "}\n"), "desktop");
    if (label === "band") {
      // R7: a full-width, square-edged strip on every real title; never raised.
      for (const title of titles) {
        const { own } = computedLayers(rules, title, dom);
        const style = Object.fromEntries(Array.from(own, ([name, property]) => [name, property.value]));
        expect(style).toMatchObject({
          width: "100%", "max-width": "100%", "box-sizing": "border-box", "border-radius": "0",
          "align-self": "stretch", "justify-self": "stretch", display: "flex", padding: ".5rem .75rem",
        });
        expect(style.transform).toBeUndefined();
      }
      return;
    }
    for (const title of titles) {
      const { own, pseudos } = computedLayers(rules, title, dom);
      const style = Object.fromEntries(Array.from(own, ([name, property]) => [name, property.value]));
      expect(style).toMatchObject({
        width: "fit-content", "max-width": "100%", "box-sizing": "border-box",
        "white-space": "normal", "overflow-wrap": "anywhere", "border-radius": "999px",
        "align-self": "center", "justify-self": "center", "text-align": "center",
        display: "grid", "grid-template-columns": "minmax(0,1fr) auto minmax(0,1fr)", padding: ".4em 0",
      });
      expect(style.overflow ?? "visible").toBe("visible");
      expect(style["overflow-x"] ?? "visible").toBe("visible");
      expect(style.transform).toBe(picture === "round" || picture === "round_pop" ? "translateY(-50%)" : undefined);
      for (const end of ["::before", "::after"]) {
        expect(pseudos.get(end)?.get("max-width")?.value).toBe("100%");
      }
    }
  });
});

async function storedTheme() {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  return { ...sqliteEnv(db), CACHE: kv };
}

async function shapesEditor(env: Env) {
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {}, env);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  const panel = document.getElementById("tm-panel-shapes")!;
  const form = panel.querySelector('form[data-tm-dyn="card_look"]')!;
  expect(form.getAttribute("data-theme-id")).toBe(theme.id);
  return { document, form };
}

it("saves the Shapes radios through the theme manager and reads the stored look on the next visit", async () => {
  const env = await storedTheme();
  const { document, form } = await shapesEditor(env);
  expect(form.querySelector("fieldset legend")?.textContent).toBe("Card look");
  expect(form.querySelector("p")?.textContent).toBe("For answer cards with photos");
  expect(form.querySelector('button[type="submit"]')?.textContent).toBe("Save");
  const settings = { picture: "round_pop", label: "pill" } as const;
  const labels = { picture: ["Square", "Rounded", "Round", "Round, picture rises above"], label: ["Plain", "Pill", "Band"] };
  for (const name of ["picture", "label"] as const) {
    const radios = form.querySelectorAll(`input[name="${name}"][type="radio"]`);
    expect(radios.every(radio => radio.closest(".lg-l5-segments"))).toBe(true);
    expect(radios.map(input => input.value)).toEqual(CARD_LOOK_OPTIONS[name]);
    expect(radios.map(input => input.closest("label")?.textContent.trim())).toEqual(labels[name]);
    expect(radios.filter(input => input.checked).map(input => input.value)).toEqual([CARD_LOOK_DEFAULTS[name]]);
    for (const input of radios) input.checked = input.value === settings[name];
  }
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env));
  const reload = vi.fn();
  const script = document.querySelectorAll("script").find(node => node.textContent.includes(THEME_MGR_SCRIPT))!;
  runInNewContext(script.textContent.slice(script.textContent.indexOf(THEME_MGR_SCRIPT)), {
    document, fetch, window: { location: { hash: "", reload }, addEventListener: vi.fn() },
  });
  form.fire("submit");
  await vi.waitFor(() => expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(["PATCH", "POST"]));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  const [url, init] = fetch.mock.calls[0]!;
  // contract §5 "Theme controls write only what you touch", L8b-07 (standing ruling 1)
  expect([url, init.method, JSON.parse(String(init.body))]).toEqual([
    "/api/admin/leadgen/themes/" + theme.id, "PATCH", { dyn: { card_look: settings } },
  ]);
  const stored = await getThemeRecord(env.CACHE, theme.id);
  expect(stored).toEqual({ ...theme, dyn: { card_look: settings } });
  expect(cardLookCss({ ...settings, ...CARD_SELECTED_DEFAULTS })).toBe(cardLookCss(settings));
  expect(dynThemeCss(stored)).toContain(cardLookCss(settings));
  const saved = await shapesEditor(env);
  const checked = saved.form.querySelectorAll("input").filter(input => input.checked);
  expect(checked.map(input => [input.getAttribute("name"), input.value])).toEqual(Object.entries(settings));
});

it("rejects an oval picture at dyn.card_look.picture and preserves the stored theme", async () => {
  const env = await storedTheme();
  const response = await admin.request("/api/admin/leadgen/themes/" + theme.id, {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dyn: { card_look: { picture: "oval" } } }),
  }, env);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ fields: { "dyn.card_look.picture": expect.any(String) } });
  expect(await getThemeRecord(env.CACHE, theme.id)).toEqual(theme);
});
