// Throwaway probe, never merged.
import { afterAll, beforeAll, describe, it } from "vitest";
import { editSection, go, next, openStage, run, words, yesNo, type Case, type Obj, type Page, type Stage } from "./helpers/t39-stage";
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
  afterAll(async () => { await Promise.race([s?.close(), new Promise(r => setTimeout(r, 15000))]); });
  const soon = <V,>(v: Promise<V>, ms = 5000) => Promise.race([v.catch(e => `failed: ${String(e).slice(0, 150)}`), new Promise<string>(r => setTimeout(() => r("FROZEN"), ms))]);
  const tab = async (p: Page, id: string) => {
    const at = p.locator(`[data-insp-control="${id}"]`).first();
    for (const t of await p.locator(`[data-insp-entry="${id.split("/")[0]}"] [data-insp-tab-btn]`).all()) {
      if (await at.isVisible()) break;
      await t.evaluate((e: any) => e.click());
      await at.evaluate((e: any) => { for (let d = e.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
    }
    return at;
  };
  const row = async (p: Page, id: string) => (await layers(p))[id];
  const title = (p: Page) => p.locator('[data-insp-root] [data-insp-entry^="part-"]:not([hidden]) > .builder-group').first().textContent();
  const act = async (p: Page, a: string) => { await p.evaluate(x => (globalThis as any).document.querySelector(`[data-studio-act="${x}"]`).click(), a); await p.waitForTimeout(1000); };
  for (const kind of ["title from"]) it(`refuse ${kind}`, () => run(`refuse ${kind}`, async c => {
    const isTitle = kind.startsWith("title"), en = isTitle ? "part-headline" : "part-text", id = isTitle ? "hx" : "tx";
    const own = await s.section("Loop", [yesNo("Ready?", "ready"), { type: "QuestionHeadline", question_id: "hx", bind: "section_headline", props: {} }, { ...words("You have 500 points"), question_id: "tx" }, next(2)]);
    const q = await s.funnel(`Loop ${kind}`, own, []);
    const p = await s.open(1280); await go(p, editSection(own, q.id));
    await p.evaluate(() => { const g = globalThis as any; g.beats = 0; setInterval(() => g.beats++, 100); g.fires = g.reads = 0; g.__LG_INSPECTOR__.studio.on("change", () => g.fires++); g.__LG_INSPECTOR__.on("changes", () => g.reads++); });
    const state = () => soon(p.evaluate(() => { const g = globalThis as any, i = g.__LG_INSPECTOR__; let now: any = null, err = null; const f = [g.fires, g.reads];
      try { i.draftInPlace(() => { const n = i.studio.selected(); now = [n.props.dyn, n.props.text, n.conditional]; }); } catch (e: any) { err = `${e.name}: ${e.message}`; }
      return JSON.stringify({ beats: g.beats, f, now, err, alert: g.document.getElementById("lg-section-error")?.textContent }); }));
    await p.locator(`[data-outline-qid="${id}"]>[data-outline-row]`).click(); await p.waitForTimeout(500);
    const rule = async (pick: boolean) => {
      const w = await tab(p, `${en}/action/show-when`);
      if (!await w.locator("select").filter({ visible: true }).count()) { await soon(w.getByRole("button", { name: /Condition|show\/hide rule/ }).filter({ visible: true }).first().click()); await new Promise(r => setTimeout(r, 600)); }
      if (pick) await soon(w.locator("select").filter({ visible: true }).filter({ has: p.locator('option[value="ready"]') }).first().selectOption("ready"));
      await new Promise(r => setTimeout(r, 600));
    };
    if (kind === "title from") await rule(true);
    let bad: any = null;
    const again = async (v: string) => { await bad.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.type(v, { delay: 120 }); await p.keyboard.press("Tab"); };
    if (isTitle) {
      await (await tab(p, "part-headline/animation/count-up-when-shown")).locator("input[type=checkbox]").first().setChecked(true, { force: true }); await p.waitForTimeout(500);
      bad = (await tab(p, "part-headline/animation/count-up-from")).locator("input").first();
      c.note(`before ${await state()}`);
      await bad.click(); await p.keyboard.press("ControlOrMeta+a"); await soon(p.keyboard.type("-")); 
    } else { c.note(`before ${await state()}`); await rule(false); }
    const beat = () => soon(p.evaluate(() => [(globalThis as any).beats, (globalThis as any).reads] as number[]));
    const a = await beat(); await new Promise(r => setTimeout(r, 1500)); const b = await beat();
    c.note(`after the first refused key: ${a} then ${b}`); c.ok("the page answers", a !== "FROZEN" && b !== "FROZEN", [a, b]);
    if (a === "FROZEN" || b === "FROZEN") { void p.context().close().catch(() => {}); return; }
    const st = await state(); c.note(`refused ${st}`); c.ok("really refused", /InspectorSaveError/.test(st), st);
    if (st === "FROZEN") { void p.context().close().catch(() => {}); return; }
    await soon(p.keyboard.type("5")); await soon(p.keyboard.press("Tab"));
    await new Promise(r => setTimeout(r, 800));
    c.note(`good again ${await state()}`); c.ok("no refusal left", !/InspectorSaveError/.test(await state()));
    const t = (await tab(p, "part-headline/content/headline")).locator("textarea, input, [contenteditable=true]").first();
    await tab(p, isTitle ? "part-headline/content/headline" : "part-text/content/text"); await soon(t.fill("You have 900 points")); await new Promise(r => setTimeout(r, 800));
    const r2 = await soon(row(p, id)); c.ok("next words in Layers", /900/.test(r2 ?? ""), r2); c.ok("alive", await beat() !== "FROZEN");
    void p.context().close().catch(() => {});
  }), T);
});
