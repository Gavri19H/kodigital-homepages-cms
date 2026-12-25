// Contract X67 (S0, 24 Dec): the theme's button style also shapes the answer buttons and the answer cards. Looks on the main
// button, however many, never clear it; the main button is then drawn by its looks, and nothing nobody touched may move.
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { chromium, type Browser } from "playwright";
import { todayRenderer } from "./helpers/dyn-look-base";
import admin from "../src/admin/router";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { lookSaveRequests, planLookSave, type LookSaveRequest } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const theme = {
  id: "thm_x", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const target = { scope: "theme", targetId: "thm_x" } as const;

function funnel(initial: object, savedTheme = theme) {
  const db = seed();
  onTestFinished(() => db.close());
  const { store, kv } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: savedTheme }));
  const bindings = { ...env(db), CACHE: kv };
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify(initial), FUNNEL);
  // The button style lives in the saved theme.
  const read = () => JSON.stringify(JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!)[theme.id]);
  async function panel(role: string, changes: Record<string, unknown>) {
    const headers = { Accept: "application/json", "Content-Type": "application/json" };
    const plan = await admin.request("/api/admin/leadgen/looks/plan", {
      method: "POST", headers, body: JSON.stringify({ ...target, role, changes }),
    }, bindings);
    expect(plan.ok, read()).toBe(true);
    const { requests, refused } = await plan.json() as { requests: LookSaveRequest[]; refused?: unknown[] };
    expect(refused ?? []).toEqual([]);
    for (const request of requests) {
      const response = await admin.request(request.url, {
        method: request.method, headers: { ...headers, ...request.headers }, body: JSON.stringify(request.body),
      }, bindings);
      if (!response.ok) throw new Error(`${response.status} ${await response.text()} stored ${read()}`);
    }
    return read();
  }
  /** A press on the old control, as the editor's settings list sends it. */
  async function press(id: string, value: unknown) {
    const current = JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!)[theme.id];
    for (const request of lookSaveRequests(planLookSave({ ...target, control: { id, value }, rows: MAP_ROWS, current }))) {
      const url = request.url.startsWith("/api/") ? request.url : "/api/admin/leadgen" + request.url;
      const response = await admin.request(url, { method: request.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.body) }, bindings);
      expect(response.status, await response.text()).toBe(200);
    }
    return read();
  }
  return { db, bindings, read, panel, press };
}

// Part defaults / Buttons / Background. Render the committed funnel with its saved theme.
function visitorFunnel(own: object) {
  const e = funnel({ theme_id: theme.id, engine: "dyn" }, { ...theme, ...own });
  e.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: parts }), SEC.a);
  async function page() {
    const visitor = await todayRenderer();
    const row = e.db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as {
      id: number; quote_id: number; theme_json: string;
    };
    const variant = e.db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?").get(row.id);
    const site = { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id };
    const input = await visitor.resolve(e.bindings.DB, site, row, variant);
    return visitor.page(input, await getThemeRecord(e.bindings.CACHE, JSON.parse(row.theme_json).theme_id));
  }
  return { ...e, page };
}


const parts = [
  { id: "a", question_id: "a", type: "ButtonAnswerGroup", choices: [{ label: "One", value: "1" }, { label: "Two", value: "2" }] },
  { id: "b", question_id: "b", type: "IconCardAnswerGrid", choices: [{ label: "Three", value: "3" }, { label: "Four", value: "4" }] },
  { id: "next", question_id: "next", type: "ContinueButton", props: { label: "Next" } },
];
const seven = { "box.fill.colour": "#123456", "text.colour": "#FEDCBA", "box.border.width": 3, "box.border.style": "dashed",
  "box.border.colour": "#654321", "box.corners.all": 9, "box.shadow.blur": 5 };
const eleven = { ...seven, "box.shadow.x": 1, "box.shadow.y": 2, "box.shadow.spread": 0, "box.shadow.colour": "#111111" };
const control = "part-defaults/buttons/default-look";
let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => { await browser.close(); });

const painted = ["background-color", "background-image", "color", "border-top-width", "border-top-style", "border-top-color", "border-left-width",
  "border-top-left-radius", "box-shadow", "padding-top", "padding-left", "height"];
