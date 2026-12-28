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
export interface Stand { place: Span; part: Span & { y: number; h: number }; how: string; beside: string; sum: number[]; boxes: string[]; answers?: Span & { n: number } }
export type Form = "alone" | "row" | "row, second";
const near = (a: number, b: number, by = 1) => Math.abs(a - b) <= by;
export const show = (s: Stand) => `${s.how} ${s.part.x}+${s.part.w} in ${s.place.x}+${s.place.w}, ${s.beside}`;
/** What is drawn differently, "" when nothing: the part's own box, else the boxes inside it that differ. */
export function differs(a: Stand, b: Stand): string {
  const own = (["x", "w", "h"] as const).filter(k => !near(a.part[k], b.part[k])).map(k => `${k} ${a.part[k]} -> ${b.part[k]}`);
  if (!own.length && a.sum.every((n, i) => near(n, b.sum[i]!, 2))) return "";
  const inside = a.boxes.length === b.boxes.length ? a.boxes.flatMap((t, i) => t === b.boxes[i] ? [] : [`${t} -> ${b.boxes[i]}`])
    : [`${a.boxes.length} boxes -> ${b.boxes.length}`, ...a.boxes.filter(t => !b.boxes.includes(t)).map(t => "gone " + t), ...b.boxes.filter(t => !a.boxes.includes(t)).map(t => "new " + t)];
  return [...own, `sums ${a.sum.join(" ")} -> ${b.sum.join(" ")}`, ...inside.slice(0, 4)].join("; ");
}
export const same = (a: Stand, b: Stand) => !differs(a, b);
/** Where the part stands. A part as wide as its place has no room to move. */
export function stands(s: Stand): string[] {
  const left = s.part.x - s.place.x, right = s.place.x + s.place.w - s.part.x - s.part.w;
  if (left + right <= 1) return ["no room"];
  return [...near(left, 0) ? ["Left"] : [], ...near(left, right) ? ["Centre"] : [], ...near(right, 0) ? ["Right"] : []];
}

/** Waits until the drawing stands still: for 700 ms nothing in it is written, added or taken away, and no animation with an end runs (the number of a Highlight is counted up in rolling digits). Never still: an error, never a reading. */
export async function standsStill(page: Page | Frame) {
  const wait = () => page.evaluate(async () => {
    const w = globalThis as any, d = w.document, now = () => w.performance.now();
    let last = now(), what = "nothing";
    const seen = new w.MutationObserver((all: any[]) => { last = now(); const m = all.at(-1), e = m.target.nodeType === 1 ? m.target : m.target.parentElement; what = m.type + " " + (m.attributeName ?? "") + " in " + (e?.tagName + "." + e?.getAttribute("class")); });
    seen.observe(d, { subtree: true, childList: true, characterData: true, attributes: true });
    await d.fonts.ready;
    try {
      for (const end = now() + 12000; now() < end;) {
        const runs = d.getAnimations().find((a: any) => a.playState === "running" && isFinite(a.effect?.getComputedTiming().endTime));
        if (runs || d.querySelector('[data-lg-countup="running"]')) { last = now(); what = "an animation" + (runs ? " of " + (runs.effect.target?.getAttribute("class") ?? "") : ", counting up"); }
        if (now() - last >= 700) return "";
        await new Promise(r => w.setTimeout(r, 50));
      }
      return what;
    } finally { seen.disconnect(); }
  });
  let moves = "";
  // A drawing that is replaced while it is watched is watched again from its beginning.
  for (let i = 0; ; i++) try { moves = await wait(); break; } catch (e) { if (i >= 3 || !/context was destroyed|navigat/i.test(String(e))) throw e; await page.waitForLoadState("domcontentloaded"); }
  if (moves) throw new Error("TEST GAP: the drawing never stands still: " + moves);
}

