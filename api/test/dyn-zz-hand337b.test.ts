// @ts-nocheck
// Hand check of T337: real mouse at 1280, real touch at 390, real keys. Judges nothing, prints what stood there.
import { afterAll, beforeAll, describe, it } from "vitest";
import { editor } from "./helpers/t41-stage";
import { world } from "./helpers/dyn-t226-page";
import { setup } from "./helpers/dyn-t309-table";
import { byName, settle } from "./helpers/dyn-t247-pieces";
import { CASES, Sized, put, readPanel } from "./helpers/dyn-t337";
const N = JSON.stringify, nap = ms => new Promise(r => setTimeout(r, ms));
const SNAP = `(() => { const one = t => (t || "").replace(/\\s+/g, " ").trim(); return document.body.innerText.split("\\n").map(one).filter(Boolean); })()`;
const KEY = `(() => { const a = document.activeElement, one = t => (t || "").replace(/\\s+/g, " ").trim(); if (!a || a === document.body) return "nowhere (page)"; const c = a.closest("[data-insp-control]"); return a.tagName.toLowerCase() + " '" + one(a.getAttribute("aria-label") || a.labels?.[0]?.innerText || a.innerText || a.id).slice(0, 50) + "'" + (c ? " in the panel's setting " + c.getAttribute("data-insp-control").split("/").slice(-1) : ""); })()`;
const SAID = `[...new Set([...document.querySelectorAll("[role=alert],[role=status],.form-error,#lg-section-error")].filter(e => e.checkVisibility() && e.innerText.trim()).map(e => e.innerText.trim().replace(/\\s+/g, " ").slice(0, 160)))].join(" / ")`;

