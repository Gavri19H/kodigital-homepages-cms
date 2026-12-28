// Register another setting with table([{ task, name, slug, parts, run }]).
// One world per file. A row gets a clean section even when the previous row failed.
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, editSection, unfold } from "./t39-stage";
import { editor, text, visitor, type Page, type Frame } from "./t41-stage";
import { PARTS, phone, picsDir, world, type World, type Obj, type Tab } from "./dyn-t226-page";
import { answers, byName, check, line, pressAndHear, settle, toTop } from "./dyn-t247-pieces";

export const ONLY: string[] = [];
export const all = [...PARTS.map(e => e.slice(5)), "car","contact","sticky","create-account","answer-toast","popup","exit-offer"];
export const special = ["create-account","answer-toast","popup","exit-offer"];
export const windowPart = (part: string) => part === "popup" || part === "exit-offer";
const carrier = (part: string) => "part-" + (part === "popup" ? "defaults" : part === "exit-offer" ? "answers-table" : part);
export interface Setting {
  task: string; name: string; slug: string; parts: string[]; absent?: string[];
  prepare?: (part: string, body: Obj) => void;
  run: (row: Row) => Promise<void>;
}
export type Box = { x: number; y: number; w: number; h: number };
export type View = { part: Box; above: Box; below: Box; front: boolean; inside: Box[] };
export type Scene = Record<string, View>;
const own = (id: string) => `[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`;

async function setup(w: World, part: string) {
  const { s } = w, one = w.parts.get(carrier(part))!;
  const quote = new URL(one.edit).searchParams.get("quote_id")!;
  let id = one.edit.split("/sections/")[1]!.split("/")[0]!;
  if (windowPart(part)) {
    const where = id;
    id = (s.db.prepare("SELECT public_id FROM leadgen_sections WHERE section_name = ?").get("All parts: part-" + part) as Obj).public_id;
    await s.send("PUT", "/dyn/l7/settings?quote=" + quote, { rules: [{ id: "part-" + part, popup: id, trigger: { kind: "leave" }, where: [where], shape: "sheet_card", panel: "button_primary_bg" }] });
  }
  const path = "/sections/" + id;
  const read = async () => {
    const { content_json, dyn } = await s.send("GET", path);
    return { content_json, ...(dyn ? { dyn } : {}) } as Obj;
  };
  const clean = await read(), cs: Obj[] = clean.content_json.components, c = cs[1]!;
  if (!special.includes(part)) {
    // Keep a width on the slot. Otherwise the first nudge creates a wrapper,
    // changing the collapsed margins of an unrelated heading.
    c.layout = {width:"m"};
    delete c.design_overrides;
    const d = c.props?.dyn;
    if (d) {
      for (const key of ["pull_up","spacing","motion","limit","text_motion","count_up"]) delete d[key];
      if (part!=="sticky") delete d.stick;
      if (!Object.keys(d).length) delete c.props.dyn;
    }
    if (["checkout","addon-offer","plan-cards","button","loading-steps","story"].includes(part)) cs.splice(2,0,text("after_part","After"));
  }
  if (cs[0]?.props?.dyn?.motion) delete cs[0]!.props;
  if (clean.dyn) for (const group of Object.values(clean.dyn) as Obj[])
    for (const key of ["nudge","pull_up","space","space_above_below","side_by_side","enter","start","delay_s","loop","appear","leave"]) delete group[key];
  return { ...one, edit: editSection(id, quote), read, clean, path, id, q: c.question_id as string };
}
type Fixture = Awaited<ReturnType<typeof setup>>;

