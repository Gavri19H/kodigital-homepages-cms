// T338, test C: the parts of T338.1 opened by their own address, in a row, and measured against their place.
// T309's Row does the opening, saving and reloading; only the address of the control and the measuring are new.
import { afterAll, beforeAll, describe, it } from "vitest";
import { editor, text, type Page, type Frame } from "./t41-stage";
import { world, type Obj, type World } from "./dyn-t226-page";
import { byName, settle, toTop } from "./dyn-t247-pieces";
import { Row, setup, type Setting, type View } from "./dyn-t309-table";

export const WIDTHS = [390, 1280] as const;
/** The cases of cases.csv, in its order: the number, the part, the address of its control in rows.csv. */
export const CASES: [n: number, part: string, address: string][] = [
  [1, "card", "style/more-placement/alignment"], [2, "choice", "style/more-style/alignment"],
  [3, "dropdown", "style/more-style/alignment"], [4, "headline", "style/alignment"],
  [5, "headline", "style/alignment"], [6, "highlight", "style/alignment"],
  [7, "multi-select", "style/more-style/alignment"], [8, "number", "style/more-style/alignment"],
  [9, "picture", "style/alignment"], [10, "picture-answers", "style/more-style/alignment"],
  [11, "slider", "style/alignment"], [12, "tick-box", "style/alignment"],
  [13, "trust", "style/alignment"], [14, "yes-no", "style/alignment"],
];
export const STORED: Record<string, string | undefined> = { Left: "start", Centre: "center", Right: "end" };
type Span = { x: number; w: number };
export interface Stand { place: Span; part: Span & { y: number; h: number }; how: string; beside: string; sum: number[] }
export type Form = "alone" | "row" | "row, second";
const near = (a: number, b: number, by = 1) => Math.abs(a - b) <= by;
export const show = (s: Stand) => `${s.how} ${s.part.x}+${s.part.w} in ${s.place.x}+${s.place.w}, ${s.beside}`;
export const same = (a: Stand, b: Stand) => near(a.part.x, b.part.x) && near(a.part.w, b.part.w) && near(a.part.h, b.part.h)
  && a.sum.every((n, i) => near(n, b.sum[i]!, 2));
/** Where the part stands. A part as wide as its place has no room to move. */
export function stands(s: Stand): string[] {
  const left = s.part.x - s.place.x, right = s.place.x + s.place.w - s.part.x - s.part.w;
  if (left + right <= 1) return ["no room"];
  return [...near(left, 0) ? ["Left"] : [], ...near(left, right) ? ["Centre"] : [], ...near(right, 0) ? ["Right"] : []];
}

