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
    // A badge that is a text has 'Alignment'; the bar of badges has none (spec/content/part-trust.ts:8, 70).
    if (part === "trust") { c.type = "TextBlock"; c.props = { role: "secure_badge", text: "Secure and private" }; }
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
  /** The newer panel's row is a select (the page renames start, center, end to Left, Centre, Right); where its words fit, the page draws a bar of buttons in its stead (inspector/layout.ts:305). */
  static CHOICE = "[data-choice-bar] button, [data-insp-option]";
  get list() { return this.control.locator("select").filter({ visible: true }); }
  /** What the panel offers, and what stands picked ('Not set' and the like: nothing). */
  async offers(): Promise<string[]> {
    if (!this.seenAt) return [];
    const list = this.list;
    return (await list.count() ? await list.first().evaluate((e: any) => [...e.options].map((o: any) => o.text)) : await this.control.locator(AlignRow.CHOICE).filter({ visible: true }).allInnerTexts()).map(t => t.trim());
  }
  async picked(): Promise<string[]> {
    if (!this.seenAt) return [];
    const list = this.list;
    const names = await list.count() ? [await list.first().evaluate((e: any) => e.selectedOptions[0]?.text ?? "") as string]
      : await this.control.locator(AlignRow.CHOICE).and(this.p.locator('[aria-pressed="true"],[aria-checked="true"]')).filter({ visible: true }).allInnerTexts();
    return names.map(t => t.trim()).filter(t => t !== "Not set");
  }
  async pick(name: string) {
    const list = this.list;
    if (await list.count()) await list.first().selectOption({ label: name });
    else await (await byName(this.control, name, AlignRow.CHOICE)).click();
    await settle(this.p);
  }
  /** Per width: the box that the part's Width made narrower, and where it stood before that. */
  aim: Record<number, Aim> = {};
  /** Narrower through the part's own Width. Returns the words of what was done, "" when the panel has no Width. */
  async narrow(): Promise<string> {
    const old = await this.f.read(), before: Record<number, Box[]> = {};
    for (const w of [390, 1280]) before[w] = await boxes(await this.frame("canvas", w), this.f.q);
    let done = "";
    // On a Highlight the row 'Width' is width-in-its-row (looks-copy/part-panel.ts:96, 107).
    for (const id of ["width", "more-placement/width-in-its-row", "more-style/width-in-its-row"].map(x => `part-${this.part}/style/${x}`)) {
      if (!await this.show(id)) continue;
      const row = this.at(id).filter({ visible: true }), list = row.locator("select").filter({ visible: true }).first();
      const small = row.locator("[data-insp-option], button, [role=button], label").filter({ visible: true, hasText: /^\s*(Small|Narrow|S|1\/3|Third)\s*$/ }).first();
      if (await (await list.count() ? list : small).isDisabled()) continue;
      if (await list.count()) { await list.selectOption({ label: "Small" }); done = "Width Small, from the list"; }
      else if (await small.count()) { done = "Width " + (await small.innerText()).trim(); await small.click(); }
      else throw new Error(`TEST GAP: the Width ${id} has no Small: ${(await row.innerText()).replace(/\s+/g, " ").slice(0, 200)}`);
      break;
    }
    if (!done) {
      await this.fold("Size");
      const row = this.look("size.width"), box = row.locator("input:not([type=hidden]):not([type=checkbox]):not([type=radio])").filter({ visible: true }).first();
      if (await row.count() && await box.count()) { await box.fill("200"); await box.press("Tab"); done = "Width 200"; }
    }
    if (!done) return "";
    await settle(this.p);
    const now = await this.save(false);
    await this.reload();
    const words: string[] = [];
    for (const w of [390, 1280]) {
      const after = await boxes(await this.frame("canvas", w), this.f.q);
      const now = after.find(b => before[w]!.some(x => x.key === b.key && x.r - x.l > b.r - b.l + 1));
      const was = now && before[w]!.find(x => x.key === now.key);
      if (now) this.aim[w] = { key: now.key, was };
      words.push(now ? `${w}: ${now.key} from ${Math.round(was!.r - was!.l)} to ${Math.round(now.r - now.l)}` : `${w}: NOTHING GOT NARROWER, ${after[0]!.key} is ${Math.round(after[0]!.r - after[0]!.l)} before and after`);
    }
    return `${done} (${words.join("; ")}) | stored ${changed(old, now).join(", ").slice(0, 300)}`;
  }
  /** The menu that holds this button, opened by what a person presses for it: "" when it is in sight then. */
  async openMenu(way: "undo" | "redo"): Promise<string> {
    const all = this.p.locator(`[data-studio-act="${way}"]`);
    for (const b of await all.all()) {
      const opener = await b.evaluateHandle((b: any) => {
        for (let e = b.parentElement; e; e = e.parentElement) {
          const at = e.tagName === "DETAILS" ? !e.open && e.querySelector(":scope > summary")
            : !e.checkVisibility() && (e.id && b.ownerDocument.querySelector(`[aria-controls="${e.id}"],[popovertarget="${e.id}"]`) || e.previousElementSibling?.matches("button") && e.previousElementSibling);
          if (at && at.checkVisibility()) return at;
        }
        return null;
      });
      const at = opener.asElement();
      if (!at) continue;
      await at.click(); await settle(this.p);
      if (await b.isVisible()) return "";
    }
    return "no button in sight, no menu that shows it";
  }
  /** Undo or Redo as a person does it: the button in sight, else the menu's line, else the keys. "" when it was done; else why not. */
  async step(way: "undo" | "redo"): Promise<string> {
    const b = this.p.locator(`[data-studio-act="${way}"]`).filter({ visible: true }).first();
    const back = async () => { if (!this.seenAt || !await this.control.count()) await this.open(); };
    const state = async () => { await back(); return JSON.stringify([await this.picked(), await this.saveButton.isDisabled()]); };
    const did = (how: string) => void process.stdout.write(`T338 | ${this.part} | ${way} through ${how}\n`);
    const was = await state(), inSight = await b.count() > 0;
    let no = inSight ? "" : await this.openMenu(way);
    if (!no && await b.isDisabled()) no = "its button is grey";
    if (!no) { await b.click(); await settle(this.p); await back(); did(inSight ? "the button in sight" : "the menu's line"); return ""; }
    // The keys, with the keyboard's place outside every box and list.
    await this.p.evaluate(() => (globalThis as any).document.activeElement?.blur());
    const keys = way === "undo" ? "Control+z" : "Control+Shift+z";
    await this.p.keyboard.press(keys); await settle(this.p);
    for (const end = Date.now() + 3000; Date.now() < end; await this.p.waitForTimeout(200)) if (await state() !== was) { did(`the keys ${keys} (${no})`); return ""; }
    return `${no}; ${keys} changed nothing`;
  }
  /** Straight into the section, as an older version left it: a Save would refuse an unknown value. */
  put(body: Obj) { this.w.s.db.prepare("UPDATE leadgen_sections SET content_json=?,dyn_json=? WHERE public_id=?").run(JSON.stringify(body.content_json), JSON.stringify(body.dyn ?? {}), this.f.id); }
  async frame(where: "canvas" | "visitor", width: number): Promise<Page | Frame> {
    if (where === "visitor") { await this.visit(width); return this.visitors.get(width)!; }
    await this.canvas(width);
    return (await (await this.p.locator(phone).elementHandle())!.contentFrame())!;
  }
  async stands(where: "canvas" | "visitor", width: number): Promise<Place> {
    return place(await this.frame(where, width), this.f.q, !!this.one.content, this.aim[width]);
  }
}
/** A box in the part (the part itself first): its name is its tag, first class and number. l, r are counted from the card's left edge; card = the card's width. */
export interface Box { key: string; l: number; r: number; card: number }
export interface Aim { key: string; was?: Box }
/** left, right = the free room beside the part, in px. w = its width, of = the width of its place, by = what the place was taken from. */
export interface Place { left: number; right: number; w: number; of: number; by: string }
const FIND = `(css)=>{const D=document,sees=e=>e.checkVisibility({checkVisibilityCSS:true})&&e.getBoundingClientRect().width>0,own=[...D.querySelectorAll(css)].find(sees);
  if(!own)throw new Error("the part is not drawn");
  const card=own.closest(".lg-question-card")||D.body,C=card.getBoundingClientRect(),many={},all=[own,...own.querySelectorAll("*")].map(e=>{
    const c=[...e.classList].find(x=>!x.startsWith("studio-")),tag=e.tagName.toLowerCase()+(c?"."+c:""),n=many[tag]=(many[tag]??-1)+1;return{e,key:tag+"#"+n}}).filter(x=>sees(x.e));
  return{own,card,C,all}}`;
