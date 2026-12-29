import { row, widths, verdict } from "./helpers/dyn-t426-cases";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Request, Route } from "playwright";
import { type Stage } from "./helpers/t39-stage";
import type { Tab } from "./helpers/t41-stage";
import { OLD, READ, check, frame, heading, inlet, newStage, openSection, stable, until, type Width } from "./helpers/dyn-t156-title";

const WORDS = "Preview failed to update", TYPED = "Along", RED = "rgb(192, 57, 43)";
type Way = "right" | "500" | "cut" | "none";
type Fault = [rule: "Look" | "Clear" | "Phone and computer" | "Words", what: string];
type Read = { messages: { words: string; at: number[]; html: string }[]; retries: { words: string; at: number[] }[]; canvas: string[] | null };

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
const inPage = <T>(page: Tab, js: string) => page.evaluate(`(() => { ${READ} ${EYES} return ${js}; })()`) as Promise<T>;
const read = (page: Tab) => inPage<Read>(page, "window.t156m.read()");

/** A drawing the page asked for. `edit`: the edit canvas's own; else the other one behind it. `gone`: the page gave it up. */
type Asked = { edit: boolean; way: Way; title: string; at: number; done: number; gone: boolean };
/** Answers the drawings of the section editor in the way set at that moment: right, 500, cut off halfway, no answer. A failing server
 *  fails for both kinds, unless `other` says how the ones behind the edit canvas are answered. `hold`: they wait until it is called. */
async function line(page: Tab, stage: Stage) {
  const it = { way: "right" as Way, other: null as Way | null, hold: null as Promise<void> | null, asked: [] as Asked[] }, by = new Map<Request, Asked>();
  page.on("requestfailed", r => { const one = by.get(r); if (one && !one.done) one.gone = true; });
  await page.route(u => u.pathname.endsWith("/sections/preview"), async (route: Route) => {
    const request = route.request(), text = request.postData() ?? "{}", body = JSON.parse(text);
    if ("runtime" in body) return route.fallback();
    const edit = "picture_quote" in body, one: Asked = { edit, way: edit ? it.way : it.other ?? it.way, title: text.match(/"(Alon[^"]*|Hill)"/)?.[1] ?? "", at: Date.now(), done: 0, gone: false };
    it.asked.push(one); by.set(request, one);
    const headers = { "content-type": "application/json" };
    try {
      await it.hold;
      if (one.way === "none") return await route.abort("connectionfailed");
      if (one.way === "500") return await route.fulfill({ status: 500, headers, body: '{"error":"internal"}' });
      const u = new URL(request.url()), reply = await stage.ask(u.pathname + u.search, { method: "POST", headers, body: text });
      const whole = Buffer.from(await reply.arrayBuffer());
      if (one.way === "cut") return await route.fulfill({ status: 200, headers: { ...headers, "x-t156-cut": "1" }, body: whole.subarray(0, whole.length >> 1) });
      return await route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body: whole });
    } catch { /* the page gave this one up */ } finally { one.done = Date.now(); }
  });
  return it;
}
type Line = Awaited<ReturnType<typeof line>>;

/** The edit canvas asked for a drawing, and all that was asked for is answered. */
const answered = (l: Line, from: number) => l.asked.slice(from).some(a => a.edit) && l.asked.every(a => a.done);

/** Until nothing more is asked for and all is answered. */
async function settle(page: Tab, l: Line) {
  for (let n = -1; n !== l.asked.length || l.asked.some(a => !a.done && !a.gone);) { n = l.asked.length; await page.waitForTimeout(700); }
  await page.evaluate(stable);
}
/** Waits until the newest drawing is answered and nothing more is asked for. */
async function quiet(page: Tab, l: Line, from: number, what: string) {
  const ok = await until(() => answered(l, from), 7000);
  await settle(page, l);
  return ok ? [] : [`${what}: the edit canvas asked for no drawing`];
}
async function openLine(stage: Stage, width: Width, kind: "new" | "stored", stored: { id: string; quote: string }) {
  const s = await openSection(stage, width, kind, stored), l = await line(s.page, stage), first = await read(s.page);
  check(!first.messages.length && !first.retries.length, "SET-UP: a message stands there before anything fails", first);
  await inPage(s.page, "window.t156m.watch()");
  return { ...s, l };
}
type Screen = Awaited<ReturnType<typeof openLine>>;
async function typeFail(s: Screen, way: Way) {
  s.l.way = way;
  const from = s.l.asked.length;
  await s.title.click();
  if (s.kind === "stored") await s.title.selectText();
  await s.page.keyboard.type(TYPED, { delay: 60 });
  const bad = await quiet(s.page, s.l, from, `typing, drawings ${way}`);
  check(!bad.length && s.l.asked.slice(from).every(a => a.way === (a.edit ? way : s.l.other ?? way)), "SET-UP: " + bad.join(), s.l.asked);
}
async function retry(page: Tab) {
  await inPage(page, "window.t156m.sight()");
  const at = await inPage<number>(page, "(() => { const m = window.t156m, rs = m.retries(), e = rs.find(e => !m.fixed(e)) ?? rs[0]; document.querySelectorAll('[data-t156-press]').forEach(x => x.removeAttribute('data-t156-press')); e?.setAttribute('data-t156-press', ''); return rs.length; })()");
  check(at > 0, "there's no visible button Retry to press", await read(page));
  const button = await page.locator("[data-t156-press]").count() ? page.locator("[data-t156-press]") : page.frameLocator(frame).locator("[data-t156-press]");
  await button.click({ timeout: 3000 });
}
/** The server is back and a drawing was asked for: within a second after the answer no message, and the right canvas. */

