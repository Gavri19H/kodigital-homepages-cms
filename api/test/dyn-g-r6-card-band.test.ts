// Round 3 R6, N-9: the theme card look can recolour the selected card's label band with a picked
// theme colour and put a tick on the selected card (live walk screen 04: navy band turns gold + tick,
// funnel-cms-plan/scout/funnel/vendor/aaron-v3/components/steps/AgeStep.tsx:61-67).
import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { CARD_LOOK_OPTIONS, cardLookCss, validateCardLook } from "../src/public/leadgen/dynamic/l5/card-look";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, parseHtml } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_walk-age", name: "Walk age",
  roles: {
    brand_primary: "#0F1F3D", accent: "#F5C518", page_bg: "#FFFFFF", card: "#FFFFFF",
    text: "#0F1F3D", success: "#2BAE8E", error: "#B23A2C",
  },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

const grid = '.lg-card-grid[data-component-type="ImageCardAnswerGrid"]';
const selectedState = ':is(.lg-selected,[aria-checked="true"],[data-selected="true"])';
const restingTitle = `${grid} > .lg-card > .lg-card-img + .lg-card-title`;
const selectedTitle = `${grid} > .lg-card${selectedState} > .lg-card-img + .lg-card-title`;

function rules(css: string): Array<{ selector: string; body: string }> {
  return [...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body!.trim() }));
}

it("accepts a picked theme colour and a tick choice and refuses typed colours", () => {
  for (const role of ["same", ...FUNNEL_TOKEN_ROLES]) expect(validateCardLook({ selected_band: role })).toEqual([]);
  for (const tick of [true, false]) expect(validateCardLook({ selected_tick: tick })).toEqual([]);
  expect(validateCardLook({ picture: "round", label: "pill", selected_band: "accent", selected_tick: true })).toEqual([]);
  for (const typed of ["#F5C518", "gold", "var(--lg-dyn-role-accent)", "", null, 1]) {
    expect(validateCardLook({ selected_band: typed }).map(issue => [issue.path, issue.code]))
      .toEqual([["selected_band", "invalid_card_look_setting"]]);
  }
  for (const typed of ["yes", "true", 1, null]) {
    expect(validateCardLook({ selected_tick: typed }).map(issue => [issue.path, issue.code]))
      .toEqual([["selected_tick", "invalid_card_look_setting"]]);
  }
});

it("paints the selected Pill band in the picked role and leaves the resting band on brand primary", () => {
  const css = cardLookCss({ label: "pill", selected_band: "accent" });
  const list = rules(css);
  expect(list.find(rule => rule.selector === restingTitle)?.body).toContain("background:var(--lg-dyn-role-brand_primary, #1b3a5c)");
  expect(list.filter(rule => rule.selector === selectedTitle)).toEqual([
    { selector: selectedTitle, body: "background:var(--lg-dyn-role-accent)" },
  ]);
  // The selected rule is the resting selector plus one state class, so it wins the cascade.
  expect(selectedTitle.replace(selectedState, "")).toBe(restingTitle);
  expect(cardLookCss({ label: "pill", selected_band: "button_primary_bg" }))
    .toContain(`${selectedTitle}{background:var(--lg-dyn-role-button_primary_bg)}`);
});

it("puts a tick after the selected label for Pill and Plain labels and nowhere else", () => {
  const pill = rules(cardLookCss({ label: "pill", selected_tick: true }));
  const pillTick = pill.filter(rule => rule.selector.startsWith(selectedTitle));
  expect(pillTick.map(rule => rule.selector)).toEqual([`${selectedTitle}::before,${selectedTitle}::after`, `${selectedTitle}::after`]);
  expect(pillTick[1]!.body).toContain('content:"\\2713"');
  const plain = rules(cardLookCss({ label: "plain", selected_tick: true }));
  expect(plain).toEqual([{ selector: `${selectedTitle}::after`, body: 'content:"\\a0\\2713"' }]);
  // Every new rule is scoped to a selected photo card.
  const before = new Set(rules(cardLookCss({ picture: "round", label: "pill" })).map(rule => rule.selector));
  const added = rules(cardLookCss({ picture: "round", label: "pill", selected_band: "accent", selected_tick: true }))
    .filter(rule => !before.has(rule.selector));
  expect(added.length).toBe(3);
  // Every selector in each rule is the selected label (or its ::before / ::after).
  for (const rule of added) expect(rule.selector.replaceAll(selectedTitle, "").replace(/::(?:before|after)|,/g, "")).toBe("");
  expect(cardLookCss({ label: "pill", selected_tick: true })).not.toMatch(/[^\x00-\x7f]/);
});