export async function boxes(at: Page | Frame, q: string): Promise<Box[]> {
  return await at.evaluate(`(()=>{const{C,all}=(${FIND})(${JSON.stringify(own(q))});return all.map(({e,key})=>{const b=e.getBoundingClientRect();return{key,l:b.left-C.left,r:b.right-C.left,card:C.width}})})()`) as Box[];
}
/** Measured is the box that the part's Width made narrower (aim), else the part's own box.
 *  Its place: where the same box stood at full width; was that not full, or wider than the card's inside, then the inside of the nearest wider box around it, at most the card.
 *  content: the words and pictures of the part, in the nearest wider box around them. */
export async function place(at: Page | Frame, q: string, content: boolean, aim?: Aim): Promise<Place> {
  await toTop(at.locator(own(q)).first());
  return await at.evaluate(`(()=>{const{own,card,C,all}=(${FIND})(${JSON.stringify(own(q))}),aim=${JSON.stringify(aim ?? null)},content=${content};
    const inside=b=>{const r=b.getBoundingClientRect(),c=getComputedStyle(b),n=parseFloat;return{l:r.left+n(c.borderLeftWidth)+n(c.paddingLeft)-C.left,r:r.right-n(c.borderRightWidth)-n(c.paddingRight)-C.left}};
    const around=(a,l,r)=>{let i=inside(a);while(i.r-i.l<=r-l+1&&a!==card&&a.parentElement){a=a.parentElement;i=inside(a)}return{a,...i}};
    const name=a=>a.tagName.toLowerCase()+(a.classList[0]?"."+a.classList[0]:"");
    const e=aim?all.find(x=>x.key===aim.key)?.e:own;
    if(!e)throw new Error("TEST GAP: the narrower box "+aim.key+" is not drawn any more");
    let b=e.getBoundingClientRect(),l=b.left-C.left,r=b.right-C.left,P,by;
    if(content){
      const R=[];const T=document.createTreeWalker(own,4);
      for(let t;t=T.nextNode();)if(t.data.trim()){const g=document.createRange();g.selectNodeContents(t);R.push(...g.getClientRects())}
      for(const m of own.querySelectorAll("svg,img"))R.push(m.getBoundingClientRect());
      const S=R.filter(x=>x.width>0);if(!S.length)throw new Error("nothing stands in the part");
      const cl=Math.min(...S.map(x=>x.left))-C.left,cr=Math.max(...S.map(x=>x.right))-C.left,i=inside(own);
      // A badge drawn as tight as its words moves itself; a wide one lines up its words.
      if(i.r-i.l>cr-cl+2){l=cl;r=cr;P=i;by="the words, in "+name(own)}
      else{P=around(own.parentElement,l,r);by="the badge, tight around its words, in "+name(P.a)}
    }else{
      const top=inside(card),w=aim&&aim.was;P=around(e.parentElement,l,r);by=(aim?aim.key:name(e))+", in "+name(P.a);
      if(w&&Math.abs(w.card-C.width)<=1&&w.r-w.l>r-l+1&&w.l>=top.l-1&&w.r<=top.r+1&&w.r-w.l>=P.r-P.l-1){P={l:w.l,r:w.r};by=aim.key+", in its own full width"}
    }
    const n=x=>Math.round(x*10)/10;
    return{left:n(l-P.l),right:n(P.r-r),w:n(r-l),of:n(P.r-P.l),by}})()`) as Place;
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
/** Every place where the part's alignment is stored: layout.align, or place.align of its look (any element, any width). */
export function aligns(body: Obj, base: Obj = {}): Record<string, string> {
  const old = leaves(base); // a place.align the sample came with and nobody touched is not this choice
  return Object.fromEntries(Object.entries(leaves(body)).filter(([k]) => /(^|\.)components\.1\.layout\.align$|(^|\.)place\.align(@\w+)?$/.test(k) && (/layout\.align$/.test(k) || old[k] !== leaves(body)[k]) && !/components\.(0|[2-9])\./.test(k)).map(([k, v]) => [k.replace("content_json.components.1.", ""), v]));
}
/** The whole layout, size and look of the part as stored. */
export function holds(body: Obj): string {
  const seen = Object.entries(leaves(body)).filter(([k]) => /components\.1\.(layout|design_overrides|look)\b|^(content_json\.)?(dyn|look)\b/.test(k) || /components\.1\..*(place|size)\./.test(k));
  return "{" + seen.map(([k, v]) => k.replace("content_json.components.1.", "") + ": " + v).join(", ").slice(0, 500) + "}";
}
export async function openRow(w: World, one: Part, align?: string): Promise<AlignRow> {
  const from: Setting = { ...setting, prepare: (part, body) => { setting.prepare!(part, body); if (align) body.content_json.components[1].layout = { align }; } };
  const r = new AlignRow(w, one.part, from, await setup(w, one.part), await editor(w.s, 1280));
  r.one = one;
  try { await r.start(); return r; } catch (e) { await closeRow(r); throw e; }
}
export const closeRow = (r: AlignRow) => Promise.all([r.p, ...r.visitors.values()].map(p => p.context().close()));
