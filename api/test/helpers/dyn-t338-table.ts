// T338: Alignment of the fourteen parts. Addresses, finders and where a part stands. The stage and the Row are T309's.
import { byName, settle, toTop } from "./dyn-t247-pieces";
import { Row, setup, type Setting } from "./dyn-t309-table";
import { editor, type Frame, type Page } from "./t41-stage";
import { phone, type Obj, type World } from "./dyn-t226-page";

/** n = the case T338.1-n. at = the address in the list of rows. offers = the choices the case names; none named: those the panel offers. */
export interface Part { n: number; part: string; at: string; offers?: string[]; content?: boolean }
const LCR = ["Left", "Centre", "Right"];
export const PARTS: Part[] = [
  { n: 1, part: "card", at: "more-placement/alignment" },
  { n: 2, part: "choice", at: "more-style/alignment" },
  { n: 3, part: "dropdown", at: "more-style/alignment" },
  { n: 4, part: "headline", at: "alignment", offers: LCR },
  { n: 5, part: "headline", at: "alignment", offers: LCR },
  { n: 6, part: "highlight", at: "alignment", offers: LCR },
  { n: 7, part: "multi-select", at: "more-style/alignment" },
  { n: 8, part: "number", at: "more-style/alignment" },
  { n: 9, part: "picture", at: "alignment", offers: ["Auto", ...LCR] },
  { n: 10, part: "picture-answers", at: "more-style/alignment" },
  { n: 11, part: "slider", at: "alignment", offers: LCR },
  { n: 12, part: "tick-box", at: "alignment", offers: LCR },
  { n: 13, part: "trust", at: "alignment", offers: ["Left", "Centre"], content: true },
  { n: 14, part: "yes-no", at: "alignment", offers: LCR },
];
export const TOKEN: Record<string, string> = { Left: "start", Centre: "center", Right: "end" };
export const own = (q: string) => `[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`;
const setting: Setting = { task: "T338.1", name: "Alignment", slug: "alignment", parts: PARTS.map(p => p.part), run: async () => {},
  absent: PARTS.map(p => p.part), // T309's own way to a fold is not used: show() below opens the folds
  prepare: (part, body) => {
    const c = body.content_json.components[1];
    delete c.layout; delete c.look;
    if (part === "picture") delete c.props.dyn; // the sample reaches the card's edges: a plain picture has a place to stand in
  } };