export class Placed extends Row {
  /** The editor's own calls that have no answer yet. A page that is opened anew has none of the old ones. */
  private asking = (() => {
    const open = new Set<unknown>();
    this.p.on("request", q => { if (/^(fetch|xhr)$/.test(q.resourceType())) open.add(q); });
    this.p.on("requestfinished", q => void open.delete(q)); this.p.on("requestfailed", q => void open.delete(q));
    this.p.on("framenavigated", f => { if (f === this.p.mainFrame()) open.clear(); });
    return open;
  })();
  /** The editor's last drawing is done (as T350's test): its preview button is on again, no request is open and no drawing waits. */
  override async canvas(width: number) {
    let quiet = 0;
    for (const end = Date.now() + 20000; quiet < 3;) {
      const busy = this.asking.size > 0 || await this.p.evaluate(() => {
        const w = globalThis as any, d = w.document;
        if (!d.querySelector("#lg-studio-canvas-frame")) return false;
        if (d.querySelector("[data-preview-open]")?.disabled) return true;
        w.__LG_INSPECTOR__.studio.flushCanvas(); return false;
      });
      quiet = busy ? 0 : quiet + 1;
      if (Date.now() > end) throw new Error("TEST GAP: the editor's drawing never ends, open requests: " + [...this.asking].map((q: any) => q.method() + " " + new URL(q.url()).pathname).join(", "));
      if (quiet < 3) await this.p.waitForTimeout(100);
    }
    return super.canvas(width);
  }
  address = "";
  /** The badges as a line of text: the only form of Trust badges that Alignment is bound to. */
  textForm = false;
  /** Where the control a person sees stands: at its listed address, or as the newer panel's own row (its key). */
  seenAt = "";
  get entryBox() { return this.p.locator(`[data-insp-entry="part-${this.part}"]`).filter({ visible: true }).first(); }
  at(id: string) { return this.entryBox.locator(`[data-insp-control="${id}"]`); }
  look(key: string) { return this.entryBox.locator(`[data-look-key="${key}"]`).filter({ visible: true }).first(); }
  override get control() { return this.seenAt.startsWith("look:") ? this.look(this.seenAt.slice(5)) : this.at(this.controlId).filter({ visible: true }); }
  async show(id: string) {
    const all = this.at(id), seen = all.filter({ visible: true });
    for (let i = 0; i < 5 && !await seen.count() && await all.count(); i++) {
      const heads = all.first().locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
      if (!await heads.count()) break;
      await heads.first().click(); await settle(this.p);
    }
    return await seen.count() === 1;
  }
  async fold(name: string) {
    const head = this.entryBox.locator("summary").filter({ visible: true, hasText: new RegExp("^\\s*" + name) }).first();
    if (await head.count() && !await head.evaluate((e: any) => e.parentElement.open)) { await head.click(); await settle(this.p); }
  }
  /** Opens fold after fold until `found` says yes. */
  async folds(found: () => Promise<boolean>) {
    for (let i = 0; i < 14 && !await found(); i++) {
      const names = await this.entryBox.locator("details:not([open]) > summary").filter({ visible: true }).all();
      if (!names[0]) break;
      await names[0].click(); await settle(this.p);
    }
    return found();
  }
  key = "place.align";
  override async open() {
    this.seenAt = "";
    await super.open();
    if (await this.show(this.controlId)) { this.seenAt = "list"; return; }
    if (this.key === "place.align") await this.fold("Position"); else if (this.key) await this.folds(async () => await this.look(this.key).count() > 0);
    if (this.key && await this.look(this.key).count()) this.seenAt = "look:" + this.key;
  }
  /** Narrower than its cell through its own Width: 120 px, which fits a cell at both widths, else Small. "" = no Width. */
  async narrow(): Promise<string> {
    const box = (at: any) => at.locator("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range])").filter({ visible: true }).first();
    const type = async (at: any) => { if (!await at.count() || !await box(at).count()) return ""; await box(at).fill("120"); await box(at).press("Tab"); return "Width 120"; };
    const id = `part-${this.part}/style/width`;
    let done = "";
    if (await this.show(id)) {
      const own = this.at(id).filter({ visible: true }), word = (t: string) => own.getByText(t, { exact: true }).filter({ visible: true }).first();
      if (await word("Custom").count()) { await word("Custom").click(); await settle(this.p); done = await type(own) || await type(this.at(`part-${this.part}/style/exact-width`).filter({ visible: true })); }
      if (!done && await word("Small").count()) { await word("Small").click(); done = "Width Small"; }
      // A Picture's Width is a list.
      const list = own.locator("select").filter({ visible: true }).first();
      if (!done && await list.count() && !await list.isDisabled() && (await list.locator("option").allTextContents()).some(o => o.trim() === "Small")) { await list.selectOption({ label: "Small" }); done = "Width Small, from the list"; }
    } else {
      await this.fold("Size");
      const own = this.look("size.width");
      done = await type(own);
      if (!done && await own.count() && await own.getByText("Small", { exact: true }).filter({ visible: true }).count()) { await own.getByText("Small", { exact: true }).filter({ visible: true }).first().click(); done = "Width Small"; }
    }
    if (!done) return "";
    await settle(this.p);
    if (await this.saveButton.isDisabled()) return "";
    await this.save(false); await this.reload();
    return done;
  }
  override get controlId() { return `part-${this.part}/${this.address}`; }
  override async measure(page: Page | Frame, _where: string): Promise<View> {
    const own = (id: string) => `[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`;
    await toTop(page.locator(own(this.f.q)).first());
    await standsStill(page);
    const read = () => page.evaluate(({ own, next, part, textForm }) => {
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
      if (part === "trust" && !(textForm && place.w - part_.w > 1)) {
        // Its content: the items inside, against the part's place.
        let e = self;
        while (kids(e).length === 1) e = kids(e)[0];
        const words = [...self.querySelectorAll("svg,img")].filter(seen).map(box), walk = d.createTreeWalker(self, 4);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) if (t.textContent.trim()) words.push(...lines(t));
        const items = textForm ? words : kids(e).length ? kids(e).map(box) : lines(e);
        if (items.length) part_ = span(items); how = "its content";
        place = slot && !textForm ? inner(slot) : inner(self);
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
      const els = [self, ...self.querySelectorAll("*")].filter(seen), all = els.map(box);
      const boxes = els.slice(0, 40).map((e: any) => { const b = box(e); return `${name(e)} ${n(b.x - b0.x)},${n(b.y - b0.y)} ${n(b.width)}x${n(b.height)}`; });
      const sum = [(b: any) => b.x - b0.x, (b: any) => b.y - b0.y, (b: any) => b.width, (b: any) => b.height].map(f => n(all.reduce((t, b) => t + f(b), 0)));
      // The answers themselves, as one group: the outermost boxes a visitor can press.
      const press = 'button:not([type="submit"]),label,[role="radio"],[role="checkbox"],[role="option"]', hit = [...self.querySelectorAll(press)].filter((e: any) => seen(e) && !e.parentElement.closest(press)).map(box);
      const g = hit.length ? span(hit) : null, answers = g ? { x: n(g.x), w: n(g.w), n: hit.length } : undefined;
      return { answers, place: { x: n(place.x), w: n(place.w) }, part: { x: n(part_.x), w: n(part_.w), y: n(box(self).y - b0.y), h: n(box(self).height) }, how, beside, sum, boxes };
    }, { own: own(this.f.q), next: own("neighbour"), part: this.part, textForm: this.textForm });
    // It stands still; read twice alike all the same.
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
    const own = at.locator("[data-insp-option]").filter({ visible: true });
    return (await (await own.count() ? own : at.locator("button").filter({ visible: true })).allInnerTexts()).map(t => t.trim()).filter(t => t && !/^(reset|undo)$/i.test(t));
  }
  async picked(at = this.control): Promise<string[]> {
    const list = at.locator("select").filter({ visible: true });
    if (await list.count()) return list.first().evaluate((e: any) => [...e.selectedOptions].map((o: any) => o.text.trim()));
    return (await at.locator('[aria-pressed="true"],[aria-checked="true"]').filter({ visible: true }).allInnerTexts()).map(t => t.trim());
  }
  async pick(name: string, at = this.control) {
    const list = at.locator("select").filter({ visible: true });
    if (await list.count()) await list.first().selectOption({ label: name }); else await (await byName(at, name, await at.locator("[data-insp-option]").filter({ visible: true }).count() ? "[data-insp-option]" : undefined)).click();
    await settle(this.p);
  }
  async component(): Promise<Obj> {
    return ((await this.f.read()).content_json.components as Obj[]).find(c => c.question_id === this.f.q)!;
  }
}

