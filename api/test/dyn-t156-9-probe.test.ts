// Throwaway: when does the second message come?
import { it, describe } from "vitest";
import { READ, frame, inlet, newStage, openSection, type Width } from "./helpers/dyn-t156-title";
import { SECTIONS } from "./helpers/t39-stage";
const WORDS = "Preview failed to update", RED = "rgb(192, 57, 43)";
/** Goes into the page as text. */
const EYES = `window.t156m ??= {
  view(e) { return e.ownerDocument.defaultView; },
  css(e) { return this.view(e).getComputedStyle(e); },
  frame() { return document.querySelector("${frame}"); },
  docs() { const d = this.frame()?.contentDocument; return d?.body ? [document, d] : [document]; },
  shows(e) { return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); },
  // a rectangle in the window's own pixels, cut by everything that clips it; null = nothing of it is left
  cut(r, e) {
    let x = r.left, y = r.top, a = r.right, b = r.bottom;
    for (let p = e, s = this.css(e); p && p !== e.ownerDocument.body; p = p.parentElement) {
      const c = this.css(p);
      if (p !== e && /auto|scroll|hidden|clip/.test(c.overflowX + c.overflowY)) { const q = p.getBoundingClientRect(); x = Math.max(x, q.left); y = Math.max(y, q.top); a = Math.min(a, q.right); b = Math.min(b, q.bottom); }
      if (c.position === "fixed") break;
    }
    if (e.ownerDocument !== document) {
      const f = this.frame(), q = f.getBoundingClientRect(), k = q.width / (f.contentWindow.innerWidth || 1);
      return this.cut({ left: q.left + Math.max(0, x) * k, top: q.top + Math.max(0, y) * k, right: Math.min(q.right, q.left + a * k), bottom: Math.min(q.bottom, q.top + b * k) }, f);
    }
    return a - x > 2 && b - y > 2 ? { left: x, top: y, right: a, bottom: b } : null;
  },
  // the rectangle of an element's words, without a button that stands inside it
  ink(e) {
    let a = null; const walk = e.ownerDocument.createTreeWalker(e, 4);
    while (walk.nextNode()) {
      const n = walk.currentNode, b = n.parentElement.closest("button,[role=button]"); if (!n.data.trim() || b && b !== e && e.contains(b)) continue;
      const r = e.ownerDocument.createRange(); r.selectNodeContents(n); const q = r.getBoundingClientRect(); if (!(q.width > 0)) continue;
      a = a ? { left: Math.min(a.left, q.left), top: Math.min(a.top, q.top), right: Math.max(a.right, q.right), bottom: Math.max(a.bottom, q.bottom) } : { left: q.left, top: q.top, right: q.right, bottom: q.bottom };
    }
    a ??= { left: 0, top: 0, right: 0, bottom: 0 }; return { ...a, width: a.right - a.left, height: a.bottom - a.top };
  },
  // visible words, one entry per line box owner: the nearest element that isn't inline
  texts() {
    const out = new Map();
    for (const doc of this.docs()) {
      const walk = doc.createTreeWalker(doc.body, 4);
      while (walk.nextNode()) {
        const n = walk.currentNode, own = n.parentElement;
        if (!n.data.trim() || own.closest("script,style,noscript,option,button,[role=button]") || !this.shows(own)) continue;
        let e = own; while (this.css(e).display === "inline" && e.parentElement) e = e.parentElement;
        const r = doc.createRange(); r.selectNodeContents(n);
        if (!(r.getBoundingClientRect().width > 2)) continue;
        const t = out.get(e) ?? { e, own, words: "" }; t.words += n.data; out.set(e, t);
      }
    }
    return [...out.values()].map(t => ({ ...t, words: t.words.replace(/\\s+/g, " ").trim() }));
  },
  messages() {
    return this.texts().filter(t => (/preview|drawing|canvas/i.test(t.words) && /fail|could ?(n['’]t|not)|can(not|['’]t)|unable|error|wrong|not (load|updat|draw)/i.test(t.words)) || /something went wrong|could not load|try again/i.test(t.words))
      .filter(t => this.cut(this.ink(t.e), t.e) || this.ink(t.e).width > 2);
  },
  retries() { return this.docs().flatMap(d => [...d.querySelectorAll("button,a,[role=button],input[type=button]")]).filter(e => /^\\W*(retry|try again)\\W*$/i.test(e.innerText || e.value || e.getAttribute("aria-label") || "") && this.shows(e) && e.getBoundingClientRect().width > 2); },
  at(r) { return r ? [r.left, r.top, r.right, r.bottom].map(Math.round) : []; },
  read() {
    return { messages: this.messages().map(t => ({ words: t.words, at: this.at(this.ink(t.e)), html: t.e.outerHTML.replace(/\\s+/g, " ").slice(0, 260) })),
      retries: this.retries().map(e => ({ words: e.innerText.trim(), at: this.at(e.getBoundingClientRect()) })), canvas: window.t156.titles?.() ?? null };
  },
  // the smallest thing that holds the message and its Retry
  box() {
    const m = this.messages()[0], all = this.retries(); if (!m) return null;
    let e = m.e; while (e.parentElement && !all.some(r => e.contains(r))) e = e.parentElement;
    return e;
  },
  fixed(e) { for (; e; e = e.parentElement) if (this.css(e).position === "fixed") return true; return false; },
  /** Row R2, by measured rectangles and computed styles. */
  look() {
    const out = [], say = (rule, what) => out.push([rule, what]), ms = this.messages(), rs = this.retries(), m = ms[0], r = rs[0];
    if (ms.length !== 1) say("Words", ms.length + " messages: " + JSON.stringify(ms.map(t => t.words)));
    if (rs.length !== 1) say("Words", rs.length + " buttons Retry at " + JSON.stringify(rs.map(e => this.at(e.getBoundingClientRect()))));
    if (ms.some(t => t.words !== "${WORDS}")) say("Words", "words: " + JSON.stringify(ms.map(t => t.words)));
    if (rs.some(e => e.innerText.trim() !== "Retry")) say("Words", "button: " + JSON.stringify(rs.map(e => e.innerText)));
    if (!m) return out;
    const near = this.cut(this.ink(m.e), m.e);
    for (const t of this.texts()) if (/^[\\s—–-]+$/.test(t.words) && near) {
      const q = this.ink(t.e); if (q.left < near.right + 60 && q.right > near.left - 60 && q.top < near.bottom + 30 && q.bottom > near.top - 30) say("Words", "a loose dash " + JSON.stringify(t.words) + " beside the message");
    }
    const body = this.css(document.querySelector("#lg-section-headline"));
    for (const t of ms) {
      const s = this.css(t.own), name = JSON.stringify(t.words);
      if (s.color !== "${RED}") say("Look", name + " in " + s.color + " instead of ${RED}");
      if (Math.abs(parseFloat(s.fontSize) - 11.5) > .5 || s.fontWeight !== "600") say("Look", name + " in " + s.fontSize + "/" + s.fontWeight + " instead of 11.5px/600");
      const font = f => f.split(",")[0].replace(/["' ]/g, ""); if (font(s.fontFamily) !== font(body.fontFamily)) say("Look", name + " in the font " + s.fontFamily + " instead of " + body.fontFamily);
      // grounds: from the words up, as long as the element holds nothing but messages, Retry and dashes
      for (let e = t.own; e && e !== e.ownerDocument.body; e = e.parentElement) {
        if (e.contains(this.frame()) || this.texts().some(o => e.contains(o.e) && !ms.some(x => x.e === o.e) && !/^[\\s—–-]+$/.test(o.words)) || [...e.querySelectorAll("button,input,select,textarea")].some(b => !rs.includes(b) && this.shows(b))) break;
        const c = this.css(e), g = c.backgroundColor;
        if (!/, 0\\)$|^transparent$/.test(g) || c.backgroundImage !== "none") say("Look", name + " stands on a ground " + g + " " + c.backgroundImage);
        if (c.boxShadow !== "none" || c.filter !== "none" || c.textShadow !== "none") say("Look", name + " has a shadow " + c.boxShadow + " " + c.filter + " " + c.textShadow);
      }
    }
    for (const e of rs) { const s = this.css(e); if (s.backgroundColor !== "rgb(255, 255, 255)" || s.boxShadow !== "none" || !(parseFloat(s.borderTopWidth) > 0)) say("Look", "Retry isn't an ordinary white button: ground " + s.backgroundColor + ", border " + s.border + ", shadow " + s.boxShadow); }
    const f = this.frame()?.getBoundingClientRect();
    const mine = [...ms.map(t => ({ e: t.e, what: "the message " + JSON.stringify(t.words), r: this.cut(this.ink(t.e), t.e), whole: this.ink(t.e) })), ...rs.map(e => ({ e, what: "Retry", r: this.cut(e.getBoundingClientRect(), e), whole: e.getBoundingClientRect() }))];
    const things = [];
    for (const d of this.docs()) for (const e of d.querySelectorAll("[data-outline-row],input,select,textarea,button,[role=button],a[href]")) if (!rs.includes(e) && !e.matches("[type=hidden]") && this.shows(e)) things.push({ e, what: (e.matches("[data-outline-row]") ? "row " : e.localName + " ") + JSON.stringify((e.innerText || e.getAttribute("aria-label") || e.id || "").replace(/\\s+/g, " ").trim().slice(0, 40)), r: this.cut(e.getBoundingClientRect(), e) });
    for (const e of window.t156.drawn(true) ?? []) things.push({ e, what: "letters " + JSON.stringify(e.textContent.trim().slice(0, 40)), r: this.cut(this.ink(e), e) });
    for (const t of ms) things.push({ e: t.e, what: "the message " + JSON.stringify(t.words), r: this.cut(this.ink(t.e), t.e) });
    for (const p of mine) {
      const doc = p.e.ownerDocument;
      if (doc === document && (p.whole.left < -.5 || p.whole.right > innerWidth + .5)) say("Phone and computer", p.what + " isn't whole in the window's width: " + this.at(p.whole) + " of " + innerWidth);
      if (!p.r || Math.abs((p.r.right - p.r.left) - p.whole.width) > 1.5 && doc === document) say("Phone and computer", p.what + " is cut off: " + this.at(p.r) + " of " + this.at(p.whole));
      if (!p.r) continue;
      if (f && f.width > 2 && f.height > 2) {
        const gap = Math.max(f.left - p.r.right, p.r.left - f.right, f.top - p.r.bottom, p.r.top - f.bottom, 0);
        if (gap > 60) say("Phone and computer", p.what + " isn't at the canvas: " + Math.round(gap) + " px away, " + this.at(p.r) + ", canvas " + this.at(f));
      }
      const x = (p.r.left + p.r.right) / 2, y = (p.r.top + p.r.bottom) / 2;
      if (y > 0 && y < innerHeight && x > 0 && x < innerWidth && doc === document) { const top = document.elementFromPoint(x, y); if (top && !p.e.contains(top) && !top.contains(p.e)) say("Clear", p.what + " is covered by " + top.outerHTML.slice(0, 120)); }
      for (const o of things) if (o.r && o.e !== p.e && !o.e.contains(p.e) && !p.e.contains(o.e)) {
        const w = Math.min(p.r.right, o.r.right) - Math.max(p.r.left, o.r.left), h = Math.min(p.r.bottom, o.r.bottom) - Math.max(p.r.top, o.r.top);
        if (w > 1 && h > 1) say("Clear", p.what + " " + this.at(p.r) + " lies over " + o.what + " " + this.at(o.r));
      }
    }
    return out;
  },
  sight() { this.messages()[0]?.e.scrollIntoView({ block: "center" }); },
  // every moment with more than one message
  watch() { this.most = 0; this.seen = []; setInterval(() => { const n = this.messages().map(t => t.words); if (n.length > this.most) { this.most = n.length; this.seen = n; } }, 50); },
};`;