export class Row {
  constructor(readonly w: World, readonly part: string, readonly setting: Setting, readonly f: Fixture, readonly p: Tab) {}
  get section() { return this.f.path; }
  get size() { return this.p.viewportSize()!.width; }
  get controlId() {
    const group = "address amount button car choice date dropdown email free-text loading-steps multi-select name number phone picture-answers reviews slider yes-no zip".split(" ").includes(this.part) ? "more-style" : "more-placement";
    return `part-${this.part}/style/${group}/${this.setting.slug}`;
  }
  get control() { return this.p.locator(`[data-insp-control="${this.controlId}"]`).filter({ visible: true }); }
  get saveButton() { return this.p.locator("#lg-section-save"); }
  mine = (method: string, path: string) => method === "PATCH" && path === API + this.section;
  replies!: Awaited<ReturnType<typeof answers>>;
  async seed(body: Obj) { await this.w.s.send("PATCH", this.section, body); }
  async start() {
    const body = structuredClone(this.f.clean);
    this.setting.prepare?.(this.part, body);
    await this.seed(body);
    this.replies = await answers(this.w.s, this.p, this.mine);
    this.p.setDefaultTimeout(9000);
    this.p.setDefaultNavigationTimeout(25000);
    await this.p.goto(this.f.edit, { waitUntil:"domcontentloaded" });
    await this.open();
  }
  async open(): Promise<void> {
    const { p, part, f } = this;
    await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" });
    await settle(p);
    const row = p.locator(`[data-outline-qid="${f.q}"] [data-outline-row]`).first();
    const view = p.locator(`[data-outline-view="part-${part}"]`).first();
    const entry = p.locator(`[data-insp-entry="part-${part}"]`).filter({ visible: true }).first();
    for (let i=0; i<6 && !await entry.isVisible(); i++) {
      const target = await view.count() ? view : row;
      if (await target.count()) await target.evaluate((e: any) => e.click());
      await p.waitForTimeout(150);
    }
    check(await entry.isVisible(), "expected part-" + part + " inspector", await p.locator("[data-insp-entry]").filter({visible:true}).evaluateAll((es:any[])=>es.map(e=>e.getAttribute("data-insp-entry"))));
    const style = entry.locator('[data-insp-tab-btn="Style"]').first();
    if (await style.getAttribute("aria-selected") !== "true") await style.click();
    await settle(p);
    const attr = `[data-insp-control="${this.controlId}"]`;
    if (part==="answer-toast" && !this.inlineSet) {
      const inline = entry.locator('select[aria-label="Position"]').first();
      const key=await inline.evaluate((e:any)=>e.closest("[data-insp-control]").dataset.inspControl);
      await unfold(p,key);
      this.inlineSet=true;
      if (await inline.inputValue()!=="Under the answers") {
        await inline.selectOption({label:"Under the answers"});
        await settle(p);
        await this.save(false);
        return this.open();
      }
    }
    if (this.setting.absent?.includes(part)) {
      const more = entry.locator("summary").filter({visible:true,hasText:/^\s*More\b/}).last();
      if (await more.isVisible() && !await more.locator("..").evaluate((e:any)=>e.hasAttribute("open"))) await more.click();
      await settle(p);
    } else if (await entry.locator(attr).count()) {
      await unfold(p, this.controlId);
    }
  }
  async reload() { await this.p.reload({waitUntil:"domcontentloaded"}); await this.open(); }
  async press(name: string) {
    const b = await byName(this.control, name);
    await b.click(); await settle(this.p);
  }
  inlineSet = false;
  async save(reopen = true) {
    const n = this.replies.asked.length;
    const error = await pressAndHear(this.p, this.saveButton, this.mine, line(this.p,"Saved."));
    const sent = this.replies.asked.slice(n);
    check(!error && sent.length === 1 && sent[0]!.status === 200, "one confirmed Save", { error, sent });
    const data = await this.f.read();
    if (reopen && !await this.control.count()) await this.open();
    return data;
  }
  visitors = new Map<number, Tab>();
  async visit(width: number) {
    const reuse = !special.includes(this.part);
    let v = this.visitors.get(width);
    if (!v) {
      v = await visitor(this.w.s, this.f.slug, width, { still: true });
      if (reuse) this.visitors.set(width,v);
    } else {
      await v.reload({waitUntil:"domcontentloaded"});
      await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    }
    try {
      v.setDefaultTimeout(3500);
      if (windowPart(this.part)) {
        await v.mouse.move(100, 100);
        await v.mouse.move(100, -5);
        await v.evaluate('document.dispatchEvent(new MouseEvent("mouseout",{clientY:-1,bubbles:true}))');
        await v.waitForTimeout(400);
      }
      if (this.part === "answer-toast") {
        await v.getByText("1 m",{exact:true}).filter({visible:true}).first().click();
        await v.waitForTimeout(200);
      }
      return await this.measure(v, "visitor " + width);
    } finally { if (!reuse) await v.context().close(); }
  }
  async canvas(width: number) {
    const { p } = this, desktop = width === 1280;
    if (this.size!==width) await p.setViewportSize({width,height:desktop?900:844});
    const which = p.locator(`[data-canvas-switch="${desktop ? "desktop" : "mobile"}"]`).first();
    await which.evaluate((e: any) => e.click());
    await p.waitForFunction(({ phone, desktop, ready }) => {
      const win = (globalThis as any).document.querySelector(phone)?.contentWindow;
      return win && (win.innerWidth >= 900) === desktop && !!win.document.querySelector(ready);
    }, { phone, desktop, ready: own(this.f.q) });
    const frame = await (await p.locator(phone).elementHandle())!.contentFrame();
    check(frame, "canvas frame", frame);
    const view = await this.measure(frame, "canvas " + width);
    if (this.picture && picsDir()) await p.screenshot({path:picsDir()+"/"+this.setting.task+"-"+this.part+"-"+width+".png"});
    return view;
  }
  async measure(page: Page | Frame, where: string): Promise<View> {
    const { part, f } = this;
    const ids = f.clean.content_json.components.map((c: Obj) => c.question_id) as string[];
    await toTop(page.locator(own(f.q)).first());
    await page.evaluate(`(async()=>{await document.fonts.ready;
      for (const a of document.getAnimations()) if (isFinite(a.effect.getComputedTiming().endTime)) a.finish();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`);
    const seen = await page.evaluate(({part, ids, popup}) => {
      const w = globalThis as any, d = w.document;
      const visible = (e: any) => e?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height;
      const find = (css: string) => [...d.querySelectorAll(css)].find(visible);
      const els = ids.map(find);
      let [above, target, below] = els;
      if (popup) {
        target = above?.closest(".lg-question-card");
        const dialog = target?.closest('[role="dialog"]');
        if (dialog) {
          while (target.parentElement !== dialog) target=target.parentElement;
        }
      }
      if (part === "create-account") below = els.at(-1);
      if (part === "answer-toast") { above = target; target = find('[data-lg-answer-toast],.lg-answer-toast,[role=status], [data-toast]'); }
      const rect = (e: any) => {
        if (!visible(e)) return null;
        const {x,y,width:w,height:h} = e.getBoundingClientRect();
        return {x,y,w,h};
      };
      const a = rect(above), b = rect(target), c = rect(below);
      // Hit test the shared strip where a lift puts the part over the preceding box.
      const strip = a && b ? Math.min(a.y+a.h,b.y+b.h)-b.y : 0;
      const x = b && b.x+b.w/2, y = b && b.y+(strip>=1 && !popup ? strip/2 : Math.min(2,b.h/2));
      const hits = b ? d.elementsFromPoint(x,y) : [];
      const front = hits.find((e:any)=>target.contains(e)||above?.contains(e));
      return { part:b, above:a, below:c, front:!!front && target.contains(front), inside:els.map(rect).filter(Boolean), text:d.body.innerText.slice(0,300) };
    }, {part,ids:ids.map(own),popup:windowPart(part)});
    const {text, ...view} = seen;
    check(view.part && view.above && view.below, where + " wanted boxes of part and both neighbours", {view,text});
    return view as View;
  }
  picture = false;
  async canvases(): Promise<Scene> {
    return {"canvas 390":await this.canvas(390),"canvas 1280":await this.canvas(1280)};
  }
  async scene(picture = false): Promise<Scene> {
    this.picture = picture;
    const [a,b,c] = await Promise.all([this.visit(390), this.visit(1280), this.canvases()]);
    this.picture = false;
    return {"visitor 390":a,"visitor 1280":b,...c};
  }
}

