// The look panel sits the same way in its three places (part defaults of a funnel, Theme settings, the Style tab of a
// part), from one set of rules (look-panel/style.ts): kinds as a list, each name above its field, columns by the
// panel's own width, the desktop switch beside the field, Save in reach. Drawn in Chromium by the real pages.
// PANEL_PICTURES=<folder> also writes a picture per place, width and group.
import { headlineStyle } from "./helpers/dyn-look-style-fields";
import { chromium } from "playwright";
import { describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { browserArgs } from "./helpers/browser-args";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://editor.invalid", PICTURES = process.env.PANEL_PICTURES;
const theme = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#335577", accent: "#556688", page_bg: "#ffffff", card: "#eeeeee", text: "#222222", success: "#007700", error: "#990000" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const PLACES = ["quote editor", "Theme settings", "Style tab"] as const;

async function open(place: typeof PLACES[number], width: number) {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const { kv, store } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const bindings = { ...env(db), CACHE: kv };
  const browser = await chromium.launch({ args: browserArgs });
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 1000 }, serviceWorkers: "block" });
  page.setDefaultTimeout(10_000);
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    const { ctx, promises } = ctxCapture();
    const res = await admin.request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined }, bindings, ctx);
    await Promise.all(promises);
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
  });
  const quote = (db.prepare("SELECT q.public_id AS id FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id WHERE f.public_id = ?").get(FUNNEL) as { id: string }).id;
  const path = place === "quote editor" ? `/quotes/${quote}/edit?screen=part-defaults&funnel=${FUNNEL}#tab=templates&funnel=${FUNNEL}`
    : place === "Theme settings" ? `/themes?theme=${theme.id}&screen=part-defaults` : `/sections/${SEC.a}/edit?quote_id=61`;
  expect((await page.goto(ORIGIN + "/admin/leadgen" + path))?.status()).toBe(200);
  // Pressed by script: on a phone the list of parts stands behind its own tab, and this is no test of that list.
  const press = (at: string) => page.locator(at).first().evaluate(el => (el as unknown as { click(): void }).click());
  if (place === "Style tab") {
    await press('[data-outline-path="components[1]"] [data-outline-row="part"]');
    await press('[data-insp-entry="part-headline"] [data-insp-tab-btn="Style"]');
  } else {
    await page.locator('[data-look-kind="button"]').waitFor({ state: "attached" });
    await press('[data-insp-entry="part-defaults"] [data-insp-tab-btn="Answers"]');
    await press('[data-look-kind-toggle="button"]');
  }
  const panel = place === "Style tab" ? headlineStyle(page) : page.locator('[data-look-kind="button"]');
  if (place === "Style tab") await panel.locator('[data-look-key="text.size"]').waitFor({ state: "attached" });
  else await panel.locator("[data-look-tab-toggle]").first().waitFor();
  return { page, panel, press };
}