/** Every stored alignment of the part's place, by its path: the listed one, and the newer row's. */
export function aligns(o: unknown, at = "", out: Record<string, unknown> = {}): Record<string, unknown> {
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) {
    const path = at ? at + "." + k : k;
    if (path === "layout.align" || /(^|\.)place\.align(@\w+)?$/.test(path)) out[path] = v; else aligns(v, path, out);
  }
  return out;
}
export const badge = (clean: Obj) => {
  const b = structuredClone(clean), c = b.content_json.components[1];
  b.content_json.components[1] = { ...text(c.question_id, "Free and private"), question_id: c.question_id, props: { role: "reassurance", text: "Free and private" } };
  return b;
};

/** The sample picture reaches the card's edges less a space of its own, so it has no room to move: a plain picture has a place to stand in. */
export const plainPicture = (clean: Obj) => { const b = structuredClone(clean); delete b.content_json.components[1].props.dyn; return b; };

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
      const setting: Setting = { task: "T338", name: "Alignment", slug: "alignment", parts: [j.part], run: async () => {}, keepToastPosition: true };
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
  r.textForm = r.part === "trust" && (b.content_json.components as Obj[]).some(c => c.question_id === r.f.q && c.type === "TextBlock");
  await r.start();
}

/** The start version 44786ac7a, visitor's page: part x+w, y+h, its place x+w, and the sums of all boxes inside. Taken by a first run. */
export const BEFORE: Record<string, string> = {
  "card Alignment Not set 1280": "490 300 0 120 477 326 435 115.9 1071 371.4",
  "card Alignment Not set 390": "45 300 0 120 21 348 204 277.5 1665 410.6",
  "card Alignment Stretch 1280": "490 300 0 120 477 326 435 115.9 1071 371.4",
  "card Alignment Stretch 390": "45 300 0 120 21 348 204 277.5 1665 410.6",
  "card alone absent 1280": "490 300 153.8 120 477 326 717 1038.8 1071 371.4",
  "card alone absent 390": "45 300 73.4 120 21 348 330 718 1665 410.6",
  "card alone center 1280": "490 300 153.8 120 477 326 717 1038.8 1071 371.4",
  "card alone center 390": "45 300 73.4 120 21 348 330 718 1665 410.6",
  "card alone end 1280": "490 300 153.8 120 477 326 717 1038.8 1071 371.4",
  "card alone end 390": "45 300 73.4 120 21 348 330 718 1665 410.6",
  "card alone start 1280": "490 300 153.8 120 477 326 717 1038.8 1071 371.4",
  "card alone start 390": "45 300 73.4 120 21 348 330 718 1665 410.6",
  "card alone unknown 1280": "490 300 153.8 120 477 326 717 1038.8 1071 371.4",
  "card alone unknown 390": "45 300 73.4 120 21 348 330 718 1665 410.6",
  "card row absent 1280": "477 151 0 120 477 151 208 115.9 475 387.4",
  "card row absent 390": "45 300 0 120 21 348 204 277.5 1665 410.6",
  "card row center 1280": "477 151 0 120 477 151 208 115.9 475 387.4",
  "card row center 390": "45 300 0 120 21 348 204 277.5 1665 410.6",
  "card row end 1280": "477 151 0 120 477 151 208 115.9 475 387.4",
  "card row end 390": "45 300 0 120 21 348 204 277.5 1665 410.6",
  "card row start 1280": "477 151 0 120 477 151 208 115.9 475 387.4",
  "card row start 390": "45 300 0 120 21 348 204 277.5 1665 410.6",
  "choice Answer text Centre 1280": "560 160 209.6 264 477 326 390 772.8 480 504",
  "choice Answer text Centre 390": "115 160 121.2 252 21 348 345 495.6 480 492",
  "choice Answer text Left 1280": "560 160 209.6 264 477 326 390 772.8 480 504",
  "choice Answer text Left 390": "115 160 121.2 252 21 348 345 495.6 480 492",
  "choice Answer text Right 1280": "560 160 209.6 264 477 326 390 772.8 480 504",
  "choice Answer text Right 390": "115 160 121.2 252 21 348 345 495.6 480 492",
  "choice alone absent 1280": "560 160 209.6 264 477 326 390 772.8 480 504",
  "choice alone absent 390": "115 160 121.2 252 21 348 345 495.6 480 492",
  "choice alone center 1280": "560 160 209.6 264 477 326 390 772.8 480 504",
  "choice alone center 390": "115 160 121.2 252 21 348 345 495.6 480 492",
  "choice alone end 1280": "560 160 209.6 264 477 326 390 772.8 480 504",
  "choice alone end 390": "115 160 121.2 252 21 348 345 495.6 480 492",
  "choice alone start 1280": "560 160 209.6 264 477 326 390 772.8 480 504",
  "choice alone start 390": "115 160 121.2 252 21 348 345 495.6 480 492",
  "choice alone unknown 1280": "560 160 209.6 264 477 326 390 772.8 480 504",
  "choice alone unknown 390": "115 160 121.2 252 21 348 345 495.6 480 492",
  "choice row absent 1280": "477 151 44.8 264 477 151 0 278.3 453 504",
  "choice row absent 390": "21 348 44.8 252 21 348 188 266.3 668 492",
  "choice row center 1280": "477 151 44.8 264 477 151 0 278.3 453 504",
  "choice row center 390": "21 348 44.8 252 21 348 188 266.3 668 492",
  "choice row end 1280": "477 151 44.8 264 477 151 0 278.3 453 504",
  "choice row end 390": "21 348 44.8 252 21 348 188 266.3 668 492",
  "choice row start 1280": "477 151 44.8 264 477 151 0 278.3 453 504",
  "choice row start 390": "21 348 44.8 252 21 348 188 266.3 668 492",
  "dropdown Box text Centre 1280": "477 326 162.8 53 477 326 47 162.8 326 53",
  "dropdown Box text Centre 390": "21 348 76.4 53 21 348 21 76.4 348 53",
  "dropdown Box text Left 1280": "477 326 162.8 53 477 326 47 162.8 326 53",
  "dropdown Box text Left 390": "21 348 76.4 53 21 348 21 76.4 348 53",
  "dropdown alone absent 1280": "477 326 162.8 53 477 326 47 162.8 326 53",
  "dropdown alone absent 390": "21 348 76.4 53 21 348 21 76.4 348 53",
  "dropdown alone center 1280": "477 326 162.8 53 477 326 47 162.8 326 53",
  "dropdown alone center 390": "21 348 76.4 53 21 348 21 76.4 348 53",
  "dropdown alone end 1280": "477 326 162.8 53 477 326 47 162.8 326 53",
  "dropdown alone end 390": "21 348 76.4 53 21 348 21 76.4 348 53",
  "dropdown alone start 1280": "477 326 162.8 53 477 326 47 162.8 326 53",
  "dropdown alone start 390": "21 348 76.4 53 21 348 21 76.4 348 53",
  "dropdown alone unknown 1280": "477 326 162.8 53 477 326 47 162.8 326 53",
  "dropdown alone unknown 390": "21 348 76.4 53 21 348 21 76.4 348 53",
  "dropdown row absent 1280": "477 151 0 53 477 151 0 0 151 53",
  "dropdown row absent 390": "21 348 0 53 21 348 0 0 348 53",
  "dropdown row center 1280": "481 143 0 53 477 151 4 0 143 53",
  "dropdown row center 390": "123.5 143 0 53 21 348 102.5 0 143 53",
  "dropdown row end 1280": "485 143 0 53 477 151 8 0 143 53",
  "dropdown row end 390": "226 143 0 53 21 348 205 0 143 53",
  "dropdown row start 1280": "477 143 0 53 477 151 0 0 143 53",
  "dropdown row start 390": "21 143 0 53 21 348 0 0 143 53",
  "headline alone absent 1280": "555.5 169 90 41.3 493 294 47 90 326 41.3",
  "headline alone absent 390": "110.5 169 74 41.3 37 316 21 74 348 41.3",
  "headline alone center 1280": "555.5 169 90 41.3 493 294 47 90 326 41.3",
  "headline alone center 390": "110.5 169 74 41.3 37 316 21 74 348 41.3",
  "headline alone end 1280": "618 169 90 41.3 493 294 47 90 326 41.3",
  "headline alone end 390": "184 169 74 41.3 37 316 21 74 348 41.3",
  "headline alone start 1280": "493 169 90 41.3 493 294 47 90 326 41.3",
  "headline alone start 390": "37 169 74 41.3 37 316 21 74 348 41.3",
  "headline alone unknown 1280": "555.5 169 90 41.3 493 294 47 90 326 41.3",
  "headline alone unknown 390": "110.5 169 74 41.3 37 316 21 74 348 41.3",
  "headline dark page absent 1280": "567 146 93 41.3 493 294 47 93 326 41.3",
  "headline dark page absent 390": "122 146 77 41.3 37 316 21 77 348 41.3",
  "headline dark page center 1280": "567 146 93 41.3 493 294 47 93 326 41.3",
  "headline dark page center 390": "122 146 77 41.3 37 316 21 77 348 41.3",
  "headline dark page end 1280": "641 146 93 41.3 493 294 47 93 326 41.3",
  "headline dark page end 390": "207 146 77 41.3 37 316 21 77 348 41.3",
  "headline dark page start 1280": "493 146 93 41.3 493 294 47 93 326 41.3",
  "headline dark page start 390": "37 146 77 41.3 37 316 21 77 348 41.3",
  "headline no theme absent 1280": "567 146 93 41.3 403 474 47 93 506 41.3",
  "headline no theme absent 390": "122 146 77 41.3 37 316 21 77 348 41.3",
  "headline no theme center 1280": "567 146 93 41.3 403 474 47 93 506 41.3",
  "headline no theme center 390": "122 146 77 41.3 37 316 21 77 348 41.3",
  "headline no theme end 1280": "567 146 93 41.3 403 474 47 93 506 41.3",
  "headline no theme end 390": "122 146 77 41.3 37 316 21 77 348 41.3",
  "headline no theme start 1280": "567 146 93 41.3 403 474 47 93 506 41.3",
  "headline no theme start 390": "122 146 77 41.3 37 316 21 77 348 41.3",
  "headline row absent 1280": "509 87 0 66.6 493 119 0 0 151 66.6",
  "headline row absent 390": "110.5 169 0 41.3 37 316 0 0 348 41.3",
  "headline row center 1280": "509 87 0 66.6 493 119 0 0 151 66.6",
  "headline row center 390": "110.5 169 0 41.3 37 316 0 0 348 41.3",
  "headline row end 1280": "525 87 0 66.6 493 119 0 0 151 66.6",
  "headline row end 390": "184 169 0 41.3 37 316 0 0 348 41.3",
  "headline row start 1280": "493 87 0 66.6 493 119 0 0 151 66.6",
  "headline row start 390": "37 169 0 41.3 37 316 0 0 348 41.3",
  "headline saved theme absent 1280": "555.5 169 90 41.3 493 294 47 90 326 41.3",
  "headline saved theme absent 390": "110.5 169 74 41.3 37 316 21 74 348 41.3",
  "headline saved theme center 1280": "555.5 169 90 41.3 493 294 47 90 326 41.3",
  "headline saved theme center 390": "110.5 169 74 41.3 37 316 21 74 348 41.3",
  "headline saved theme end 1280": "618 169 90 41.3 493 294 47 90 326 41.3",
  "headline saved theme end 390": "184 169 74 41.3 37 316 21 74 348 41.3",
  "headline saved theme start 1280": "493 169 90 41.3 493 294 47 90 326 41.3",
  "headline saved theme start 390": "37 169 74 41.3 37 316 21 74 348 41.3",
  "highlight alone absent 1280": "477 326 162.8 122 477 326 1798 3190.2 2704 608",
  "highlight alone absent 390": "21 348 76.4 122 21 348 1474 1894.1 2902 608",
  "highlight alone center 1280": "477 326 162.8 122 477 326 1798 3190.2 2704 608",
  "highlight alone center 390": "21 348 76.4 122 21 348 1474 1894.1 2902 608",
  "highlight alone end 1280": "477 326 162.8 122 477 326 1798 3190.2 2704 608",
  "highlight alone end 390": "21 348 76.4 122 21 348 1474 1894.1 2902 608",
  "highlight alone start 1280": "477 326 162.8 122 477 326 1798 3190.2 2704 608",
  "highlight alone start 390": "21 348 76.4 122 21 348 1474 1894.1 2902 608",
  "highlight alone unknown 1280": "477 326 162.8 122 477 326 1798 3190.2 2704 608",
  "highlight alone unknown 390": "21 348 76.4 122 21 348 1474 1894.1 2902 608",
  "highlight row absent 1280": "477 151 0 122 477 151 568 748 1129 608",
  "highlight row absent 390": "21 348 0 122 21 348 1159 748 2902 608",
  "highlight row center 1280": "485.5 134 0 122 477 151 644.5 748 976 608",
  "highlight row center 390": "128 134 0 122 21 348 2122 748 976 608",
  "highlight row end 1280": "494 134 0 122 477 151 772 748 976 608",
  "highlight row end 390": "235 134 0 122 21 348 3727 748 976 608",
  "highlight row start 1280": "477 134 0 122 477 151 517 748 976 608",
  "highlight row start 390": "21 134 0 122 21 348 517 748 976 608",
  "iconlist Alignment Centre 1280": "477 326 162.8 152.8 477 326 3202 4545.8 2229.5 890.3",
  "iconlist Alignment Centre 390": "21 348 76.4 249.5 21 348 2368 3826.8 3207 795",
  "iconlist Alignment Left 1280": "477 326 162.8 152.8 477 326 3140 4545.8 2229.5 890.3",
  "iconlist Alignment Left 390": "21 348 76.4 249.5 21 348 924 3826.8 3207 795",
  "in-page-progress Alignment Centre 1280": "477 326 162.8 64 477 326 2146.5 2494.9 1586.7 443.5",
  "in-page-progress Alignment Centre 390": "21 348 76.4 64 21 348 1888.5 1285.2 1682.9 443.5",
  "in-page-progress Alignment End 1280": "477 326 162.8 64 477 326 2146.5 2494.9 1586.7 443.5",
  "in-page-progress Alignment End 390": "21 348 76.4 64 21 348 1888.5 1285.2 1682.9 443.5",
  "in-page-progress Alignment Not set 1280": "477 326 162.8 64 477 326 2146.5 2494.9 1586.7 443.5",
  "in-page-progress Alignment Not set 390": "21 348 76.4 64 21 348 1888.5 1285.2 1682.9 443.5",
  "in-page-progress Alignment Start 1280": "477 326 162.8 64 477 326 2146.5 2494.9 1586.7 443.5",
  "in-page-progress Alignment Start 390": "21 348 76.4 64 21 348 1888.5 1285.2 1682.9 443.5",
  "in-page-progress Alignment Stretch 1280": "477 326 162.8 64 477 326 2146.5 2494.9 1586.7 443.5",
  "in-page-progress Alignment Stretch 390": "21 348 76.4 64 21 348 1888.5 1285.2 1682.9 443.5",
  "loading-steps Alignment Centre 1280": "477 326 162.8 70 477 326 1332 2959 4548 400",
  "loading-steps Alignment Centre 390": "21 348 76.4 70 21 348 960 1576.5 4856 400",
  "loading-steps Alignment Left 1280": "477 326 162.8 70 477 326 1332 2959 4548 400",
  "loading-steps Alignment Left 390": "21 348 76.4 70 21 348 960 1576.5 4856 400",
  "multi-select Answer text Centre 1280": "560 160 153.8 248 477 326 692 1123.1 716 532",
  "multi-select Answer text Centre 390": "115 160 73.4 248 21 348 617 721 716 532",
  "multi-select Answer text Left 1280": "560 160 153.8 248 477 326 692 1123.1 656 532",
  "multi-select Answer text Left 390": "115 160 73.4 248 21 348 617 721 656 532",
  "multi-select Answer text Right 1280": "560 160 153.8 248 477 326 692 1123.1 716 532",
  "multi-select Answer text Right 390": "115 160 73.4 248 21 348 617 721 716 532",
  "multi-select alone absent 1280": "560 160 153.8 248 477 326 692 1123.1 716 532",
  "multi-select alone absent 390": "115 160 73.4 248 21 348 617 721 716 532",
  "multi-select alone center 1280": "560 160 153.8 248 477 326 692 1123.1 716 532",
  "multi-select alone center 390": "115 160 73.4 248 21 348 617 721 716 532",
  "multi-select alone end 1280": "560 160 153.8 248 477 326 692 1123.1 716 532",
  "multi-select alone end 390": "115 160 73.4 248 21 348 617 721 716 532",
  "multi-select alone start 1280": "560 160 153.8 248 477 326 692 1123.1 716 532",
  "multi-select alone start 390": "115 160 73.4 248 21 348 617 721 716 532",
  "multi-select alone unknown 1280": "560 160 153.8 248 477 326 692 1123.1 716 532",
  "multi-select alone unknown 390": "115 160 73.4 248 21 348 617 721 716 532",
  "multi-select row absent 1280": "477 151 0 248 477 151 42 354 671 532",
  "multi-select row absent 390": "21 348 0 248 21 348 418 354 904 532",
  "multi-select row center 1280": "477 151 0 248 477 151 42 354 671 532",
  "multi-select row center 390": "115 160 0 248 21 348 512 354 716 532",
  "multi-select row end 1280": "477 151 0 248 477 151 42 354 671 532",
  "multi-select row end 390": "209 160 0 248 21 348 982 354 716 532",
  "multi-select row start 1280": "477 151 0 248 477 151 42 354 671 532",
  "multi-select row start 390": "21 160 0 248 21 348 42 354 716 532",
  "number Box text Centre 1280": "477 326 162.8 52 477 326 47 162.8 326 52",
  "number Box text Centre 390": "21 348 76.4 52 21 348 21 76.4 348 52",
  "number Box text Justify 1280": "477 326 162.8 52 477 326 47 162.8 326 52",
  "number Box text Justify 390": "21 348 76.4 52 21 348 21 76.4 348 52",
  "number Box text Left 1280": "477 326 162.8 52 477 326 47 162.8 326 52",
  "number Box text Left 390": "21 348 76.4 52 21 348 21 76.4 348 52",
  "number Box text Right 1280": "477 326 162.8 52 477 326 47 162.8 326 52",
  "number Box text Right 390": "21 348 76.4 52 21 348 21 76.4 348 52",
  "number alone absent 1280": "477 326 162.8 52 477 326 47 162.8 326 52",
  "number alone absent 390": "21 348 76.4 52 21 348 21 76.4 348 52",
  "number alone center 1280": "477 326 162.8 52 477 326 47 162.8 326 52",
  "number alone center 390": "21 348 76.4 52 21 348 21 76.4 348 52",
  "number alone end 1280": "477 326 162.8 52 477 326 47 162.8 326 52",
  "number alone end 390": "21 348 76.4 52 21 348 21 76.4 348 52",
  "number alone start 1280": "477 326 162.8 52 477 326 47 162.8 326 52",
  "number alone start 390": "21 348 76.4 52 21 348 21 76.4 348 52",
  "number alone unknown 1280": "477 326 162.8 52 477 326 47 162.8 326 52",
  "number alone unknown 390": "21 348 76.4 52 21 348 21 76.4 348 52",
  "number row absent 1280": "477 151 0 52 477 151 0 0 151 52",
  "number row absent 390": "21 348 0 52 21 348 0 0 348 52",
  "number row center 1280": "477 151 0 52 477 151 0 0 151 52",
  "number row center 390": "86.5 217 0 52 21 348 65.5 0 217 52",
  "number row end 1280": "477 151 0 52 477 151 0 0 151 52",
  "number row end 390": "152 217 0 52 21 348 131 0 217 52",
  "number row start 1280": "477 151 0 52 477 151 0 0 151 52",
  "number row start 390": "21 217 0 52 21 348 0 0 217 52",
  "picture alone absent 1280": "442 396 162.8 120 477 326 24 325.6 792 240",
  "picture alone absent 390": "12 366 76.4 111.2 21 348 24 152.8 732 222.4",
  "picture alone center 1280": "442 396 162.8 120 477 326 24 325.6 792 240",
  "picture alone center 390": "12 366 76.4 111.2 21 348 24 152.8 732 222.4",
  "picture alone end 1280": "442 396 162.8 120 477 326 24 325.6 792 240",
  "picture alone end 390": "12 366 76.4 111.2 21 348 24 152.8 732 222.4",
  "picture alone start 1280": "442 396 162.8 120 477 326 24 325.6 792 240",
  "picture alone start 390": "12 366 76.4 111.2 21 348 24 152.8 732 222.4",
  "picture alone unknown 1280": "442 396 162.8 120 477 326 24 325.6 792 240",
  "picture alone unknown 390": "12 366 76.4 111.2 21 348 24 152.8 732 222.4",
  "picture row absent 1280": "489 127 0 120 477 151 24 0 254 240",
  "picture row absent 390": "33 324 0 98.6 21 348 24 0 648 197.2",
  "picture row center 1280": "489 127 0 120 477 151 24 0 254 240",
  "picture row center 390": "33 324 0 98.6 21 348 24 0 648 197.2",
  "picture row end 1280": "489 127 0 120 477 151 24 0 254 240",
  "picture row end 390": "33 324 0 98.6 21 348 24 0 648 197.2",
  "picture row start 1280": "489 127 0 120 477 151 24 0 254 240",
  "picture row start 390": "33 324 0 98.6 21 348 24 0 648 197.2",
  "picture-answers Answer text Centre 1280": "476 328 153.8 120 477 326 1012 1135.1 940 723.2",
  "picture-answers Answer text Centre 390": "31 328 73.4 120 21 348 907 572.3 940 723.2",
  "picture-answers Answer text Left 1280": "476 328 153.8 120 477 326 1012 1135.1 940 723.2",
  "picture-answers Answer text Left 390": "31 328 73.4 120 21 348 907 572.3 940 723.2",
  "picture-answers Answer text Right 1280": "476 328 153.8 120 477 326 1012 1135.1 940 723.2",
  "picture-answers Answer text Right 390": "31 328 73.4 120 21 348 907 572.3 940 723.2",
  "picture-answers alone absent 1280": "476 328 153.8 120 477 326 1012 1135.1 940 723.2",
  "picture-answers alone absent 390": "31 328 73.4 120 21 348 907 572.3 940 723.2",
  "picture-answers alone center 1280": "476 328 153.8 120 477 326 1012 1135.1 940 723.2",
  "picture-answers alone center 390": "31 328 73.4 120 21 348 907 572.3 940 723.2",
  "picture-answers alone end 1280": "476 328 153.8 120 477 326 1012 1135.1 940 723.2",
  "picture-answers alone end 390": "31 328 73.4 120 21 348 907 572.3 940 723.2",
  "picture-answers alone start 1280": "476 328 153.8 120 477 326 1012 1135.1 940 723.2",
  "picture-answers alone start 390": "31 328 73.4 120 21 348 907 572.3 940 723.2",
  "picture-answers alone unknown 1280": "476 328 153.8 120 477 326 1012 1135.1 940 723.2",
  "picture-answers alone unknown 390": "31 328 73.4 120 21 348 907 572.3 940 723.2",
  "picture-answers row absent 1280": "477 151 0 120 477 151 336 -7.6 409 855.2",
  "picture-answers row absent 390": "21 348 0 120 21 348 750 58.4 960 723.2",
  "picture-answers row center 1280": "477 151 0 120 477 151 336 -7.6 409 855.2",
  "picture-answers row center 390": "31 328 0 120 21 348 760 58.4 940 723.2",
  "picture-answers row end 1280": "477 151 0 120 477 151 336 -7.6 409 855.2",
  "picture-answers row end 390": "41 328 0 120 21 348 830 58.4 940 723.2",
  "picture-answers row start 1280": "477 151 0 120 477 151 336 -7.6 409 855.2",
  "picture-answers row start 390": "21 328 0 120 21 348 690 58.4 940 723.2",
  "rating Alignment Centre 1280": "477 326 162.8 30 477 326 4205.4 3825 1249.3 526.6",
  "rating Alignment Centre 390": "21 348 76.4 30 21 348 3838.4 1837.7 1293.3 526.6",
  "rating Alignment Left 1280": "477 326 162.8 30 477 326 2441.4 3825 1249.3 526.6",
  "rating Alignment Left 390": "21 348 76.4 30 21 348 1843.4 1837.7 1293.3 526.6",
  "slider alone absent 1280": "477 326 162.8 153 477 326 1050 2236.1 1923 366",
  "slider alone absent 390": "21 348 76.4 153 21 348 834 1372.1 2044 366",
  "slider alone center 1280": "477 326 162.8 153 477 326 1050 2236.1 1923 366",
  "slider alone center 390": "21 348 76.4 153 21 348 834 1372.1 2044 366",
  "slider alone end 1280": "477 326 162.8 153 477 326 1050 2236.1 1923 366",
  "slider alone end 390": "21 348 76.4 153 21 348 834 1372.1 2044 366",
  "slider alone start 1280": "477 326 162.8 153 477 326 1050 2236.1 1923 366",
  "slider alone start 390": "21 348 76.4 153 21 348 834 1372.1 2044 366",
  "slider alone unknown 1280": "477 326 162.8 153 477 326 1050 2236.1 1923 366",
  "slider alone unknown 390": "21 348 76.4 153 21 348 834 1372.1 2044 366",
  "slider row absent 1280": "477 151 0 153 477 151 230 608 960.5 366",
  "slider row absent 390": "21 348 0 153 21 348 624 608 2044 366",
  "slider row center 1280": "529.5 46 0 153 477 151 545 608 383 366",
  "slider row center 390": "172 46 0 153 21 348 1530 608 383 366",
  "slider row end 1280": "582 46 0 153 477 151 1070 608 383 366",
  "slider row end 390": "323 46 0 153 21 348 3040 608 383 366",
  "slider row start 1280": "477 46 0 153 477 151 20 608 383 366",
  "slider row start 390": "21 46 0 153 21 348 20 608 383 366",
  "text Alignment Centre 1280": "477 276.8 162.8 41 477 326 234.6 333.6 394.1 66",
  "text Alignment Centre 390": "21 276.8 76.4 41 21 348 182.6 160.8 394.1 66",
  "text Alignment Inherit 1280": "477 276.8 162.8 41 477 326 234.6 333.6 394.1 66",
  "text Alignment Inherit 390": "21 276.8 76.4 41 21 348 182.6 160.8 394.1 66",
  "text Alignment Justify 1280": "477 276.8 162.8 41 477 326 234.6 333.6 394.1 66",
  "text Alignment Justify 390": "21 276.8 76.4 41 21 348 182.6 160.8 394.1 66",
  "text Alignment Left 1280": "477 276.8 162.8 41 477 326 234.6 333.6 394.1 66",
  "text Alignment Left 390": "21 276.8 76.4 41 21 348 182.6 160.8 394.1 66",
  "text Alignment Right 1280": "477 276.8 162.8 41 477 326 234.6 333.6 394.1 66",
  "text Alignment Right 390": "21 276.8 76.4 41 21 348 182.6 160.8 394.1 66",
  "tick-box alone absent 1280": "477 326 153.8 20 477 326 212 619.3 690 72",
  "tick-box alone absent 390": "21 348 73.4 20 21 348 108 297.6 734 72",
  "tick-box alone center 1280": "477 326 153.8 20 477 326 212 619.3 690 72",
  "tick-box alone center 390": "21 348 73.4 20 21 348 108 297.6 734 72",
  "tick-box alone end 1280": "477 326 153.8 20 477 326 212 619.3 690 72",
  "tick-box alone end 390": "21 348 73.4 20 21 348 108 297.6 734 72",
  "tick-box alone start 1280": "477 326 153.8 20 477 326 212 619.3 690 72",
  "tick-box alone start 390": "21 348 73.4 20 21 348 108 297.6 734 72",
  "tick-box alone unknown 1280": "477 326 153.8 20 477 326 212 619.3 690 72",
  "tick-box alone unknown 390": "21 348 73.4 20 21 348 108 297.6 734 72",
  "tick-box row absent 1280": "477 151 0 20 477 151 24 4 340 72",
  "tick-box row absent 390": "21 348 0 20 21 348 24 4 734 72",
  "tick-box row center 1280": "477 151 0 20 477 151 24 4 340 72",
  "tick-box row center 390": "21 348 0 20 21 348 24 4 734 72",
  "tick-box row end 1280": "477 151 0 20 477 151 24 4 340 72",
  "tick-box row end 390": "21 348 0 20 21 348 24 4 734 72",
  "tick-box row start 1280": "477 151 0 20 477 151 24 4 340 72",
  "tick-box row start 390": "21 348 0 20 21 348 24 4 734 72",
  "trust alone absent 1280": "587 106 160.8 13 477 326 537 643.3 530 52",
  "trust alone absent 390": "142 106 76.4 13 21 348 466 305.6 552 52",
  "trust alone center 1280": "587 106 160.8 13 477 326 537 643.3 530 52",
  "trust alone center 390": "142 106 76.4 13 21 348 466 305.6 552 52",
  "trust alone end 1280": "587 106 160.8 13 477 326 537 643.3 530 52",
  "trust alone end 390": "142 106 76.4 13 21 348 466 305.6 552 52",
  "trust alone start 1280": "587 106 160.8 13 477 326 537 643.3 530 52",
  "trust alone start 390": "142 106 76.4 13 21 348 466 305.6 552 52",
  "trust alone unknown 1280": "587 106 160.8 13 477 326 537 643.3 530 52",
  "trust alone unknown 390": "142 106 76.4 13 21 348 466 305.6 552 52",
  "trust row absent 1280": "499.5 106 16 13 477 151 86.5 64 355 52",
  "trust row absent 390": "142 106 16 13 21 348 382 64 552 52",
  "trust row center 1280": "499.5 106 16 13 477 151 109 64 310 52",
  "trust row center 390": "142 106 16 13 21 348 503 64 310 52",
  "trust row end 1280": "522 106 16 13 477 151 199 64 310 52",
  "trust row end 390": "263 106 16 13 21 348 987 64 310 52",
  "trust row start 1280": "477 106 16 13 477 151 19 64 310 52",
  "trust row start 390": "21 106 16 13 21 348 19 64 310 52",
  "trust text alone absent 1280": "477 149 171.8 36 477 326 195 537.4 256 64",
  "trust text alone absent 390": "21 149 85.4 36 21 348 117 278.2 256 64",
  "trust text alone center 1280": "565.5 149 162.8 36 477 326 460.5 510.4 256 64",
  "trust text alone center 390": "120.5 149 76.4 36 21 348 415.5 251.2 256 64",
  "trust text alone end 1280": "654 149 162.8 36 477 326 726 510.4 256 64",
  "trust text alone end 390": "220 149 76.4 36 21 348 714 251.2 256 64",
  "trust text alone start 1280": "477 149 171.8 36 477 326 195 537.4 256 64",
  "trust text alone start 390": "21 149 85.4 36 21 348 117 278.2 256 64",
  "trust text row absent 1280": "494 115 0 36 494 117 54 22 258 64",
  "trust text row absent 390": "38 115 0 36 38 314 54 22 455 64",
  "trust text row center 1280": "478 149 0 36 477 151 57 22 256 64",
  "trust text row center 390": "120.5 149 0 36 21 348 352.5 22 256 64",
  "trust text row end 1280": "479 149 0 36 477 151 60 22 256 64",
  "trust text row end 390": "220 149 0 36 21 348 651 22 256 64",
  "trust text row start 1280": "477 149 0 36 477 151 54 22 256 64",
  "trust text row start 390": "21 149 0 36 21 348 54 22 256 64",
  "yes-no alone absent 1280": "560 160 153.8 264 477 326 762 1158.1 518 542",
  "yes-no alone absent 390": "115 160 73.4 252 21 348 687 732 518 530",
  "yes-no alone center 1280": "560 160 153.8 264 477 326 762 1158.1 518 542",
  "yes-no alone center 390": "115 160 73.4 252 21 348 687 732 518 530",
  "yes-no alone end 1280": "560 160 153.8 264 477 326 762 1158.1 518 542",
  "yes-no alone end 390": "115 160 73.4 252 21 348 687 732 518 530",
  "yes-no alone start 1280": "560 160 153.8 264 477 326 762 1158.1 518 542",
  "yes-no alone start 390": "115 160 73.4 252 21 348 687 732 518 530",
  "yes-no alone unknown 1280": "560 160 153.8 264 477 326 762 1158.1 518 542",
  "yes-no alone unknown 390": "115 160 73.4 252 21 348 687 732 518 530",
  "yes-no row absent 1280": "477 151 0 264 477 151 103 389 491 542",
  "yes-no row absent 390": "21 348 0 252 21 348 488 365 706 530",
  "yes-no row center 1280": "477 151 0 264 477 151 103 389 491 542",
  "yes-no row center 390": "21 348 0 252 21 348 488 365 706 530",
  "yes-no row end 1280": "477 151 0 264 477 151 103 389 491 542",
  "yes-no row end 390": "21 348 0 252 21 348 488 365 706 530",
  "yes-no row start 1280": "477 151 0 264 477 151 103 389 491 542",
  "yes-no row start 390": "21 348 0 252 21 348 488 365 706 530",
};
export const numbers = (s: Stand) => [s.part.x, s.part.w, s.part.y, s.part.h, s.place.x, s.place.w, ...s.sum].join(" ");
/** Decision 17: stored at a side and narrower than their place, these stood in the middle on the start version and are WANTED at their side now.
 *  A Headline has no own width in this table (its lines alone are narrower), so none of its lines is here: it stays as it was. */