class Hand {
  cdp = null; mode = ""; sent = []; loads = 0; was = []; dialogs = []; stay = true;
  constructor(readonly tag, readonly width, readonly r, readonly p) {}
  line(a, b) { process.stdout.write(`HAND | ${this.tag} | ${this.width} | ${a} | ${b}`.replace(/\b[a-z]{2,5}_[0-9A-Za-z]{16,}/g, "<id>").replace(/\s*\n\s*/g, " ").slice(0, 900) + "\n"); }
  async touch() { this.cdp = await this.p.context().newCDPSession(this.p); await this.cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 }); }
  async begin() {
    const { p, r } = this;
    await r.start(false);
    await p.route(u => u.pathname.includes(r.section), async route => {
      const q = route.request(), patch = q.method() === "PATCH";
      if (this.mode === "none") return route.abort("internetdisconnected");
      if (this.mode === "500" && (patch || q.method() === "GET") && !/preview/.test(q.url())) return route.fulfill({ status: 500, contentType: "application/json", body: N({ error: "words of the server" }) });
      return route.fallback();
    });
    p.on("load", () => { this.loads++; });
    p.on("requestfinished", async q => { if (q.method() === "PATCH") this.sent.push("PATCH " + ((await q.response().catch(() => null))?.status() ?? "?")); });
    p.on("requestfailed", q => { if (q.method() === "PATCH") this.sent.push("PATCH failed"); });
    p.on("pageerror", e => this.line("-", "PAGE ERROR " + String(e).slice(0, 200)));
    p.removeAllListeners("dialog");
    p.on("dialog", d => { this.dialogs.push(`${d.type()} '${d.message()}' answered ${this.stay ? "Stay" : "Leave"}`); (this.stay ? d.dismiss() : d.accept()).catch(() => {}); });
    if (this.width === 390) await this.touch();
    await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" }); await settle(p);
    this.was = await p.evaluate(SNAP);
  }
  diff = async () => { const now = await this.p.evaluate(SNAP), a = [...now], gone = []; for (const x of this.was) { const i = a.indexOf(x); i < 0 ? gone.push(x) : a.splice(i, 1); } this.was = now; return `new on the page: '${a.join(" / ").slice(0, 170) || "nothing"}'${gone.length ? `, gone: '${gone.join(" / ").slice(0, 70)}'` : ""}`; };
  state = async () => `says '${await this.p.evaluate(SAID)}'; keyboard: ${await this.p.evaluate(KEY)}; sent: ${this.sent.splice(0).join(", ") || "nothing"}${this.dialogs.length ? "; browser question: " + this.dialogs.splice(0).join(", ") : ""}`;
  /** One press with the finger or the mouse, in the middle of the thing. Returns what stood in the way. */
  async tap(L, what, times = 1) {
    if (!await L.count()) return `NOT THERE: ${what}`;
    const e = L.first(); await e.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {}); await nap(150);
    const b = await e.boundingBox(); if (!b) return `NO PLACE ON THE PAGE: ${what}`;
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    const hit = await e.evaluate((el, [x, y]) => { const t = document.elementFromPoint(x, y); return !t ? " (out of the window)" : el.contains(t) || t.contains(el) || t.closest("label")?.contains(el) ? "" : ` (COVERED by ${t.tagName} '${(t.innerText || "").slice(0, 40)}')`; }, [x, y]).catch(() => "");
    const off = await e.isDisabled().catch(() => false) ? " (the button is closed)" : "";
    for (let i = 0; i < times; i++) {
      if (this.cdp) {
        const down = () => this.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        await down().catch(async () => { await this.touch(); await down(); });
        await this.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }).catch(() => {});
      } else await this.p.mouse.click(x, y);
      await nap(60);
    }
    return hit + off;
  }
  /** Opens the part as an operator does: its row in the outline, the Style tab, the folds above the setting. */
  async open() {
    const { p, r } = this, did = [], entry = p.locator(`[data-insp-entry="part-${r.part}"]`).filter({ visible: true }).first();
    for (let i = 0; i < 4 && !await entry.count(); i++) {
      const view = p.locator(`[data-outline-view="part-${r.part}"]`).filter({ visible: true }), row = p.locator(`[data-outline-qid="${r.f.q}"] [data-outline-row]`).filter({ visible: true });
      const target = await view.count() ? view : row;
      if (!await target.count()) { did.push("no row of the part in sight"); break; }
      did.push("row in the outline" + await this.tap(target, "row")); await settle(p); await nap(500);
    }
    if (!await entry.count()) { await r.open(); did.push("OPENED BY THE HELPER, not by hand"); }
    const style = entry.locator('[data-insp-tab-btn="Style"]').filter({ visible: true });
    if (await style.count() && await style.first().getAttribute("aria-selected") !== "true") { did.push("Style" + await this.tap(style, "Style")); await settle(p); }
    const inside = p.locator(`[data-insp-control="${r.controlId}"]`);
    for (let i = 0; i < 4 && !await r.control.count(); i++) {
      const fold = entry.locator("details:not([open])").filter({ has: inside }).first().locator(":scope > summary");
      if (!await fold.count()) break;
      did.push(`fold '${(await fold.innerText()).trim().slice(0, 30)}'` + await this.tap(fold, "fold")); await settle(p); await nap(300);
    }
    if (!await r.control.count()) { await r.open(); did.push("SETTING OPENED BY THE HELPER, not by hand"); }
    return did.join(", ") || "was open already";
  }
  /** What the canvas draws at this width, with the hand on its own switch where another width stands there. */
  async canvas() {
    const { p, r, width } = this, own = `[data-question-id="${r.f.q}"],[data-lg-dyn-id="${r.f.q}"]`; let note = "", other = null;
    for (const end = Date.now() + 9000; Date.now() < end; await nap(150)) {
      for (const f of p.frames().slice(1)) {
        const w = await f.evaluate(s => document.querySelector(s) ? innerWidth : 0, own).catch(() => 0); if (!w) continue;
        if (w >= 900 === (width === 1280)) {
          const box = await (await f.frameElement()).boundingBox().catch(() => null), high = p.viewportSize().height;
          const m = await r.look(f, "canvas " + width).catch(e => ({ m: {}, list: String(e).slice(0, 120) }));
          return `canvas draws ${Object.keys(m.m).length ? N(m.m) : "NOTHING FOUND " + (m.list || "").slice(0, 160)} (after ${m.waited} ms${box && box.width > 5 && box.y < high && box.y + box.height > 0 ? "" : "; the canvas itself is not in sight beside the panel"})${note}`;
        }
        other = w;
      }
      const sw = p.locator(`[data-canvas-switch="${width === 1280 ? "desktop" : "mobile"}"]`).filter({ visible: true });
      if (other && !note) { if (await sw.count()) note = "; pressed the canvas switch" + await this.tap(sw, "switch"); else { note = "; canvas switch not in sight, switched by script"; await p.locator(`[data-canvas-switch="${width === 1280 ? "desktop" : "mobile"}"]`).first().evaluate(e => e.click()).catch(() => {}); } await nap(400); }
    }
    return "canvas of this width NOT FOUND" + note;
  }
  panel = async () => { const x = await readPanel(this.r); return `panel shows '${x.picked || "(nothing picked)"}'`; };
  async pick(v, look = true) {
    const { p, r } = this, kind = (await readPanel(r)).kind, c = r.control.first(); let way = "", bad = "";
    r.expect(v);
    if (kind === "number") {
      const box = c.locator("input").filter({ visible: true }).first();
      bad = await this.tap(box, "box"); await p.keyboard.press("Control+A"); await p.keyboard.press("Delete"); if (v) await p.keyboard.type(v, { delay: 30 }); await p.keyboard.press("Tab");
      way = v ? `typed ${v}, Tab` : "emptied the box, Tab";
    } else if (kind === "list") {
      const list = c.locator("select").filter({ visible: true }).first();
      bad = await this.tap(list, "list"); await nap(200); await p.keyboard.type(v, { delay: 20 }); await p.keyboard.press("Enter"); way = `opened the list, typed '${v}', Enter`;
    } else { bad = await this.tap(await byName(c, v), v); way = `pressed '${v}'`; }
    await settle(p); await nap(300); r.since = Date.now();
    if (look) this.line(`${r.c.label}: ${way}${bad}`, `${await this.panel()}; ${await this.canvas()}; ${await this.diff()}; ${await this.state()}`);
    return way + bad;
  }
  /** Save, and the page's question. `times` presses each. Then waits until the page is quiet. */
  async save(what = "Save", times = 1, wait = 12000) {
    const { p, r } = this, was = this.loads, all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
    let bad = await this.tap(r.saveButton, "Save", times), asked = "", question = "", early = "";
    for (const end = Date.now() + wait; Date.now() < end; await nap(100)) {
      if (!asked && await all.count().catch(() => 0)) { question = await p.locator("[role=dialog],[role=alertdialog],dialog").filter({ visible: true }).last().innerText().catch(() => ""); asked = ", 'Save for all'" + await this.tap(all, "Save for all", times); }
      if (this.sent.length || this.loads !== was) { early ||= await p.evaluate(SAID).catch(() => ""); if (this.loads !== was || Date.now() > end - wait + 6000 || this.sent.some(s => !/20\d/.test(s))) break; }
    }
    await p.waitForLoadState("load").catch(() => {}); await nap(1500); await settle(p).catch(() => {});
    early = early || "-";
    this.line(what + bad + asked + (times > 1 ? ` (each pressed ${times} times quickly)` : ""), `${question ? `the page asked '${question.replace(/\s+/g, " ").slice(0, 200)}'; ` : "no question; "}said at first '${early}'; page loaded anew: ${this.loads !== was ? "yes" : "no"}; ${await this.state()}; Save button ${await r.saveButton.isDisabled().catch(() => "?") ? "closed" : "open"}; stored now: ${N(await r.value()) ?? "no value"}`);
    this.was = await p.evaluate(SNAP).catch(() => []);
    if (!await r.control.count()) this.line("opened the part again after the Save", `${await this.open()}; ${await this.panel()}`);
  }
  async reload() {
    await this.p.reload({ waitUntil: "load" }); await this.p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" }); await settle(this.p); await nap(500);
    const way = await this.open(); this.was = await this.p.evaluate(SNAP);
    this.line("reloaded, opened: " + way, `${await this.panel()}; ${await this.canvas()}; stored: ${N(await this.r.value()) ?? "no value"}${this.dialogs.length ? "; on the reload the browser asked: " + this.dialogs.splice(0).join(", ") : ""}`);
  }
  async visitor(v) { this.r.expect(v); const x = await this.r.seen("visitor", this.width).catch(e => ({ m: {}, list: String(e).slice(0, 200) })); this.line("opened the visitor's page", `it draws ${Object.keys(x.m).length ? N(x.m) : "NOTHING FOUND " + x.list.slice(0, 200)}`); }
}

