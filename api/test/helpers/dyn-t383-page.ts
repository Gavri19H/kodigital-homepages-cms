import { isDeepStrictEqual as equal } from "node:util";
import { API } from "./t39-stage";
import { visitor } from "./t41-stage";
import { world, openEditor, quiet, reload, expandStyle, phone, N,
  type World, type One, type Tab, type Obj, type Ed } from "./dyn-t308-page";
import { answers, line, pressAndHear, settle } from "./dyn-t308-pieces";
import { draw, observe, type Reading } from "./dyn-t383-draw";
import { canvasDone, checkStand, delta, press, shown, type Drawn, type Stand } from "./setting-check";

export type Value = number | string | boolean | null;
export interface Setting {
  n: number; id: string; part: string; piece: number; control: string; path: string;
  measure: string; choices: Record<string, Value>;
}
const brief = (e: unknown) => String(e).replace(/\s+/g, " ").slice(0, 200);
const get = (o: Obj, path: string): any => path.split(".").reduce((a, k) => a?.[k], o) ?? null;
function put(o: Obj, path: string, value: unknown) {
  const keys = path.split("."), key = keys.pop()!;
  const parent = keys.reduce((a, k) => a[k] ??= {}, o);
  if (value == null) delete parent[key];
  else parent[key] = value;
}
const partOf = (body: Obj) => body.content_json.components[1] as Obj;
const isCount = (r: Setting) => r.n >= 9 && r.n <= 12;
const textInput = (r: Setting) => ["stage","next","last"].includes(r.measure);
const colours = (r: Setting) => /Ink$|^panel$/.test(r.measure);

function seed(original: Obj, r: Setting, old?: Value) {
  const body = structuredClone(original);
  const c = partOf(body), p = c.props, d = p.dyn ??= {}, k = r.measure;
  delete c.look;
  delete d.motion;
  delete c.design_overrides;
  c.layout = {width:"full"};
  if (r.part === "part-highlight") {
    delete d.highlight_style;
    delete d.count_up;
    delete p.panel_colour;
    delete p.inside_tile;
    delete p.tiles_per_row;
    p.look = k === "panel" ? "solid_panel" : isCount(r) ? "plain" : "number_and_tiles";
    if (k === "highlight") delete p.look;
    if (isCount(r)) {
      delete p.tiles_under_number;
      if (r.n !== 9) d.count_up = k === "speed" ? {seconds:1.2} : {speed:"steady"};
    } else {
      p.tiles_under_number = ["Age","Goal","Days","Score"].map((label,i) => ({label,value:String(42+i),icon:"✓"}));
      if (k === "tileGap") d.highlight_style = {tiles_appear:"one_by_one"};
    }
  }
  if (r.part === "part-trust") {
    delete d.trust_look;
    delete p.layout;
    if (k === "grey" || k === "scroll") {
      c.type = "LogoStrip";
      c.props = { logos: ["One","Two","Three"].map(alt => ({mediaId:"allparts/right.webp",alt})) };
    } else if (k === "badges" || k === "iconInk") {
      p.items = [{icon:"✓",text:"Checked"},{icon:"✓",text:"Secure"}];
    } else {
      c.type = "TextBlock";
      c.props = {role:"reassurance",text:"Details checked"};
      if (r.n >= 20) c.props.dyn = {text_look:{background:"soft_box_theme_colour",
        ...(k === "boxInk" && {box_strength:"solid"}), ...(k === "strength" && {box_colour:"brand_primary"})}};
    }
  }
  if (r.part === "part-plan-stages") {
    delete d.plan_stage;
    delete d.pull_up;
    delete p.tabs_look;
    p.stages[0].picture = "allparts/right.webp";
    if (k === "duration") d.plan_stage = {transition:"fade"};
    if (["starts","wait"].includes(k)) d.motion = {enter:"fade_up", ...(k === "wait" && {start:"after_prev"})};
    if (["through","next","last","finish"].includes(k)) d.plan_stage = {tap_tabs:true};
    if (k === "finish") delete body.dyn?.finish_then;
  }
  if (r.part === "part-iconlist") {
    d.icon_list = {items:d.icon_list.items};
    d.icon_list_style = {look:k === "phones" ? "tiles" : "tick_list", ...(k === "itemGap" && {items_appear:"one_by_one"})};
  }
  if (r.part === "part-table") {
    p.rows = ["One","Two","Three"].map((text,i) => [{text},{text:String(3+i)}]);
    for (const key of ["look","text_size","last_column","alignment","rows_appear"]) delete p[key];
  }
  if (old !== undefined) {
    if (k === "finish") put(body,r.path,{part:c.question_id,then:old});
    else put(c,r.path,k === "count" ? {} : old);
  }
  return body;
}

