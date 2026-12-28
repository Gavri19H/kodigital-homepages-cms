// T338: the panel's Save, on 'Alignment' of a Slider and of a Trust. Taken over from dyn-t337-save. Written blind, from the page and its cases.
import { setup, Row, type Setting } from "./dyn-t309-table";
import { picsDir, world, type Obj, type Tab, type World } from "./dyn-t226-page";
import { editor } from "./t41-stage";
import { API } from "./t39-stage";
import { byName, line, settle } from "./dyn-t247-pieces";

/** none = the choice shown with nothing stored: picked, it takes the setting out of the store (Trust has none: it stores both). theirs = what another window stores meanwhile. */
export interface Size { part: string; name: string; control: string; start?: string; none?: string; theirs: string; picks: [string, string, string] }
/** Slider: 'Left' is stored before. Trust offers two choices only, so it starts with nothing stored (drawn: Centre). */
export const SIZES: Record<string, Size> = {
  slider: { part: "slider", name: "Alignment", control: "part-slider/style/alignment", start: "Left", none: "Centre", theirs: "Centre", picks: ["Right", "Left", "Right"] },
  trust: { part: "trust", name: "Alignment", control: "part-trust/style/alignment", theirs: "Centre", picks: ["Left", "Centre", "Left"] }
};
const STORED: Record<string, string> = { Left: "start", Centre: "center", Right: "end" };
/** Seeds only ("saved before", another window): the panel is never helped with it. */
export const put = (c: Obj, word?: string) => { if (word) (c.layout ??= {}).align = STORED[word]; else delete c.layout?.align; };
/** What the store holds after picking this choice in the panel. */
export const kept = (at: Size, word: string) => word === at.none ? "nothing" : word;
/** 'Alignment' has two rows in the panel: the listed control, and the newer panel's own row that stands in its stead where the listed one is hidden. */
export const ALIGN = '[data-insp-control$="/style/alignment"],[data-insp-control$="/more-placement/alignment"],[data-look-key="place.align"]';
export interface Found { row: string; folds: string; name: string }
/** Script: the row of 'Alignment' in sight; else its folds are opened (open = true), and which had to be. */
export const findAlign = (panel: string, open: boolean) => `(()=>{const R=document.querySelector(${JSON.stringify(panel)}),C=[...R.querySelectorAll(${JSON.stringify(ALIGN)})],h=e=>e.getBoundingClientRect().height>1;
  const say=(c,D)=>({row:c.dataset.inspControl?"listed "+c.dataset.inspControl:"newer panel's own place.align",folds:D.map(d=>(d.querySelector("summary")?.innerText??"").trim()).reverse().join(" > "),name:(c.innerText||"").trim().split("\\n")[0]});
  const v=C.find(h);if(v)return say(v,[]);
  for(const c of C){const D=[];for(let d=c.closest("details");d;d=d.parentElement.closest("details"))if(!d.open)D.push(d);D.forEach(d=>{d.open=true});const ok=h(c);if(!ok||!${open})D.forEach(d=>{d.open=false});if(ok)return say(c,D)}
  return{row:"missing",folds:"",name:C.length+" hidden"}})()`;

