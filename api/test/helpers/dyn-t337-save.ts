import * as S941 from "./s941";
// T337: the panel's Save, on a setting of words and on a number. Written blind, from the page and its cases.
import type { Request } from "playwright";
import { setup, Row, type Setting } from "./dyn-t309-table";
import { picsDir, world, type Obj, type Tab, type World } from "./dyn-t226-page";
import { editor } from "./t41-stage";
import { API } from "./t39-stage";
import { byName, line, settle } from "./dyn-t247-pieces";

export interface Size { part: string; name: string; control: string; kind: "words" | "number" }
export const SIZES: Record<string, Size> = {
  cycle: { part: "cycle", name: "Size", control: "part-cycle/style/size", kind: "words" },
  slider: { part: "slider", name: "Number size", control: "part-slider/style/number-size", kind: "number" },
  yes: { part: "yes-no", name: "Yes button Size", control: "part-yes-no/style/yes-button/size", kind: "words" },
  no: { part: "yes-no", name: "No button Size", control: "part-yes-no/style/no-button/size", kind: "words" }
};

/** T309's row knows the address of two folds only; here it is the one of rows.csv. */
export class SizeRow extends Row {
  constructor(w: World, readonly at: Size, f: Awaited<ReturnType<typeof setup>>, p: Tab) {
    super(w, at.part, { task: "T337", name: at.name, slug: at.control.split("/").at(-1)!, parts: [at.part], async run() {} } as Setting, f, p);
  }
  override get controlId() { return this.at.control; }
}
export const N = JSON.stringify;
export const say = (s: string) => { process.stdout.write(s.replace(/\s+/g, " ").slice(0, 900) + "\n"); };
export const START: Record<string, string> = { words: "Large", number: "22" };
export const PICKS: Record<string, string[]> = { words: ["Small", "Medium", "Small"], number: ["31", "35", "27"] };
export const REFUSED = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.";
export const ELSEWHERE = "Changed in another window. Copy your change, reload, then save again.";
export type Fault = "" | "400" | "500" | "no connection" | "lost";

/** One line per step; the red ones come together at the end. */
export class Lines {
  bad: string[] = [];
  constructor(readonly id: string, readonly at: Size, readonly width: number) {}
  is(what: string, wanted: unknown, saw: unknown, ok = N(wanted) === N(saw)) {
    const s = `T337 | ${this.id} | ${this.at.part} ${this.at.name} | ${what} ${this.width} | wanted ${typeof wanted === "string" ? wanted : N(wanted)} | saw ${typeof saw === "string" ? saw : N(saw)} | ${ok ? "ok" : "WRONG: " + what}`;
    say(s); if (!ok) this.bad.push(s);
    return ok;
  }
  /** Printed, not judged: as it was before this task, or a thing this test can't see. */
  note(what: string, saw: string, mark = "OLD") { say(`T337 | ${this.id} | ${this.at.part} ${this.at.name} | ${what} ${this.width} | saw ${saw} | ${mark}: ${what}`); }
  end() { if (this.bad.length) throw new Error(this.bad.join("\n")); }
}

