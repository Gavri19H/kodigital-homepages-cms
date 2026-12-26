import { afterAll, beforeAll, describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { WIDTHS, canvas, closePreview, editor, go_on, openPart, openStage, play, preview, run, tapNext, text, visitor, type Frame, type Page, type Stage } from "./helpers/t41-stage";

let s: Stage;
const read = () => {
  const g = globalThis as any, d = g.document, row = d.querySelector("[data-lg-dyn-scale-ticks]"); if (!row) return null;
  const at = row.getBoundingClientRect(); if (!at.width) return null;
  const lines = (e: any) => { const r = d.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return { lines: new Set([...r.getClientRects()].map((x: any) => Math.round(x.top))).size, left: b.left, right: b.right }; };
  const ticks = [...row.children].map((e: any) => { const l = lines(e); return { n: e.textContent, lines: l.lines, left: Math.round(l.left - at.left), mid: Math.round(((l.left + l.right) / 2 - at.left) / at.width * 100), end: Math.round(at.right - l.right) }; });
  const long = ["Wwwwww", "987654"].map(w => { const e = [...d.querySelectorAll("body *")].find((x: any) => !x.children.length && x.textContent.trim().startsWith(w)) as any; return e ? lines(e).lines : 0; });
  return { ticks, long, over: d.documentElement.scrollWidth - g.innerWidth };
};
type Seen = NonNullable<ReturnType<typeof read>>;
async function rest(at: Frame | Page): Promise<Seen> {
  let last = ""; for (const end = Date.now() + 9000; Date.now() < end; await at.waitForTimeout(300)) { const now = await at.evaluate(read).catch(() => null), j = JSON.stringify(now); if (now && j === last) return now; last = j; }
  throw new Error(`not at rest ${last}`);
}
describe.skipIf(!hasSqlite)("t108b", () => {
  beforeAll(async () => { s = await openStage(); }, 120_000);
  afterAll(async () => { await s?.close(); }, 60_000);
  describe.each(WIDTHS)("at %i", width => {
    it.each([100, 125])("highest %i", max => run(`t108b ${max} at ${width}`, async c => {
      const slug = `n${max}w${width}`;
      const sec = await s.section(`Scale ${slug}`, [text("t", "W" + "w".repeat(260)), text("n", "9876543210".repeat(26)),
        { type: "Visual", question_id: "v", props: { kind: "scale", start: { num: 50 }, min: { num: 0 }, max: { num: max }, fill: { mode: "value", seconds: 1, show: "none" },
          scale: { zones: [{ upto: 50, label: "Low" }, { upto: 100, label: "High" }], you_label: "You", numbers_under_zone: true } } }, go_on()]);
      const f = await s.funnel(slug, await s.section(`Welcome ${slug}`, [text("w", "Welcome"), go_on("w_go")]), [sec]); s.link("one", f.id, slug);
      const check = (at: string, v: Seen) => { c.note(`${at} ${JSON.stringify(v)}`);
        const want = max === 100 ? ["0", "50", "100"] : ["0", "50", "100", "125"], last = v.ticks.at(-1)!;
        c.is(`${at} numbers`, v.ticks.map(t => t.n), want); c.is(`${at} lines`, v.ticks.map(t => t.lines), want.map(() => 1));
        c.ok(`${at} places`, v.ticks[0]!.left === 0 && Math.abs(last.end) <= 1 && v.ticks.slice(1, -1).every((t, i) => Math.abs(t.mid - [50, 100][i]! / max * 100) <= 1), v.ticks); };
      const wraps = (at: string, v: Seen) => c.ok(`${at} long word and number wrap`, v.long.every(n => n > 1) && v.over <= 0, v);
      const ed = await editor(s, width); c.look(ed); await openPart(ed, sec, f.id, "t");
      let v = await rest(await canvas(ed, width)); check("canvas", v); wraps("canvas", v);
      for (const w of WIDTHS) { v = await rest(await preview(ed, w)); check(`Preview ${w}`, v); wraps(`Preview ${w}`, v); await closePreview(ed); }
      const p = await play(ed, sec, f.id, f.funnel, width); v = await rest(p.frame); p.stop(); check("Play", v); wraps("Play", v);
      const page = await visitor(s, slug, width); await tapNext(page); check("page", await rest(page)); await page.context().close();
    }), 170_000);
  });
});