export class Session {
  private constructor(readonly w: World, readonly one: One, readonly original: Obj) {}
  private p!: Ed;
  private visitors = new Map<number, Tab>();
  private replies!: Awaited<ReturnType<typeof answers>>;
  private row!: Setting;
  private width = 0;
  private errors: string[] = [];
  private state: Obj = {};

  static async start(entry: string) {
    const w = await world([entry]);
    try {
      const one = w.parts.get(entry);
      if (!one) throw Error(w.failed.get(entry) || entry);
      const {content_json,dyn} = await w.s.send("GET","/sections/"+one.id);
      return new Session(w,one,{content_json,...(dyn && {dyn})});
    } catch (e) { await w.close(); throw e; }
  }
  async close() {
    try { await Promise.all([this.p, ...this.visitors.values()].map(p => p?.context().close())); }
    finally { await this.w.close(); }
  }
  private get field() {
    return this.p.locator('[data-insp-control="' + this.row.control + '"]').filter({ visible: true }).first();
  }
  private get section() { return "/sections/" + this.one.id; }
  private mine = (verb: string, path: string) => verb === "PATCH" && path === API + this.section;
  private async read() {
    const {content_json,dyn,continue_mode,continue_timing} = await this.w.s.send("GET",this.section);
    return {content_json,...(dyn && {dyn}),continue_mode,continue_timing};
  }
  private async prepare() {
    await this.w.s.send("PATCH",this.section,seed(this.original,this.row,undefined));
    if (!this.p) {
      this.p = await openEditor(this.w.s, this.one, this.width, async p => {
        await observe(p); this.replies = await answers(this.w.s, p, this.mine);
      });
    } else {
      await this.p.setViewportSize({ width: this.width, height: this.width === 390 ? 844 : 900 });
      await reload(this.p);
    }
    await this.open();
  }
  private async open() {
    const { p, one, row } = this;
    const box = p.locator('[data-insp-entry="' + one.entry + '"]').filter({ visible: true }).first();
    if (!await box.isVisible()) {
      const target = p.locator('[data-outline-qid="' + one.q + '"] [data-outline-row]').first();
      await target.evaluate((e: any) => e.click());
      await settle(p);
    }
    const name = row.control.split("/")[1]!; const tab = name[0]!.toUpperCase()+name.slice(1);
    const button = box.locator('[data-insp-tab-btn="' + tab + '"]').first();
    if (!await button.isVisible()) throw Error("part or tab missing " + one.entry + "/" + tab);
    if (await button.getAttribute("aria-selected") !== "true") await button.click();
    await expandStyle(p);
    await settle(p);
    if (!await this.field.isVisible()) throw Error("NOT OFFERED " + row.control);
  }
  private async pick(name: string) {
    if (!await this.field.isVisible()) await this.open();
    await press(this.field, name);
    await quiet(this.p);
    await expandStyle(this.p);
    await this.checkPanel(name);
  }
  private async checkPanel(name: string) {
    const names = await shown(this.field);
    this.state.panel = names[0] ?? "";
    if (!names.includes(name)) this.fail("panel expected " + N(name));
  }
  private async canvas() {
    const { p, one, width } = this;
    const mode = width === 390 ? "mobile" : "desktop";
    await p.locator('[data-canvas-switch="' + mode + '"]').first().evaluate((el: any) => {
      if (el.getAttribute("aria-pressed") !== "true") el.click();
      (globalThis as any).__LG_INSPECTOR__.studio.flushCanvas();
    });
    await quiet(p);
    await p.waitForFunction(({ phone, q, width }) => {
      const win = (globalThis as any).document.querySelector(phone)?.contentWindow;
      return win?.innerWidth === width && win.document.querySelector('[data-question-id="' + q + '"],[data-lg-dyn-id="' + q + '"]');
    }, { phone, q: one.q, width }, { timeout: 4000 });
    const frame = await (await p.locator(phone).elementHandle())!.contentFrame();
    if (!frame) throw Error("missing preview");
    return draw(frame, one.q, this.row);
  }
  private async live(reduce = false) {
    const { width, one } = this;
    let v = this.visitors.get(width);
    if (!v) {
      v = await visitor(this.w.s, one.slug, width);
      v.setDefaultTimeout(4000);
      v.setDefaultNavigationTimeout(7000);
      this.visitors.set(width, v);
      await observe(v);
    }
    {
      await v.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
      await v.reload({ waitUntil: "domcontentloaded" });
      await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    }
    await settle(v);
    return draw(v, one.q, this.row);
  }
  private begin(pressed: string) {
    this.state = { control:this.row.control, pressed, panel: "?", stored: "?", canvas: "?", visitor: "?", issues: [] };
  }
  private fail(reason: string) { this.state.issues.push(reason); }
  private finish() {
    if (this.state.issues.length) this.errors.push(N(this.state));
  }
  private async attempt(fn: () => Promise<unknown>) {
    try { await fn(); } catch (e) { this.fail(brief(e)); }
  }
  private async save() {
    const { p, replies } = this;
    const start = replies.asked.length;
    const button = p.locator("#lg-section-save");
    if (!await button.isEnabled()) throw Error("Save disabled");
    const issue = await pressAndHear(p, button, this.mine, line(p, "Saved."));
    await quiet(p);
    const sent = replies.asked.slice(start);
    if (issue || sent.length !== 1 || sent[0]?.status !== 200 ||
      sent[0].path !== API + this.section) {
      this.fail("Save " + N(sent.map(s => [s.path, s.status])) + " " + (issue || ""));
    }
  }
  private stand(): Stand {
    const view = async (side: "canvas" | "live"): Promise<Drawn> => {
      const reading = await this[side]();
      return { saw: N(reading) };
    };
    return {
      control: () => this.field, settle: async () => { await quiet(this.p); await expandStyle(this.p); await canvasDone(this.p)(); },
      ...(this.row.measure === "stage" && { names: async () => [await this.field.locator("tbody input").first().inputValue()] }),
      ...((this.row.measure === "stage" || textInput(this.row)) && { press: async (name: string) => {
        const input = this.field.locator(this.row.measure === "stage" ? "tbody input" : "input:not([type=hidden]),textarea").filter({visible:true}).first();
        await input.fill(name); await input.press("Tab");
      } }),
      body: () => this.read(), saveButton: () => this.p.locator("#lg-section-save"), save: () => this.save(),
      reload: async () => { await reload(this.p); await this.open(); },
      put: body => this.w.s.send("PATCH", this.section, body),
      canvas: () => view("canvas"), visitor: () => view("live"),
    };
  }
  async exercise(row: Setting, width: number) {
    this.row = row;
    this.width = width;
    this.errors = [];
    this.begin("before first press");
    try {
      await this.prepare();
      const at = "content_json.components.1.", k = row.measure, finish = k === "finish";
      const shared: Record<string,string> = {change:"transition",duration:"transition_s",peek:"peek",auto:"autoplay_s",through:"continue_through",last:"last_label"};
      const older = Object.keys(row.choices).find(n => row.choices[n] != null && row.choices[n] !== false)!;
      const parse = (saw: string) => { try { return JSON.parse(saw) as Reading; } catch { return undefined; } };
      const near: Record<string,number> = {time:.1, from:5, itemGap:1, tileGap:1};
      this.errors.push(...await checkStand({
        id: row.id, control: row.control, width, choices: row.choices,
        owners: [(finish ? "" : at) + row.path, ...(k === "badges" ? [at + "props.dyn.trust_look.badges_look"] : []),
          ...(shared[k] ? [at + "props.dyn.show_as." + shared[k]] : [])],
        ...(k === "count" && { stores: (v: unknown) => v ? {} : null }),
        ...(finish && { stores: (v: unknown) => v === null ? null : { part: this.one.q, then: v } }),
        // The canvas and the page say the same when what was measured is the same; a clock may be a little off.
        alike: (a, b) => { const x = parse(a), y = parse(b);
          return a === b || typeof x?.value === "number" && typeof y?.value === "number" && Math.abs(x.value - y.value) <= (near[k] ?? .02); },
        wrong: (_, value, saw, before) => {
          const reading = parse(saw);
          const own = ["count","lastColumn","finish","loop","starts","enter","rowReveal","itemReveal","tileReveal"].includes(k);
          if (value === null && !own) return saw === before ? "" : before;
          return reading && matches(row, value, reading, parse(before), width) ? "" : N(value);
        },
        older: { name: older, body: () => seed(this.original, row, row.choices[older]!) },
      }, this.stand()));
    } catch (e) { this.fail(brief(e)); this.finish(); return this.errors; }
    if (row.measure === "table") await this.failedSaves();
    return this.errors;
  }
  private async failedSaves() {
    const { p, replies } = this;
    this.begin("refuse / disconnected / retry / lost reply");
    const button = p.locator("#lg-section-save");
    const unconfirmed = line(p, "Save not confirmed. Try again.");
    const refused = line(p, "Not saved. Try again.");
    const url = (u: URL) => u.pathname === API + this.section;
    const requestOrder: string[] = [];
    let fault = "";
    const intercept = async (route: import("playwright").Route) => {
      const method = route.request().method();
      requestOrder.push(method);
      if (!fault) return route.fallback();
      if (fault === "offline") return route.abort("internetdisconnected");
      return route.fulfill({ status: 503, json: { error: "private error" } });
    };
    try {
      await this.prepare();
      const before = await this.read();
      await this.pick("Card");
      replies.way = "refused";
      const issue = await pressAndHear(p, button, this.mine, refused);
      if (issue || !equal(before, await this.read()) || (await p.locator("body").innerText()).includes("x".repeat(40))) {
        this.fail("refusal did not preserve draft/store or leaked server text");
      }
      await this.checkPanel("Card");
      await p.route(url, intercept);
      for (const kind of ["503", "offline"]) {
        fault = kind;
        const n = requestOrder.length;
        const all = p.locator("[data-insp-save-all]");
        await button.click();
        await quiet(p);
        if (await all.isVisible()) await all.click();
        await quiet(p);
        if (!await unconfirmed.count() || !equal(before, await this.read()) || requestOrder.length === n ||
          (await p.locator("body").innerText()).includes("private error")) this.fail(kind + " failed confirmation check");
        await this.checkPanel("Card");
      }
      fault = "";
      requestOrder.length = 0;
      const n = replies.asked.length;
      replies.way = "lost";
      await this.attempt(async () => {
        await pressAndHear(p, button, this.mine, unconfirmed);
        await quiet(p);
      });
      if (requestOrder[0] !== "GET" || replies.asked.length !== n + 1) this.fail("retry must read then write once " + N(requestOrder));
      this.state.stored = delta(before, await this.read());
      if (get(partOf(await this.read()), this.row.path) !== "card") this.fail("stored expected card");
      await reload(p);
      await this.open();
      await this.checkPanel("Card");
      if (await unconfirmed.count() || replies.asked.length !== n + 1) this.fail("lost reply not reconciled");
      for (const side of ["canvas","live"] as const) if ((await this[side]()).value !== "card") this.fail(side + " expected card");
    } catch (e) { this.fail(brief(e)); }
    finally {
      replies.way = "right";
      await p.unroute(url, intercept);
      this.finish();
    }
  }
}

