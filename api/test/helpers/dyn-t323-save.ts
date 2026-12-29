// T323: Screen settings and Section of a section in a funnel of three screens, and their Save. Written blind, from the page and its cases.
import type { Locator, Page } from "playwright";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { EDITOR, openKit, type Obj } from "./t02-nothing-lost";

export type Kit = Awaited<ReturnType<typeof openKit>>;
export const N = JSON.stringify;
export const say = (s: string) => { process.stdout.write(s.replace(/\s+/g, " ").slice(0, 900) + "\n"); };
export const vis = (p: Page | Locator, css: string) => p.locator(css).filter({ visible: true });
export const SCREEN = "[data-insp-entry=screen-settings]", SECTION = "[data-insp-entry=section-settings]";
export const PARTS: Obj[] = [
  { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
  { type: "Subheadline", question_id: "sub", bind: "section_subheadline" },
  { type: "TextBlock", question_id: "words", props: { role: "body", text: "Own words" } },
  { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
];
let made = 0;
export const funnel = (kit: Kit) => kit.quote(`T323 ${++made}`, ["First screen", "Middle screen", "Last screen"].map(headline => ({ headline, parts: structuredClone(PARTS) })));

/** The editor of one section, by finger at 390 and by mouse at 1280. */
export class Stage {
  constructor(readonly kit: Kit, readonly p: Page, readonly section: string, readonly width: number) {}
  static async open(kit: Kit, section: string, width: number, before?: (p: Page) => Promise<unknown>) {
    const p = await kit.open(width, width === 390 ? 844 : 900);
    await p.context().route("**/lg/runtime/lgfonts/**", async r => { // the editor's own Inter
      const res = await leadgenPublicRouter.request(new URL(r.request().url()).pathname, undefined, { ...kit.env, EDGE_INNER: "1" } as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      await r.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    });
    await before?.(p);
    const s = new Stage(kit, p, section, width); await s.load(); return s;
  }
  press(l: Locator) { return this.width === 390 ? l.tap() : l.click(); }
  async load(query = "") {
    await this.p.goto("about:blank"); await this.p.goto(`${EDITOR}/admin/leadgen/sections/${this.section}/edit${query}`);
    await vis(this.p, "[data-outline-row=part]").first().waitFor(); await this.rest();
  }
  /** Until nothing in the editor or its canvas changes for 700 ms, at most 12 s. */
  async rest() {
    const read = () => this.p.evaluate(`[document,...[...document.querySelectorAll("iframe")].map(f=>f.contentDocument)].map(d=>d&&d.body?d.body.innerText+d.body.innerHTML.length:"").join("|")`).catch(() => "loading " + Date.now());
    let was = await read(), since = Date.now();
    for (const end = Date.now() + 12_000; Date.now() < end && Date.now() - since < 700;) { await this.p.waitForTimeout(100); const now = await read(); if (now !== was) { was = now; since = Date.now(); } }
  }
  /** ⋯ on top, Funnel screens, Flow and screens, Screen settings, Look. */
  async screen() {
    const { p } = this;
    if (!await vis(p, SCREEN).count()) {
      const row = vis(p, "[data-insp-screen=screen-settings]");
      if (!await row.count()) {
        await this.press(vis(p, ".builder-menu summary").first()); await p.waitForTimeout(300);
        await this.press(p.getByText("Funnel screens", { exact: true }).filter({ visible: true }).first()); await p.waitForTimeout(500);
      }
      if (!await row.count()) await this.press(vis(p, "summary").filter({ hasText: "Flow and screens" }).first());
      await row.first().waitFor(); await this.press(row.first()); await vis(p, SCREEN).first().waitFor(); await this.rest();
    }
    const look = vis(p, `${SCREEN} [role=tab]`).filter({ hasText: /^\s*Look\s*$/ });
    if (await look.count() && await look.first().getAttribute("aria-selected") !== "true") { await this.press(look.first()); await this.rest(); }
    await this.folds(SCREEN);
  }
  async sectionPanel() {
    if (!await vis(this.p, SECTION).count()) { await this.press(vis(this.p, "[data-outline-row=section]").first()); await vis(this.p, SECTION).first().waitFor(); await this.rest(); }
    await this.folds(SECTION);
  }
  /** Opens every closed fold of the panel by its head (never a menu). */
  async folds(panel: string) {
    for (let i = 0; i < 12; i++) {
      const head = vis(this.p, `${panel} details:not([open]):not(.menu):not(.builder-pop) > summary`);
      if (!await head.count()) return;
      await this.press(head.first()); await this.p.waitForTimeout(150);
    }
  }
  /** The control under this name in the open panel. */
  control(panel: string, name: string) { return vis(this.p, `${panel} [data-insp-control]`).filter({ has: this.p.getByText(name, { exact: true }) }).last(); }
}

export const REFUSED = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.";
export type Fault = "" | "400" | "500" | "no connection" | "lost";
export type Half = "funnel" | "section";
/** One setting: where it stands, where it is stored, what is stored before, what is picked, what another window stores. */
export interface Setting { name: string; half: Half; panel: string; start: string; ours: string; theirs: string }
export const HEADER: Setting = { name: "Header", half: "funnel", panel: SCREEN, start: "Theme", ours: "Hide on this screen", theirs: "Theme" };
export const SLIDES: Setting = { name: "Sheet slides up", half: "section", panel: SCREEN, start: "300", ours: "700", theirs: "900" };
export const SUBTITLE: Setting = { name: "Subtitle", half: "section", panel: SECTION, start: "Made for you", ours: "Ready in a minute", theirs: "Their subtitle" };
export const SHOW: Setting = { name: "Show as", half: "section", panel: SECTION, start: "A screen", ours: "A pop-up", theirs: "A screen" };

/** One line per check; the red ones come together at the end. */
export class Lines {
  bad: string[] = [];
  constructor(readonly id: string, readonly width: number) {}
  is(what: string, wanted: unknown, saw: unknown, ok = N(wanted) === N(saw), t337 = false) {
    const text = (v: unknown) => (typeof v === "string" ? v : N(v) ?? "nothing").slice(0, 330);
    const s = `T323 | ${this.id} | ${what} ${this.width} | wanted ${text(wanted)} | saw ${text(saw)} | ${ok ? "ok" : `WRONG: ${what}${t337 ? " (waits for T337)" : ""}`}`;
    say(s); if (!ok) this.bad.push(s); return ok;
  }
  note(what: string, saw: string, mark = "SEEN") { say(`T323 | ${this.id} | ${what} ${this.width} | saw ${saw} | ${mark}`); }
  end() { if (this.bad.length) throw new Error(this.bad.join("\n")); }
}
interface Asked { half: Half | "other"; write: boolean; status: number }

export class SaveStage extends Stage {
  settings: Setting[] = []; quote = { id: "", funnel: "", variant: "", sections: [] as string[] };
  fault: Fault = ""; at: Half | "both" = "both"; hold = 0;
  /** Readings and writes of the section and of the funnel's screens, in order. 0 = no answer came. */
  log: Asked[] = []; private loads = 0;
  /** Every sentence the page showed since the last press of Save. */
  heard = new Set<string>();
  static async make(kit: Kit, width: number, settings: Setting[], popup: boolean) {
    const q = await funnel(kit), id = q.sections[1]!;
    await kit.send("PATCH", `/sections/${id}`, { subheadline_text: SUBTITLE.start, ...(popup && { display_mode: "popup", dyn: { popup_sheet: { enter_ms: Number(SLIDES.start) } } }) });
    const base = await Stage.open(kit, id, width), s = new SaveStage(kit, base.p, id, width);
    s.settings = settings; s.quote = q; await s.wire(); await s.show(); return s;
  }
  private kind(u: URL): Asked["half"] { return u.pathname.endsWith(`/sections/${this.section}`) ? "section" : u.pathname.endsWith("/dyn/l12/flow") ? "funnel" : "other"; }
  private async wire() {
    const { p } = this; p.on("load", () => { this.loads++; });
    await p.route(u => u.pathname.startsWith("/api/admin/"), async route => {
      const r = route.request(), u = new URL(r.url()), half = this.kind(u), write = r.method() !== "GET", one: Asked = { half, write, status: 0 };
      if (half === "other") return this.fault === "no connection" ? route.abort("internetdisconnected") : route.fallback();
      this.log.push(one);
      const hit = !!this.fault && (this.at === "both" || this.at === half);
      if (write && this.hold) await new Promise(x => setTimeout(x, this.hold));
      if (this.fault === "no connection" && hit) return route.abort("internetdisconnected");
      if (hit && (this.fault === "500" || this.fault === "400" && write)) { one.status = Number(this.fault); return route.fulfill({ status: one.status, json: { error: "words of the server" } }); }
      if (hit && write) { // lost: the server stores it, the answer never comes
        const res = await this.kit.ask(u.pathname + u.search, { method: r.method(), headers: r.headers(), body: r.postData() });
        one.status = res.status; return route.abort("connectionreset");
      }
      void r.response().then(x => { one.status = x?.status() ?? 0; }).catch(() => {});
      return route.fallback();
    });
  }
  async show(at = this.settings[0]!) { await (at.panel === SCREEN ? this.screen() : this.sectionPanel()); }
  row(at: Setting) {
    return at.name === "Subtitle" ? vis(this.p, at.panel).first().locator('xpath=(.//*[normalize-space(text())="Subtitle"]/following::textarea)[1]')
      : vis(this.p, `${at.panel} [data-insp-control$="/${at.name.toLowerCase().replaceAll(" ", "-")}"]`).last();
  }
  private typed(at: Setting) { return at.name === "Subtitle" ? this.row(at) : this.row(at).locator("input:not([type=hidden])").first(); }
  private box(at: Setting) { return at.name === "Subtitle" || /^Sheet slides/.test(at.name); }
  async choose(at: Setting, value: string) {
    await this.show(at);
    if (this.box(at)) { await this.typed(at).fill(value); await this.typed(at).press("Tab"); } else await this.press(this.row(at).locator(`button[data-insp-option=${N(value)}]`).first());
    await this.rest();
  }
  async shown(at: Setting): Promise<string> {
    await this.show(at);
    if (this.box(at)) return await this.typed(at).inputValue();
    return (await this.row(at).locator("button[aria-pressed=true],button[aria-checked=true]").filter({ visible: true }).allInnerTexts()).join("+") || "none picked";
  }
  flow(): Obj {
    const rows = this.kit.database.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=(SELECT id FROM leadgen_quotes WHERE public_id=?)").all(this.quote.id) as Obj[];
    return rows.map(r => JSON.parse(r.json)).find(j => j.screens) ?? { v: 1 };
  }
  async stored(at: Setting): Promise<string> {
    if (at.half === "funnel") { const v = (this.flow().screens ?? []).find((s: Obj) => s.section === this.section)?.header; return v === "hide" ? "Hide on this screen" : v === undefined ? "Theme" : N(v); }
    const row = this.kit.database.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(this.section) as Obj;
    return at.name === "Subtitle" ? String(row.subheadline_text) : at.name === "Show as" ? row.display_mode === "popup" ? "A pop-up" : "A screen" : String(JSON.parse(row.dyn_json ?? "{}").popup_sheet?.enter_ms ?? "nothing");
  }
  /** Another window stores the funnel's screens, through the server's own way. */
  async putFlow(json: Obj) {
    const row = this.kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id=?").get(this.quote.id) as Obj;
    await this.kit.send("PUT", `/dyn/l12/flow?quote_id=${this.quote.id}`, json).catch(() => this.kit.send("PUT", `/dyn/l12/flow?quote_id=${row.id}`, json));
  }
  writes(half: Half, from = 0) { return this.log.slice(from).filter(x => x.write && x.half === half); }
  order(from = 0) { return this.log.slice(from).filter(x => x.half !== "other").map(x => `${x.write ? "WRITE" : "read"} ${x.half} ${x.status}`).join(" > ") || "nothing sent"; }
  private async listen() {
    for (const s of await this.p.evaluate(`[...document.querySelectorAll("body *")].filter(e=>e.childElementCount<3&&!e.matches("script,style,option,textarea")&&e.checkVisibility()&&/saved|confirmed|another window|words of the server|try again|not stored/i.test(e.innerText||"")&&(e.innerText||"").length<200).map(e=>e.innerText.trim().replace(/\\s+/g," "))`).catch(() => []) as string[]) this.heard.add(s);
  }
  async standing() { this.heard.clear(); await this.listen(); return [...this.heard]; }
  save = () => this.p.locator("#lg-section-save");
  /** Presses Save ('Save for all' where asked), waits until nothing is sent for 1.5 s and the page rests. */
  async hit(how: (b: Locator) => Promise<unknown> = b => this.press(b)) {
    const { p } = this, from = this.log.length; this.heard.clear();
    for (let i = 0; i < 20 && await this.save().isDisabled(); i++) await p.waitForTimeout(100);
    if (await this.save().isDisabled()) return "Save can't be pressed";
    await how(this.save());
    const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
    let asked = false, n = -1, since = Date.now();
    for (const end = Date.now() + 15_000; Date.now() < end && Date.now() - since < 1500 + this.hold;) {
      if (!asked && await all.count().catch(() => 0)) { asked = true; await this.press(all.first()).catch(() => {}); since = Date.now(); }
      await this.listen(); const now = this.log.length * 1000 + this.log.filter(x => x.status).length + this.loads; if (now !== n) { n = now; since = Date.now(); }
      await p.waitForTimeout(80);
    }
    await vis(p, "[data-outline-row=part]").first().waitFor(); await this.rest(); await this.listen();
    return this.order(from) + (asked ? " (after 'Save for all')" : "");
  }
}
/** Opens the stage, runs the trial, prints a stop as a red line. */
export async function trial(kit: Kit, id: string, width: number, settings: Setting[], popup: boolean, run: (s: SaveStage, t: Lines) => Promise<void>) {
  const t = new Lines(id, width); let s: SaveStage | null = null;
  try {
    s = await SaveStage.make(kit, width, settings, popup);
    for (const x of settings) if (!(x === HEADER)) t.is(`${x.name} before the test, shown and stored`, [x.start, x.start], [await s.shown(x), await s.stored(x)]);
    await run(s, t);
  } catch (e) {
    t.bad.push(`T323 | ${id} | stopped ${width} | ${String(e).slice(0, 500)}`); say(t.bad.at(-1)!);
    if (process.env.D2_PICS) await s?.p.screenshot({ path: `${process.env.D2_PICS}/stopped-${id}-${width}.png` }).catch(() => {});
  } finally { await s?.p.context().close(); }
  t.end();
}
