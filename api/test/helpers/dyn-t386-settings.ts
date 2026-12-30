// T313's Session with T308's world, panel, Save acknowledgements and canvas.
import { isDeepStrictEqual as equal } from "node:util";
import { FUNNEL_TOKEN_ROLES } from "../../src/public/leadgen/designs/colour";
import { resetVehicleStoreMemo } from "../../src/leadgen/vehicles/store";
import { API } from "./t39-stage";
import { visitor } from "./t41-stage";
import { world, openEditor, quiet, reload, expandStyle, phone, N,
  type World, type One, type Tab, type Obj, type Ed } from "./dyn-t308-page";
import { answers, line, pressAndHear, settle } from "./dyn-t308-pieces";
import { draw } from "./dyn-t386-draw";
import { canvasDone, checkStand, press, shown, type Drawn, type Stand } from "./t385-setting-check";

export type Value = number | string | boolean | null;
export interface Setting {
  name: string; part: string; piece: number; control: string; path: string;
  measure: string; choices: Record<string, Value>;
}

const numeric = (r: Setting) => ["cap", "sides", "bottom", "pulse", "labelSize", "height", "radius", "opacity"].includes(r.measure);
const colour = (r: Setting) => ["textColor", "fill", "icon", "disabled"].includes(r.measure);
const brief = (e: unknown) => String(e).replace(/\s+/g, " ").slice(0, 1500);
const partOf = (body: Obj) => body.content_json.components[1] as Obj;
const get = (o: Obj, path: string): any => path.split(".").reduce((a, k) => a?.[k], o) ?? null;
export const CARS = { snapshot: "2026-10-05", makes: [{ make_id: 441, name: "Chevrolet", slug: "chevrolet" }, { make_id: 448, name: "Toyota", slug: "toyota" }, { make_id: 474, name: "Honda", slug: "honda" }] };
/** The made-up car list of dyn-t335-reacts. */
export function cars(w: { s: World["s"] }) {
  resetVehicleStoreMemo();
  const media = w.s.env.MEDIA as any, get = media.get.bind(media);
  const files: Record<string, unknown> = { "vehicles/live.json": { snapshot: CARS.snapshot }, [`vehicles/${CARS.snapshot}/makes.json`]: CARS };
  media.get = async (key: string, ...more: unknown[]) => files[key] ? { httpEtag: '"made-up"', body: N(files[key]), text: async () => N(files[key]) } : get(key, ...more);
}
const alternate = "props.dyn.field_appearance.marker";

function put(o: Obj, path: string, value: Value) {
  const keys = path.split("."), leaf = keys.pop()!;
  if (value !== null) {
    keys.reduce((a, k) => a[k] ??= {}, o)[leaf] = value;
    return;
  }
  if (get(o, path) === null) return;
  delete get(o, keys.join("."))[leaf];
  while (keys.length > 1 && !Object.keys(get(o, keys.join("."))).length) {
    const k = keys.pop()!;
    delete get(o, keys.join("."))[k];
  }
}

function write(c: Obj, r: Setting, v: Value) {
  if (r.measure === "marker") {
    put(c, alternate, v === "outline" ? v : null);
    put(c, r.path, v === "outline" ? null : v);
  } else put(c, r.path, v);
}