/** T309's row knows the address of two folds only; here it is the one of rows.csv. */
export class SizeRow extends Row {
  constructor(w: World, readonly at: Size, f: Awaited<ReturnType<typeof setup>>, p: Tab) {
    super(w, at.part, { task: "T338", name: at.name, slug: at.control.split("/").at(-1)!, parts: [at.part], absent: [at.part], prepare: (_: string, b: Obj) => {
      const c = bodyOf(b);
      // The panel offers 'Alignment' for a badge that is a text (part-trust.ts:70), not for the bar of badges.
      if (at.part === "trust") { c.type = "TextBlock"; c.props = { role: "secure_badge", text: "Secure and private" }; }
      if (at.start) put(c, at.start);
    }, async run() {} } as Setting, f, p);
  }
  override get controlId() { return this.at.control; }
  private get inside() { return this.p.locator(`[data-insp-entry="part-${this.part}"]`).filter({ visible: true }).first(); }
  look(key: string) { return this.inside.locator(`[data-look-key="${key}"]`).filter({ visible: true }).first(); }
  override get control() { return this.inside.locator(ALIGN).filter({ visible: true }).first(); }
  /** Which of the two rows was used, and the folds that had to be opened. */
  used: Found = { row: "missing", folds: "", name: "" };
  /** T309's way, then the folds of 'Alignment' by their heads. */
  override async open() {
    await super.open();
    const at = `[data-insp-entry="part-${this.part}"]`;
    this.used = await this.p.evaluate(findAlign(at, false)) as Found;
    for (const name of this.used.folds.split(" > ").filter(Boolean)) await this.fold(name);
  }
  async fold(name: string) {
    const head = this.inside.locator("summary").filter({ visible: true, hasText: name }).first();
    if (await head.count() && !await head.evaluate((e: any) => e.parentElement.open)) { await head.click(); await settle(this.p); }
  }
  /** Narrower through the part's own Width, not saved yet. "" = the panel has none. */
  async narrow(): Promise<string> {
    const id = `[data-insp-control="part-${this.part}/style/width"]`, own = this.inside.locator(id).filter({ visible: true });
    for (const any of [id, '[data-look-key="size.width"]']) for (let i = 0; i < 4 && !await this.inside.locator(any).filter({ visible: true }).count(); i++) {
      const heads = this.inside.locator(any).first().locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
      if (!await heads.count()) break;
      await heads.first().click(); await settle(this.p);
    }
    if (await own.count()) { await (await byName(own, "Small")).click(); await settle(this.p); return "Width Small"; }
    const row = this.look("size.width"), small = row.getByText("Small", { exact: true }).filter({ visible: true }).first();
    const box = row.locator("input:not([type=hidden]):not([type=checkbox]):not([type=radio])").filter({ visible: true }).first();
    if (await row.count() && await box.count()) { await box.fill("200"); await box.press("Tab"); await settle(this.p); return "Width 200"; }
    if (await row.count() && await small.count()) { await small.click(); await settle(this.p); return "Width Small"; }
    return "";
  }
}
export const N = JSON.stringify;
export const say = (s: string) => { process.stdout.write(s.replace(/\s+/g, " ").slice(0, 900) + "\n"); };
export const REFUSED = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.";
export const ELSEWHERE = "Changed in another window. Copy your change, reload, then save again.";
export type Fault = "" | "400" | "500" | "no connection" | "lost";