export class SaveRow extends SizeRow {
  fault: Fault = "";
  /** Every request of the editor to the section, in order, with the status it got (0 = never got there). "GET" is the reading of
   *  the section itself; a reading below its address carries the rest of the address in its name. */
  log: { method: string; status: number; body: string }[] = [];
  /** Everything the page itself asks for, with its address (no ids). `ok` = no fault stood in its way. */
  seen: { says: string; patch: boolean; reads: boolean; ok: boolean }[] = [];
  private mark = 0; private loads = 0; private loadsAt = 0;
  /** Holds the refusal (fault 400) back until this ends. */
  hold: (() => Promise<unknown>) | null = null;
  private held: Request | null = null;
  /** Just before the refusal is let go: the page gives a Save up after 15 s (save-fetch.ts). */
  alive() { const lost = this.held?.failure(); if (lost) throw Error("the held answer was given up by the page before it was let go: " + lost.errorText); }
  /** Did the page say 'Saved.' since the last press? */
  saved = false;
  /** Before the last PATCH: what the page asked for since the answer before it, and since the press. */
  before = { read: false, says: "nothing" };
  /** Where the hand was after the last press, before this test opens the panel again. */
  hand = { at: "", off: false, anew: false };
  /** Registered after start(), so it is asked before the answers of T309's row. */
  async wire() {
    const { p } = this;
    p.on("load", () => { this.loads++; });
    p.on("request", r => {
      if (!["fetch", "xhr", "document"].includes(r.resourceType())) return;
      const u = new URL(r.url()), home = API + this.section, own = u.pathname === home, ok = this.fault !== "500" && this.fault !== "no connection";
      const path = u.pathname.replace(this.section, "/sections/<section>").replace(/\b[a-z]{2,5}_[0-9A-Za-z]{16,}/g, "<id>");
      this.seen.push({ says: r.method() + " " + path + (ok ? "" : " (failed)"), patch: own && r.method() === "PATCH", reads: own && r.method() === "GET", ok });
    });
    await p.route(u => u.pathname.startsWith("/api/") || u.pathname.startsWith(API), async route => {
      const r = route.request(), path = new URL(r.url()).pathname, home = API + this.section, own = path === home, patch = own && r.method() === "PATCH";
      const one = { method: r.method() + (own ? "" : path.slice(home.length)), status: 0, body: r.postData() ?? "" };
      if (own || path.startsWith(home + "/") && !/preview/.test(path)) this.log.push(one);
      if (this.fault === "no connection") return route.abort("internetdisconnected");
      if (!patch) void r.response().then(x => { one.status = x?.status() ?? 0; }).catch(() => {});
      if (!own) return route.fallback();
      // 500: the reading after it fails too, else the page may rightly know that nothing was stored.
      if (patch && this.fault === "400" || this.fault === "500") {
        const code = Number(this.fault);
        if (patch && this.hold) S941.held("t337", "t337", r);
        if (patch && this.hold) { this.held = r; await this.hold(); }
        one.status = code;
        return route.fulfill({ status: one.status, contentType: "application/json", body: N({ error: "words of the server" }) });
      }
      if (patch && this.fault === "lost") this.replies.way = "lost";
      const at = this.replies.asked.length;
      // Beside this handler, never inside it: the next handler, the one that sends, starts only when this one has ended.
      if (patch) void (async () => { for (let i = 0; i < 300 && !one.status; i++) { await new Promise(r => setTimeout(r, 50)); one.status = this.replies.asked[at]?.status ?? 0; } })();
      return route.fallback();
    });
  }
  patches(from = 0) { return this.log.slice(from).filter(x => x.method === "PATCH"); }
  async choose(value: string) {
    if (this.at.kind === "words") await (await byName(this.control, value)).click();
    else { const i = this.control.locator("input").first(); await i.fill(value); await i.press("Tab"); }
    await settle(this.p); await this.p.waitForTimeout(350);
  }
  async shown(): Promise<string> {
    if (!await this.control.count()) return "the control is not in sight";
    if (this.at.kind === "number") return this.control.locator("input").first().inputValue();
    return (await this.control.locator("button[aria-pressed=true]").allInnerTexts()).map(s => s.trim()).join("+");
  }
  /** A stored Save loads the page anew: waits for the end of that, at most 15 s, and opens the part again where it isn't open. */
  private async calm(was: number, stored: boolean) {
    const { p } = this, end = Date.now() + 15_000;
    // Said to be saved by a reading alone: the page may load anew too, or not.
    for (let i = 0; !stored && this.saved && this.loads === was && i < 80; i++) await p.waitForTimeout(50);
    while (stored && this.loads === was && Date.now() < end) await p.waitForTimeout(50);
    const anew = this.loads !== was;
    if (stored && !anew) say(`T337 | ${this.at.part} ${this.at.name} | after a stored Save the page did not load anew within 15 s`);
    if (anew) {
      await p.waitForLoadState("load");
      await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached", timeout: 15_000 });
      while (await line(p, "Loading preview…").count() && Date.now() < end) await p.waitForTimeout(100);
      await p.waitForTimeout(700);
    } else await p.waitForTimeout(1500);
    await settle(p);
    this.hand = { at: await this.focus(), off: await this.saveButton.isDisabled(), anew };
    if (!await this.control.count()) await this.open();
  }
  async stored(): Promise<string> { return sizeOf(bodyOf(await this.f.read()), this.at); }
  /** Presses Save and, where the page asks, 'Save for all'; waits for the answer. */
  async hit(how: (b: any) => Promise<unknown> = b => b.click()) {
    const { p } = this, from = this.log.length, pressed = this.seen.length, was = this.loads, lost = this.fault === "lost";
    for (let i = 0; i < 40 && await this.saveButton.isDisabled(); i++) await p.waitForTimeout(50);
    if (await this.saveButton.isDisabled()) {
      this.before = { read: false, says: "Save can't be pressed" }; this.hand = { at: await this.focus(), off: true, anew: false };
      return "Save can't be pressed";
    }
    this.saved = false; this.loadsAt = was;
    await how(this.saveButton);
    const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
    let asked = false;
    for (let i = 0; i < 120; i++) {
      if (!asked && await all.count().catch(() => 0)) { asked = true; await how(all.first()).catch(() => {}); }
      const sent = this.patches(from);
      if (sent.length && (sent.at(-1)!.status || this.fault === "no connection")) break;
      // A press that only reads and sends nothing ends here too.
      if (this.order(from)) this.saved ||= await this.has("Saved.").catch(() => false);
      if ((i > 60 || this.saved) && !sent.length) break;
      await p.waitForTimeout(50);
    }
    const stored = !lost && this.patches(from).some(x => x.status >= 200 && x.status < 300);
    const at = this.seen.findIndex((x, i) => i >= pressed && x.patch), until = at < 0 ? this.seen.length : at;
    const list = (a: number, z: number) => [...new Set(this.seen.slice(a, z).map(x => x.says))].join(", ") || "nothing";
    this.before = { read: this.seen.slice(this.mark, until).some(x => x.reads && x.ok),
      says: `since the answer before: ${list(this.mark, pressed)}; from the press to ${at < 0 ? "the end, no PATCH" : "the PATCH"}: ${list(pressed, until)}` };
    this.mark = this.seen.map(x => x.patch).lastIndexOf(true) + 1;
    await this.calm(was, stored);
    this.saved ||= await this.has("Saved.");
    return this.log.slice(from).map(x => x.method + " " + x.status).join(" > ") + (asked ? " (after 'Save for all')" : "") || "nothing sent";
  }
  /** The readings and the writes of the section itself, in order. */
  order(from = 0) { return this.log.slice(from).map(x => x.method).filter(m => m === "GET" || m === "PATCH").join(" > "); }
  /** What the page says of the last press now and, until it says 'Saved.' and no longer 'Unsaved changes', at most ms later. */
  async rest(ms = 10_000) {
    const { p } = this, from = Date.now(), unsaved = () => this.has("Unsaved changes").catch(() => true);
    const state = async () => `says ${N(await this.said().catch(() => ["the page is loading"]))}, Save ${await this.saveButton.isDisabled({ timeout: 5000 }).catch(() => true) ? "off" : "on"}, ${this.loads !== this.loadsAt ? "loaded anew" : "not loaded anew"}`;
    const now = await state();
    while (Date.now() - from < ms && (!this.saved || await unsaved())) {
      await p.waitForTimeout(250); this.saved ||= await this.has("Saved.").catch(() => false);
    }
    const s = ((Date.now() - from) / 1000).toFixed(1); await settle(p);
    if (!await this.control.count()) await this.open();
    return { ok: this.saved && !await unsaved(), says: `at once: ${now}; after ${s} s: ${await state()}; 'Saved.' ${this.saved ? "seen" : "never seen"}` };
  }
  async said(): Promise<string[]> {
    return this.p.evaluate(`[...new Set([...document.querySelectorAll("[role=alert],[role=status],.form-error,#lg-section-error")].filter(e=>e.checkVisibility()&&e.innerText.trim()).map(e=>e.innerText.trim().replace(/\\s+/g," ")))]`) as Promise<string[]>;
  }
  has = async (words: string) => await line(this.p, words).count() > 0;
  focus = () => this.p.evaluate(`(()=>{const a=document.activeElement;return a.id==="lg-section-save"?"Save":a===document.body?"nothing":((a.closest("[data-insp-control]")?.getAttribute("data-insp-control")??"")+" "+(a.innerText||a.getAttribute("aria-label")||a.tagName)).trim().slice(0,90)})()`) as Promise<string>;
}
export const sizeOf = (c: Obj, at: Size): string => {
  const v = at.kind === "words" ? c.props?.cycle?.size : c.props?.dyn?.field_appearance?.number_size;
  // Cycle's Medium is the part's own size: it is stored as no key.
  if (v === undefined) return at.part === "cycle" ? "Medium" : "nothing";
  const word: Record<string, string> = { s: "Small", m: "Medium", l: "Large", small: "Small", medium: "Medium", large: "Large" };
  return at.kind === "words" ? word[v] ?? String(v) : String(v);
};
/** What is drawn of one part: the sizes of its words and the box of each drawing. Two equal parts give the same. */
export async function drawn(page: any, q: string): Promise<string> {
  const it = page.locator(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`).first();
  await it.waitFor({ state: "attached" }); await page.waitForTimeout(900);
  return it.evaluate((root: any) => {
    const w = root.ownerDocument.defaultView, fonts = new Set<string>();
    for (const e of [root, ...root.querySelectorAll("*")]) if ([...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim()) && e.checkVisibility()) fonts.add(w.getComputedStyle(e).fontSize);
    const boxes = [...root.querySelectorAll("svg")].filter((e: any) => e.checkVisibility()).map((e: any) => { const b = e.getBoundingClientRect(); return Math.round(b.width) + "x" + Math.round(b.height); });
    return "words " + [...fonts].sort().join(",") + " drawings " + boxes.join(",");
  });
}
export async function withSave(id: string, key: string, width: number, test: (r: SaveRow, t: Lines) => Promise<void>) {
  const at = SIZES[key]!, t = new Lines(id, at, width), w = await world(["part-" + at.part]);
  try {
    const p = await editor(w.s, width), r = new SaveRow(w, at, await setup(w, at.part), p);
    try {
      await r.start(); await r.wire();
      t.is("the size stored before the test", START[at.kind], await r.shown());
      await test(r, t);
    } catch (e) {
      t.bad.push(`T337 | ${id} | ${at.part} ${at.name} | stopped ${width} | ${String(e).replace(/\s+/g, " ").slice(0, 500)} | the page says ${N(await r.said().catch(() => []))}`); say(t.bad.at(-1)!);
      if (picsDir()) await p.screenshot({ path: `${picsDir()}/stopped-${id}-${key}-${width}.png` }).catch(() => {});
    }
  } finally { await w.close(); }
  t.end();
}
export const bodyOf = (o: Obj) => o.content_json.components[1] as Obj;
