import { isDeepStrictEqual as equal } from "node:util";
import { API } from "./t39-stage";
import { saveSection } from "./dyn-look-section-save";
import { visitor, text } from "./t41-stage";
import { world, openEditor, quiet, reload, expandStyle, phone, N,
  type World, type One, type Tab, type Obj, type Ed } from "./dyn-t308-page";
import { answers, line, pressAndHear, settle } from "./dyn-t308-pieces";
import { draw, places } from "./dyn-t387-draw";
import { canvasDone, checkStand, inPlay, PATIENCE, press, showRow, shown, type Plant, type Stand } from "./dyn-t387-frame";

export interface Setting {
  name: string;
  part: string;
  control: string;
  path: string;
  choices: Record<string, string>;
  older: string;
  measure: "field" | "layout" | "tick" | "shake" | "fill";
}
type Value = string | null;
const brief = (e: unknown) => String(e).replace(/\s+/g, " ").slice(0, 200);
const get = (o: Obj, path: string): any => path.split(".").reduce((a, k) => a?.[k], o) ?? null;
function put(o: Obj, path: string, value: Value) {
  const keys = path.split("."), key = keys.pop()!;
  const parent = keys.reduce((a, k) => a[k] ??= {}, o);
  if (value == null) delete parent[key];
  else parent[key] = value;
}
const partOf = (body: Obj) => body.content_json.components[1] as Obj;

const selected = (r: Setting, v: string) => Object.keys(r.choices).find(k => r.choices[k] === v)!;
const moves = (r: Setting) => ["tick", "shake", "fill"].includes(r.measure);
const expected = (value: string) => value.replace(/^label_/, "");

function seed(original: Obj, rows: Setting[], older: boolean) {
  const body = structuredClone(original), c = partOf(body);
  c.required = true;
  delete c.look;
  delete c.layout;
  delete c.design_overrides;
  if (c.type === "PhoneInputQuestion") c.props.label = "Phone";
  if (c.type === "ZIPInputQuestion") c.props.label = "ZIP code";
  if (c.type === "AddressAutocompleteQuestion") {
    c.props.fields = ["street", "city", "state", "zip"].map(field => ({ field, mode: "autofill", required: true }));
    c.props.maps = { enabled: true, jobs: { autocomplete: true },
      fills: { street: "property_street", city: "town", state: "region", zip: "postal" } };
  }
  // Keep the original sibling options. Remove empty groups on the unedited copy.
  for (const row of rows) {
    put(c, row.path, older ? row.older : null);
    const group = row.path.slice(0, row.path.lastIndexOf("."));
    if (!Object.keys(get(c, group) ?? {}).length) put(c, group, null);
  }
  return body;
}