describe.skipIf(!hasSqlite).each(PLACES)("the look panel in the %s", place => {
  it.each([390, 1280])("sits in order at %i", { timeout: 120_000 }, async width => {
    const { page, panel } = await open(place, width), wrong: string[] = [];
    let columns = 0;
    // T115 gives Style one stack of common settings and named disclosures.
    const style = place === "Style tab";
    const groups = style ? ["common", ...await panel.locator(":scope > [data-part-fold]").evaluateAll(els => els.map(el => el.getAttribute("data-part-fold")!))]
      : ["box", "text", "size", "place"];
    for (const group of groups) {
      if (style) {
        if (group !== "common") await panel.locator(`:scope > [data-part-fold="${group}"]:not([open]) > summary`).evaluateAll((els: any[]) => els.forEach(el => el.click()));
      } else {
        const tab = panel.locator(`[data-look-tab-toggle="${group}"]`);
        if (!await tab.count()) continue;
        await tab.click();
      }
      const seen = await panel.evaluate((root: any, { style, phone, group }) => {
        const win = globalThis as any, bad: string[] = [], lefts = new Set<number>(), edge = root.getBoundingClientRect().right + 1;
        const drawn = (el: any) => el && el.getClientRects().length > 0;
        const parent = style ? group === "common" ? ":scope" : `:scope > [data-part-fold="${group}"]` : "[data-look-tab-body]:not([hidden])";
        for (const row of root.querySelectorAll(parent + " > :is([data-look-key], [data-look-preset])")) {
          if (!drawn(row)) continue;
          const name = row.querySelector(style ? "[data-part-caption]" : ":scope > span:not([data-look-input], [data-here-dot])"), field = row.querySelector("input, select"), top = field?.getBoundingClientRect();
          const said = name?.textContent, chips = row.hasAttribute("data-look-preset") && !(style && row.hasAttribute("data-look-key"));
          if (!chips) lefts.add(Math.round(row.getBoundingClientRect().left));
          if (drawn(field) && name.getBoundingClientRect().bottom > top.top + 1) bad.push(said + ": its name does not stand above the field");
          for (const el of row.querySelectorAll("input, select, button")) if (drawn(el) && el.getBoundingClientRect().right > edge) bad.push(said + ": wider than the panel");
          const desk = row.querySelector("[data-look-desktop]")?.getBoundingClientRect();
          if (desk && desk.width > 30) bad.push(said + ": a wide desktop switch");
          if (desk && drawn(field) && !chips && desk.top > top.bottom) bad.push(said + ": the desktop switch stands below the field");
        }
        // The Style tab has no Save of its own: the section's Save in the top bar stores it. On a phone that bar has scrolled
        // away while the panel is open, so there it is measured where the person scrolls to it.
        const own = root.querySelector("[data-look-save]"), save = own || win.document.getElementById("lg-section-save");
        if (!!own === style) bad.push(style ? "a second Save in the panel" : "no Save in the panel");
        root.scrollIntoView({ block: "start" });
        if (style && phone) save.scrollIntoView({ block: "nearest" });
        const at = save.getBoundingClientRect();
        if (!drawn(save) || at.left < 0 || at.right > win.innerWidth + 1) bad.push("Save is not drawn on the screen");
        if (at.bottom > win.innerHeight + 1 || at.top < 0) bad.push("Save is out of reach");
        if (root.scrollWidth > root.clientWidth + 1) bad.push("the panel scrolls sideways");
        return { bad, columns: lefts.size };
      }, { style, group, phone: width === 390 });
      wrong.push(...seen.bad.map(text => group + " · " + text));
      columns = Math.max(columns, seen.columns);
      if (PICTURES) await page.screenshot({ path: `${PICTURES}/${place.replace(/ /g, "-").toLowerCase()}-${width}-${group}.png` });
    }
    if (place !== "Style tab") {
      const heads = page.locator("[data-look-strip] [data-look-kind-toggle]");
      const roles = await heads.evaluateAll(els => els.map(el => el.getAttribute("data-look-kind-toggle")));
      expect(roles.length).toBeGreaterThan(1);
      expect(await page.locator("[data-look-kind]").evaluateAll(els => els.map(el => el.getAttribute("data-look-kind")))).toEqual(roles);
      expect(await heads.evaluateAll(els => new Set(els.map(el => Math.round(el.getBoundingClientRect().top))).size)).toBe(1);
      expect(await page.locator('[data-look-strip] [aria-expanded="true"]').getAttribute("data-look-kind-toggle")).toBe("button");
      expect(await page.locator("[data-look-kind]:visible").getAttribute("data-look-kind")).toBe("button");
    }
    expect(wrong).toEqual([]);
    if (style) expect(columns, "T115 gives each Style setting its own row").toBe(1);
    else if (width === 390) expect(columns, "a phone's panel is wide enough for columns").toBeGreaterThan(1);
  });
});