it("adds no band on a Plain label: there is no band to recolour", () => {
  expect(cardLookCss({ label: "plain", selected_band: "accent" })).toBe("");
  expect(cardLookCss({ picture: "rounded", selected_band: "accent" })).toBe(cardLookCss({ picture: "rounded" }));
});

it("keeps every existing theme's CSS byte-identical", () => {
  for (const picture of [undefined, ...CARD_LOOK_OPTIONS.picture]) {
    for (const label of [undefined, ...CARD_LOOK_OPTIONS.label]) {
      const saved = { picture, label };
      expect(cardLookCss({ ...saved, selected_band: "same", selected_tick: false })).toBe(cardLookCss(saved));
    }
  }
  expect(dynThemeCss({ ...theme, dyn: { card_look: { picture: "round", label: "pill" } } }))
    .not.toContain(selectedTitle);
});

it("targets the selected state the visitor runtime writes on the real photo card markup", () => {
  const node: LeadgenComponentNode = {
    type: "ImageCardAnswerGrid", question_id: "age", internal_field: "age",
    choices: ["30-39", "40-49"].map((label, i) => ({ label, value: label, analytics_id: `age_${i}`, imageMediaId: `age-${i}.png`, image_alt: label })),
  };
  const dom = parseHtml(renderSectionComponents([node], getFunnelDesign()));
  const cards = dom.querySelectorAll(`${grid} .lg-card`);
  expect(cards.length).toBe(2);
  for (const card of cards) {
    expect(card.getAttribute("aria-checked")).toBe("false");
    expect(card.querySelector(".lg-card-img + .lg-card-title") ?? card.querySelector(".lg-card-title")).not.toBeNull();
  }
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

it("picks the selected band colour from the theme roles, ticks the tick option, saves, and reads it back", async () => {
  const env = await storedTheme();
  const { document, form } = await cardLookForm(env);
  const band = form.querySelector('select[name="selected_band"]')!;
  expect(band).not.toBeNull();
  expect(band.closest("label")?.textContent).toContain("Selected band colour");
  expect(band.querySelectorAll("option").map(option => option.value)).toEqual(["same", ...FUNNEL_TOKEN_ROLES]);
  expect(band.querySelectorAll("option").slice(1).map(option => option.textContent)).toEqual(FUNNEL_TOKEN_ROLES.map(funnelTokenRoleLabel));
  expect(band.value).toBe("same");
  // Nothing to type: every control is a pick.
  expect(form.querySelectorAll("input").map(input => input.getAttribute("type")).filter(type => type !== "radio" && type !== "checkbox")).toEqual([]);
  expect(form.querySelectorAll("textarea")).toEqual([]);
  const tick = form.querySelector('input[type="checkbox"][name="selected_tick"]')!;
  expect(tick.closest("label")?.textContent.trim()).toBe("Tick on the selected card");
  expect(tick.checked).toBe(false);

  for (const radio of form.querySelectorAll('input[name="label"]')) radio.checked = radio.value === "pill";
  band.value = "accent";
  tick.checked = true;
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
  const settings = { label: "pill", selected_band: "accent", selected_tick: true };
  expect(JSON.parse(String(fetch.mock.calls[0]![1].body))).toEqual({ dyn: { card_look: settings } });
  const stored = await getThemeRecord(env.CACHE, theme.id);
  expect(stored).toEqual({ ...theme, dyn: { card_look: settings } });
  const css = dynThemeCss(stored);
  expect(css).toContain(`${selectedTitle}{background:var(--lg-dyn-role-accent)}`);
  expect(css).toContain(`${selectedTitle}::after{content:"\\2713"`);
  expect(css).toContain("--lg-dyn-role-accent:");

  const again = await cardLookForm(env);
  expect(again.form.querySelector('select[name="selected_band"]')!.value).toBe("accent");
  expect(again.form.querySelector('input[name="selected_tick"]')!.checked).toBe(true);
});

it("rejects a typed colour at dyn.card_look.selected_band and keeps the stored theme", async () => {
  const env = await storedTheme();
  const response = await admin.request("/api/admin/leadgen/themes/" + theme.id, {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dyn: { card_look: { selected_band: "#F5C518" } } }),
  }, env);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ fields: { "dyn.card_look.selected_band": expect.any(String) } });
  expect(await getThemeRecord(env.CACHE, theme.id)).toEqual(theme);
});