/** What is stored of the answers' text: the word, and the exact number in the two places where a section can hold it. */
const kept = async r => { const c = await r.stored(); return `stored: ${N({ word: c.props?.choice_text?.size, "exact px": c.props?.choice_text?.size_px, "exact px of the look": c.look?.answer_text?.text?.size })}`; };
const WAYS = [
  { tag: "word-over-exact", part: "choice", n: "2", prepare: c => put(c, "props.choice_text.size_px", 22), run: async (h, r) => {
    h.line("an exact answer text size of 22 px stands in the part; opened: " + await h.open(), `${await h.panel()}; ${await h.canvas()}; ${await kept(r)}`);
    for (const v of ["Small", "Medium", "Large"]) await h.pick(v);
    await h.save(); h.line("looked after the Save", `${await h.panel()}; ${await h.canvas()}; ${await kept(r)}`);
    await h.visitor("Large"); await h.reload();
  } },
  { tag: "fill-the-row", part: "picture-answers", n: "12", prepare: () => {}, run: async (h, r) => {
    h.line("opened: " + await h.open(), `${await h.panel()}; ${await h.canvas()}; choices: ${(await readPanel(r)).names.join(", ")}`);
    for (const v of ["Fill the row", "Small", "Fill the row"]) await h.pick(v);
    await h.save(); h.line("looked after the Save", `${await h.panel()}; ${await h.canvas()}`);
    await h.reload(); await h.visitor("Fill the row");
  } },
];
for (const way of WAYS) describe("hand " + way.tag, () => {
  const c = CASES.find(c => c.n === way.n && c.part === way.part);
  let w, f;
  beforeAll(async () => { w = await world(["part-" + way.part]); f = await setup(w, way.part); }, 90000);
  afterAll(async () => { await w?.close(); }, 30000);
  for (const width of [390, 1280]) it(`HAND ${way.tag} ${width}`, async () => {
    const t = Date.now(), p = await editor(w.s, width), r = new Sized(w, c, f, p, x => { c.first?.(x); put(x, c.path, undefined); way.prepare(x); }), h = new Hand(way.tag, width, r, p);
    try { await h.begin(); await way.run(h, r); }
    catch (e) { h.line("THREW", String(e?.message ?? e).slice(0, 400) + "; the page says '" + await p.evaluate(SAID).catch(() => "?") + "'"); }
    finally { h.line("TIME", Math.round((Date.now() - t) / 1000) + " s"); await Promise.all([p, ...r.visitors.values()].map(v => v.context().close().catch(() => {}))); }
  }, 110000);
});
