// T156, repair 1: one message, and one Retry, when the drawing of the edit canvas fails. Written from the order page alone.
// A message is what a person reads: any visible words that say a preview or drawing failed, in the page or in the canvas, whatever carries them.
import { exactWait } from "./helpers/page-ready";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Request, Route } from "playwright";
import { editSection, type Stage } from "./helpers/t39-stage";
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
function one(r: Read, title: string | null, when: string) {
  const bad: string[] = [];
  if (r.messages.length !== 1) bad.push(`${when}: ${r.messages.length} messages instead of 1`);
  if (r.messages.some(m => m.words !== WORDS)) bad.push(`${when}: a message has other words than '${WORDS}'`);
  if (r.retries.length !== 1 || r.retries[0]!.words !== "Retry") bad.push(`${when}: ${r.retries.length} buttons Retry instead of 1`);
  if (title !== null && JSON.stringify(r.canvas) !== JSON.stringify([title])) bad.push(`${when}: the canvas doesn't show '${title}' once`);
  return bad;
}
/** The Retry of the message that stands with the canvas; a floating one only if there's no other. */
async function retry(page: Tab) {
  await inPage(page, "window.t156m.sight()");
  const at = await inPage<number>(page, "(() => { const m = window.t156m, rs = m.retries(), e = rs.find(e => !m.fixed(e)) ?? rs[0]; document.querySelectorAll('[data-t156-press]').forEach(x => x.removeAttribute('data-t156-press')); e?.setAttribute('data-t156-press', ''); return rs.length; })()");
  check(at > 0, "there's no visible button Retry to press", await read(page));
  const button = await page.locator("[data-t156-press]").count() ? page.locator("[data-t156-press]") : page.frameLocator(frame).locator("[data-t156-press]");
  await button.click({ timeout: 3000 });
}
/** The server is back and a drawing was asked for: within a second after the answer no message, and the right canvas. */
async function gone(page: Tab, l: Line, from: number, title: string, when: string) {
  const bad: string[] = [];
  if (!await until(() => answered(l, from), 7000)) bad.push(`${when}: the edit canvas asked for no drawing`);
  let r = await read(page);
  for (const end = Date.now() + 1000; Date.now() < end && (r.messages.length || r.retries.length);) { await page.waitForTimeout(50); r = await read(page); }
  if (r.messages.length || r.retries.length) bad.push(`${when}: a second after the answer ${r.messages.length} messages and ${r.retries.length} buttons Retry are left`);
  await page.waitForTimeout(500); await page.evaluate(stable);
  const later = await read(page);
  if (!r.messages.length && later.messages.length) bad.push(`${when}: a message came back`);
  if (JSON.stringify(later.canvas) !== JSON.stringify([title])) bad.push(`${when}: the canvas doesn't show '${title}' once`);
  return { bad, saw: { asked: l.asked.slice(from), second: r, later } };
}
const dir = process.env.DESIGN_PICS;
async function shot(page: Tab, name: string) {
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await inPage(page, "window.t156m.sight()"); await page.evaluate(stable);
  await page.screenshot({ path: join(dir, name + ".png") });
}
const look = async (page: Tab) => {
  // twice: as it stands while one types, and with the message brought into sight
  const first = await inPage<Fault[]>(page, "window.t156m.look()");
  await inPage(page, "window.t156m.sight()"); await page.evaluate(stable);
  const all = [...first.filter(f => !/ is cut off| is covered by /.test(f[1])), ...await inPage<Fault[]>(page, "window.t156m.look()")];
  return all.filter((f, i) => all.findIndex(g => g.join() === f.join()) === i);
};

