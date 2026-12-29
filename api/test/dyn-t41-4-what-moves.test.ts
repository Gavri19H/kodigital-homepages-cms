// T41.4 What moves and what stays still: the entrance of a Title in the places it is drawn, the tools it loads, the
// phone's wish for less movement, and the loading bar. Written from the page tasks/T41-tester.md and from the screen
// alone, before any product code was opened. The place a drawing is told is heard as dyn-look-p01-moves-place does.
// Readings: 'only the second Title moves' = its own look (Style, Different here, Headline); row 2 counts each section's
// own Play reply; standalone Preview = the pane of the developer page.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LookCssContext } from "../src/public/leadgen/look/css";
import { sectionControl } from "./dyn-section-control";
import { editSection } from "./helpers/t39-stage";
import { ready } from "./helpers/page-ready";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { EDITOR, THEME, WIDTHS, canvas, editor, eyes, flip, funnelRow, go, go_on, openPart, openStage, play, preview, run, save, saveSettings, settings, stored, tab, tapNext, text, title, visitor, type Frame, type Obj, type Page, type Stage, type Tab } from "./helpers/t41-stage";

const given = vi.hoisted(() => [] as LookCssContext[]);
vi.mock("../src/public/leadgen/look/css-v2/motion", async original => {
  const real = await original<typeof import("../src/public/leadgen/look/css-v2/motion")>();
  return { ...real, write: (c: LookCssContext, phase: string) => { given.push(c); return real.write(c, phase); } };
});
const T = 150_000, REDUCE = "part-defaults/motion/respect-reduce-motion-on-phones";
/** What the headline's writers were told since the list was emptied. */
const told = () => [...new Set(given.filter(c => c.design && c.role === "headline").map(c => `${c.place} ${c.reduce ? "respects" : "always moves"}`))].sort();
/** The extra movement tools in a reply (they stand in it whole, each under its name) or in a page (files of that name). */
const tools = (html: string) => { const all = [...html.matchAll(/<script\b[^>]*?data-lg-dyn-pack=\\?["']([\w-]+)/g)].map(m => m[1]!), files = [...html.matchAll(/<script\b[^>]*?src=\\?["']([^"'\\]+)/g)].map(m => m[1]!.split("/").pop()!.replace(/\.[0-9a-f]{8}\.js$/, "")), names = [...files, ...all.filter(n => !files.includes(n))];
  return { l5: names.filter(n => n === "l5"), look: names.filter(n => n === "l5-look"), all: names }; };
/** In every document from its first moment on: where the second Title stands in each frame. */
const WATCH = `(() => { const w = window, seen = w.__title = []; const look = () => { requestAnimationFrame(look);
  if (!document.body) return; const e = [...document.querySelectorAll('h1,h2,h3,p,div,span')].find(x => !x.children.length && x.textContent.trim() === 'Second title' && x.checkVisibility()); if (!e) return;
  let y = 0, o = 1; const run = []; for (let x = e; x && x !== document.body; x = x.parentElement) { const c = getComputedStyle(x), m = c.transform === 'none' ? 0 : new DOMMatrix(c.transform).m42, t = c.translate === 'none' ? 0 : parseFloat(c.translate.split(' ')[1] || 0); y += m + t; o *= +c.opacity;
    for (const a of x.getAnimations()) run.push(a.effect.getTiming().duration); }
  if (seen.length < 4000) seen.push({ at: performance.now(), y: Math.round(y * 10) / 10, o, run }); }; look(); })()`;
interface Way { from: number; end: number; took: number; told: number[]; opacity: number; frames: number }
const way = (at: Page | Frame): Promise<Way> => at.evaluate(() => { const l = (globalThis as any).__title as Obj[], moved = l.filter(x => Math.abs(x.y) > 0.4 || x.run.length);
  return { from: l.reduce((m, x) => Math.abs(x.y) > Math.abs(m) ? x.y : m, 0), end: l.at(-1)?.y ?? NaN, took: moved.length ? Math.round(moved.at(-1)!.at - moved[0]!.at) : 0, told: [...new Set(l.flatMap(x => x.run))], opacity: l.at(-1)?.o ?? NaN, frames: l.length }; });
