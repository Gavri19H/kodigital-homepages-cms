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

// Throwaway: what happens in the moment a page is left. The page's own answer, and whether the browser put the question.
const LG_LEAVE = `(() => { if (window !== top) return; const add = window.addEventListener.bind(window); let n = 0, first = true;
  const say = w => console.log("LEAVE " + w + " at " + Math.round(performance.now()) + " " + location.href.slice(0, 90));
  window.addEventListener = (type, f, o) => { if (type !== "beforeunload" || typeof f !== "function") return add(type, f, o); const k = ++n; say("guard " + k + " set"); return add(type, function (e) { const was = e.defaultPrevented; f.call(this, e); const b = document.querySelector("[data-l12-save]"); say("guard " + k + " ran, asks " + was + ">" + e.defaultPrevented + " press " + navigator.userActivation.hasBeenActive + " save " + (b ? b.disabled + "/" + b.ariaBusy + "/" + (typeof b.unsaved === "function" ? b.unsaved() : "none") : "gone")); }, o); };
  add("pagehide", e => say("page hidden, kept " + e.persisted)); add("beforeunload", () => say("leaving, guards " + n)); })()`;
function watchLeave(context: BrowserContext) {
  context.on("page", page => {
    page.on("console", m => { if (m.text().startsWith("LEAVE")) console.log(Date.now() % 1e7, m.text()); });
    void context.newCDPSession(page).then(async c => { c.on("Page.javascriptDialogOpening", e => console.log(Date.now() % 1e7, "LEAVE browser asks " + e.type)); c.on("Page.javascriptDialogClosed", e => console.log(Date.now() % 1e7, "LEAVE answered, leave " + e.result)); await c.send("Page.enable"); }).catch(() => {});
  });
}
async function prepare(context: BrowserContext) {
  watchLeave(context); await context.addInitScript(LG_LEAVE);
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