/** What the visitor sees of the main button, an answer button and an answer card, at both widths. */
async function seen(html: string) {
  const out: Record<string, Record<string, string>> = {};
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.route("**/*", route => new URL(route.request().url()).pathname === "/" ? route.fulfill({ contentType: "text/html", body: html }) : route.abort());
    await page.goto("https://sample.invalid/");
    for (const [name, selector] of [["main", ".lg-btn.lg-continue"], ["answer", ".lg-btn.lg-btn-answer"], ["card", ".lg-card-grid .lg-card"]]) {
      out[`${name} ${width}`] = await page.locator(selector!).first().evaluate((el, names) => {
        const style = (globalThis as any).getComputedStyle(el);
        return Object.fromEntries(names.map(n => [n, style.getPropertyValue(n) as string]));
      }, painted);
    }
    await page.close();
  }
  return out;
}
const only = (all: Awaited<ReturnType<typeof seen>>, main: boolean) => Object.fromEntries(Object.entries(all).filter(([name]) => name.startsWith("main") === main));

const typeAll = async (e: ReturnType<typeof visitorFunnel>, typed: object) => { for (const [key, value] of Object.entries(typed)) await e.panel("button", { [key]: value } as any); };

// S0 row 4344 (corners): a blur typed alone is stored with the other numbers of the shadow in effect: the old Soft's, else Medium.
const lent = (style: string) => ({ "box.shadow.x": 0, "box.shadow.y": style === "soft" ? 8 : 4, "box.shadow.spread": 0, "box.shadow.colour": style === "soft" ? "#1B3A5C14" : "#1B3A5C0F" });

describe.each(["soft", "outline"])("X67 · button style %s", { timeout: 60_000 }, style => {
  const start = () => visitorFunnel({ button_style: { fill: style } });

  it.each([["seven values, one by one,", seven, true], ["seven values in one save", seven, false], ["every one of its values", eleven, true]] as const)(
    "%s on the main button leave the style, the answer buttons and the cards alone", async (_, typed, single) => {
    const e = start(), before = await seen(await e.page());
    expect(before["answer 1280"], "the style is really drawn on an answer button").not.toEqual((await seen(await visitorFunnel({}).page()))["answer 1280"]);
    if (single) await typeAll(e, typed); else await e.panel("button", typed);
    const record = JSON.parse(e.read()), after = await seen(await e.page());
    expect.soft(only(after, false), "answer buttons and cards").toEqual(only(before, false));
    expect(record.button_style).toEqual({ fill: style });
    expect(record.looks).toEqual({ button: { ...lent(style), ...typed } });
    for (const width of [390, 1280]) expect(after[`main ${width}`]).toMatchObject({ "background-color": "rgb(18, 52, 86)", color: "rgb(254, 220, 186)",
      "border-top-width": "3px", "border-top-style": "dashed", "border-top-color": "rgb(101, 67, 33)", "border-top-left-radius": "9px" });
  });

  it("one value reset: the style's own value is back on the main button, nothing else moves", async () => {
    const e = start(), before = await seen(await e.page());
    await typeAll(e, seven);
    const typed = await seen(await e.page());
    await e.panel("button", { "box.fill.colour": null });
    const { "box.fill.colour": _, ...rest } = seven;
    const after = await seen(await e.page()), record = JSON.parse(e.read());
    expect(record.button_style).toEqual({ fill: style });
    expect(record.looks).toEqual({ button: { ...lent(style), ...rest } });
    expect(only(after, false)).toEqual(only(before, false));
    for (const width of [390, 1280]) expect(after[`main ${width}`]).toEqual({ ...typed[`main ${width}`],
      "background-color": before[`main ${width}`]!["background-color"], "background-image": before[`main ${width}`]!["background-image"] });
  });

  it("another style pressed: one place is left", async () => {
    const e = start(), other = style === "soft" ? "outline" : "soft";
    await typeAll(e, seven);
    await e.press(control, other);
    const record = JSON.parse(e.read()), button = record.looks?.button ?? {};
    const inOld = record.button_style?.fill !== undefined, inLooks = Object.keys(seven).some(key => key in button);
    expect([inOld, inLooks].filter(Boolean), JSON.stringify(record)).toHaveLength(1);
    // Whichever place it is, the page shows the pressed style, as if nothing had been typed.
    const fresh = visitorFunnel({ button_style: { fill: style } });
    await fresh.press(control, other);
    const now = await seen(await e.page());
    expect(now).toEqual(await seen(await fresh.page()));
  });
});