function seed(original: Obj, r: Setting, older: Value = null) {
  const body = structuredClone(original), c = partOf(body), key = r.measure;
  delete c.look;
  delete c.layout;
  delete c.design_overrides;
  const d: Obj = {};
  c.props.dyn = d;
  if (r.part === "part-button") {
    c.props.label = "Continue now";
    if (["cap", "bottom", "sides", "fade"].includes(key)) {
      d.stick = { to: "bottom" };
      d.button_look = { width: "full", max_width_px: 1500, inset_px: 10, bottom_px: 12 };
      delete d.button_look[r.path.split(".").pop()!];
      // Long enough that the button's own place lies below the screen: only then it is pinned.
      body.content_json.components[0] = { type: "TextBlock", question_id: "q_t386_long", props: { text: "A long page above the button. ".repeat(120) } };
    }
    if (key === "pulse") d.motion = { loop: "pulse" };
    if (key === "disabled" || key === "turns") {
      // Use the real answer gate. A required field keeps the button off
      // until the probe supplies an answer, independently of page speed.
      body.continue_timing = { mode: "valid_answers", until: "dimmed" };
      body.content_json.components.push({
        type: "EmailInputQuestion", question_id: "q_t386_gate", internal_field: "t386_email",
        required: true, answer_type: "string", props: { label: "Email" },
      });
    }
  } else if (r.part === "part-contact") {
    delete c.props.direction;
    for (const child of c.children) {
      child.required = child.type === "EmailInputQuestion";
      if (child.required) child.props = { ...child.props, label: "Your email" };
    }
  } else {
    c.required = true;
    if (r.part === "part-car") {
      // Buttons and cards of the car list ask for the makes to show.
      c.type = "ButtonAnswerGroup";
      c.design_overrides = { columns: 3 };
      c.props.vehicle_featured_makes = CARS.makes.map(m => m.make_id);
      c.choices = [];
      if (key !== "car_look") d.choice_look = { car_look: "buttons" };
    } else if (r.part === "part-date") {
      if (key === "live") {
        c.question_key = "date";
        d.live_line = { live_line_under: {
          line: "Selected date: {{v:chosen}}", spans: { chosen: { var: "answer:date" } },
        } };
      }
    } else {
      c.props.label = "Your answer";
      if (key !== "field") d.field_appearance = { look: "label_above" };
      if (key === "opacity") Object.assign(d.field_appearance, { border_width: 3, border_colour: "accent" });
    }
  }
  if (!Object.keys(d).length) delete c.props.dyn;
  if (older !== null) write(c, r, older);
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
      if (entry === "part-car") cars(w);
      const one = w.parts.get(entry);
      if (!one) throw Error(w.failed.get(entry) || entry);
      const { content_json, dyn, continue_timing } = await w.s.send("GET", "/sections/" + one.id);
      return new Session(w, one, { content_json, ...(dyn && { dyn }), continue_timing: continue_timing ?? null });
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
    const { content_json, dyn, continue_timing } = await this.w.s.send("GET", this.section);
    return { content_json, ...(dyn && { dyn }), continue_timing: continue_timing ?? null } as Obj;
  }
  private value(body: Obj): Value {
    const c = partOf(body);
    return get(c, this.row.path) ?? (this.row.measure === "marker" ? get(c, alternate) : null);
  }
  private async prepare(_old: boolean) {
    const r = this.row;
    const sample = seed(this.original, r, null);
    await this.w.s.send("PATCH", this.section, sample);
    if (!this.p) {
      this.p = await openEditor(this.w.s, this.one, this.width, async p => {
        this.replies = await answers(this.w.s, p, this.mine);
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
    const tab = row.control.includes("/animation/") ? "Animation" : "Style";
    const button = box.locator('[data-insp-tab-btn="' + tab + '"]').first();
    if (!await button.isVisible()) throw Error("NOT OFFERED " + row.control + " (missing tab)");
    if (await button.getAttribute("aria-selected") !== "true") await button.click();
    await expandStyle(p);
    await settle(p);
    if (!await this.field.isVisible()) {
      const offered = await box.locator("[data-insp-control]").filter({ visible: true }).evaluateAll((all: any[]) =>
        [...new Set(all.map(e => e.dataset.inspControl.split("/").slice(1).join("/")))]);
      throw Error("NOT OFFERED " + row.control + "; offered: " + offered.join(", "));
    }
  }
  private async panel() { return (await shown(this.field))[0] ?? ""; }
  private async pick(name: string) {
    if (!await this.field.isVisible()) await this.open();
    await press(this.field, name);
    await quiet(this.p);
    await expandStyle(this.p);
    await this.checkPanel(name);
  }
  private async checkPanel(name: string) {
    this.state.panel = await this.panel();
    if (!(await shown(this.field)).includes(name)) this.fail("panel expected " + N(name));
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
    return draw(frame, one.q, this.row.measure, this.target);
  }
  private async live(reduce = false) {
    const { width, one } = this;
    let v = this.visitors.get(width);
    if (!v) {
      v = await visitor(this.w.s, one.slug, width);
      v.setDefaultTimeout(4000);
      v.setDefaultNavigationTimeout(7000);
      this.visitors.set(width, v);
    } else {
      await v.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
      await v.reload({ waitUntil: "domcontentloaded" });
      await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    }
    await settle(v);
    return draw(v, one.q, this.row.measure, this.target);
  }
  private begin(pressed: string) {
    this.state = { control: this.row.control, pressed, panel: "?", stored: "?", canvas: "?", visitor: "?", issues: [] };
  }
  private fail(reason: string) { this.state.issues.push(reason); }
  private finish() {
    if (this.state.issues.length) this.errors.push(N(this.state));
  }
  private async attempt(fn: () => Promise<unknown>) {
    try { await fn(); } catch (e) { this.fail(brief(e)); }
  }
  private target: Value = null;
  private async drawn(side: "canvas" | "live", value: Value): Promise<Drawn> {
    this.target = value;
    const reading = await this[side]();
    return { saw: N(reading.value), no: reading.error && reading.error + " " + N(reading.detail) };
  }
  private wants(value: Value, before: string) {
    const key = this.row.measure;
    let expected = value;
    if (key === "phones") expected = this.width === 390 ? value ?? 3 : 3;
    if (key === "reveal" || key === "boxes") expected = value === "one_by_one" ? 0.4 : 0;
    if (key === "direction" && this.width === 390) expected = "vertical";
    // Without a value of its own the part draws what stood before the first press.
    return expected === null ? before : N(expected);
  }
  private async save() {
    const { p, replies } = this;
    const start = replies.asked.length;
    const issue = await pressAndHear(p, p.locator("#lg-section-save"), this.mine, line(p, "Saved."));
    await quiet(p);
    const sent = replies.asked.slice(start);
    if (issue || sent.length !== 1 || sent[0]?.status !== 200) throw Error("Save " + N(sent.map(s => [s.path, s.status])) + " " + (issue || ""));
  }
  /** the visitor's page, for a fault planted by hand */
  get page() { return this.visitors.get(this.width); }
  private stand(): Stand {
    return {
      control: () => this.field, settle: async () => { await quiet(this.p); await expandStyle(this.p); await canvasDone(this.p)(); },
      body: () => this.read(), saveButton: () => this.p.locator("#lg-section-save"), save: () => this.save(),
      reload: async () => { await reload(this.p); await this.open(); },
      put: body => this.w.s.send("PATCH", this.section, body),
      // These probes answer, press or open on the canvas: the next press starts from a fresh one.
      ...(["wrong", "valid", "picked", "live", "turns", "marker"].includes(this.row.measure) && { fresh: async () => { await reload(this.p); await this.open(); } }),
      canvas: (_, value) => this.drawn("canvas", value), visitor: (_, value) => this.drawn("live", value),
    };
  }
  async exercise(input: Setting, width: number, plant = (s: Stand) => s) {
    const row = this.row = { ...input, choices: { ...input.choices } };
    this.width = width;
    this.errors = [];
    this.begin("open");
    try {
      await this.prepare(false);
      if (colour(row)) {
        for (const role of FUNNEL_TOKEN_ROLES) row.choices[role] = role;
        row.choices.own_c53877 = "own_c53877";
        // The list's own word for "nothing set", as it stands on the screen.
        const none = await this.field.locator("select option").evaluateAll((all: any[]) => all.filter(o => !o.disabled &&
          (o.hasAttribute("data-insp-absent") || o.value === "")).map(o => o.textContent.trim()));
        if (none[0]) row.choices[none[0]] = null;
      }
      if (numeric(row)) row.choices[""] = null;
      const at = "content_json.components.1.";
      const older = Object.keys(row.choices).find(n => row.choices[n] !== null && row.choices[n] !== "none" && row.choices[n] !== 0)!;
      this.errors.push(...await checkStand({
        id: row.name, control: row.control, width, choices: row.choices,
        owners: [at + row.path, ...(row.measure === "marker" ? [at + alternate] : [])],
        wrong: (_, value, saw, before) => { const want = this.wants(value, before); return saw === want ? "" : want; },
        ...(row.measure === "marker" && { older: { name: older, body: (clean: Obj) => { write(partOf(clean), row, row.choices[older]!); return clean; } } }),
      }, plant(this.stand())));
      if (row.measure === "letters") {
        await this.failedSaves();
        if (width === 390) await this.longLabel();
      }
    } catch (e) { this.fail(brief(e)); this.finish(); }
    if (this.errors.length) throw Error(row.name + " " + width + " " + this.errors.join(" | "));
  }
  private async longLabel() {
    const body = seed(this.original, this.row);
    const question = partOf(body);
    question.props.label = "I want to compare the choices and read the details of every option before I decide which one works best for my family.";
    await this.w.s.send("PATCH", this.section, body);
    await reload(this.p);
    for (const width of [390, 641, 768, 900, 1024, 1280]) {
      this.begin("long answer " + width);
      await this.attempt(async () => {
        await this.p.setViewportSize({ width, height: 900 });
        await this.open();
        const v = await visitor(this.w.s, this.one.slug, width);
        try {
          const control = await this.field.evaluate((e: any) => e.scrollWidth - e.clientWidth);
          const overflow = await v.evaluate(() => {
            const d = (globalThis as any).document;
            const button = d.querySelector("[data-lg-continue]");
            return Math.max(d.documentElement.scrollWidth - d.documentElement.clientWidth, button.scrollWidth - button.clientWidth,
              button.scrollHeight - button.clientHeight);
          });
          this.state.panel = control;
          this.state.visitor = overflow;
          if (control > 1 || overflow > 1) this.fail("long label overflow");
        } finally { await v.context().close(); }
      });
      this.finish();
    }
  }

  // A row saves one owner. No archive/delete/duplicate or second resource
  // belongs to a setting press. Exercise the shared Save path on U045.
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
      await this.prepare(false);
      const before = await this.read();
      const next = (await this.panel()) === "CAPITALS, spaced" ? "Aa" : "CAPITALS, spaced";
      const stored = this.row.choices[next]!;
      await this.pick(next);
      replies.way = "refused";
      const issue = await pressAndHear(p, button, this.mine, refused);
      if (issue || !equal(before, await this.read()) || (await p.locator("body").innerText()).includes("x".repeat(40))) {
        this.fail("refusal did not preserve draft/store or leaked server text");
      }
      await this.checkPanel(next);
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
        await this.checkPanel(next);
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
      if (get(partOf(await this.read()), this.row.path) !== stored) this.fail("stored expected " + N(stored));
      await reload(p);
      await this.open();
      await this.checkPanel(next);
      if (await unconfirmed.count() || replies.asked.length !== n + 1) this.fail("lost reply not reconciled");
      for (const side of ["canvas", "live"] as const) {
        const seen = await this.drawn(side, stored);
        if (seen.no || seen.saw !== N(stored)) this.fail(side + " expected " + N(stored) + " saw " + seen.saw);
      }
    } catch (e) { this.fail(brief(e)); }
    finally {
      replies.way = "right";
      await p.unroute(url, intercept);
      this.finish();
    }
  }
}
