import { expect } from "vitest";
import { chromium, type BrowserContext, type Page } from "playwright";
import { chromium as core } from "playwright-core";
import { installReady, watchRequests } from "./helpers/page-ready";
import { onGitHub, slower, SLOWER } from "./github-limits";

export function setDynamicLanesForTestFile(testPath: string | undefined): void {
  globalThis.__LG_DYN_LANES_OFF__ = !/\/dyn-[a-z0-9-]+\.test\.ts$/.test(testPath ?? "");
}

// Vitest 4.1.10 exposes the worker's current file here before test collection.
setDynamicLanesForTestFile(expect.getState().testPath);

if (onGitHub()) (globalThis as any).__LG_SLOWER__ = slower;

// GitHub's machines are up to three times slower than a Mac now and then: a page that loads in 3 s took more than 9 s there
// (runs 52425498473 and 52440104874).
// Run 52460218946: seven waits of 5 to 10 s for something on the page ran out there and were green on a Mac. A wait of a second or
// more gets three times its limit; it ends as soon as the thing is there, and what a test demands stays as written.
let limits: ((context: BrowserContext) => void) | undefined;
let pageLimits: ((page: Page) => void) | undefined;
if (onGitHub() && /\/dyn-[a-z0-9-]+\.test\.ts$/.test(expect.getState().testPath ?? "")) {
  const LOAD = 45_000, done = new WeakSet<object>();
  // A repeated check waits as long as every other wait here: three times its limit (10 s in vitest.config.ts if it names none), and it ends as soon as it holds.
  const poll = expect.poll as any;
  if (!poll.lgLonger) (expect as any).poll = Object.assign((read: any, o: any = {}) => poll(read, { ...o, timeout: (o.timeout ?? 10_000) * SLOWER }), { lgLonger: true });
  const more = (one: any) => {
    const proto = Object.getPrototypeOf(one);
    if (!done.has(proto)) {
      done.add(proto);
      const all = proto.setDefaultTimeout, load = proto.setDefaultNavigationTimeout;
      proto.setDefaultNavigationTimeout = function (ms: number) { return load.call(this, ms === 0 ? 0 : Math.max(ms, LOAD)); };
      proto.setDefaultTimeout = function (ms: number) { const out = all.call(this, ms * SLOWER); load.call(this, ms === 0 ? 0 : Math.max(ms, LOAD)); return out; };
    }
    return one;
  };
  const WAITS = ["waitFor", "waitForSelector", "waitForFunction", "waitForResponse", "waitForRequest", "waitForEvent", "waitForURL", "waitForLoadState"];
  // Run 52466723824: a click with a limit of its own (9 s) and an isEnabled (4 s) ran out as well. Actions with a limit of 3 s or more get three times as much too.
  const ACTIONS = ["click", "dblclick", "tap", "hover", "focus", "fill", "press", "check", "uncheck", "setChecked", "selectOption", "innerText", "textContent", "getAttribute", "inputValue", "screenshot", "goto", "reload", "goBack", "goForward", "setContent",
    "isEnabled", "isDisabled", "isEditable", "isChecked", "innerHTML", "boundingBox", "clear", "type", "pressSequentially", "dispatchEvent", "dragTo", "dragAndDrop", "selectText", "setInputFiles", "scrollIntoViewIfNeeded", "ariaSnapshot", "elementHandle", "blur", "evaluate"];
  // Run 52470162085: a mark was read with 0.2 s and stood there later. Reading something gets three times as much, however short.
  const READS = ["innerText", "textContent", "getAttribute", "inputValue", "innerHTML", "isEnabled", "isDisabled", "isChecked", "isEditable"];
  const given = Symbol("three times already"); // a locator copies its options for its frame: the mark goes with them, so three times once, not twice
  const longer = (proto: any) => {
    if (done.has(proto)) return;
    done.add(proto);
    for (const name of [...WAITS, ...ACTIONS]) if (typeof proto[name] === "function") {
      const wait = proto[name], least = WAITS.includes(name) ? 1000 : READS.includes(name) ? 100 : 3000;
      proto[name] = function (...a: any[]) {
        return wait.apply(this, a.map(o => !o || typeof o !== "object" || o[given] || typeof o.timeout !== "number" || o.timeout < least ? o : { ...o, timeout: o.timeout * SLOWER, [given]: true }));
      };
    }
    // Run 52470162085: the canvas drew itself again between finding a part and scrolling to it. Scrolling is no demand: it is done again.
    const scroll = proto.scrollIntoViewIfNeeded;
    if (typeof scroll === "function") proto.scrollIntoViewIfNeeded = async function (...a: any[]) {
      for (let i = 0; ; i++) try { return await scroll.apply(this, a); } catch (e) { if (i >= 9 || !/not attached/i.test(String(e))) throw e; await new Promise(r => setTimeout(r, 100)); }
    };
  };
  const waits = (page: any) => { for (const one of [page.mainFrame(), page.locator("html")]) longer(Object.getPrototypeOf(one)); const own = Object.getPrototypeOf(page); if (!own.lgWaits) { own.lgWaits = true; done.delete(own); longer(own); } return page; };
  limits = more;
  pageLimits = page => waits(more(page));
}

const simulate = onGitHub() && process.env.LG_AS_GITHUB === "1";

// The switch: a fixed wait of the test also lets every open request of the page end (a request held longer than 2.5 s is held on purpose).
function idle(page: any) { if (page.lgIdle) return; page.lgIdle = true; const open = new Map(); let last = 0; const counts = (q: any) => ["fetch", "xhr"].includes(q.resourceType());
  page.on("request", (q: any) => { if (counts(q)) open.set(q, Date.now()); }); for (const e of ["requestfinished", "requestfailed"]) page.on(e, (q: any) => { if (open.delete(q)) last = Date.now(); });
  const wait = page.waitForTimeout.bind(page);
  page.waitForTimeout = async (ms: number) => { await wait(ms); for (const end = Date.now() + 8000; Date.now() < end;) { const now = Date.now(); if (![...open.values()].some(t => now - t < 2500) && now - last >= 400) return; await wait(50); } }; }
