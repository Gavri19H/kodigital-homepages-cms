// Throwaway probe, never merged.
import { afterAll, beforeAll, describe, it } from "vitest";
import { button, editSection, go, next, openStage, press, run, until, words, yesNo, type Case, type Obj, type Page, type Stage } from "./helpers/t39-stage";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { saveSection } from "./helpers/dyn-look-section-save";
let s: Stage;
const T = 200_000, LONG = ("A sentence that goes on and on about the plan ".repeat(9)).slice(0, 399) + ".";
const when = (value: boolean): Obj => ({ conditional: { when: "ready", op: "eq", value } });
const text = (id: string, t: string, v: boolean): Obj => ({ ...words(t), question_id: id, ...when(v) });
const bars = (n: number): Obj => ({ type: "Visual", question_id: `c_bars${n}`, props: { ...defaultVisualProps("bars"), bars: { direction: "across", shares: false, items: [{ label: "Miles", value: { num: 10 } }] } } as Obj, ...when(n === 1) });
const stars = (n: number): Obj => ({ type: "Rating", question_id: `r_stars${n}`, props: { stars: 5, show: "stars" }, ...when(n === 1) });
const list = (p: Page) => p.locator("[data-canvas-hidden-pick]").evaluateAll((l: any[]) => l.map(e => { const r = e.getBoundingClientRect(), h = e.parentNode.getBoundingClientRect(), g = (globalThis as any).getComputedStyle(e);
  return { id: e.getAttribute("data-canvas-hidden-pick"), name: e.textContent, title: e.title, w: Math.round(r.width), h: Math.round(r.height), host: Math.round(h.width), over: r.right > h.right + 1, cut: e.scrollWidth > e.clientWidth, show: `${g.display} ${g.textOverflow}` }; }));
