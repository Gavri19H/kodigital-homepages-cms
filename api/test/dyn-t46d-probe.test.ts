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
  for (const width of [1280]) {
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
      await p.evaluate(() => (globalThis as any).document.querySelector('[data-studio-act="undo"]').click()); await p.waitForTimeout(1200); await two("undo");
      c.is("undone", (await layers(p)).r_stars2, "Stars 5 · no. 2");
      await p.evaluate(() => (globalThis as any).document.querySelector('[data-studio-act="redo"]').click()); await p.waitForTimeout(1200); await two("redo");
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
  for (const kind of ["time", "colour"]) for (const rule of [true, false]) it(`loop ${kind}, ${rule ? "a waiting rule" : "no rule"}`, () => run(`loop ${kind} ${rule}`, async c => {
    const own = await s.section("Loop", [yesNo("Ready?", "ready"), { ...words("You have 500 points"), question_id: "tx" }, next(2)]);
    const q = await s.funnel(`Loop ${kind} ${rule}`, own, []);
    const p = await s.open(1280); await go(p, editSection(own, q.id));
    await p.evaluate(() => { (globalThis as any).beats = 0; setInterval(() => (globalThis as any).beats++, 100); });
    await p.locator('[data-outline-qid="tx"]>[data-outline-row]').click(); await p.waitForTimeout(500);
    if (rule) {
      const w = await tab(p, "part-text/action/show-when");
      await w.getByRole("button", { name: /Condition|show\/hide rule/ }).filter({ visible: true }).first().click();
      await p.waitForTimeout(500);
      const sel = w.locator("select").filter({ visible: true });
      c.note(`rule selects ${JSON.stringify(await sel.evaluateAll((l: any[]) => l.map(e => [...e.options].map((o: any) => o.value))))}`);
      const n = await sel.count(); let done = false;
      for (let i = 0; i < n && !done; i++) if (await sel.nth(i).locator('option[value="ready"]').count()) { await sel.nth(i).selectOption("ready"); done = true; }
      c.ok("a field picked", done); await p.waitForTimeout(800);
    }
    let bad: any;
    if (kind === "time") {
      const on = await tab(p, "part-text/animation/count-up-when-shown");
      const tick = on.locator("input[type=checkbox]").first();
      if (await tick.count()) await tick.setChecked(true, { force: true }); else await on.getByRole("button", { name: "On", exact: true }).click();
      await p.waitForTimeout(500);
      bad = (await tab(p, "part-text/animation/count-up-time")).locator("input").first();
    } else bad = (await tab(p, "part-text/style/text-colour")).locator("input[type=text], input:not([type])").first();
    await p.evaluate(() => { const g = globalThis as any; g.fires = 0; g.__LG_INSPECTOR__.studio.on("change", () => g.fires++); g.reads = 0; g.__LG_INSPECTOR__.on("changes", () => g.reads++); });
    const state = () => soon(p.evaluate(() => { const g = globalThis as any, i = g.__LG_INSPECTOR__; let now: any = null, err = null; const f = [g.fires, g.reads];
      try { i.draftInPlace(() => { const n = g.__LG_INSPECTOR__.studio.selected(); now = [n.props.count_up, n.props.dyn, n.conditional, n.text, n.design_overrides]; }); } catch (e: any) { err = `${e.name}: ${e.message}`; }
      return JSON.stringify({ f, after: [g.fires, g.reads], now, err, alert: g.document.getElementById("lg-section-error")?.textContent }); }));
    if (kind === "colour") { c.note(await bad.evaluate((e: any) => e.closest("[data-insp-control]").outerHTML.slice(0, 1500)));
      const set = (v: string) => bad.evaluate((e: any, x: string) => { e.value = x; for (const k of ["input", "change"]) e.dispatchEvent(new (globalThis as any).Event(k, { bubbles: true })); }, v);
      await soon(set("#zz")); await new Promise(r => setTimeout(r, 1000)); c.note(`colour: ${await state()}`); await soon(p.context().close()); return; }
    await bad.click(); await p.keyboard.press("ControlOrMeta+a");
    await soon(p.keyboard.type(kind === "time" ? "0.5" : "#zz", { delay: 150 }));
    if (kind === "colour") await soon(p.keyboard.press("Tab"));
    const beat = () => soon(p.evaluate(() => (globalThis as any).beats));
    const a = await beat(); await new Promise(r => setTimeout(r, 1500)); const b = await beat();
    c.note(`beats ${a} to ${b}`); c.ok("the page answers", typeof a === "number" && typeof b === "number" && b > a, [a, b]);
    if (a === "FROZEN" || b === "FROZEN") { void p.context().close().catch(() => {}); return; }
    const again = async (v: string) => { await bad.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.type(v); await p.keyboard.press("Tab"); await p.waitForTimeout(800); };
    const no = kind === "time" ? "0.1" : "#zz";
    c.note(`good: ${await state()}`); await soon(again(no)); c.note(`refused: ${await state()}`);
    const errors = () => p.locator("[data-insp-root]").evaluate((e: any) => (e.innerText.match(/[^\n]*(between 0\.3 and 10|hex colour)[^\n]*/g) ?? []).slice(0, 2));
    c.note(`refused: ${await bad.inputValue()} ${JSON.stringify(await errors())}`); c.is("refused value stays in its box", await bad.inputValue(), no);
    const t = (await tab(p, "part-text/content/text")).locator("textarea, input, [contenteditable=true]").first();
    await t.fill("You have 700 points"); await p.waitForTimeout(800); c.note(`text typed while refused: ${await row(p, "tx")} ${await state()}`);
    await tab(p, kind === "time" ? "part-text/animation/count-up-time" : "part-text/style/text-colour");
    c.is("still in its box", await bad.inputValue(), no);
    await again(kind === "time" ? "0.8" : "#112233");
    c.ok("text in Layers after a good value", /700/.test(await row(p, "tx") ?? ""), await row(p, "tx"));
    await tab(p, "part-text/content/text"); await t.fill("You have 900 points"); await p.waitForTimeout(800);
    c.ok("next text in Layers", /900/.test(await row(p, "tx") ?? ""), await row(p, "tx"));
    c.is("alive at the end", typeof await beat(), "number");
    await soon(p.context().close());
  }), T);
  it("Undo, Redo, remove, reload", () => run("undo", async c => {
    const p = await ready(1280); c.look(p);
    const errs: string[] = []; p.on("pageerror", e => errs.push(String(e).slice(0, 120)));
    const press2 = async (id: string) => { await p.locator(`[data-outline-qid="${id}"]>[data-outline-row]`).click(); await p.waitForTimeout(700); };
    const four = async () => { await (await tab(p, "part-rating/content/stars")).locator("select").first().selectOption("4"); await p.waitForTimeout(700); };
    const is = async (what: string, want: string) => { c.is(what, await row(p, "r_stars2"), want); c.is(`${what}, LIST`, (await list(p)).find(x => x.id === "r_stars2")?.name, want); };
    const FIVE = "Stars 5 · no. 2";
    await press2("r_stars2"); await four(); await is("typed", "Stars 4");
    await act(p, "undo"); await is("undo, still selected", FIVE); await act(p, "redo"); await is("redo, still selected", "Stars 4");
    await press2("ta"); await is("another part", "Stars 4");
    await act(p, "undo"); await is("undo, another part", FIVE); c.note(`title ${await title(p)}`);
    await press2("r_stars2"); c.ok("title after undo", / · no\. 2$/.test(await title(p) ?? ""), await title(p)); await is("selected again", FIVE);
    await press2("ta"); await act(p, "redo"); await is("redo, another part", "Stars 4");
    await press2("r_stars1"); await (await tab(p, "part-rating/content/stars")).locator("select").first().selectOption("4"); await p.waitForTimeout(700);
    c.is("two fours", [await row(p, "r_stars1"), await row(p, "r_stars2")], ["Stars 4", "Stars 4 · no. 2"]);
    await p.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.remove("r_stars1")); await p.waitForTimeout(1000);
    c.is("removed", await row(p, "r_stars1"), undefined); await is("after remove", "Stars 4");
    await act(p, "undo"); c.is("remove undone", [await row(p, "r_stars1"), await row(p, "r_stars2")], ["Stars 4", "Stars 4 · no. 2"]);
    await act(p, "undo"); c.is("first undone too", [await row(p, "r_stars1"), await row(p, "r_stars2")], ["Stars 5", "Stars 4"]);
    p.on("dialog", d => { d.accept().catch(() => {}); });
    await p.reload(); await p.waitForTimeout(2500); await is("reload", FIVE);
    c.is("page errors", errs, []); await soon(p.context().close());
  }), T);
});