for (const width of [390, 1280] as const) describe(width + "px", () => {
  let stage: Stage, stored: { id: string; quote: string };
  beforeAll(async () => { stage = await newStage(); stored = await inlet(stage); }, 60_000);
  afterAll(async () => { await stage?.close(); }, 30_000);
  const screen = async (kind: "new" | "stored", run: (s: Screen) => Promise<void>) => { const s = await openLine(stage, width, kind, stored); try { await run(s); } finally { await s.page.close(); } };
  const finish = (bad: string[], saw: unknown) => {
    console.log(`SAW ${expect.getState().currentTestName?.slice(0, 40)} | ${bad.join("; ") || "green"} | ${JSON.stringify(saw).slice(0, 1200)}`);
    check(!bad.length, "PRODUCT: " + bad.join("; "), saw);
  };

  it("R1 stored section: one message, one Retry, the title stays (500, cut off, no answer)", async () => {
    const bad: string[] = [], saw: unknown[] = [];
    for (const way of ["500", "cut", "none"] as const) await screen("stored", async s => {
      await typeFail(s, way);
      if (way === "cut") check(await s.page.evaluate("window.t156cuts") as number > 0, "SET-UP: the reply broke off in the page", s.l.asked);
      const r = await read(s.page), most = await inPage<[number, string[]]>(s.page, "[window.t156m.most, window.t156m.seen]");
      bad.push(...one(r, TYPED, way));
      if (most[0] > 1 && r.messages.length <= 1) bad.push(`${way}: for a moment ${most[0]} messages`);
      saw.push({ way, ...r, most, asked: s.l.asked });
      if (way === "500") await shot(s.page, "failed-stored-" + width);
    });
    finish(bad, saw);
  }, 90_000);

  it("R2 the look and the place of the message", () => screen("stored", async s => {
    await typeFail(s, "500");
    const found = await look(s.page);
    finish(found.map(f => f.join(": ")), { ...await read(s.page), asked: s.l.asked });
  }), 60_000);

  it("R3 server back, Retry: the canvas is right and no message is left", async () => {
    const bad: string[] = [], saw: unknown[] = [];
    // Leaving the Title box can ask for a drawing by itself, and pressing Retry leaves it: so once more with the box left before.
    for (const left of [false, true]) await screen("stored", async s => {
      const when = left ? "Title box left, then Retry" : "Retry out of the Title box";
      await typeFail(s, "500");
      if (left) { await s.title.press("Tab"); await settle(s.page, s.l); }
      const before = await read(s.page), from = s.l.asked.length;
      s.l.way = "right";
      await retry(s.page);
      const g = await gone(s.page, s.l, from, TYPED, when);
      bad.push(...g.bad); saw.push({ when, before: before.messages.map(m => m.words), ...g.saw });
      if (!left) await shot(s.page, "failed-after-" + width);
    });
    finish(bad, saw);
  }, 90_000);

  it("R4 server back, one more letter: no message is left", () => screen("stored", async s => {
    await typeFail(s, "500");
    check((await read(s.page)).messages.length > 0, "no message after the failed drawing", await read(s.page));
    s.l.way = "right";
    const from = s.l.asked.length;
    await s.title.press("End"); await s.page.keyboard.type("s");
    const { bad, saw } = await gone(s.page, s.l, from, TYPED + "s", "after one more letter");
    finish(bad, saw);
  }), 60_000);

  it("R5 Retry twice while the server still fails: still one message", () => screen("stored", async s => {
    await typeFail(s, "500");
    const bad: string[] = [], saw: unknown[] = [];
    for (const n of [1, 2]) {
      const from = s.l.asked.length;
      await retry(s.page);
      bad.push(...await quiet(s.page, s.l, from, "Retry " + n));
      const r = await read(s.page); saw.push({ retry: n, ...r, asked: s.l.asked.slice(from) });
      bad.push(...one(r, TYPED, "Retry " + n));
    }
    finish(bad, saw);
  }), 60_000);

  it("R6 a new section, and a stored one whose first drawing fails", async () => {
    const bad: string[] = [], saw: unknown[] = [];
    const heal = async (page: Tab, l: Line, title: string, what: string) => {
      l.way = "right"; const from = l.asked.length;
      await retry(page);
      const g = await gone(page, l, from, title, what + ", after Retry"); bad.push(...g.bad); saw.push(g.saw);
    };
    await screen("new", async s => {
      await typeFail(s, "500");
      const r = await read(s.page); bad.push(...one(r, TYPED, "new section")); saw.push({ what: "new", ...r });
      await shot(s.page, "failed-title-" + width);
      await heal(s.page, s.l, TYPED, "new section");
    });
    const page = await stage.open(width, width === 390 ? 844 : 900) as Tab;
    try {
      const l = await line(page, stage); l.way = "500";
      await page.goto(editSection(stored.id, stored.quote));
      await page.locator("[data-outline-current-section]").first().waitFor();
      bad.push(...await quiet(page, l, 0, "opening"));
      const r = await read(page); bad.push(...one(r, null, "first drawing")); saw.push({ what: "first drawing", ...r });
      await inPage(page, `(window.t156.rest = ["Continue"], 0)`);
      if (r.retries.length) await heal(page, l, OLD, "first drawing"); else bad.push("first drawing: no Retry to press");
    } finally { await page.close(); }
    finish(bad, saw);
  }, 90_000);

  it("R7 only the edit canvas's own drawing fails: one message, one Retry, and Retry clears it", () => screen("stored", async s => {
    s.l.other = "right";
    await typeFail(s, "500");
    const r = await read(s.page), bad = one(r, TYPED, "only the edit canvas's");
    s.l.way = "right";
    const from = s.l.asked.length;
    await retry(s.page);
    const g = await gone(s.page, s.l, from, TYPED, "after Retry");
    finish([...bad, ...g.bad], { ...r, all: s.l.asked, ...g.saw });
  }), 60_000);

  it("R8 the newer drawing fails, the older one arrives after it: the message stays", () => screen("stored", async s => {
    const { page, l } = s, bad: string[] = [];
    let open!: () => void;
    l.hold = new Promise<void>(go => { open = go; });
    await s.title.click(); await s.title.selectText();
    await page.keyboard.type(TYPED.slice(0, -1), { delay: 60 });
    check(await until(() => l.asked.some(a => a.edit), 7000), "SET-UP: an older drawing is under way", l.asked);
    await page.waitForTimeout(700);
    const from = l.asked.length, older = l.asked.slice();
    l.hold = null; l.way = "500";
    await page.keyboard.type(TYPED.slice(-1));
    check(await until(() => l.asked.slice(from).some(a => a.edit && a.done), 7000) && older.every(a => !a.done), "SET-UP: the newer drawing fails while the older one is under way", l.asked);
    await page.waitForTimeout(700); await page.evaluate(stable);
    const before = await read(page); bad.push(...one(before, TYPED, "the newer one failed"));
    open();
    check(await until(() => older.every(a => a.done), 7000), "SET-UP: the older drawing is answered", l.asked);
    let least = 9; // the fewest messages in the second and a half after it
    for (const end = Date.now() + 1500; Date.now() < end; await exactWait(page, 50)) least = Math.min(least, (await read(page)).messages.length);
    await page.evaluate(stable);
    const after = await read(page); bad.push(...one(after, TYPED, "the older one arrived"));
    if (least < 1 && after.messages.length) bad.push("the older one arrived: for a moment no message");
    finish(bad, { older, newer: l.asked.slice(from), before, after });
  }), 60_000);

  it.runIf(width === 1280)("set-up: the Preview overlay's own drawings carry runtime", () => screen("stored", async s => {
    const sent: string[] = [];
    s.page.on("request", r => { if (new URL(r.url()).pathname.endsWith("/sections/preview")) sent.push(Object.keys(JSON.parse(r.postData() ?? "{}")).join()); });
    await s.page.getByRole("button", { name: /Preview$/ }).filter({ visible: true }).first().click({ timeout: 5000 });
    await s.page.getByRole("dialog", { name: "Preview" }).locator("iframe").first().waitFor({ timeout: 10_000 });
    await s.page.waitForTimeout(1500);
    console.log("SAW overlay | " + JSON.stringify(sent));
    check(sent.some(k => k.split(",").includes("runtime")), "SET-UP: no drawing of the overlay carries runtime", sent);
  }), 60_000);

  it("planted breaks: each one turns its check red", () => screen("stored", async s => {
    const { page, l } = s, missed: unknown[] = [];
    await typeFail(s, "500");
    await inPage(page, `(() => { const m = window.t156m;
      if (!m.messages().some(t => t.words !== "${WORDS}")) return 0;
      // the version before the repair: the floating card goes, the message at the canvas gets the right look, only for the breaks
      while (m.messages().length > 1) { const t = m.messages().find(t => m.fixed(t.e)) ?? m.messages()[1]; let e = t.e; while (!m.retries().some(r => e.contains(r))) e = e.parentElement; e.remove(); }
      const t = m.messages()[0], b = m.box(), r = m.retries()[0]; 
      const texts = document.createTreeWalker(t.e, 4), old = []; while (texts.nextNode()) if (!texts.currentNode.parentElement.closest("button")) old.push(texts.currentNode);
      old.forEach((n, i) => { n.data = i ? "" : "${WORDS}"; });
      let shell = m.frame(); const f = shell.getBoundingClientRect(); while (shell.parentElement.getBoundingClientRect().width < f.width + 24) shell = shell.parentElement;
      if (m.fixed(b)) { shell.after(b); b.style.cssText += ";position:static;inset:auto;transform:none;margin:10px auto;width:max-content;flex:none"; }
      for (let e = t.e; e !== b.parentElement; e = e.parentElement) e.style.cssText += ";background:none;box-shadow:none;filter:none";
      t.e.style.cssText += ";color:${RED};font:600 11.5px " + m.css(document.querySelector("${heading}")).fontFamily;
      r.style.cssText += ";background:#fff;box-shadow:none;border:1px solid #d4dae4";
      return 1; })()`);
    if ((await look(page)).some(f => f[0] !== "Words" && f[0] !== "Look")) await inPage(page, `(() => { const m = window.t156m, b = m.box(), f = m.frame().getBoundingClientRect();
      if (b.style.position === "static") { document.body.append(b); b.style.cssText += ";position:absolute;margin:0;left:" + (f.left + f.width / 2 - 110 + scrollX) + "px;top:" + (f.bottom + 10 + scrollY) + "px"; } return 0; })()`);
    const right = await look(page);
    check(!right.length, "SET-UP: no right screen to plant breaks on", { right, ...await read(page) });
    const plants: [Fault[0], string, string, RegExp][] = [
      ["Words", "a second message", `const c = t.e.cloneNode(true); c.querySelectorAll("button").forEach(x => x.remove()); c.textContent = "Could not load the preview."; b.append(c); undo = () => c.remove();`, /^2 messages/],
      ["Words", "a second Retry", `const c = r.cloneNode(true); r.after(c); undo = () => c.remove();`, /^2 buttons Retry/],
      ["Look", "a white ground with a shadow", `const was = b.style.cssText; b.style.cssText += ";background:#fff !important;box-shadow:0 4px 16px rgba(0,0,0,.3) !important"; undo = () => { b.style.cssText = was; };`, /stands on a ground/],
      ["Look", "the words in another colour", `const was = t.own.style.cssText; t.own.style.cssText += ";color:#6b7486 !important"; undo = () => { t.own.style.cssText = was; };`, /in rgb\(107, 116, 134\)/],
      ["Clear", "the message moved over a panel row", `const row = [...document.querySelectorAll("[data-outline-row],input:not([type=hidden]),select,textarea")].find(e => m.shows(e) && !b.contains(e) && m.cut(e.getBoundingClientRect(), e)); row.scrollIntoView({ block: "center" });
        const q = row.getBoundingClientRect(), was = b.style.cssText, up = b.parentNode, next = b.nextSibling; document.body.append(b);
        b.style.cssText += ";position:fixed !important;inset:auto !important;margin:0 !important;transform:none !important;z-index:2147483647;left:" + Math.max(0, q.left) + "px !important;top:" + q.top + "px !important"; undo = () => { b.style.cssText = was; up.insertBefore(b, next); };`, /lies over /],
      ["Words", "a loose dash", `const c = document.createElement("span"); c.textContent = " — "; t.e.after(c); undo = () => c.remove();`, /loose dash|^words: /],
    ];
    const note = (rule: string, what: string, red: string) => {
      console.log(`BROKEN ${rule} | ${width}: ${what} | red: ${red}`);
      if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "BROKEN.md"), `${rule} | ${width}: ${what} | red: ${red}\n`); }
    };
    for (const [rule, what, js, want] of plants) {
      await inPage(page, `(() => { const m = window.t156m, t = m.messages()[0], b = m.box(), r = m.retries()[0]; let undo; ${js} window.t156undo = undo; return 0; })()`);
      const after = await look(page), red = after.find(f => f[0] === rule && want.test(f[1]));
      await page.evaluate("window.t156undo()");
      if (red) note(rule, what, red[1]); else missed.push({ what, after });
      const back = await look(page);
      check(!back.length, `SET-UP: '${what}' wasn't taken back`, back);
    }
    // "Phone and computer": the same message pushed out of the window's width
    await inPage(page, `(() => { const b = window.t156m.box(), was = b.style.cssText; b.style.cssText += ";transform:translateX(" + innerWidth + "px) !important"; window.t156undo = () => { b.style.cssText = was; }; return 0; })()`);
    const wide = await look(page), out = wide.find(f => f[0] === "Phone and computer");
    await page.evaluate("window.t156undo()");
    if (out) note(out[0], "the message pushed out of the window's width", out[1]); else missed.push({ what: "out of the width", after: wide });
    // R8: the message goes although the drawing is still the failed one
    await inPage(page, `(() => { const b = window.t156m.box(), was = b.style.cssText; b.style.cssText += ";display:none !important"; window.t156undo = () => { b.style.cssText = was; }; return 0; })()`);
    const none = one(await read(page), TYPED, "message taken away"), lost = none.find(b => /: 0 messages/.test(b));
    await page.evaluate("window.t156undo()");
    if (lost) note("Words", "the message taken away while the drawing is still missing", lost); else missed.push({ what: "the message taken away", none });
    // R3: a message that stays after the drawing is back. An element of the test's own, put back whenever the page takes it away
    l.way = "right"; const from = l.asked.length;
    await retry(page);
    await until(() => answered(l, from), 7000);
    await inPage(page, `(() => { const k = document.createElement("div"), p = document.createElement("p"), b = document.createElement("button"); p.textContent = "${WORDS}"; b.textContent = "Retry"; b.type = "button"; k.append(p, b);
      k.style.cssText = "position:fixed !important;left:8px !important;top:120px !important;z-index:2147483647;display:block !important;visibility:visible !important;opacity:1 !important;background:#fff";
      const put = () => { if (!k.isConnected) document.body.append(k); }; put(); const beat = setInterval(put, 20);
      window.t156undo = () => { clearInterval(beat); k.remove(); }; return 0; })()`);
    const planted = await read(page);
    check(planted.messages.some(m => m.words === WORDS), "SET-UP: the planted message can be seen", planted);
    const stay = await gone(page, l, from, TYPED, "after Retry"), red = stay.bad.find(b => /are left/.test(b));
    if (red) note("Words", "a message that stays after the drawing is back", red); else missed.push({ what: "a message that stays", ...stay });
    await page.evaluate("window.t156undo()");
    await page.waitForTimeout(300);
    const clean = await read(page);
    check(!clean.messages.length, "SET-UP: without the planted one no message is left", clean);
    check(!missed.length, "a planted break stayed unnoticed", missed);
  }), 90_000);
});
