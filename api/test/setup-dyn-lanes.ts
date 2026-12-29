import { afterAll, expect } from "vitest";
import { chromium, type BrowserContext, type Page } from "playwright";
import { chromium as core } from "playwright-core";
import { installReady, watchRequests, wrapWait } from "./helpers/page-ready";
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
const counts = globalThis as typeof globalThis & { __lgNeverAtRest: number };
counts.__lgNeverAtRest = 0;
afterAll(() => {
  if (counts.__lgNeverAtRest) console.info(`never at rest: ${counts.__lgNeverAtRest}`);
});


// Throwaway: LG_SHAKE delays every answer from the server, and every drawing step now and then, by a random time, the same for the same number.
const LG_SHAKE_JS = `(() => { let s = ${Number(process.env.LG_SHAKE) || 1} * 7919 + location.href.length; const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const f = window.fetch; if (f && !f.lg) { window.fetch = function () { return f.apply(this, arguments).then(v => new Promise(k => setTimeout(() => k(v), r() < .35 ? 300 + r() * 1500 : r() * 60))); }; window.fetch.lg = 1; }
  const q = window.requestAnimationFrame; window.requestAnimationFrame = function (cb) { return r() < .12 ? q.call(window, () => q.call(window, () => q.call(window, cb))) : q.call(window, cb); };
})()`;

// Throwaway: who grows in the canvas after its last measuring. Every size change of a part and every new canvas height, with the time.
const LG_WHO = `(() => { const go = () => { const g = document.getElementById("lg-studio-canvas-render"); if (!g || window.__who || !window.ResizeObserver) return; if (window.top.__lgKeep && !document.getElementById("lg-kept-fonts")) { let faces = ""; for (const st of g.querySelectorAll("style")) { const bits = st.textContent.split("@font-face"); if (bits.length < 2) continue; let rest = bits.shift(); for (const b of bits) { const end = b.indexOf("}") + 1; faces += "@font-face" + b.slice(0, end); rest += b.slice(end); } st.textContent = rest; } const k = document.createElement("style"); k.id = "lg-kept-fonts"; k.textContent = faces; document.head.appendChild(k); }
  const log = window.__who = [], h = new Map(), t0 = window.__t0 = performance.now(), at = () => Math.round(performance.now() - t0);
  const name = e => (e.dataset && (e.dataset.questionId || e.dataset.canvasName) || e.id || e.tagName.toLowerCase() + "." + String(e.className).split(" ").slice(0, 2).join("."));
  const o = new ResizeObserver(es => { const c = []; for (const e of es) { const n = Math.round(e.target.getBoundingClientRect().height * 10) / 10, was = h.get(e.target); h.set(e.target, n); if (was !== undefined && was !== n) c.push(name(e.target) + " " + was + ">" + n); } if (c.length) log.push(at() + " SIZES " + c.length + " " + c.slice(0, 2).join(", ") + " wide " + innerWidth + " fonts " + document.fonts.status + "/" + [...document.fonts].filter(f => f.status === "loaded").length + " sheets " + document.styleSheets.length); if (log.length > 200) log.splice(0, 60); });
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.duration > 90) log.push(Math.round(e.startTime - t0) + " LONG " + Math.round(e.duration)); }).observe({ entryTypes: ["longtask"] }); } catch {}
  const all = () => { for (const e of g.querySelectorAll("*")) if (!h.has(e)) { h.set(e, undefined); o.observe(e); } }; all(); new MutationObserver(() => { log.push(at() + " drawn"); all(); }).observe(g, { childList: true }); o.observe(g);
  let was = 0; const f = window.frameElement; if (f) { const m = () => { if (f.offsetHeight !== was) { log.push(at() + " CANVAS " + was + ">" + f.offsetHeight); was = f.offsetHeight; } setTimeout(m, 30); }; m(); } };
  document.addEventListener("DOMContentLoaded", go); addEventListener("load", go); setInterval(go, 300); })()`;

async function prepare(context: BrowserContext) {
  if (process.env.LG_KEEP) await context.addInitScript("window.__lgKeep = true");
  if (process.env.LG_LATE) await context.addInitScript("window.__lgLate = " + JSON.stringify(process.env.LG_LATE));
  await context.addInitScript(LG_WHO);
  if (process.env.LG_SHAKE) await context.addInitScript(LG_SHAKE_JS);
  limits?.(context);
  const wider = simulate ? Number(process.env.LG_WIDER ?? 6) : 0;
  await context.addInitScript(installReady, wider);
  const throttling = new WeakMap<Page, Promise<unknown>>();
  function attach(page: Page) {
    watchRequests(page);
    wrapWait(page, () => counts.__lgNeverAtRest++);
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