export class Placed extends Row {
  address = "";
  get controlId() { return `part-${this.part}/${this.address}`; }
  override async measure(page: Page | Frame, _where: string): Promise<View> {
    const own = (id: string) => `[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`;
    await toTop(page.locator(own(this.f.q)).first());
    const read = () => page.evaluate(({ own, next, part }) => {
      const w = globalThis as any, d = w.document;
      const box = (e: any) => e.getBoundingClientRect();
      const seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && box(e).width > 0 && box(e).height > 0;
      const css = (e: any) => w.getComputedStyle(e), px = (v: string) => parseFloat(v) || 0;
      const inner = (e: any) => { const b = box(e), c = css(e), l = px(c.paddingLeft) + px(c.borderLeftWidth);
        return { x: b.x + l, w: b.width - l - px(c.paddingRight) - px(c.borderRightWidth) }; };
      const kids = (e: any) => [...e.children].filter((k: any) => seen(k) && !["absolute", "fixed"].includes(css(k).position));
      const name = (e: any) => (e.tagName + "." + String(e.getAttribute("class") ?? "").split(" ")[0]).toLowerCase();
      const self = [...d.querySelectorAll(own)].find(seen);
      if (!self) throw new Error("the part is not on the page: " + d.body.innerText.slice(0, 200));
      const slot = self.closest(".lg-el-row > *");
      // Boxes that only wrap the part and are exactly as wide are the part itself.
      let top = self;
      while (top !== slot && top.parentElement !== slot && kids(top.parentElement).length === 1 && Math.abs(inner(top.parentElement).w - box(top).width) <= 1) top = top.parentElement;
      let place = top === slot ? { x: box(slot).x, w: box(slot).width } : inner(top.parentElement), drawn = top, how = "its box";
      const span = (list: any[]) => { const x = Math.min(...list.map(b => b.x)); return { x, w: Math.max(...list.map(b => b.x + b.width)) - x }; };
      const lines = (e: any) => { const r = d.createRange(); r.selectNodeContents(e); return [...r.getClientRects()].filter((b: any) => b.width > 0); };
      let part_: { x: number; w: number } = { x: box(top).x, w: box(top).width };
      if (part === "trust") {
        // Its content: the items inside, against the part's place.
        let e = self;
        while (kids(e).length === 1) e = kids(e)[0];
        const items = kids(e).length ? kids(e).map(box) : lines(e);
        if (items.length) part_ = span(items); how = "its content";
        place = slot ? inner(slot) : inner(self);
      } else if (place.w - part_.w <= 1) {
        // As wide as its place: the first narrower box inside, unless the wide box itself is drawn.
        for (let e = self; ;) {
          const c = css(e), bare = c.backgroundColor === "rgba(0, 0, 0, 0)" && c.backgroundImage === "none" && !px(c.borderLeftWidth) && c.boxShadow === "none";
          if (!bare || c.display.includes("grid") || c.display.includes("flex") && c.flexDirection.startsWith("row")) break;
          const next = kids(e).filter((k: any) => !/^(label|legend|p|h\d|span|small)$/i.test(k.tagName)).sort((a: any, b: any) => box(b).width - box(a).width)[0];
          if (!next) break;
          const room = inner(e);
          if (room.w - box(next).width > 1) { place = room; drawn = next; part_ = { x: box(next).x, w: box(next).width }; how = "inside it " + name(next); break; }
          e = next;
        }
        if (drawn === top && part === "headline") {
          const l = lines(self); if (l.length) { part_ = span(l); how = "its lines"; place = inner(self); }
        }
      }
      const other = [...d.querySelectorAll(next)].find(seen), a = slot && box(slot), o = other && slot && box(other.closest(".lg-el-row > *") ?? other);
      const beside = !slot ? "alone" : !o ? "row without its neighbour" : Math.min(a.bottom, o.bottom) - Math.max(a.top, o.top) >= 1 ? "side by side" : "one below the other";
      const n = (v: number) => Math.round(v * 10) / 10, b0 = box(slot ?? top.parentElement);
      const all = [self, ...self.querySelectorAll("*")].filter(seen).map(box);
      const sum = [(b: any) => b.x - b0.x, (b: any) => b.y - b0.y, (b: any) => b.width, (b: any) => b.height].map(f => n(all.reduce((t, b) => t + f(b), 0)));
      return { place: { x: n(place.x), w: n(place.w) }, part: { x: n(part_.x), w: n(part_.w), y: n(box(self).y - b0.y), h: n(box(self).height) }, how, beside, sum };
    }, { own: own(this.f.q), next: own("neighbour"), part: this.part });
    // The last drawing: the same twice in a row.
    let last = await read();
    for (let i = 0; i < 12; i++) { await page.waitForTimeout(200); const now = await read(); if (JSON.stringify(now) === JSON.stringify(last)) break; last = now; }
    return last as unknown as View;
  }
  async page(width: number) { return await this.visit(width) as unknown as Stand; }
  async drawn(width: number) {
    const s = await this.canvas(width) as unknown as Stand;
    if (this.size !== 1280) { await this.p.setViewportSize({ width: 1280, height: 900 }); await settle(this.p); }
    return s;
  }
  // The canvas may still show the drawing before the press; up to 3 s for the one that is wanted.
  async drawnAs(width: number, right: (s: Stand) => boolean) {
    let s = await this.drawn(width);
    for (const end = Date.now() + 3000; !right(s) && Date.now() < end;) { await this.p.waitForTimeout(300); s = await this.drawn(width); }
    return s;
  }
  async choices(at = this.control): Promise<string[]> {
    const list = at.locator("select").filter({ visible: true });
    if (await list.count()) return list.first().evaluate((e: any) => [...e.options].map((o: any) => o.text.trim()));
    return (await at.locator("button").filter({ visible: true }).allInnerTexts()).map(t => t.trim()).filter(t => t && !/^(reset|undo)$/i.test(t));
  }
  async picked(at = this.control): Promise<string[]> {
    const list = at.locator("select").filter({ visible: true });
    if (await list.count()) return list.first().evaluate((e: any) => [...e.selectedOptions].map((o: any) => o.text.trim()));
    return (await at.locator('button[aria-pressed=true],button[aria-checked=true]').filter({ visible: true }).allInnerTexts()).map(t => t.trim());
  }
  async pick(name: string, at = this.control) {
    const list = at.locator("select").filter({ visible: true });
    if (await list.count()) await list.first().selectOption({ label: name }); else await (await byName(at, name)).click();
    await settle(this.p);
  }
  async component(): Promise<Obj> {
    return ((await this.f.read()).content_json.components as Obj[]).find(c => c.question_id === this.f.q)!;
  }
}