function matches(r:Setting,v:Value,reading:Reading,base:Reading|undefined,width:number) {
  const x = reading.value;
  const near = (target:number,tolerance=.02) => typeof x==="number" && Math.abs(x-target)<=tolerance;
  if (colours(r) || r.measure==="lastColumn" && v==="brand_primary") {
    return reading.detail?.split(",").includes(String(v));
  }
  switch (r.measure) {
    case "number": return x===({large:2,extra_large:2.5,huge:3} as Obj)[String(v)];
    case "weight": return x===({regular:400,semi_bold:600,bold:700,extra_bold:800,black:900} as Obj)[String(v)];
    case "tileCase": return v==="normal"?x==="none" && ["normal","0px"].includes(reading.detail??""):
      x==="uppercase" && parseFloat(reading.detail??"")>0;
    case "itemGap": case "tileGap": return near(Number(v)*1000,1);
    case "rowReveal": case "itemReveal": case "tileReveal": case "ticks":
      return v==="one_by_one" || v==="tick_one_one" ? typeof x==="number" && x>0 : x===0;
    case "count": return x===!!v;
    case "time": return near(Number(v),.1);
    case "from": return near(Number(v),5);
    case "font": return /system-ui|-apple-system/i.test(String(x)) && x!==base?.value;
    case "background": return x===(v==="soft_box_theme_colour");
    case "shape": case "width": return x===true && x!==base?.value;
    case "strength": return x!==base?.value && /^rgb\(/.test(String(x));
    case "phones": return width===390 ? x===v : x===base?.value;
    case "iconSize": return near(({small:.75,medium:1,large:1.5} as Obj)[String(v)],.05);
    case "tableSize": return near(v==="small"?.875:1);
    case "tableAlign": return x===(v==="centre"?"center":"left");
    default: return x===v;
  }
}
