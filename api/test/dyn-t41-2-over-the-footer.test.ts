import { layoutElement } from "./helpers/funnel-layout-element";
import { option } from "./helpers/t41-controls";
// T41.2 What stands over the footer: Continue stuck to the bottom, and the colours of a bar only while it is pinned.
// Written from the page tasks/T41-tester.md and from the screen alone, before any product code was opened.
// Readings: row 1 looks inside each document on its own; Preview's document is held at 844 px so that it scrolls;
// the list on the screen has no 'Company details': 30 'about paragraph' blocks stand for them; 'pinned' = after 400 and after 500 px the bar stands at the same height near the top.
import { afterAll, beforeAll, describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { WIDTHS, canvas, closePreview, editor, eyes, EDITOR, go, flip, funnelRow, go_on, openPart, openStage, preview, run, save, saveSettings, setLook, settings, tab, tapNext, text, visitor, type Case, type Frame, type Obj, type Page, type Stage } from "./helpers/t41-stage";

const T = 150_000, STUCK = ["rgb(18, 52, 86)", "rgb(255, 136, 0)", "rgb(171, 205, 239) 0px 4px 9px 0px"];
let s: Stage;

/** Scrolls until the button lies over the footer and says what is on top in the middle of the shared piece. */
const hit = (label: string) => {
  const g = globalThis as any, d = g.document, seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const b = [...d.querySelectorAll("button,a,[role=button]")].find((e: any) => e.innerText.trim() === label && seen(e)) as any;
  const lines = [...d.querySelectorAll("body *")].filter((e: any) => !e.children.length && e.textContent.trim() === "Sample line" && seen(e)) as any[];
  if (!b || !lines.length) return { why: `button ${!!b}, footer lines ${lines.length}` };
  for (let y = 0; y <= d.documentElement.scrollHeight; y += 6) {
    g.scrollTo(0, y);
    const r = b.getBoundingClientRect();
    if (r.top < 0 || r.bottom > g.innerHeight + 1) continue;
    for (const l of lines) {
      const q = l.getBoundingClientRect(), x0 = Math.max(r.left, q.left), x1 = Math.min(r.right, q.right), y0 = Math.max(r.top, q.top), y1 = Math.min(r.bottom, q.bottom);
      if (x1 - x0 < 8 || y1 - y0 < 8) continue;
      const x = (x0 + x1) / 2, at = (y0 + y1) / 2, top = d.elementFromPoint(x, at);
      return { x, y: at, over: Math.round(y1 - y0), scrolled: Math.round(g.scrollY), top: b.contains(top) ? "button" : `${top?.tagName} ${String(top?.textContent).trim().slice(0, 30)}` };
    }
  }
  return { why: `no overlap; the button at ${Math.round(b.getBoundingClientRect().top)} of ${g.innerHeight}, page ${d.documentElement.scrollHeight}` };
};
/** Every element that shows one of the three Stuck settings now, and where. */
const stuck = (want: string[]) => {
  const g = globalThis as any, out: { shows: boolean[]; top: number; words: string }[] = [];
  for (const e of g.document.querySelectorAll("body *")) {
    if (!e.checkVisibility()) continue;
    const c = g.getComputedStyle(e), shows = [c.backgroundColor === want[0], c.borderTopColor === want[1] && c.borderTopStyle === "solid" && c.borderTopWidth === "2px", c.boxShadow === want[2]];
    if (shows.some(Boolean) || [c.borderTopColor, c.borderBottomColor].includes(want[1])) out.push({ shows, top: Math.round(e.getBoundingClientRect().top), words: e.innerText?.trim().slice(0, 20) ?? "" });
  }
  return { scrolled: Math.round(g.scrollY), out };
};
/** The bar's own look: of the one element with a solid 2 px border. */
const looks = () => { const g = globalThis as any; return [...g.document.querySelectorAll("body *")].filter((e: any) => { const c = g.getComputedStyle(e); return e.checkVisibility() && c.borderTopStyle === "solid" && c.borderTopWidth === "2px" && c.borderBottomWidth === "2px" && !/^(BUTTON|INPUT)$/.test(e.tagName); })
  .map((e: any) => { const c = g.getComputedStyle(e); return [c.backgroundColor, c.borderTopColor, c.boxShadow].join(" | "); }); };
const scrollTo = async (f: Frame | Page, y: number) => { await f.evaluate(y => (globalThis as any).scrollTo(0, y), y); await f.waitForTimeout(700); };

describe.skipIf(!hasSqlite)("T41.2", () => {
  beforeAll(async () => { s = await openStage(); }, 120_000);
  afterAll(async () => { await s?.close(); }, 60_000);

  describe.each(WIDTHS)("Continue over the footer at %i", width => {
    const slug = `short${width}`; let f: Awaited<ReturnType<Stage["funnel"]>>, short = "", ed: Awaited<ReturnType<typeof editor>>;
    beforeAll(async () => {
      const first = await s.section(`Welcome ${slug}`, [text("w", "Welcome"), go_on("w_go")]);
      short = await s.section(`Short ${slug}`, [text("t", "A short line"), go_on()]);
      f = await s.funnel(slug, first, [short, await s.section(`Next ${slug}`, [text("n", "This is Next"), go_on("n_go")])]); s.link("one", f.id, slug);
      ed = await editor(s, width);
      await go(ed, `${EDITOR}/admin/leadgen/quotes/${f.id}/edit?funnel=${f.funnel}`);
      const footer = await layoutElement(ed, "footer");
      await footer.locator('[data-frame-key="footer.enabled"]').check();
      await footer.locator("[data-footer-hide-mobile]").uncheck();
      await saveSettings(ed); const { frame } = funnelRow(s, f.funnel); console.log(`T41.2 set-up ${width}: ${JSON.stringify(frame.footer)}`);
      frame.footer = { ...frame.footer, blocks: Array.from({ length: 30 }, () => ({ type: "about_paragraph", html: "Sample line", text: "Sample line" })) }; await s.send("PUT", `/funnels/${f.funnel}/frame`, { frame_config_json: frame });
      await openPart(ed, short, f.id, "b_go"); await tab(ed, "Style"); await option(ed, "part-button/style/position", "Stuck to the bottom"); await save(ed);
    }, T);
    const judge = (c: Case, where: string, h: Obj) => { c.note(`${where}: ${JSON.stringify(h)}`); c.is(`${where}: on top where they overlap`, h.top ?? h.why, "button"); };
    it("row 1, editor", () => run(`2 row 1 canvas and Preview at ${width}`, async c => {
      c.look(ed); await openPart(ed, short, f.id, "b_go"); const cv = await canvas(ed, width); judge(c, "canvas", await cv.evaluate(hit, "Continue"));
      const pv = await preview(ed, width, 844); c.is("Preview's height", await pv.evaluate(() => (globalThis as any).innerHeight), 844); judge(c, "Preview", await pv.evaluate(hit, "Continue")); await closePreview(ed);
    }), T);
    it("rows 1 and 2, visitor", () => run(`2 rows 1 and 2 visitor at ${width}`, async c => {
      const p = await visitor(s, slug, width); c.look(p); await tapNext(p); await p.getByText("A short line").filter({ visible: true }).waitFor(); await p.waitForTimeout(900);
      const h = await p.evaluate(hit, "Continue") as Obj; judge(c, "page", h);
      if (h.x) { await p.mouse.click(h.x, h.y); await p.getByText("This is Next").filter({ visible: true }).waitFor({ timeout: 6000 }); c.note("row 2: Next opened"); }
      await p.context().close();
    }), T);
  });

  describe.each([["the sticky bar", "pinned_bar", "Pinned bar"], ["the progress row", "progress_row", "Progress row"]] as const)("%s", (name, kind, label) => {
    describe.each(WIDTHS)("at %i", width => {
      const slug = `${kind.replace("_", "")}${width}`, bar = kind === "pinned_bar"; let f: Awaited<ReturnType<Stage["funnel"]>>, long = "", ed: Awaited<ReturnType<typeof editor>>;
      beforeAll(async () => {
        const first = await s.section(`Welcome ${slug}`, [text("w", "Welcome"), go_on("w_go")]), rest = Array.from({ length: 70 }, (_, i) => text(`l${i}`, `Line ${i + 2}`));
        long = await s.section(`Long ${slug}`, [text("l", "Line 1"), ...(bar ? [{ type: "Stack", question_id: "st", props: { dyn: { stick: { to: "bottom" } } }, children: [text("in", "In the bar")] }] : []), ...rest, go_on()]);
        f = await s.funnel(slug, first, [long]); s.link("one", f.id, slug); ed = await editor(s, width);
        await go(ed, `${EDITOR}/admin/leadgen/quotes/${f.id}/edit?funnel=${f.funnel}`);
        const progress = await layoutElement(ed, "progress");
        await progress.locator('[data-insp-control="theme-progress/style/style"] select:visible').selectOption({ label: bar ? "Off" : "Thin bar" });
        if (!bar) { await tab(ed, "Look"); await progress.locator('[data-insp-control="theme-progress/look/position"] select:visible').selectOption({ label: "Top of page" }); await flip(ed, "theme-progress/look/stays-on-top-while-scrolling", true); }
        await saveSettings(ed);
        if (bar) { await openPart(ed, long, f.id, "st"); await tab(ed, "Style"); await option(ed, "part-sticky/style/stick-to", "Top"); await save(ed); }
        await settings(ed, f.id, f.funnel, "part-defaults", "Answers");
        await eyes(ed, `[data-look-kind-toggle="${kind}"]`).click(); await ed.waitForTimeout(500);
        const box = ed.locator(`[data-look-kind="${kind}"]`); if (await eyes(ed, `[data-look-kind-toggle="${kind}"]`).innerText() !== label) throw new Error("another name");
        await setLook(ed, box, "Box", "Border style", "solid"); await setLook(ed, box, "Box", "Border width", "2");
        await setLook(ed, box, "States", "Stuck fill colour", "#123456"); await setLook(ed, box, "States", "Stuck border colour", "#FF8800"); await setLook(ed, box, "States", "Stuck shadow", [0, 4, 9, 0, "#ABCDEF"]);
        await box.locator("[data-look-save]").click(); await ed.waitForTimeout(1500);
        console.log(`T41.2 set-up ${slug}: ${JSON.stringify(funnelRow(s, f.funnel)).slice(0, 700)}`);
      }, T);
      const none = (c: Case, where: string, seen: Obj) => { c.is(`${where}: scrolled`, seen.scrolled, 0); c.is(`${where}: Stuck settings that show`, seen.out, []); };
      async function walk(c: Case, where: string, at: Frame | Page) {
        none(c, `${where}, at the top`, await at.evaluate(stuck, STUCK)); const start = await at.evaluate(looks); c.note(`${where} starts ${JSON.stringify(start).slice(0, 200)}`); c.ok(`${where}: the bar with its solid 2 px border is there`, start.length === 1, start);
        await scrollTo(at, 400); const a = await at.evaluate(stuck, STUCK) as Obj; await scrollTo(at, 500); const b = await at.evaluate(stuck, STUCK) as Obj; await scrollTo(at, 400);
        c.is(`${where}: row 4, scrolled`, [a.scrolled, b.scrolled], [400, 500]); const full = a.out.filter((o: Obj) => o.shows.every(Boolean));
        c.is(`${where}: row 4, bars with all three`, full.length, 1); c.note(`${where} pinned ${JSON.stringify(a.out)}`);
        if (full[0]) { c.ok(`${where}: row 4, pinned near the top`, full[0].top >= -2 && full[0].top < 90 && full[0].top === b.out.find((o: Obj) => o.shows.every(Boolean))?.top, [a.out, b.out]); if (bar) c.is(`${where}: the bar`, full[0].words, "In the bar"); }
        await scrollTo(at, 0); none(c, `${where}: row 5`, await at.evaluate(stuck, STUCK)); c.is(`${where}: row 5, the look`, await at.evaluate(looks), start);
      }
      it("row 3, canvas", () => run(`2 row 3 ${name} canvas at ${width}`, async c => { c.look(ed); await openPart(ed, long, f.id, "l"); const cv = await canvas(ed, width); none(c, "canvas", await cv.evaluate(stuck, STUCK)); c.note(`canvas ${JSON.stringify(await cv.evaluate(looks)).slice(0, 200)}`); }), T);
      it("rows 3 to 5, Preview", () => run(`2 rows 3 to 5 ${name} Preview at ${width}`, async c => { c.look(ed); await openPart(ed, long, f.id, "l"); const pv = await preview(ed, width, 844); await walk(c, "Preview", pv); await closePreview(ed); }), T);
      it("rows 3 to 5, page", () => run(`2 rows 3 to 5 ${name} page at ${width}`, async c => { const p = await visitor(s, slug, width); c.look(p); await tapNext(p); await p.getByText("Line 1", { exact: true }).filter({ visible: true }).waitFor(); await p.waitForTimeout(1200); await walk(c, "page", p); await p.context().close(); }), T);
    });
  });
});