const layers = (p: Page) => p.locator("[data-outline-qid]>[data-outline-row]").evaluateAll((l: any[]) => Object.fromEntries(l.map(e => [e.parentNode.getAttribute("data-outline-qid"), e.textContent])));
async function same(c: Case, p: Page, what: string, n: number) {
  await p.waitForTimeout(900);
  const l = await list(p), r = await layers(p);
  c.is(`${what}: buttons`, l.length, n); c.is(`${what}: distinct`, new Set(l.map(x => x.name)).size, n);
  for (const x of l) { c.is(`${what}: ${x.id}`, x.name, r[x.id]); c.is(`${what}: title of ${x.id}`, x.title, r[x.id]); }
  c.note(`${what}: ${JSON.stringify(l.map(x => x.name.slice(0, 70)))}`);
  return l;
}
const shows = (p: Page) => p.locator('[data-insp-tab-btn="Show when"], [data-insp-tab-btn="Action"]').filter({ visible: true }).first().click();
async function ready(width: number) {
  const first = await s.section("Welcome", [words("Good to see you."), next(1)]);
  const own = await s.section("Ready", [yesNo("Ready?", "ready"), bars(1), bars(2), stars(1), stars(2), text("ta", "Your plan is ready and waiting for you this morning", true), text("tb", "Your plan is ready and waiting for you this evening", false), text("tc", LONG, true), next(2)]);
  const q = await s.funnel(`Films ${width}`, first, [own]);
  const p = await s.open(width); await go(p, editSection(own, q.id)); await p.locator("[data-canvas-hidden-pick]").first().waitFor({ state: "attached" });
  return p;
}
describe("probe", () => {
  beforeAll(async () => { s = await openStage(); }, 180_000);
  afterAll(async () => { await s?.close(); });
  for (const width of [390, 1280]) {
    it(`names, press, width ${width}`, () => run(`1-5 @${width}`, async c => {
      const p = await ready(width); c.look(p);
      const l = await same(c, p, "open", 7);
      c.note(`measures ${JSON.stringify(l.map(x => [x.w, x.h, x.host, x.over, x.cut, x.show]))}`);
      c.is("one height", new Set(l.map(x => x.h)).size, 1); c.is("none over the edge", l.some(x => x.over), false); c.is("C cut", l[6]?.cut, true);
      c.note(`page ${await p.evaluate(() => { const d = (globalThis as any).document.documentElement; return [d.scrollWidth, d.clientWidth].join("/"); })}`);
      const from = p.sent.length;
      for (const n of [1, 2]) {
        await p.locator('[data-canvas-hidden-pick="r_stars2"]').click(); await same(c, p, `press ${n}`, 7);
        const title = await p.locator('[data-insp-root] [data-insp-entry="part-rating"] > .builder-group').first().textContent();
        c.ok(`press ${n}: title`, /· no\. 2$/.test(title ?? ""), title); c.note(`title ${title}`);
      }
      c.is("no write", p.sent.slice(from).filter(x => !/preview|check-save|\/plan$/.test(x.path)).map(x => x.path), []);
      await p.screenshot({ path: `/tmp/hand-pictures/list-${width}.png`, fullPage: true });
      await p.context().close();
    }), T);
    it(`stars 4, save, width ${width}`, () => run(`6+8 @${width}`, async c => {
      const p = await ready(width); c.look(p);
      await p.locator('[data-canvas-hidden-pick="r_stars2"]').click(); await p.waitForTimeout(500);
      await p.locator('[data-insp-tab-btn="Content"]').filter({ visible: true }).first().click().catch(() => {});
      await p.locator('[data-insp-control="part-rating/content/stars"] select').filter({ visible: true }).first().selectOption("4", { timeout: 5000 });
      const two = async (at: string) => c.note(`${at}: ${JSON.stringify([(await layers(p)).r_stars2, (await list(p))[3]?.name, await p.locator('[data-insp-root] [data-insp-entry="part-rating"] > .builder-group').first().textContent()])}`);
      await p.waitForTimeout(300); await two("0.3 s"); await p.waitForTimeout(5000); await two("5 s");
      c.is("typed", await p.locator('[data-outline-qid="r_stars2"]>[data-outline-row]').textContent(), "Stars 4");
      await p.getByRole("button", { name: /^Undo/ }).filter({ visible: true }).first().click({ timeout: 4000 }); await p.waitForTimeout(1200); await two("undo");
      c.is("undone", (await layers(p)).r_stars2, "Stars 5 · no. 2");
      await p.getByRole("button", { name: /^Redo/ }).filter({ visible: true }).first().click({ timeout: 4000 }); await p.waitForTimeout(1200); await two("redo");
      await p.locator('[data-outline-qid="ta"]>[data-outline-row]').click(); await p.waitForTimeout(1500); await two("another part pressed");
      let l = await same(c, p, "stars 4", 7);
      c.is("pair", l.slice(2, 4).map(x => x.name), ["Stars 5", "Stars 4"]);
      await saveSection(p); await p.locator("[data-canvas-hidden-pick]").first().waitFor({ state: "attached" });
      l = await same(c, p, "saved", 7); c.is("pair saved", l.slice(2, 4).map(x => x.name), ["Stars 5", "Stars 4"]);
      await p.context().close();
    }), T);
    it(`rule off, width ${width}`, () => run(`7 @${width}`, async c => {
      const p = await ready(width); c.look(p);
      await p.locator('[data-canvas-hidden-pick="c_bars1"]').click(); await p.waitForTimeout(500);
      await shows(p); await p.waitForTimeout(300);
      await p.getByRole("button", { name: /^(Remove rule|Remove condition)$/ }).filter({ visible: true }).first().click({ timeout: 5000 });
      await p.waitForTimeout(2500);
      const l = await same(c, p, "rule off", 6);
      c.ok("second keeps no. 2", / · no\. 2$/.test(l[0]?.name ?? ""), l[0]?.name);
      await p.context().close();
    }), T);
  }
  it("the Board's activities", () => run("T46.2", async c => {
    await s.send("POST", "/offers", { offer_name: "Cover", provider: "Cover", activity: "Buyers", vertical: "finance", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-39"], calls_provider_api: true, bid_source: "response", cap_enabled: false });
    await s.send("POST", "/sections", { section_name: "R", headline_text: "R", activity: "Readers", vertical: "finance", status: "active", continue_mode: "button", content_json: { components: [next(1)] } });
    const url: Record<string, string> = {};
    for (const [n, a] of [["Summer", "Buyers"], ["Spring", "Readers"], ["Long ago", "Old"]] as const) {
      const m = await s.send("POST", "/quotes", { quote_name: n, funnel_name: n, activity: a, verticals: ["finance"], status: "active" });
      url[n] = `${"http"}://x/admin/leadgen/quotes/${m.public_id ?? m.quote?.public_id}/edit?funnel=${m.funnels[0].public_id}`;
    }
    const p = await s.open(); c.look(p);
    const { EDITOR } = await import("./helpers/t39-stage");
    const pick = () => p.locator("select").filter({ has: p.locator('option[value="__p15_new__"]') }).first();
    const board = async (n: string) => {
      await go(p, url[n]!.replace("http://x", EDITOR));
      await until(p, pick().filter({ visible: true }), async () => { if (await button(p, "Board").isVisible()) await press(p, "Board"); await p.waitForTimeout(500); const t = p.getByRole("tab", { name: "Name and activity" }).filter({ visible: true }).first(); if (await t.isVisible()) await t.click(); await p.waitForTimeout(500); }, 12);
      await p.waitForTimeout(500);
      return pick().evaluate((e: any) => [e.value, ...[...e.options].map((o: any) => o.textContent)]);
    };
    const sum = await board("Summer"), old = await board("Long ago");
    c.note(JSON.stringify({ sum, old }));
    c.ok("Summer without Old", !sum.includes("Old") && sum[0] === "Buyers" && sum.filter(x => x === "Readers").length === 1 && sum.at(-1) === "+ New activity", sum);
    c.ok("Long ago keeps Old", old[0] === "Old" && old.includes("Buyers") && old.includes("Readers"), old);
    await board("Summer"); await pick().selectOption("__p15_new__");
    await p.locator("input[type=text]").and(p.getByLabel("New activity")).filter({ visible: true }).first().fill("Walkers"); await p.keyboard.press("Tab");
    await p.getByRole("button", { name: /^Save/ }).filter({ visible: true }).first().click(); await p.waitForTimeout(2500);
    const again = await board("Summer"), spring = await board("Spring");
    c.ok("Walkers chosen", again[0] === "Walkers", again); c.ok("Spring omits Walkers", !spring.includes("Walkers"), spring);
    await s.send("POST", "/sections", { section_name: "W", headline_text: "W", activity: "Walkers", vertical: "finance", status: "active", continue_mode: "button", content_json: { components: [next(1)] } });
    const after = await board("Spring"); c.ok("Walkers once", after.filter(x => x === "Walkers").length === 1, after);
    await p.context().close();
  }), T);
});