// T313 session with T308's editor, response interception and visitor stage.
export class Session {
  private constructor(readonly w: World, readonly one: One, readonly original: Obj, readonly rows: Setting[]) {}
  private p!: Ed;
  private visitors = new Map<number, Tab>();
  private replies!: Awaited<ReturnType<typeof answers>>;
  private row!: Setting;
  private width = 0;
  private errors: string[] = [];
  private state: Obj = {};
  private initial!: Obj;
  private panelBefore = "";
  private played = false;
  /** a planted fault, only from dyn-t387-2-plants.test.ts */
  plant?: Plant;
  static async start(rows: Setting[]) {
    const entry = rows[0]!.part;
    const w = await world([entry]);
    try {
      const one = w.parts.get(entry);
      if (!one) throw Error(w.failed.get(entry) || entry);
      const { content_json, dyn } = await w.s.send("GET", "/sections/" + one.id);
      return new Session(w, one, { content_json, ...(dyn && { dyn }) }, rows);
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
    const { content_json, dyn } = await this.w.s.send("GET", this.section);
    return { content_json, ...(dyn && { dyn }) } as Obj;
  }
  private value(body: Obj) { return get(partOf(body), this.row.path) as Value; }
  private async prepare(old: boolean) {
    await this.w.s.send("PATCH", this.section, seed(this.original, this.rows, old));
    if (!this.p) {
      this.p = await openEditor(this.w.s, this.one, this.width, async p => {
        if (this.one.entry === "part-address") await p.addInitScript(places);
        this.replies = await answers(this.w.s, p, this.mine);
      });
    } else {
      await this.p.setViewportSize({ width: this.width, height: this.width === 390 ? 844 : 900 });
      await reload(this.p);
    }
  }
  private async open() {
    const { p, one, row } = this;
    const box = p.locator('[data-insp-entry="' + one.entry + '"]').filter({ visible: true }).first();
    if (!await box.isVisible()) {
      const target = p.locator('[data-outline-qid="' + one.q + '"] [data-outline-row]').first();
      await target.evaluate((e: any) => e.click());
      await settle(p);
    }
    await showRow(box, row.control, [row.control.includes("/animation/") ? "Animation" : "Style"], async () => { await expandStyle(p); await settle(p); });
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
    }, { phone, q: one.q, width }, { timeout: PATIENCE });
    const frame = await (await p.locator(phone).elementHandle())!.contentFrame();
    if (!frame) throw Error("missing preview");
    await this.plant?.canvas?.(frame);
    // No click in here: in the canvas it means "select this part", and the panel would leave the question.
    return draw(frame, one.q, this.row, moves(this.row));
  }
  private async live() {
    const { width, one } = this;
    let v = this.visitors.get(width);
    if (!v) {
      v = await visitor(this.w.s, one.slug, width);
      v.setDefaultTimeout(PATIENCE);
      v.setDefaultNavigationTimeout(PATIENCE);
      this.visitors.set(width, v);
      if (one.entry !== "part-address") {
        await settle(v);
        await this.plant?.visitor?.(v);
        return draw(v, one.q, this.row);
      }
      await v.addInitScript(places);
    }
    await v.reload({ waitUntil: "domcontentloaded" });
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    await settle(v);
    await this.plant?.visitor?.(v);
    return draw(v, one.q, this.row);
  }
  /** The visitor's page; and once for each movement the same in Play. */
  private async seen(value: Value) {
    const saw = await this.live();
    if (!moves(this.row) || this.played || this.plant || value === null || value === "none" || this.value(await this.read()) !== value) return { saw };
    this.played = true;
    const inside = await inPlay(this.w.s, this.one, this.width, p => p.addInitScript(places), frame => draw(frame, this.one.q, this.row)).catch(e => "not opened: " + brief(e));
    return inside === value ? { saw } : { saw, no: "like Play, which shows " + inside };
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
  private async scene(want: string) {
    const [canvas, visitor] = await Promise.all([this.canvas().catch(e => "error " + brief(e)), this.live().catch(e => "error " + brief(e))]);
    Object.assign(this.state, { canvas, visitor });
    if (canvas !== (moves(this.row) ? "at rest" : want) || visitor !== want) this.fail("expected " + want);
  }

  private async storage(value: Value) {
    const actual = await this.read();
    const want = structuredClone(this.initial);
    const path = this.row.path;
    this.state.stored = { [path]: this.value(actual) };
    if (value !== null) {
      // An alternative single leaf on this part is fine. It must account
      // for the entire delta, including after switching between choices.
      let location = path;
      if (this.value(actual) === null) {
        function find(node: Obj, original: Obj | undefined, prefix: string) {
          for (const [key, v] of Object.entries(node)) {
            if (equal(v, original?.[key])) continue;
            if (v === value) location = prefix + key;
            else if (v && typeof v === "object") find(v, original?.[key], prefix + key + ".");
          }
        }
        find(partOf(actual), partOf(this.initial), "");
      }
      put(partOf(want), location, value);
      this.state.stored = { [location]: get(partOf(actual), location) };
    }
    if (!equal(want, actual)) {
      const changes: string[] = [];
      function diff(a: any, b: any, key: string) {
        if (equal(a, b) || changes.length >= 5) return;
        if (a && b && typeof a === "object" && typeof b === "object") {
          for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], key + "." + k);
        } else changes.push(key + "=" + String(N(b)).slice(0, 65));
      }
      diff(want, actual, "");
      this.fail("expected " + N(value) + " once, section differs " + changes.join(","));
    }
    return equal(want, actual);
  }
  private async save() {
    const { p, replies } = this;
    const n = replies.asked.length;
    const button = p.locator("#lg-section-save");
    if (!await button.isEnabled()) throw Error("Save disabled");
    // Listen before the click, and require this section's reply even if
    // another PATCH happened while the confirmation was open.
    const [response] = await Promise.all([
      p.waitForResponse(r => this.mine(r.request().method(), new URL(r.url()).pathname), { timeout: PATIENCE }),
      saveSection(p),
    ]);
    if (!response.ok()) throw Error("section Save " + response.status());
    await quiet(p);
    const sent = replies.asked.slice(n);
    if (sent.length !== 1 || sent[0]?.status !== 200)
      this.fail("Save " + N(sent.map(s => [s.path, s.status])));
  }
  private stand(): Stand {
    return {
      control: () => this.field, settle: async () => { await quiet(this.p); await expandStyle(this.p); await canvasDone(this.p)(); },
      body: () => this.read(), saveButton: () => this.p.locator("#lg-section-save"),
      save: async () => { await this.save(); await this.plant?.saved?.(); },
      names: async () => { await this.plant?.panel?.(this.field); return shown(this.field); },
      reload: async () => { await this.plant?.reloading?.(); await reload(this.p); await this.open(); },
      put: body => this.w.s.send("PATCH", this.section, body),
      canvas: async () => ({ saw: await this.canvas() }), visitor: async (_, value) => this.seen(value as Value),
    };
  }
  /** The record changed behind everybody's back, for a planted fault. */
  async store(change: (part: Obj) => void) {
    const body = await this.read(); change(partOf(body));
    this.w.s.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(body.content_json), this.one.id);
  }
  async exercise(row: Setting, width: number) {
    this.played = false;
    this.width = width;
    this.row = row;
    this.errors = [];
    this.begin("open " + row.control);
    try {
      await this.prepare(false);
      await this.open();
      this.initial = await this.read();
      this.state.stored = this.value(this.initial);
      if (this.state.stored !== null) this.fail("expected unset baseline");
      this.panelBefore = (await shown(this.field))[0] ?? "";
      this.finish();
      this.errors.push(...await checkStand({
        id: row.name, control: row.control, width, choices: row.choices, owners: ["content_json.components.1." + row.path],
        moves: moves(row),
        wrong: (_, value, saw, __, side) => moves(row) && side === "canvas" ? saw === "at rest" ? "" : "at rest" : saw === expected(String(value)) ? "" : expected(String(value)),
        older: { name: selected(row, row.older), body: clean => { put(partOf(clean), row.path, row.older); return clean; } },
      }, this.stand()));
      if (!this.plant && row.measure === "layout") await this.failedSaves();
      if (!this.plant && width === 1280 && row === this.rows.at(-1)) await this.longSentence();
    } catch (e) { this.fail(brief(e)); this.finish(); }
    if (this.errors.length) throw Error(row.name + " " + width + " " + this.errors.join(" | "));
  }
  // T313 long-copy sweep, once per screen. The settings are enums, so
  // supply the long sentence in the copy directly above the input.
  private async longSentence() {
    const body = seed(this.original, this.rows, true);
    const sentence = "Enter your answer in the space provided and take a moment to check that everything is correct before continuing to the next question.";
    body.content_json.components[0] = text("long_intro", sentence);
    this.begin("long sentence");
    try {
      await this.w.s.send("PATCH", this.section, body);
      await reload(this.p);
    } catch (e) { this.fail(brief(e)); this.finish(); return; }
    for (const width of [390, 641, 768, 900, 1024, 1280]) {
      this.begin("long sentence " + width);
      await this.attempt(async () => {
        await this.p.setViewportSize({ width, height: 900 });
        await this.open();
        this.state.panel = await this.field.evaluate((el: any) => el.scrollWidth - el.clientWidth);
        const v = await visitor(this.w.s, this.one.slug, width);
        try {
          await settle(v);
          this.state.visitor = await v.getByText(sentence, { exact: true }).first().evaluate((el: any) => {
            const doc = el.ownerDocument.documentElement;
            return Math.max(doc.scrollWidth - doc.clientWidth, el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight);
          });
          if (this.state.panel > 1 || this.state.visitor > 1) this.fail("overflow in px");
        } finally { await v.context().close(); }
      });
      this.finish();
    }
  }

  // A row saves one owner. No archive/delete/duplicate or second resource
  // belongs to a setting press. Exercise the shared Save path on B348.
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
      await this.open();
      const choice = this.panelBefore === "Stacked" ? "Side by side" : "Stacked";
      const value = this.row.choices[choice]!;
      const before = await this.read();
      await this.pick(choice);
      replies.way = "refused";
      const issue = await pressAndHear(p, button, this.mine, refused);
      if (issue || !equal(before, await this.read()) || (await p.locator("body").innerText()).includes("x".repeat(40))) {
        this.fail("refusal did not preserve draft/store or leaked server text");
      }
      await this.checkPanel(choice);
      await p.route(url, intercept);
      for (const kind of ["503", "offline"]) {
        fault = kind;
        const n = requestOrder.length;
        const all = p.locator("[data-insp-save-all]");
        await button.click();
        await quiet(p);
        if (await all.isVisible()) await all.click();
        await quiet(p);
        const told = await unconfirmed.first().waitFor({ timeout: PATIENCE }).then(() => true, () => false);
        if (!told || !equal(before, await this.read()) || requestOrder.length === n ||
          (await p.locator("body").innerText()).includes("private error")) this.fail(kind + " failed confirmation check");
        await this.checkPanel(choice);
      }
      fault = "";
      requestOrder.length = 0;
      const n = replies.asked.length;
      replies.way = "lost";
      await pressAndHear(p, button, this.mine, unconfirmed);
      await quiet(p);
      if (requestOrder[0] !== "GET" || replies.asked.length !== n + 1) this.fail("retry must read then write once " + N(requestOrder));
      await this.storage(value);
      await reload(p);
      await this.open();
      await this.checkPanel(choice);
      if (await unconfirmed.count() || replies.asked.length !== n + 1) this.fail("lost reply not reconciled");
      await this.scene(value);
    } catch (e) { this.fail(brief(e)); }
    finally {
      replies.way = "right";
      await p.unroute(url, intercept);
      this.finish();
    }
  }
}