export class AlignRow extends Row {
  one!: Part;
  override get controlId() { return `part-${this.part}/style/${this.one.at}`; }
  /** A control of this part's open panel; its closed folds are opened by their heads, the outer one first. */
  at(id: string) { return this.p.locator(`[data-insp-entry="part-${this.part}"]`).filter({ visible: true }).first().locator(`[data-insp-control="${id}"]`); }
  async show(id: string): Promise<boolean> {
    const all = this.at(id), seen = all.filter({ visible: true });
    for (let i = 0; i < 5 && !await seen.count() && await all.count(); i++) {
      const heads = all.first().locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
      if (!await heads.count()) break;
      await heads.first().click();
      await settle(this.p);
    }
    return await seen.count() === 1;
  }
  /** The Alignment a person sees: the one at the listed address, or the newer panel's own row that stands in its stead. */
  seenAt = "";
  override get control() { return this.seenAt === "look" ? this.look("place.align") : this.at(this.controlId).filter({ visible: true }); }
  look(key: string) { return this.p.locator(`[data-insp-entry="part-${this.part}"]`).filter({ visible: true }).first().locator(`[data-look-key="${key}"]`).filter({ visible: true }).first(); }
  async fold(name: string) {
    const head = this.p.locator(`[data-insp-entry="part-${this.part}"] summary`).filter({ visible: true, hasText: new RegExp("^\\s*" + name) }).first();
    if (await head.count() && !await head.evaluate((e: any) => e.parentElement.open)) { await head.click(); await settle(this.p); }
  }
  override async open() {
    this.seenAt = "";
    await super.open();
    if (await this.show(this.controlId)) { this.seenAt = "list"; return; }
    await this.fold("Position");
    if (await this.look("place.align").count()) this.seenAt = "look";
  }
  /** What the panel offers, and what stands picked. */
  async offers(): Promise<string[]> {
    if (!this.seenAt) return [];
    const list = this.control.locator("select").filter({ visible: true });
    return (await list.count() ? await list.first().locator("option").allInnerTexts() : await this.control.locator("[data-insp-option]").filter({ visible: true }).allInnerTexts()).map(t => t.trim());
  }
  async picked(): Promise<string[]> {
    if (!this.seenAt) return [];
    const list = this.control.locator("select").filter({ visible: true });
    if (await list.count()) return [await list.first().evaluate((e: any) => e.selectedOptions[0]?.text.trim() ?? "")].filter(t => Object.keys(TOKEN).includes(t) || t === "Auto");
    return (await this.control.locator('[aria-pressed="true"],[aria-checked="true"]').filter({ visible: true }).allInnerTexts()).map(t => t.trim());
  }
  async pick(name: string) {
    const list = this.control.locator("select").filter({ visible: true });
    if (await list.count()) await list.first().selectOption({ label: name });
    else await (await byName(this.control, name, "[data-insp-option]")).click();
    await settle(this.p);
  }
  /** Narrower through the part's own Width. Returns the words of what was done, "" when the panel has no Width. */
  async narrow(): Promise<string> {
    const id = `part-${this.part}/style/width`;
    let done = "";
    if (await this.show(id)) { await (await byName(this.at(id).filter({ visible: true }), "Small", "[data-insp-option], button, [role=button], label")).click(); done = "Width Small"; }
    else {
      await this.fold("Size");
      const row = this.look("size.width"), box = row.locator("input:not([type=hidden]):not([type=checkbox]):not([type=radio])").filter({ visible: true }).first();
      if (await row.count() && await box.count()) { await box.fill("200"); await box.press("Tab"); done = "Width 200"; }
      else if (await row.count() && await row.getByText("Small", { exact: true }).filter({ visible: true }).count()) { await row.getByText("Small", { exact: true }).filter({ visible: true }).first().click(); done = "Width Small"; }
    }
    if (!done) return "";
    await settle(this.p);
    await this.save(false);
    await this.reload();
    return done;
  }
  async step(way: "undo" | "redo"): Promise<string> {
    const b = this.p.locator(`[data-studio-act="${way}"]`).filter({ visible: true }).first();
    if (!await b.count()) return "no button in sight";
    if (await b.isDisabled()) return "its button is grey";
    await b.click(); await settle(this.p);
    if (!this.seenAt || !await this.control.count()) await this.open();
    return "";
  }
  /** Straight into the section, as an older version left it: a Save would refuse an unknown value. */
  put(body: Obj) { this.w.s.db.prepare("UPDATE leadgen_sections SET content_json=?,dyn_json=? WHERE public_id=?").run(JSON.stringify(body.content_json), JSON.stringify(body.dyn ?? {}), this.f.id); }
  async stands(where: "canvas" | "visitor", width: number): Promise<Place> {
    let at: Page | Frame;
    if (where === "visitor") { await this.visit(width); at = this.visitors.get(width)!; }
    else { await this.canvas(width); at = (await (await this.p.locator(phone).elementHandle())!.contentFrame())!; }
    return place(at, this.f.q, !!this.one.content);
  }
}
/** left, right = the free room beside the part, in px. w = its width, of = the width of its place. */
export interface Place { left: number; right: number; w: number; of: number }
/** The part's outer box in its place: the inside of the nearest box around it that is wider, at most the card. content: what stands in the part, in the part. */
export async function place(at: Page | Frame, q: string, content: boolean): Promise<Place> {
  await toTop(at.locator(own(q)).first());
  return at.evaluate(({ css, content }) => {
    const g = globalThis as any, sees = (e: any) => e.checkVisibility({ checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0;
    const e = [...g.document.querySelectorAll(css)].find(sees) as any;
    if (!e) throw new Error("the part is not drawn");
    const inside = (b: any) => { const r = b.getBoundingClientRect(), c = g.getComputedStyle(b), n = parseFloat;
      return { l: r.left + n(c.borderLeftWidth) + n(c.paddingLeft), r: r.right - n(c.borderRightWidth) - n(c.paddingRight) }; };
    let box = e.getBoundingClientRect(), l = box.left, r = box.right, around: { l: number; r: number };
    if (content) {
      const kids = [...e.children].filter(sees).map((k: any) => k.getBoundingClientRect());
      l = Math.min(...kids.map((k: any) => k.left)); r = Math.max(...kids.map((k: any) => k.right)); around = inside(e);
    } else {
      let a = e.parentElement; around = inside(a);
      while (around.r - around.l <= r - l + 1 && !a.matches(".lg-question-card") && a.parentElement) { a = a.parentElement; around = inside(a); }
    }
    const round = (n: number) => Math.round(n * 10) / 10;
    return { left: round(l - around.l), right: round(around.r - r), w: round(r - l), of: round(around.r - around.l) };
  }, { css: own(q), content });
}
/** Which side the numbers say. No room: "no room". */
export function side(p: Place): string {
  if (p.left + p.right <= 2) return "no room";
  return Math.abs(p.left - p.right) <= 1 ? "Centre" : Math.abs(p.left) <= 1 ? "Left" : Math.abs(p.right) <= 1 ? "Right" : "between";
}
/** Every stored leaf by its path; empty objects count as nothing. */
export function leaves(o: unknown, at = "", out: Record<string, string> = {}): Record<string, string> {
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) leaves(v, at ? at + "." + k : k, out);
  else if (o !== undefined && o !== null) out[at] = JSON.stringify(o);
  return out;
}
/** What the store holds otherwise than before, as "path: before > now". */
export function changed(before: Obj, now: Obj): string[] {
  const a = leaves(before), b = leaves(now);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]).map(k => `${k.replace("content_json.components.1.", "")}: ${a[k] ?? "nothing"} > ${b[k] ?? "nothing"}`);
}
export async function openRow(w: World, one: Part, align?: string): Promise<AlignRow> {
  const from: Setting = { ...setting, prepare: (part, body) => { setting.prepare!(part, body); if (align) body.content_json.components[1].layout = { align }; } };
  const r = new AlignRow(w, one.part, from, await setup(w, one.part), await editor(w.s, 1280));
  r.one = one;
  try { await r.start(); return r; } catch (e) { await closeRow(r); throw e; }
}
export const closeRow = (r: AlignRow) => Promise.all([r.p, ...r.visitors.values()].map(p => p.context().close()));