/** The section of the part: alone, or beside a text in one row; `layout` is what was saved before. */
export function body(part: string, form: Form, clean: Obj, layout: Obj = {}) {
  const b = structuredClone(clean), cs = b.content_json.components as Obj[], c = cs[1]!;
  delete c.layout;
  if (form !== "alone") {
    c.layout = { row: "t338", ...layout };
    cs.splice(form === "row" ? 2 : 1, 0, { ...text("neighbour", "Beside"), layout: { row: "t338" } });
  } else if (Object.keys(layout).length) c.layout = { ...layout };
  return b;
}

/** One case's lines: all its checks run before it fails. */
export function lines(name: string) {
  const wrong: string[] = [];
  return {
    say: (what: string) => void process.stdout.write(`T338 | ${name} | ${what}\n`),
    is(ok: unknown, what: string, wanted: unknown, saw: unknown) {
      const t = `${what} | wanted ${typeof wanted === "string" ? wanted : JSON.stringify(wanted)} | saw ${typeof saw === "string" ? saw : JSON.stringify(saw)}`;
      process.stdout.write(`T338 | ${name} | ${t} | ${ok ? "ok" : "WRONG: " + what}\n`);
      if (!ok) wrong.push(t);
    },
    end() { if (wrong.length) throw new Error(`${name}: ${wrong.length} wrong\n${wrong.join("\n")}`); },
  };
}

export interface Job { name: string; part: string; address: string; run: (r: Placed, say: ReturnType<typeof lines>) => Promise<void> }
/** One world per file; the jobs run two at a time, never two of one part (they share its section). */
export function register(all: Job[]) {
  const only = process.env.T338_ONLY?.split(" "), jobs = all.filter(j => !only || only.includes(j.part));
  let w: World;
  const fixtures = new Map<string, ReturnType<typeof setup>>();
  beforeAll(async () => { w = await world([...new Set(jobs.map(j => "part-" + j.part))]); }, 150_000);
  afterAll(async () => { await w?.close(); }, 30_000);
  const groups: Job[][] = [];
  for (const j of jobs) { const last = groups.at(-1); if (last?.length === 1 && last[0]!.part !== j.part) last.push(j); else groups.push([j]); }
  groups.forEach((group, i) => describe("T338 C " + (i + 1), () => {
    for (const j of group) it.concurrent(j.name, async () => {
      if (!fixtures.has(j.part)) fixtures.set(j.part, setup(w, j.part));
      const setting: Setting = { task: "T338", name: "Alignment", slug: "alignment", parts: [j.part], run: async () => {} };
      const r = new Placed(w, j.part, setting, await fixtures.get(j.part)!, await editor(w.s, 1280)), say = lines(j.name);
      r.address = j.address;
      try { await j.run(r, say); say.end(); }
      finally { await Promise.all([r.p, ...r.visitors.values()].map(p => p.context().close())); }
    }, 110_000);
  }));
}
/** Opens the editor on the part with this section stored. */
export async function openWith(r: Placed, b: Obj) {
  r.setting.prepare = (_, now) => { for (const k of Object.keys(now)) delete now[k]; Object.assign(now, structuredClone(b)); };
  await r.start();
}

/** The start version 44786ac7a, visitor's page: part x+w, y+h, its place x+w, and the sums of all boxes inside. Taken by a first run. */
export const BEFORE: Record<string, string> = {
};
export const numbers = (s: Stand) => [s.part.x, s.part.w, s.part.y, s.part.h, s.place.x, s.place.w, ...s.sum].join(" ");
/** Prints the numbers; compares them where the table has them. */
export function before(say: ReturnType<typeof lines>, key: string, s: Stand) {
  process.stdout.write(`T338 | BEFORE | ${key} | ${numbers(s)} | ${show(s)}\n`);
  const was = BEFORE[key];
  if (was === undefined) return;
  const a = was.split(" ").map(Number), b = numbers(s).split(" ").map(Number);
  say.is(a.length === b.length && a.every((n, i) => near(n, b[i]!, i < 6 ? 0.5 : 2)), "drawn as on the start version, " + key, was, numbers(s));
}