/** The request in which a section asks for its own Play. */
const running = (body: string) => { try { const b = JSON.parse(body); return b.runtime === true && !!b.section_public_id; } catch { return false; } };
let s: Stage;

describe.skipIf(!hasSqlite)("T41.4", () => {
  beforeAll(async () => { s = await openStage(); }, 120_000);
  afterAll(async () => { await s?.close(); }, 60_000);

  it("row 1", () => run("4 row 1", async c => {
    const fills: Obj = { open: "#FF0000", focus: "#00FF00", valid: "#0000FF", done: "#FFFF00", busy: "#000000" };
    const id = await s.section("States", [title("h", "Title"), text("t", "Line"), go_on()]), parts = stored(s, id).components as Obj[];
    parts[0]!.look = { headline: Object.fromEntries(Object.entries(fills).map(([k, v]) => [`state.${k}.fill`, v])) };
    await s.send("PATCH", `/sections/${id}`, { content_json: { components: parts } });
    const read = async () => { const j = (await s.send("GET", `/sections/${id}`)).content_json, look = (typeof j === "string" ? JSON.parse(j) : j).components[0].look?.headline ?? {}; return Object.fromEntries(Object.keys(fills).map(k => [k, look[`state.${k}.fill`]])); };
    c.is("read back", await read(), fills);
    const f = await s.funnel("states", await s.section("Welcome states", [text("w", "Welcome"), go_on("w_go")]), [id]), p = await editor(s, 1280); c.look(p);
    await go(p, editSection(id, f.id));
    await p.locator('[data-outline-qid="t"] [data-outline-row="part"]:visible').click();
    await tab(p, "Style");
    // T115: Weight is the look's own row (text.weight); the older field stands behind it and is not shown.
    await sectionControl(p.locator('[data-insp-entry="part-text"]:visible [data-look-key="text.weight"]'), "Bold");
    await save(p);
    c.is("the other part was edited", stored(s, id).components[1].look?.body_text?.["text.weight"], 700);
    c.is("after another part's save in the editor", await read(), fills);
    await p.context().close();
  }), T);

  describe.each(WIDTHS)("the Title at %i", width => {
    const slug = `moves${width}`; let f: Awaited<ReturnType<Stage["funnel"]>>, one = "", two = "", ed: Awaited<ReturnType<typeof editor>>;
    beforeAll(async () => {
      one = await s.section(`One ${slug}`, [title("h1", "First title"), text("w", "Welcome"), go_on("w_go")]); two = await s.section(`Two ${slug}`, [title("h2", "Second title"), text("t", "Line"), go_on()]);
      f = await s.funnel(slug, one, [two]); s.link("one", f.id, slug); ed = await editor(s, width); await ed.context().addInitScript(WATCH);
      await go(ed, editSection(two, f.id));
      await ed.locator('[data-outline-qid="h2"] [data-outline-row="part"]:visible').click();
      await tab(ed, "Style");
      const panel = ed.locator('[data-insp-entry="part-headline"]:visible');
      const box = panel.locator('[data-studio-module="different-here"]');
      await box.locator("[data-here-role]:enabled").waitFor({ state: "attached" });
      await sectionControl(box, "Headline");
      await tab(ed, "Animation");
      const entrance = (key: string) => panel.locator(`[data-insp-tab="Animation"] [data-look-key="motion.in.${key}"]`);
      await sectionControl(entrance("type"), "Fade up");
      await sectionControl(entrance("distance"), { fill: "40" });
      // Entrance time is displayed in seconds and stored in milliseconds.
      await sectionControl(entrance("duration_ms"), { fill: "0.9" });
      await save(ed);
      // Slide stood twice in the list: it is Fade up, kept in the part's older field (T235).
      expect(stored(s, two).components[0].props.dyn.motion.enter).toBe("fade_up");
      expect(stored(s, two).components[0].look.headline).toMatchObject({
        "motion.in.distance": 40, "motion.in.duration_ms": 900,
      });
      console.log(`T41.4 set-up ${width}: ${JSON.stringify(stored(s, two).components[0])}`);
    }, T);
    const open = async (still = false) => { const p = await s.open(width, 844) as Tab; await p.context().addInitScript(WATCH); if (still) await p.emulateMedia({ reducedMotion: "reduce" }); await p.goto(`https://one.test/lg/${slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await p.waitForTimeout(700); await tapNext(p); await p.getByText("Second title").filter({ visible: true }).waitFor(); await p.waitForTimeout(1800); return p; };
    const rises = (c: Parameters<Parameters<typeof run>[1]>[0], where: string, w: Way) => { c.note(`${where} ${JSON.stringify(w)}`); c.is(`${where}: from below`, Math.round(w.from), 40); c.is(`${where}: ends`, [w.end, w.opacity], [0, 1]); c.ok(`${where}: in 900 ms`, w.told.includes(900) || Math.abs(w.took - 900) < 130, [w.took, w.told]); };

    it("row 2", () => run(`4 row 2 at ${width}`, async c => {
      c.look(ed); const counts: Obj = {};
      for (const [name, sec, words] of [["first", one, "First title"], ["second", two, "Second title"]] as const) {
        const p = await play(ed, sec, f.id, f.funnel, width); await ed.waitForTimeout(2500); p.stop();
        const own = p.replies.filter(r => running(r.body) && r.html.includes(words)); c.note(`${name}: ${own.length} own replies of ${p.replies.length}, ${JSON.stringify(own.map(r => tools(r.html).all))}`);
        c.ok(`${name}: a reply of its own`, own.length > 0); counts[name] = [...new Set(own.map(r => { const t = tools(r.html); return `l5 ${t.l5.length}, l5-look ${t.look.length}`; }))];
      }
      c.is("in the replies", counts, { first: ["l5 0, l5-look 0"], second: ["l5 1, l5-look 1"] });
      const p = await s.open(width, 844), res = await p.goto(`https://one.test/lg/${slug}`), t = tools(await res!.text()); c.note(`page: ${t.all.join(" ")}`); c.is("on the visitor's page", [t.l5.length, t.look.length], [1, 1]);
      const live = await p.evaluate(() => [...(globalThis as any).document.scripts].map((x: any) => x.src.split("/").pop())); c.is("in the open page", [live.filter((n: string) => /(^|[.-])l5[.-](?!look)/.test(n)).length, live.filter((n: string) => /l5-look/.test(n)).length], [1, 1]); await p.context().close();
    }), T);
    it("rows 3 and 4, page", () => run(`4 rows 3 and 4 page at ${width}`, async c => {
      const p = await open(); c.look(p);
      const vars = await p.getByText("Second title").filter({ visible: true }).first().evaluate((e: any) => { const g = globalThis as any, out: Obj = {}; for (const a of ["play", "motion"]) for (const k of ["type", "distance", "duration_ms"]) { let v = ""; for (let x = e; x && !v; x = x.parentElement) v = g.getComputedStyle(x).getPropertyValue(`--lg-look-${a}-in-${k}`).trim(); (out[a] ??= []).push(v); } return out; });
      c.is("saved and played", vars, { play: ["", "40px", "900ms"], motion: ["", "40px", "900ms"] }); rises(c, "page", await way(p)); await p.context().close();
    }), T);
    it("row 4, editor", () => run(`4 row 4 editor at ${width}`, async c => {
      c.look(ed); await openPart(ed, two, f.id, "h2"); const cv = await canvas(ed, width), w = await way(cv); c.note(`canvas ${JSON.stringify(w)}`); c.is("canvas: finished", [w.from, w.end, w.opacity], [0, 0, 1]);
      const pv = await preview(ed, width); await ed.waitForTimeout(1500); rises(c, "Preview", await way(pv));
      const pl = await play(ed, two, f.id, f.funnel, width); await ed.waitForTimeout(3000); pl.stop(); rises(c, "Play", await way(pl.frame));
    }), T);
    it("row 5", () => run(`4 row 5 at ${width}`, async c => {
      c.look(ed);
      for (const [state, on] of [["untouched", null], ["on", true], ["off", false]] as const) {
        if (on !== null) { await settings(ed, f.id, f.funnel, "part-defaults", "Motion"); if (on) { await flip(ed, REDUCE, false); await flip(ed, REDUCE, true); } else await flip(ed, REDUCE, false); await saveSettings(ed); }
        const word = on === false ? "always moves" : "respects"; c.note(`${state}: stored ${JSON.stringify(funnelRow(s, f.funnel).theme.dyn ?? null)}`);
        // The editor still draws after its own Save; those drawings are not this page's (all of them go through one spy).
        c.ok(`${state}: the editor has come to rest`, await ready(ed));
        given.length = 0; const p = await s.open(width, 844); await p.goto(`https://one.test/lg/${slug}`); await p.waitForTimeout(500); c.is(`${state}, page`, told(), [`page ${word}`]); await p.context().close();
        ed.sent.length = 0; await openPart(ed, two, f.id, "h2"); // The canvas' own request: a preview of another place can be sent after it.
        for (const drawn of ed.sent.filter(x => /preview$/.test(x.path)).reverse()) { given.length = 0; await s.ask(drawn.path, { method: "POST", headers: { "content-type": "application/json" }, body: drawn.body }); if (told().some(x => x.startsWith("canvas"))) break; }
        c.is(`${state}, canvas`, told(), [`canvas ${word}`]);
        await ed.waitForTimeout(500); given.length = 0; await preview(ed, width); await ed.waitForTimeout(800); c.note(`${state}, overlay: ${told().join(", ")}`); c.is(`${state}, overlay's screen`, told().filter(x => !x.startsWith("canvas")), [`play ${word}`]);
        given.length = 0; const pl = await play(ed, two, f.id, f.funnel, width); await ed.waitForTimeout(1500); pl.stop();
        const own = pl.replies.filter(r => running(r.body)).at(-1)!; given.length = 0; await s.ask("/api/admin/leadgen/sections/preview", { method: "POST", headers: { "content-type": "application/json" }, body: own.body }); c.is(`${state}, Play`, told(), [`play ${word}`]);
        await go(ed, `${EDITOR}/admin/leadgen/developer?section=${two}&quote_id=${f.id}`); await ed.waitForTimeout(1000); ed.sent.length = 0; await eyes(ed, "[data-preview-refresh]").click(); await ed.waitForTimeout(1500);
        const pane: string[] = []; for (const x of ed.sent.filter(x => /preview$/.test(x.path))) { given.length = 0; await s.ask(x.path, { method: "POST", headers: { "content-type": "application/json" }, body: x.body }); pane.push(told().join("+")); } c.is(`${state}, standalone Preview`, [...new Set(pane)].filter(x => x && !x.startsWith("canvas")), [`preview ${word}`]);
      }
    }), T);
    it("row 6", () => run(`4 row 6 at ${width}`, async c => {
      await settings(ed, f.id, f.funnel, "part-defaults", "Motion"); await flip(ed, REDUCE, true); await saveSettings(ed);
      const p = await open(true); c.look(p); const w = await way(p); c.note(JSON.stringify(w)); c.is("the Title", [w.from, w.end, w.opacity], [0, 0, 1]); c.ok("drawn all along", w.frames > 20, w.frames); await p.context().close();
    }), T);
  });

  describe.each(WIDTHS)("Loading steps at %i", width => {
    it("row 7", () => run(`4 row 7 at ${width}`, async c => {
      const slug = `steps${width}`, sec = await s.section(`Steps ${slug}`, [text("t", "Page words"), { type: "LoadingSteps", question_id: "ls", props: { steps: ["Step one"] } }, go_on()]), f = await s.funnel(slug, await s.section(`Welcome ${slug}`, [text("w", "Welcome"), go_on("w_go")]), [sec]); s.link("one", f.id, slug);
      const theme = (await s.send("POST", "/themes", { name: slug, ...THEME })).item.id; await s.send("PUT", `/funnels/${f.funnel}/theme`, { theme_json: { theme_id: theme } });
      const ed = await editor(s, width); c.look(ed);
      await go(ed, editSection(sec, f.id));
      await ed.locator('[data-outline-qid="ls"] [data-outline-row="part"]:visible').click();
      const row = (path: string) => ed.locator(`[data-insp-control="part-loading-steps/${path}"]`);
      await tab(ed, "Content");
      await sectionControl(row("content/steps-one-per-line-an-emoji-at-the-start-becomes-the-icon"), { fill: "Checking" });
      await tab(ed, "Style");
      await sectionControl(row("style/look"), "Bar under label");
      await sectionControl(row("style/exact-bar-height"), { fill: "8" });
      await sectionControl(row("style/words-and-percent"), "Under the bar");
      await sectionControl(row("style/percent"), "Bold and dark");
      const status = row("style/while-filling-when-done");
      await sectionControl(status, { toggle: "Show %", on: true });
      await sectionControl(status, { toggle: "Tick ✓", on: false });
      await tab(ed, "Animation");
      await sectionControl(row("animation/the-counts"), "With the bar");
      await save(ed);
      const props = stored(s, sec).components[1].props;
      c.note(`stored ${JSON.stringify(props)}`);
      expect(props).toMatchObject({ steps: ["Checking"], bars: { height_px: 8, words: "under", percent: "bold_dark", tick: false } });
      const p = await visitor(s, slug, width); c.look(p); await tapNext(p); await p.getByText("Checking").filter({ visible: true }).first().waitFor();
      const seen = await p.evaluate(() => new Promise<Obj[]>(done => { const g = globalThis as any, d = g.document, out: Obj[] = [], t0 = g.performance.now(); const look = () => {
        const leaf = (re: RegExp) => [...d.querySelectorAll("body *")].filter((e: any) => re.test([...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join("").trim()) && e.checkVisibility()).at(-1) as any;
        const pct = leaf(/^\d+\s*%$/), words = leaf(/^Checking$/), box = words?.closest("[data-question-id],[data-lg-question-id],section,li") ?? words?.parentElement.parentElement;
        const bars = words ? [...box.querySelectorAll("*")].filter((e: any) => { const r = e.getBoundingClientRect(), c = g.getComputedStyle(e); return e.checkVisibility() && Math.abs(r.height - 8) < 0.6 && r.width > 0 && (c.backgroundColor !== "rgba(0, 0, 0, 0)" || c.backgroundImage !== "none"); }).map((e: any) => e.getBoundingClientRect()).sort((a: any, b: any) => b.width - a.width) : [];
        if (words) { const c = pct && g.getComputedStyle(pct); out.push({ pct: pct ? parseInt(pct.textContent) : null, fill: bars[1] ? bars[1].width / bars[0].width * 100 : null, bar: bars[0]?.height ?? null, under: bars[0] ? [words, pct].map((e: any) => e ? e.getBoundingClientRect().top >= bars[0].bottom - 1 : null) : null, weight: c?.fontWeight, colour: c?.color, page: g.getComputedStyle(leaf(/^Page words$/)).color }); }
        if (g.performance.now() - t0 < 6000) g.requestAnimationFrame(look); else done(out); }; look(); }));
      const withPct = seen.filter(x => x.pct !== null); c.note(`${seen.length} frames, last ${JSON.stringify(seen.at(-1))}`);
      c.ok("the percentage stands there", withPct.length > 50, withPct.length); c.is("bar heights", [...new Set(seen.map(x => x.bar))], [8]); c.is("words and percentage under the bar", [...new Set(withPct.map(x => JSON.stringify(x.under)))], ["[true,true]"]);
      const off = withPct.filter(x => x.fill !== null && (x.pct! > x.fill! + 0.25 || x.pct! < x.fill! - 3)); c.is("not rounded down", off.slice(0, 4).map(x => [x.pct, x.fill]), []); c.ok("compared while it fills", withPct.filter(x => x.fill! > 1 && x.fill! < 99).length > 40, withPct.length);
      c.is("100% at the end", seen.at(-1)!.pct, 100); c.is("weight", [...new Set(withPct.map(x => x.weight))], ["700"]); c.is("colour", [...new Set(withPct.map(x => x.colour === x.page))], [true]); await p.context().close(); await ed.context().close();
    }), T);
  });
});