describe("piece 1", () => {
  let stage: Stage, stored: Awaited<ReturnType<typeof inlet>>;
  beforeAll(async () => { stage = await newStage(); stored = await inlet(stage); }, 60000);
  afterAll(async () => { await stage?.close(); });
  for (const width of widths) {
    const run = async (work: (s: Screen) => Promise<void>) => {
      const s = await openLine(stage,width,"stored",stored);
      try { await work(s); } finally { await s.page.close(); }
    };
    row(10,width,"type Along, fail the canvas, press Retry while the answer is held",()=>run(async s=>{
      const {page:p,l}=s, bad:string[]=[];
      l.other="right";
      await typeFail(s,"500");
      const alert=p.locator("[data-studio-canvas-preview-error]:visible").first();
      const r=await alert.boundingBox(), b=await p.locator("[data-canvas-switch]:visible").first().boundingBox();
      if(!r || r.y<0 || r.y+r.height>p.viewportSize()!.height)
        bad.push("failure at "+JSON.stringify(r)+" expected visible while typing");
      if(width===1280 && r && b && r.y-b.y-b.height>16)
        bad.push("gap "+(r.y-b.y-b.height)+" expected at most 16px");
      const inkGap=await p.evaluate(`(()=>{
        const words=document.querySelector('[data-studio-canvas-preview-error] span'),device=document.querySelector('.studio-canvas-switch');
        if(!words||!device)return Infinity;
        const range=document.createRange();range.selectNodeContents(words);
        return range.getBoundingClientRect().top-device.getBoundingClientRect().bottom;
      })()`) as number;
      if(width===1280&&inkGap>16)bad.push("failure text below width switch by "+inkGap);
      const from=l.asked.length;
      let release!:()=>void;
      l.way="right"; l.hold=new Promise<void>(r=>release=r);
      try {
        await retry(p);
        check(await until(()=>l.asked.slice(from).some(a=>a.edit),7000),"expected Retry to request canvas",l.asked);
        await p.evaluate(stable);
        const busy=await p.evaluate(`(()=>{const el=document.querySelector('[data-studio-canvas-preview-error]');
          return el && (/updating|trying|loading|retrying|working|…/i.test(el.innerText)||!!el.querySelector('button:disabled,progress,[role=progressbar],.spinner,svg:has(animate)')||el.getAnimations({subtree:true}).length>0)})()`);
        const working=await p.evaluate("document.querySelector('[data-studio-canvas-preview-error]')?.innerText||''") as string;
        if(!/updating|trying|loading|retrying|working/i.test(working)||/failed/i.test(working))
          bad.push("Retry should report progress, saw "+working);
        if(!busy)bad.push("Retry unchanged, expected visible work in progress");
      } finally { release(); l.hold=null; }
      bad.push(...await quiet(p,l,from,"Retry"));
      if((await read(p)).messages.length)bad.push("message remained after success");
      verdict(bad);
    }));
    row(10,width,"type with only the hidden preview down",()=>run(async s=>{
      s.l.other="500";
      await typeFail(s,"right");
      check(s.l.asked.some(a=>!a.edit && a.way==="500"),"expected a hidden drawing",s.l.asked);
      const seen=await read(s.page);
      check(!seen.messages.length && seen.canvas?.includes(TYPED),"expected Along without an alert",seen);
    }));
    row(20,width,"type Along once, compare first redraw to the visitor drawing",()=>run(async s=>{
      const {page,l,title}=s;
      const from=l.asked.length;
      await title.fill(TYPED);
      const errors=await quiet(page,l,from,"one edit");
      const draws=l.asked.slice(from),seen=await read(page);
      for(const edit of [true,false]){
        const first=draws.find(a=>a.edit===edit);
        if(first?.title!==TYPED)errors.push((edit?"canvas":"visitor preview")+" first request "+String(first?.title)+" expected "+TYPED);
      }
      if(!seen.canvas?.includes(TYPED)||seen.canvas.includes(OLD))errors.push("canvas "+JSON.stringify(seen.canvas)+" expected only new title");
      verdict(errors);
    }));
    for(const late of ["500","right"] as const) row(17,width,"Desktop then Phone, late Desktop "+late,()=>run(async ({page:p,l})=>{
      let release!:()=>void;
      const from=l.asked.length;
      l.hold=new Promise<void>(r=>release=r); l.way=late;
      const press=(mode:string)=>p.locator('[data-canvas-switch="'+mode+'"]').first().evaluate((e:any)=>e.click());
      try {
        await press("desktop");
        check(await until(()=>l.asked.slice(from).some(a=>a.edit),7000),"expected Desktop request",l.asked);
        const n=l.asked.length;
        l.hold=null; l.way="right";
        await press("mobile");
        check(await until(()=>l.asked.slice(n).some(a=>a.edit && !!a.done),7000),"expected Phone answer first",l.asked);
        await p.evaluate(stable);
      } finally { release(); }
      await settle(p,l);
      const seen=await read(p), size=await p.locator(frame).evaluate((e:any)=>e.contentWindow.innerWidth);
      check(size===390 && !seen.messages.length && seen.canvas?.includes(OLD),"expected newest Phone drawing without alert",{size,seen});
    }));
  }
});
