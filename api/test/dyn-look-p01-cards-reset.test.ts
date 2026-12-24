// S0, 24 Dec: a funnel's own Cards setting counts over the saved theme's Column value. Reset in the funnel's Column panel
// clears exactly the Cards setting that supplies this one value (corners in both forms); the others stay, and the theme's
// value is shown, on the page and in the editor.
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { browserArgs } from "./helpers/browser-args";
import { todayRenderer } from "./helpers/dyn-look-base";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const theme = {
  id: "thm_sample", name: "Sample",
  roles: { brand_primary: "#335577", accent: "#568123", page_bg: "#FFFFFF", card: "#EEEEEE", text: "#222222", success: "#007700", error: "#990000" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
/** Every Cards setting of the funnel, all stored at once. */
const own = { background_role: "accent", border_role: "error", radius: "xl", shadow: "lg", padding_px: 23, margin_px: 17, border_width_px: 5, radius_px: 21 };
const border = { "box.border.width": 3, "box.border.style": "solid", "box.border.colour": "#486273" };
const shadow = { "box.shadow.x": 1, "box.shadow.y": 2, "box.shadow.blur": 13, "box.shadow.spread": 0, "box.shadow.colour": "#224466" };
const pad = { "box.pad.top": 19, "box.pad.right": 18, "box.pad.bottom": 16, "box.pad.left": 14 };
const fill = { "box.fill.colour": "#326478" };
/** Cards setting, the Column value reset, what the saved theme's Column holds, what Reset takes away, the theme's value as drawn. */
const settings: [name: string, key: string, column: Obj, goes: (keyof typeof own)[], drawn: Obj][] = [
  ["background", "box.fill.colour", fill, ["background_role"], { "background-color": "rgb(50, 100, 120)" }],
  ["border", "box.border.colour", border, ["border_role"], { "border-top-color": "rgb(72, 98, 115)" }],
  ["corners, both forms", "box.corners.all", { "box.corners.all": 11 }, ["radius", "radius_px"], { "border-top-left-radius": "11px" }],
  ["shadow", "box.shadow.blur", shadow, ["shadow"], { "box-shadow": "rgb(34, 68, 102) 1px 2px 13px 0px" }],
  ["padding", "box.pad.top", pad, ["padding_px"], { "padding-top": "19px", "padding-left": "14px" }],
  ["margin", "place.above", { "place.above": 9, "place.below": 8 }, ["margin_px"], { "margin-top": "9px", "margin-bottom": "8px" }],
  ["border thickness", "box.border.width", border, ["border_width_px"], { "border-top-width": "3px" }],
];
const without = (goes: string[]) => Object.fromEntries(Object.entries(own).filter(([key]) => !goes.includes(key)));

let browser: Browser, tab: Page, html = "";
beforeAll(async () => {
  browser = await chromium.launch({ args: browserArgs });
  tab = await browser.newPage({ javaScriptEnabled: false });
  await tab.route("**/*", route => new URL(route.request().url()).pathname === "/" ? route.fulfill({ contentType: "text/html", body: html }) : route.abort());
});
afterAll(async () => { await browser.close(); });

const props = ["background-color", "border-top-color", "border-top-width", "border-top-style", "border-top-left-radius", "box-shadow",
  "padding-top", "padding-left", "margin-top", "margin-bottom"];
/** What is drawn on the box, the question card and a card inside it, at both widths. */
async function drawn(document: string) {
  const out: Record<string, Record<string, Obj>> = {};
  html = document;
  for (const width of [390, 1280]) {
    await tab.setViewportSize({ width, height: 900 });
    await tab.goto("https://cards.invalid/", { waitUntil: "load" });
    for (const [name, selector] of [["box", '[data-frame-region="section_slot"]'], ["card", ".lg-question-card"], ["inner", ".lg-card-panel"]] as const) {
      (out[width] ??= {})[name] = await tab.locator(selector).first().evaluate((el, names) => {
        const style = (globalThis as any).getComputedStyle(el);
        return Object.fromEntries(names.map(n => [n, style.getPropertyValue(n) as string]));
      }, props);
    }
  }
  return out;
}

async function editor(column: Obj, cards: Obj) {
  const visitor = await todayRenderer(), db = seed(), { kv, store } = makeKvStub();
  onTestFinished(() => db.close());
  Object.assign(kv, { async list({ prefix = "" }) {
    return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
  } });
  const bindings = { ...env(db), CACHE: kv }, api = "/api/admin/leadgen/";
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants").get() as { public_id: string };
  const content = JSON.stringify({ components: [{ type: "CardPanel", question_id: "panel", children: [{ type: "QuestionHeadline", question_id: "title", bind: "section_headline" }] }] });
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: { ...theme, looks: { column } } }));
  db.prepare("UPDATE leadgen_sections SET content_json = ?").run(content);
  db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ?").run(JSON.stringify({ theme_id: theme.id, engine: "dyn", card_defaults: cards }),
    JSON.stringify({ version: 1, template: "centered", section_slot: { card: "card" } }));
  const row = () => db.prepare("SELECT * FROM leadgen_funnels").get() as { quote_id: number; theme_json: string };
  async function send(url: string, method: string, body?: object): Promise<Obj> {
    const reply = await admin.request(url.startsWith("/api/") ? url : api + url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) }, bindings);
    const text = await reply.text();
    expect(reply.status, `${method} ${url} ${text}`).toBe(200);
    return JSON.parse(text);
  }
  const panel = (changes?: Obj) => send("looks/plan", "POST", { scope: "funnel", targetId: FUNNEL, role: "column", ...(changes && { changes }) });
  return {
    panel,
    stored: () => JSON.parse(row().theme_json) as Obj,
    savedTheme: () => JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!)[theme.id] as Obj,
    /** The Cards panel's own reading. */
    cards: async () => (await send(`funnels/${FUNNEL}/theme`, "GET")).own?.card_defaults,
    async reset(key: string) { for (const q of (await panel({ [key]: null })).requests) await send(q.url, q.method, q.body); },
    page: async () => drawn(visitor.page(await visitor.resolve(bindings.DB, { site_id: "offline", settings_overrides_json: null, quote_id: row().quote_id }, row() as never, variant as never),
      await getThemeRecord(kv, theme.id))),
    async screen() {
      const { preview } = await send("sections/preview", "POST", { section_public_id: SEC.a, headline: "Synthetic 0", subheadline: null,
        ...previewRequestBody({ content, viewport: "desktop", funnelPublicId: FUNNEL, variantPublicId: variant.public_id }) });
      return drawn(`<!doctype html><meta name="viewport" content="width=device-width"><style>${preview.css}</style>${preview.html}`);
    },
  };
}