/** One line per step; the red ones come together at the end. */
export class Lines {
  bad: string[] = [];
  constructor(readonly id: string, readonly at: Size, readonly width: number) {}
  /** Set: T337 (closed, not in the start version) repaired this; what is red here is judged on start + T337. */
  t337 = false;
  is(what: string, wanted: unknown, saw: unknown, ok = N(wanted) === N(saw), t337 = this.t337) {
    const s = `T338 | ${this.id} | ${this.at.part} ${this.at.name} | ${what} ${this.width} | wanted ${typeof wanted === "string" ? wanted : N(wanted)} | saw ${typeof saw === "string" ? saw : N(saw)} | ${ok ? "ok" : "WRONG: " + what + (t337 ? " (T337: judge on start + T337)" : "")}`;
    say(s); if (!ok) this.bad.push(s);
    return ok;
  }
  /** Printed, not judged: as it was before this task, or a thing this test can't see. */
  note(what: string, saw: string, mark = "OLD") { say(`T338 | ${this.id} | ${this.at.part} ${this.at.name} | ${what} ${this.width} | saw ${saw} | ${mark}: ${what}`); }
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
  /** Did the page say 'Saved.' since the last press? */
  saved = false;
  /** What the panel showed before the first press. */
  began = "";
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
        if (patch && this.hold) await this.hold();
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
    await (await byName(this.control, value)).click();
    await settle(this.p); await this.p.waitForTimeout(350);
  }
  async shown(): Promise<string> {
    if (!await this.control.count()) return "the control is not in sight";
    return (await this.control.locator("button[aria-pressed=true],button[aria-checked=true]").filter({ visible: true }).allInnerTexts()).map(s => s.trim()).join("+") || "none picked";
  }
  /** A stored Save loads the page anew: waits for the end of that, at most 15 s, and opens the part again where it isn't open. */
  private async calm(was: number, stored: boolean) {
    const { p } = this, end = Date.now() + 15_000;
    // Said to be saved by a reading alone: the page may load anew too, or not.
    for (let i = 0; !stored && this.saved && this.loads === was && i < 80; i++) await p.waitForTimeout(50);
    while (stored && this.loads === was && Date.now() < end) await p.waitForTimeout(50);
    const anew = this.loads !== was;
    if (stored && !anew) say(`T338 | ${this.at.part} ${this.at.name} | after a stored Save the page did not load anew within 15 s`);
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
export const sizeOf = (c: Obj, _at?: Size): string => {
  const v = c.layout?.align;
  return v === undefined ? "nothing" : Object.keys(STORED).find(k => STORED[k] === v) ?? "unknown " + JSON.stringify(v);
};
/** Where one part stands: a Slider's own box in its place, a Trust's badges in its box. "Left, free 0 and 62". */
export async function drawn(page: any, q: string, part: string): Promise<string> {
  const it = page.locator(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`).first();
  await it.waitFor({ state: "attached" }); await page.waitForTimeout(900);
  return it.evaluate((root: any, trust: boolean) => {
    const d = root.ownerDocument, w = d.defaultView, box = (e: any) => e.getBoundingClientRect(), seen = (e: any) => e.checkVisibility() && box(e).width > 1;
    const inner = (e: any) => { const b = box(e), s = w.getComputedStyle(e), n = (k: string) => parseFloat(s[k]) || 0; return { left: b.left + n("paddingLeft") + n("borderLeftWidth"), right: b.right - n("paddingRight") - n("borderRightWidth") }; };
    const name = (a: any, p: any) => { const l = a.left - p.left, r = p.right - a.right, at = l <= 1 && r <= 1 ? "no room" : Math.abs(l - r) <= 1 ? "Centre" : Math.abs(l) <= 1 ? "Left" : Math.abs(r) <= 1 ? "Right" : "between"; return `${at}, free ${Math.round(l)} and ${Math.round(r)}`; };
    if (trust) {
      const L: any[] = [...root.querySelectorAll("svg,img")].filter(seen).map(box), walk = d.createTreeWalker(root, 4);
      for (let n; n = walk.nextNode();) if (n.data.trim() && n.parentElement.checkVisibility()) { const g = d.createRange(); g.selectNodeContents(n); L.push(...[...g.getClientRects()].filter((x: any) => x.width > 0.5)); }
      if (!L.length) return "no badge in sight";
      return name({ left: Math.min(...L.map(x => x.left)), right: Math.max(...L.map(x => x.right)) }, inner(root));
    }
    // The outer box: down through wrappers of one child, the first that is narrower than the wrapper's inside.
    for (let e = root, i = 0; i < 6; i++) {
      const kids = [...e.children].filter(seen); if (kids.length !== 1) break;
      const a = box(kids[0]), p = inner(e); if (a.width < p.right - p.left - 1) return name(a, p); e = kids[0];
    }
    let e = root; while (e.parentElement && e.parentElement !== d.body && Math.abs(box(e.parentElement).width - box(e).width) <= 1) e = e.parentElement;
    return name(box(root), inner(e.parentElement ?? e));
  }, part === "trust");
}
export async function withSave(id: string, key: string, width: number, test: (r: SaveRow, t: Lines) => Promise<void>) {
  const at = SIZES[key]!, t = new Lines(id, at, width), w = await world(["part-" + at.part]);
  try {
    const p = await editor(w.s, width), r = new SaveRow(w, at, await setup(w, at.part), p);
    try {
      await r.start(); await r.wire();
      t.note("which row of 'Alignment'", `${r.used.row}${r.used.folds ? ", in the fold " + r.used.folds : ", in sight"}`, "SEEN");
      r.began = await r.shown();
      t.is("what the panel shows before the test", at.start ?? "Centre, or none picked", r.began, at.start ? r.began === at.start : ["Centre", "none picked"].includes(r.began));
      await test(r, t);
    } catch (e) {
      t.bad.push(`T338 | ${id} | ${at.part} ${at.name} | stopped ${width} | ${String(e).replace(/\s+/g, " ").slice(0, 500)} | the page says ${N(await r.said().catch(() => []))}`); say(t.bad.at(-1)!);
      if (picsDir()) await p.screenshot({ path: `${picsDir()}/stopped-${id}-${key}-${width}.png` }).catch(() => {});
    }
  } finally { await w.close(); }
  t.end();
}
export const bodyOf = (o: Obj) => o.content_json.components[1] as Obj;
