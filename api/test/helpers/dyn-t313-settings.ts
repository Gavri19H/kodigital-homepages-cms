import { readFileSync } from "node:fs";
import { isDeepStrictEqual as equal } from "node:util";
import type { Locator } from "playwright";
import { API } from "./t39-stage";
import { visitor } from "./t41-stage";
import { world, openEditor, quiet, reload, expandStyle, frames, phone, N,
  type World, type One, type Tab, type Obj, type Ed } from "./dyn-t308-page";
import { answers, line, pressAndHear, settle } from "./dyn-t308-pieces";
import { draw } from "./dyn-t313-draw";

type Value = number | string | boolean | null;
export interface Setting {
  name: string; part: string; piece: number; control: string; path: string;
  measure: "align" | "circle" | "diameter" | "band" | "label" | "shape" | "columns" | "phones" |
    "place" | "edge" | "fit" | "reveal" | "gap" | "picked" | "wrong";
  choices: Record<string, Value>; older: Value;
}
const fixture = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8"));
const photo = fixture.screens.find((x: Obj) => x.entry === "part-picture-answers").section.content_json.components[1].choices[0].imageMediaId;
const brief = (e: unknown) => String(e).replace(/\s+/g, " ").slice(0, 200);
const get = (o: Obj, path: string): any => path.split(".").reduce((a, k) => a?.[k], o) ?? null;
function put(o: Obj, path: string, value: Value) {
  const keys = path.split("."), key = keys.pop()!;
  const parent = keys.reduce((a, k) => a[k] ??= {}, o);
  if (value == null) delete parent[key];
  else parent[key] = value;
}
const partOf = (body: Obj) => body.content_json.components[1] as Obj;
const themed = (r: Setting) => r.path.startsWith("dyn.");
const numeric = (r: Setting) => r.measure === "diameter" || r.measure === "gap";
const selected = (r: Setting, v: Value) => Object.keys(r.choices).find(k => r.choices[k] === v);
const normalize = (o: Obj) => {
  const copy = structuredClone(o);
  for (const key of ["updated_at", "created_at", "version", "updated_by"]) delete copy[key];
  return copy;
};

// The five short labels make all five column counts observable. Keep another
// setting and all siblings in the comparison, including the spatial grid gap
// while editing the unrelated animation gap.
function seed(original: Obj, r: Setting, old: boolean) {
  const body = structuredClone(original), c = partOf(body);
  delete c.look;
  delete c.layout;
  c.required = true;
  c.design_overrides = { gridGap: "0.25rem" };
  if (r.measure !== "columns") c.design_overrides.columns = r.measure === "phones" ? 3 : 1;
  c.choices = Array.from("ABCDE", (label, i) => ({
    ...c.choices[0], label, value: "option_" + (i + 1), analytics_id: "option_" + (i + 1),
  }));
  const d: Obj = {};
  c.props = { label: "Choose an answer" };
  if (["circle", "diameter"].includes(r.measure)) d.choice_look = { look: "list_circles" };
  if (r.measure === "gap") d.limit = { reveal: "one_by_one" };
  if (["place", "edge", "fit"].includes(r.measure)) {
    if (r.part !== "picture-answers") {
      const items = Object.fromEntries(c.choices.map((a: Obj) => [a.value, { kind: "picture", media: photo, alt: a.label }]));
      d.answer_media = { place: "left", size: "l", items };
    } else if (r.measure !== "fit") d.answer_media = { place: "left", size: "l" };
  }
  if (Object.keys(d).length) c.props.dyn = d;
  if (old && !themed(r)) put(c, r.path, r.older);
  return body;
}

type Reading = Awaited<ReturnType<typeof draw>>;
const bandColours: Record<string,string> = {};
const expected = (r: Setting, v: Value, width: number, base?: Reading) => {
  switch (r.measure) {
    case "circle": return v ?? "left";
    case "edge": return v ?? false;
    case "fit": return v ?? "cover";
    case "phones": return width === 390 ? v ?? 3 : 3;
    case "gap": return v ?? 0.4;
    case "reveal": return v === "one_by_one" ? 0.4 : 0;
    case "band": return bandColours[String(v)] ?? (v === "accent" ? "rgb(194, 87, 26)" : "rgb(31, 78, 121)");
    default: return v ?? base?.value;
  }
};

export class Session {
  private constructor(readonly w: World, readonly one: One, readonly original: Obj, readonly theme: string) {}
  private p!: Ed;
  private visitors = new Map<number, Tab>();
  private replies!: Awaited<ReturnType<typeof answers>>;
  private row!: Setting;
  private width = 0;
  private errors: string[] = [];
  private state: Obj = {};
  private initial!: Obj;
  private panelBefore = "";
  private canvasBefore?: Reading;
  private liveBefore?: Reading;