export const shard = { index: 0 };
export function table(settings: Setting[], pieces = 1) {
  const parts = all.filter((part,i) => i%pieces===shard.index && (!ONLY.length || ONLY.includes(part)) && settings.some(s=>s.parts.includes(part)));
  let w: World;
  const fixtures = new Map<string, Promise<Fixture>>();
  beforeAll(async () => { w = await world(parts.map(carrier)); }, 90000);
  afterAll(async () => { await w?.close(); }, 30000);
  for (const setting of settings) {
    const enabled = parts.filter(k=>setting.parts.includes(k));
    // At most two editors per browser, each with two private visitor tabs.
    for (let i=0; i<enabled.length; i+=2) describe(setting.name+" "+(i/2+1), () => {
      for (const part of enabled.slice(i,i+2)) register(setting,part);
    });
  }
  function register(setting:Setting,part:string) {
    const title = setting.task + " part-" + part + " " + setting.name;
    it.concurrent(title, async () => {
      if (!fixtures.has(part)) fixtures.set(part, setup(w, part));
      const f = await fixtures.get(part)!;
      const p = await editor(w.s, 1280), row = new Row(w,part,setting,f,p);
      try {
        await row.start();
        await setting.run(row);
      } catch (e) {
        if (picsDir()) await p.screenshot({path:picsDir()+"/"+setting.task+"-"+part+".png"});
        throw new Error(title + " editor " + row.size + ": " + String(e));
      } finally { await Promise.all([p,...row.visitors.values()].map(v=>v.context().close())); }
    }, 110000);
  }
}
