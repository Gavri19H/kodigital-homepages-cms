import { expect } from "vitest";
import { slower, SLOWER } from "./github-limits";

// Throwaway: LG_SHAKE delays every answer from the server, and every drawing step now and then, by a random time, the same for the same number.
const LG_SHAKE_JS = `(() => { let s = ${Number(process.env.LG_SHAKE) || 1} * 7919 + location.href.length; const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const f = window.fetch; if (f && !f.lg) { window.fetch = function () { return f.apply(this, arguments).then(v => new Promise(k => setTimeout(() => k(v), r() < .35 ? 300 + r() * 1500 : r() * 60))); }; window.fetch.lg = 1; }
  const q = window.requestAnimationFrame; window.requestAnimationFrame = function (cb) { return r() < .12 ? q.call(window, () => q.call(window, () => q.call(window, cb))) : q.call(window, cb); };
})()`;

export function setDynamicLanesForTestFile(testPath: string | undefined): void {
  globalThis.__LG_DYN_LANES_OFF__ = !/\/dyn-[a-z0-9-]+\.test\.ts$/.test(testPath ?? "");
}

// Vitest 4.1.10 exposes the worker's current file here before test collection.
setDynamicLanesForTestFile(expect.getState().testPath);

if (process.env.GITHUB_ACTIONS === "true") (globalThis as any).__LG_SLOWER__ = slower;

// GitHub's machines are up to three times slower than a Mac now and then: a page that loads in 3 s took more than 9 s there
// (runs 52425498473 and 52440104874).
// Run 52460218946: seven waits of 5 to 10 s for something on the page ran out there and were green on a Mac. A wait of a second or
// more gets three times its limit; it ends as soon as the thing is there, and what a test demands stays as written.
if (process.env.GITHUB_ACTIONS === "true" && /\/dyn-[a-z0-9-]+\.test\.ts$/.test(expect.getState().testPath ?? "")) {
  const { chromium } = await import("playwright"), LOAD = 45_000, done = new WeakSet<object>();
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
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async options => {
    const browser: any = await launch(options), proto = Object.getPrototypeOf(browser);
    if (!done.has(proto)) {
      done.add(proto);
      const context = proto.newContext, page = proto.newPage;
      proto.newContext = async function (...a: any[]) {
        const c = more(await context.apply(this, a)); if (process.env.LG_SHAKE) await c.addInitScript(LG_SHAKE_JS); const own = Object.getPrototypeOf(c);
        if (!own.lgPages) { const open = own.newPage; own.lgPages = true; own.newPage = async function (...b: any[]) { return waits(more(await open.apply(this, b))); }; }
        return c;
      };
      proto.newPage = async function (...a: any[]) { return waits(more(await page.apply(this, a))); };
    }
    return browser;
  };
}