export const AT_ITS_SIDE = new Set(["card alone", "yes-no alone"].flatMap(k => ["start", "end"].flatMap(a => WIDTHS.map(w => `${k} ${a} ${w}`)))
  .concat("card row start 390", "card row end 390"));
/** Prints the numbers; compares them where the table has them. */
export function before(say: ReturnType<typeof lines>, key: string, s: Stand) {
  process.stdout.write(`T338 | BEFORE | ${key} | ${numbers(s)} | ${show(s)}\n`);
  const was = BEFORE[key];
  if (was === undefined) return;
  const a = was.split(" ").map(Number), b = numbers(s).split(" ").map(Number);
  if (AT_ITS_SIDE.has(key)) {
    const side = / start /.test(key) ? "Left" : "Right";
    say.is(stands(s).includes(side), `stands at its side, ${key}`, side, show(s));
    say.is(near(a[1]!, b[1]!, 0.5) && near(a[3]!, b[3]!, 0.5), `as wide and high as on the start version, ${key}`, `${a[1]}x${a[3]}`, `${b[1]}x${b[3]}`);
    return;
  }
  say.is(a.length === b.length && a.every((n, i) => near(n, b[i]!, i < 6 ? 0.5 : 2)), "drawn as on the start version, " + key, was, numbers(s));
}