  static async start(part: string) {
    const entry = "part-" + part;
    const w = await world([entry]);
    try {
      const one = w.parts.get(entry);
      if (!one) throw Error(w.failed.get(entry) || entry);
      const { content_json, dyn } = await w.s.send("GET", "/sections/" + one.id);
      // A private copy in this disposable world only. Never edit the shared
      // all-parts theme. The original fixture's pill would mask text alignment.
      const sample = structuredClone(fixture.theme);
      sample.name = "T313 " + part;
      delete sample.dyn.card_look;
      const theme = (await w.s.send("POST", "/themes", sample)).item.id;
      await w.s.send("PUT", "/funnels/" + one.funnel + "/theme", { theme_json: { theme_id: theme } });
      return new Session(w, one, { content_json, ...(dyn && { dyn }) }, theme);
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
  private get themePath() { return "/themes/" + this.theme; }
  private mine = (verb: string, path: string) => verb === "PATCH" &&
    (path === API + this.section || path === API + this.themePath);
  private async read() {
    const { content_json, dyn } = await this.w.s.send("GET", this.section);
    const theme = normalize((await this.w.s.send("GET", this.themePath)).item);
    const funnel = this.w.s.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(this.one.funnel) as Obj;
    return { content_json, ...(dyn && { dyn }), theme, funnel: JSON.parse(funnel.theme_json) } as Obj;
  }
  private owner(body: Obj) { return themed(this.row) ? body.theme : partOf(body); }
  private value(body: Obj) { return get(this.owner(body), this.row.path) as Value; }
  private async prepare(old: boolean) {
    const r = this.row;
    if (r.part === "picture-answers") {
      const settings: Obj = { dyn: { card_look: null } };
      if (r.measure === "band") put(settings, "dyn.card_look.label", "band");
      if (old && themed(r)) put(settings, r.path, r.older);
      await this.w.s.send("PATCH", this.themePath, settings);
    }
    await this.w.s.send("PATCH", this.section, seed(this.original, r, old));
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
    if (!await button.isVisible()) throw Error("part or tab missing " + one.entry + "/" + tab);
    if (await button.getAttribute("aria-selected") !== "true") await button.click();
    await expandStyle(p);
    await settle(p);
    if (!await this.field.isVisible()) throw Error("NOT OFFERED " + row.control);
  }
  private async panel() {
    return this.field.evaluate((e: any) => {
      const value = e.querySelector("select");
      if (value) return value.value || value.selectedOptions[0]?.textContent.trim() || "";
      const input = e.querySelector('input[type=checkbox],input[type=number],input[data-insp-input]');
      if (input) return input.type === "checkbox" ? input.checked ? "On" : "Off" : input.value;
      const pressed = e.querySelectorAll('[aria-pressed=true],[aria-checked=true],button.active,button.is-active');
      return [...pressed].map(b => b.getAttribute("data-insp-option") ?? b.textContent.trim()).join("|");
    }) as Promise<string>;
  }
  private async pick(name: string, keyboard = false) {
    const { field, row, p } = this;
    if (!await field.isVisible()) await this.open();
    let item: Locator;
    if (numeric(row)) {
      item = field.locator("input").filter({visible:true}).first();
      await item.fill(name);
      await item.press("Tab");
    } else if (row.measure === "edge") {
      item = field.locator("input[type=checkbox]").first();
      await item.setChecked(name === "On");
    } else if (await field.locator("select").count()) {
      item = field.locator("select").first();
      const match = await item.evaluate((e: any, text: string) => [...e.options].find(o =>
        o.value === text || o.textContent.trim() === text)?.value, name);
      if (match === undefined) throw Error("missing option " + name);
      await item.selectOption({ value: match });
    } else {
      item = field.locator('[data-insp-option="' + name + '"]').filter({visible:true}).first();
      if (!await item.count()) item = field.getByRole("button", { name, exact: true }).first();
      if (!await item.isVisible()) throw Error("missing option " + name);
      if (keyboard) { await item.focus(); await item.press("Space"); }
      else await item.click();
      await frames(p);
      if (!await field.evaluate((e: any) => e.contains(e.ownerDocument.activeElement))) this.fail("focus left setting");
    }
    await quiet(p);
    await expandStyle(p);
    await this.checkPanel(name);
  }
  private async checkPanel(name: string) {
    const saw = this.state.panel = await this.panel();
    if (saw !== name && !(numeric(this.row) && name && saw && Number(name) === Number(saw))) {
      this.fail("panel expected " + N(name) + " got " + N(saw));
    }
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
    return draw(frame, one.q, this.row.measure);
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
    return draw(v, one.q, this.row.measure);
  }
  private begin(pressed: string) {
    this.state = { pressed, panel: "?", stored: "?", canvas: "?", visitor: "?", issues: [] };
  }
  private fail(reason: string) { this.state.issues.push(reason); }
  private finish() {
    if (this.state.issues.length) this.errors.push(N(this.state));
  }
  private async attempt(fn: () => Promise<unknown>) {
    try { await fn(); } catch (e) { this.fail(brief(e)); }
  }
  private async scene(value: Value, stage: "base" | "choice" | "old" | "reset") {
    const record = async (key: "canvas" | "visitor") => {
      const got = this.state[key] = await (key === "canvas" ? this.canvas() : this.live());
      if (stage === "base") {
        if (key === "canvas") this.canvasBefore = got;
        else this.liveBefore = got;
        return;
      }
      const first = key === "canvas" ? this.canvasBefore : this.liveBefore;
      const want = stage === "reset" ? first?.value : expected(this.row, value, this.width, first);
      if (!got || got.value !== want) this.fail(key + " expected " + N(want));
    };
    await Promise.all([this.attempt(() => record("canvas")), this.attempt(() => record("visitor"))]);
    if (this.state.canvas?.value !== this.state.visitor?.value) this.fail("canvas and visitor disagree");
    if (this.row.measure === "picked" && value && value !== "none" && stage === "choice") {
      await this.attempt(async () => {
        const reduced = await this.live(true);
        if (reduced?.value !== "none") this.fail("reduced motion " + N(reduced));
      });
    }
  }
  private async storage(before: Obj, value: Value, reset = false) {
    const actual = await this.read(), want = structuredClone(reset ? this.initial : before);
    this.state.stored = { [this.row.path]: this.value(actual) };
    if (!reset) {
      const owner = this.owner(want);
      put(owner, this.row.path, value);
      // The validator removes the empty option group when its last leaf goes.
      const keys = this.row.path.split(".");
      keys.pop();
      while (keys.length) {
        const node = get(owner, keys.join("."));
        if (!node || Object.keys(node).length) break;
        put(owner, keys.join("."), null);
        keys.pop();
      }
    }
    if (this.value(actual) !== value) this.fail("stored expected " + N(value));
    if (!equal(actual, want)) {
      const changes: string[] = [];
      function diff(a: any, b: any, path: string) {
        if (equal(a,b) || changes.length >= 5) return;
        if (a && b && typeof a === "object" && typeof b === "object") {
          for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], path + "." + k);
        } else changes.push(path + "=" + String(N(b)).slice(0, 45));
      }
      diff(want, actual, "");
      this.fail("extra or missing stored changes " + changes.join(","));
    }
  }
  private async history(action: "undo" | "redo", name: string) {
    const menu = this.p.locator("[data-studio-topbar] details.builder-context").first();
    const toggle = menu.locator("summary").first();
    if (!await toggle.isVisible()) throw Error(action + " menu missing");
    if (await menu.getAttribute("open") === null) await toggle.click();
    try {
      const button = menu.locator('[data-studio-act="' + action + '"]');
      if (!await button.isVisible() || await button.isDisabled()) throw Error(action + " unavailable");
      await button.click();
    } finally {
      if (await menu.getAttribute("open") !== null) await toggle.click();
    }
    await quiet(this.p);
    await this.open();
    await this.checkPanel(name);
    const saw = await this.canvas();
    const want = action === "undo" ? this.canvasBefore?.value :
      expected(this.row, this.row.choices[name]!, this.width, this.canvasBefore);
    if (saw?.value !== want) this.fail(action + " canvas " + N(saw) + " expected " + want);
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
      sent[0].path !== API + (themed(this.row) ? this.themePath : this.section)) {
      this.fail("Save " + N(sent.map(s => [s.path, s.status])) + " " + (issue || ""));
    }
  }
  private async verify(name: string, before: Obj, value: Value, reset = false) {
    await this.attempt(() => this.save());
    await this.attempt(() => this.storage(before, value, reset));
    await this.attempt(async () => {
      await reload(this.p);
      await this.open();
      await this.checkPanel(name);
    });
    await this.scene(value, reset ? "reset" : "choice");
  }
  private async choice(name: string, first: boolean, old = false) {
    this.begin((old ? "replace older with " : "") + (name || "empty"));
    const value = this.row.choices[name]!;
    await this.attempt(async () => {
      const before = await this.read();
      this.state.stored = this.value(before);
      await this.pick(name, old);
      await this.attempt(async () => {
        const preview = await this.canvas();
        const want = expected(this.row, value, this.width, this.canvasBefore);
        if (preview?.value !== want) this.fail("before Save canvas " + N(preview) + " expected " + want);
      });
      if (first) {
        await this.attempt(() => this.history("undo", this.panelBefore));
        await this.attempt(() => this.history("redo", name));
        if (await this.panel() !== name) await this.pick(name);
      }
      await this.verify(name, before, value);
    });
    this.finish();
  }
  private async reset() {
    this.begin("Reset");
    await this.attempt(async () => {
      const field = this.field;
      const reset = field.locator("[data-look-reset],[data-insp-reset],button[aria-label^='Reset']")
        .or(field.getByRole("button", { name: /^Reset\b/ })).filter({visible:true}).first();
      if (!await reset.isVisible()) throw Error("NOT OFFERED Reset " + this.row.control);
      await reset.click();
      await quiet(this.p);
      await this.open();
      await this.checkPanel(this.panelBefore);
      await this.verify(this.panelBefore, this.initial, this.value(this.initial), true);
    });
    this.finish();
  }
  private async older() {
    this.begin("older " + this.row.path + "=" + this.row.older);
    await this.attempt(async () => {
      await this.prepare(true);
      const stored = this.state.stored = this.value(await this.read());
      if (stored !== this.row.older) this.fail("older seed not stored");
      await this.checkPanel(selected(this.row, this.row.older)!);
      await this.scene(this.row.older, "old");
    });
    this.finish();
    const replacement = Object.keys(this.row.choices).find(k => this.row.choices[k] !== this.row.older && k !== "");
    await this.choice(replacement!, false, true);
  }
  async exercise(row: Setting, width: number) {
    this.row = row;
    this.width = width;
    this.errors = [];
    this.canvasBefore = this.liveBefore = undefined;
    this.begin("open " + row.control);
    try {
      await this.prepare(false);
      this.initial = await this.read();
      this.state.stored = this.value(this.initial);
      this.panelBefore = this.state.panel = await this.panel();
      await this.scene(null, "base");
      this.finish();
      if (row.measure === "band") {
        const roles = await this.field.locator("select option").evaluateAll((opts: any[]) =>
          opts.filter(o => !o.disabled && /^[a-z][a-z_]+$/.test(o.value) && o.hasAttribute("data-insp-colour"))
            .map(o => [o.value, o.getAttribute("data-insp-colour")]));
        for (const [key, hex] of roles) if (/^#[0-9a-f]{6}$/i.test(hex)) {
          row.choices[key] = key;
          bandColours[key] = "rgb(" + [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)).join(", ") + ")";
        }
      }
      const names = Object.keys(row.choices);
      // A press on the already selected default would not exercise Save.
      // Start with a change and finish away from the default for Reset.
      const i = names.findIndex(k => k !== this.panelBefore && row.choices[k] !== this.value(this.initial) && k !== "");
      if (i > 0) names.unshift(...names.splice(i, 1));
      for (const [index, name] of names.entries()) await this.choice(name, index === 0);
      if (this.value(await this.read()) === this.value(this.initial)) await this.choice(names[0]!, false);
      await this.reset();
      await this.older();
      if (row.name.includes("ST-062")) {
        await this.failedSaves();
        if (width === 390) await this.longLabel();
      }
    } catch (e) { this.fail(brief(e)); this.finish(); }
    if (this.errors.length) throw Error(row.name + " " + width + " " + this.errors.join(" | "));
  }
  private async longLabel() {
    const body = seed(this.original, this.row, false);
    const question = partOf(body);
    question.choices[0].label = "I want to compare the different choices and read the full details of every option before I decide which one works best for me and my family.";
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
            const button = d.querySelector("button[data-lg-choice]");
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
  // belongs to a setting press. Exercise the shared Save path on ST-062.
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
      await this.pick("Right");
      replies.way = "refused";
      const issue = await pressAndHear(p, button, this.mine, refused);
      if (issue || !equal(before, await this.read()) || (await p.locator("body").innerText()).includes("x".repeat(40))) {
        this.fail("refusal did not preserve draft/store or leaked server text");
      }
      await this.checkPanel("Right");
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
        await this.checkPanel("Right");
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
      await this.storage(before, "right");
      await reload(p);
      await this.open();
      await this.checkPanel("Right");
      if (await unconfirmed.count() || replies.asked.length !== n + 1) this.fail("lost reply not reconciled");
      await this.scene("right", "choice");
    } catch (e) { this.fail(brief(e)); }
    finally {
      replies.way = "right";
      await p.unroute(url, intercept);
      this.finish();
    }
  }
}