describe.each([["", {}], [" beside a colour on the box", fill]] as [string, Obj][])("Reset in the Column panel of a funnel with its own Cards settings%s", (_, colour) => {
  it.each(settings)("%s", async (_name, key, values, goes, themeDraws) => {
    const column = { ...colour, ...values }, e = await editor(column, own), saved = e.savedTheme(), before = await e.page();
    expect((await e.panel()).sources[key], "the Cards setting supplies the value").toMatchObject({ from: "old", level: "funnel" });
    for (const width of ["390", "1280"]) expect(before[width]!.box, "and is drawn").not.toMatchObject(themeDraws);

    await e.reset(key);
    expect.soft(e.stored(), "exactly this setting goes, nothing else is written").toEqual({ theme_id: theme.id, engine: "dyn", card_defaults: without(goes) });
    expect(e.savedTheme(), "the saved theme").toEqual(saved);
    expect.soft(await e.cards(), "the Cards panel").toEqual(without(goes));
    const panel = await e.panel(), page = await e.page();
    expect.soft(panel.values[key], "the panel shows the theme's value").toEqual(column[key]);
    expect.soft(panel.sources[key], "and says so").toEqual({ from: "theme" });
    for (const width of ["390", "1280"]) expect.soft(page[width]!.box, `page, ${width}`).toMatchObject(themeDraws);
    // As if this Cards setting had never been typed; the editor draws the same.
    expect.soft(page).toEqual(await (await editor(column, without(goes))).page());
    const screen = await e.screen();
    for (const width of ["390", "1280"]) expect.soft(screen[width]!.box, `editor, ${width}`).toMatchObject(themeDraws);
  }, 60_000);
});

it("any value a setting supplies clears it: each side and each part of the shadow", async () => {
  for (const [, , column, goes] of settings) for (const key of Object.keys(column).filter(k => k !== "box.border.style")) {
    const cards = Object.fromEntries(Object.entries(own).filter(([name]) => goes.includes(name as never)));
    if (key.startsWith("box.border.") && key !== (goes[0] === "border_role" ? "box.border.colour" : "box.border.width")) continue;
    const e = await editor(column, cards);
    await e.reset(key);
    expect.soft(e.stored().card_defaults, key).toBeUndefined();
  }
}, 60_000);

// The Column row draws the box alone. A Cards setting also draws the question card in it, and two of them, the border's colour
// and thickness, the information card inside. So their Reset in the Column panel moves that inner card too.
it("the border's Reset also gives the card inside its normal border back, no other Reset moves that card", async () => {
  const moved: string[] = [];
  for (const [name, , column, goes] of settings) {
    const all = await (await editor(column, own)).page(), less = await (await editor(column, without(goes))).page();
    for (const width of ["390", "1280"]) if (JSON.stringify(all[width]!.inner) !== JSON.stringify(less[width]!.inner)) moved.push(`${name}, ${width}`);
  }
  expect(moved).toEqual(["border, 390", "border, 1280", "border thickness, 390", "border thickness, 1280"]);
}, 60_000);
