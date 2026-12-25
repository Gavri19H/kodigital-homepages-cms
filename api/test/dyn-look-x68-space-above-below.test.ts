// Contract X68 (S0, 24 Dec), the one named exception to X66: "Space above and below" of a part. Typing one side stores the
// other side too, with exactly the old choice's step (the step, not pixels), and clears the old field. Nothing moves by it.
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import admin from "../src/admin/router";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import type { LookSaveRequest } from "../src/public/leadgen/look/save";
import { browserArgs } from "./helpers/browser-args";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ADMIN, FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const LG = ADMIN + "/api/admin/leadgen", above = "place.above", below = "place.below";
/** The six old choices and the step each one stands for. */
const STEPS = { none: 0, xs: "xs", s: "sm", m: "md", l: "lg", xl: "xl" } as const;
let browser: Browser, page: Page, html = "";
const broken: string[] = [];
beforeAll(async () => {
  browser = await chromium.launch({ args: browserArgs });
  page = await browser.newPage();
  // The page's own scripts run: with the old choice, one of them takes the neighbours' facing margins away.
  const packs = new Map([{ file: LG_DYN_ENGINE_FILE, js: LG_DYN_ENGINE_JS }, ...Object.values(LG_DYN_PACKS)].map(file => ["/lg/runtime/dyn/" + file.file, file.js]));
  page.on("pageerror", error => broken.push(error.message));
  await page.route("**/*", route => {
    const path = new URL(route.request().url()).pathname, js = packs.get(path);
    return path === "/" ? route.fulfill({ contentType: "text/html", body: html }) : js !== undefined ? route.fulfill({ contentType: "text/javascript", body: js }) : route.abort();
  });
});
afterAll(async () => { await browser.close(); });

/** Three headings under each other; the middle one has the old choice. */
function funnel(old?: keyof typeof STEPS) {
  const db = seed(), world = { ...env(db), CACHE: makeKvStub().kv };
  onTestFinished(() => db.close());
  const heading = (id: string, props: object = {}) => ({ id, question_id: id, type: "QuestionHeadline", props: { text: `Sample ${id}`, ...props } });
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ engine: "dyn" }), FUNNEL);
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [heading("one"), heading("two", old && { dyn: { spacing: { space_above_below: old } } }), heading("three")] }), SEC.a);
  const node = () => JSON.parse((db.prepare("SELECT content_json c FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { c: string }).c).components[1];
  const stored = () => ({ old: node().props.dyn?.spacing?.space_above_below, look: node().look?.headline });
  async function type(changes: Record<string, unknown>) {
    const headers = { Accept: "application/json", "Content-Type": "application/json" };
    const plan = await admin.request(LG + "/looks/plan", { method: "POST", headers,
      body: JSON.stringify({ scope: "part", targetId: SEC.a, part: { partType: "QuestionHeadline", partIndex: 1 }, funnelId: FUNNEL, role: "headline", changes }) }, world);
    expect(plan.status, await plan.clone().text()).toBe(200);
    const { requests, refused } = await plan.json() as { requests: LookSaveRequest[]; refused?: unknown[] };
    expect(refused ?? []).toEqual([]);
    for (const r of requests) {
      const reply = await admin.request(r.url.startsWith("/api/") ? ADMIN + r.url : LG + r.url, { method: r.method, headers: { ...headers, ...r.headers }, body: JSON.stringify(r.body) }, world);
      expect(reply.status, await reply.clone().text()).toBe(200);
    }
  }
  /** The gap over and under the middle heading on the visitor's page, per width. */
  async function gaps() {
    const visitor = await todayRenderer(), row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { quote_id: number };
    html = visitor.page(await visitor.resolve(world.DB, { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id }, row as never,
      db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = 61").get() as never), null) as string;
    const out: Record<string, { above: number; below: number }> = {};
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("https://x68.invalid/", { waitUntil: "load" });
      await page.evaluate(() => new Promise<void>(done => { const next = (globalThis as any).requestAnimationFrame; next(() => next(() => done())); }));
      out[width] = await page.evaluate(() => {
        const box = (text: string) => { const d = (globalThis as any).document, el = [...d.querySelectorAll("h1,h2,h3,p,div")].filter((e: any) => e.textContent.trim() === text).at(-1); return el.getBoundingClientRect(); };
        const [one, two, three] = ["Sample one", "Sample two", "Sample three"].map(box), r = (n: number) => Math.round(n * 10) / 10;
        return { above: r(two.top - one.bottom), below: r(three.top - two.bottom) };
      });
    }
    expect(broken, "the page's own scripts run").toEqual([]);
    return out as Record<"390" | "1280", { above: number; below: number }>;
  }
  return { stored, type, gaps };
}

it.each(Object.entries(STEPS))("%s: one side typed, the other side keeps its step and its place on the page", async (old, step) => {
  const normal = await funnel().gaps(), name = old as keyof typeof STEPS;
  for (const [typed, other, side, rest] of [[above, below, "above", "below"], [below, above, "below", "above"]] as const) {
    const e = funnel(name), before = await e.gaps();
    if (old === "xl") expect(before, "the old choice is really drawn").not.toEqual(normal);
    await e.type({ [typed]: 77 });
    expect(e.stored()).toEqual({ old: undefined, look: { [typed]: 77, [other]: step } });
    const after = await e.gaps();
    for (const width of ["390", "1280"] as const) {
      expect(after[width][rest], `${width}: the side nobody touched`).toBe(before[width][rest]);
      expect(after[width][side], `${width}: the typed side`).not.toBe(before[width][side]);
    }
    await e.type({ [typed]: null });
    expect(e.stored(), "a reset of the typed side leaves the other").toEqual({ old: undefined, look: { [other]: step } });
    const reset = await e.gaps();
    for (const width of ["390", "1280"] as const) expect(reset[width], `${width}: the normal gap, the other side stays`).toEqual({ [side]: normal[width][side], [rest]: before[width][rest] });
  }
}, 60_000);

it("both sides typed: one place, in one save or in two", async () => {
  for (const saves of [[{ [above]: 77, [below]: 66 }], [{ [above]: 77 }, { [below]: 66 }]]) {
    const e = funnel("l");
    for (const changes of saves) await e.type(changes);
    expect(e.stored()).toEqual({ old: undefined, look: { [above]: 77, [below]: 66 } });
  }
}, 60_000);

it("one side typed for the phone only: the computer doesn't move, and a reset shows its value on the phone again", async () => {
  const e = funnel("l"), before = await e.gaps();
  await e.type({ [`${above}@phone`]: 77 });
  expect(e.stored()).toEqual({ old: undefined, look: { [`${above}@phone`]: 77, [above]: "lg", [below]: "lg" } });
  const typed = await e.gaps();
  expect(typed["1280"], "the computer").toEqual(before["1280"]);
  expect(typed["390"].below, "the phone's other side").toBe(before["390"].below);
  expect(typed["390"].above, "the phone's typed side").not.toBe(before["390"].above);
  await e.type({ [`${above}@phone`]: null });
  expect(e.stored()).toEqual({ old: undefined, look: { [above]: "lg", [below]: "lg" } });
  expect(await e.gaps()).toEqual(before);
}, 60_000);