describe("probe", () => { it("variants", async () => {
  const stage = await newStage(), stored = await inlet(stage), say = (v: string, x: unknown) => console.log("PROBE " + v + " " + JSON.stringify(x).slice(0, 700));
  for (const v of ["all500", "html-slow", "switch", "open-new", "long"]) {
    const width: Width = 1280, late = v === "open-new", s = late ? null : await openSection(stage, width, "new", stored), page = s?.page ?? await stage.open(width, 900);
    const asked: string[] = [];
    await page.route(u => u.pathname.includes("preview"), async route => {
      const body = route.request().postData() ?? "{}", keys = Object.keys(JSON.parse(body.startsWith("{") ? body : "{}")), edit = keys.includes("picture_quote") && !keys.includes("runtime");
      asked.push(new URL(route.request().url()).pathname + " " + (edit ? "edit" : keys.join(",").slice(0, 200)));
      if (!edit && v !== "all500") return route.fallback();
      if (v === "html-slow") await new Promise(r => setTimeout(r, 1500));
      await route.fulfill({ status: 500, headers: { "content-type": v === "html-slow" ? "text/html" : "application/json" }, body: v === "html-slow" ? "<h1>Error</h1>" : "{}" }).catch(() => {});
    });
    const see = async (when: string) => say(v + " " + when, { asked: asked.splice(0), ...await page.evaluate(`(() => { ${READ} ${EYES} return window.t156m.read(); })()`) as object });
    try {
      if (s) { await s.title.click(); await page.keyboard.type("Along", { delay: 60 }); } else await page.goto(SECTIONS + "/new");
      await page.waitForTimeout(3500); await see("3.5s");
      if (v === "switch") { await page.locator('[data-canvas-switch="phone"]').click({ timeout: 2000 }).catch(e => say("switch", String(e).slice(0, 200))); await page.waitForTimeout(2000); await see("switched"); }
      if (v === "long") { await page.waitForTimeout(12000); await see("15s"); }
    } catch (e) { say(v + " failed", String(e)); } finally { await page.close(); }
  }
  await stage.close();
}, 150_000); });