let lateSeed = Number(process.env.LG_SHAKE || 1) * 7919; const lateNext = () => (lateSeed = (lateSeed * 48271) % 2147483647) / 2147483647;
// Late answers at the server: the answer of every fetch waits, so the request stays open for the page and for the test.
function late(owner: any) { if (owner.lgLate) return; owner.lgLate = true; const made = new WeakMap(), route = owner.route.bind(owner), un = owner.unroute.bind(owner);
  owner.route = (u: any, h: any, o: any) => { let w = made.get(h); if (!w) made.set(h, w = async (r: any, q: any) => { if (["fetch", "xhr"].includes(q.resourceType()) && !q.lgWaited) { q.lgWaited = true; const send = r.fulfill.bind(r); r.fulfill = async (a: any) => { await new Promise(k => setTimeout(k, lateNext() < .35 ? 300 + lateNext() * 1500 : lateNext() * 60)); return send(a); }; } return h(r, q); }); return route(u, w, o); };
  owner.unroute = (u: any, h: any) => un(u, h && (made.get(h) ?? h)); }
// Planted fault: the server says yes to PATCH and PUT and stores nothing.
function lost(owner: any) { if (owner.lgLost) return; owner.lgLost = true; const made = new WeakMap(), route = owner.route.bind(owner), un = owner.unroute.bind(owner);
  owner.route = (u: any, h: any, o: any) => { let w = made.get(h); if (!w) made.set(h, w = async (r: any, q: any) => ["PATCH", "PUT"].includes(q.method()) && ["fetch", "xhr"].includes(q.resourceType()) ? r.fulfill({ status: 200, json: { ok: true } }) : h(r, q)); return route(u, w, o); };
  owner.unroute = (u: any, h: any) => un(u, h && (made.get(h) ?? h)); }
async function prepare(context: BrowserContext) {
  limits?.(context);
  const wider = simulate ? Number(process.env.LG_WIDER ?? 6) : 0;
  await context.addInitScript(installReady, wider);
  if (process.env.LG_SHAKE) late(context);
  if (process.env.LG_PLANT === "look") await context.addInitScript(() => { const put = () => { if (document.getElementById("zz-plant") || !document.head) return; const e = document.createElement("style"); e.id = "zz-plant"; e.textContent = "button,select,input,summary,label,[data-insp-control],[data-lg-choice],[data-lg-dyn-id],.lg-card-panel{margin-top:9px!important;letter-spacing:1.5px!important;color:rgb(200,0,200)!important}"; document.head.append(e); }; put(); document.addEventListener("DOMContentLoaded", put); new MutationObserver(put).observe(document, { childList: true, subtree: true }); });
  if (process.env.LG_PLANT === "store") lost(context);
  if (process.env.LG_PLANT === "size") await context.addInitScript(() => { const put = () => { if (document.getElementById("zz-plant") || !document.head) return; const e = document.createElement("style"); e.id = "zz-plant"; e.textContent = "*{font-size:19px!important;line-height:2!important;border-radius:3px!important}button,select,input,img,p,h1,h2,h3{max-width:71%!important}"; document.head.append(e); }; put(); document.addEventListener("DOMContentLoaded", put); new MutationObserver(put).observe(document, { childList: true, subtree: true }); });
  if (process.env.LG_PLANT === "sent") await context.addInitScript(() => { const real = window.fetch, mark = (x: any): any => { if (x && typeof x === "object") { for (const k of Object.keys(x)) mark(x[k]); if (!Array.isArray(x)) x.zz_plant = 1; } return x; };
    window.fetch = function (u: any, o: any) { if (o && typeof o.body === "string" && /^(PATCH|PUT|POST)$/i.test(o.method || "")) try { o = { ...o, body: JSON.stringify(mark(JSON.parse(o.body))) }; } catch { /* no JSON */ } return real.call(this, u, o); }; });
  const throttling = new WeakMap<Page, Promise<unknown>>();
  function attach(page: Page) {
    if (process.env.LG_SHAKE) { late(page); idle(page); }
    if (process.env.LG_PLANT === "store") lost(page);
    watchRequests(page);
    pageLimits?.(page);
    page.on("domcontentloaded", () => void page.evaluate(() => (globalThis as any).__lgRest?.sameDocument()).catch(() => {}));
    if (simulate) {
      const applied = context.newCDPSession(page).then(session =>
        session.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.LG_SLOW ?? 3) }));
      throttling.set(page, applied);
      applied.catch(error => { if (!page.isClosed()) console.error(error); });
    }
  }
  context.on("page", attach); // also window.open and target=_blank
  for (const page of context.pages()) { // persistent context's initial tab
    attach(page);
    await page.evaluate(installReady, wider);
    await throttling.get(page);
  }
  if (simulate) {
    const open = context.newPage.bind(context);
    context.newPage = async () => {
      const page = await open();
      await throttling.get(page);
      return page;
    };
  }
  return context;
}

// Some installs resolve the two entry points to distinct browser types.
for (const type of new Set([chromium, core])) {
  const launch = type.launch.bind(type);
  type.launch = async options => {
    const browser = await launch(options);
    // Browser.newPage also goes through newContext.
    const create = browser.newContext.bind(browser);
    browser.newContext = async options => prepare(await create(options));
    return browser;
  };
  const persistent = type.launchPersistentContext.bind(type);
  type.launchPersistentContext = async (...args) => prepare(await persistent(...args));
}
