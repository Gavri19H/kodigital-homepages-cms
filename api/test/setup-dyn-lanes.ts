import { expect } from "vitest";
import { slower, SLOWER } from "./github-limits";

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
  const given = new WeakSet<object>(); // a page hands its options on to its frame: three times once, not twice
  const longer = (proto: any) => {
    if (done.has(proto)) return;
    done.add(proto);
    for (const name of WAITS) if (typeof proto[name] === "function") {
      const wait = proto[name];
      proto[name] = function (...a: any[]) { return wait.apply(this, a.map(o => { if (!o || typeof o !== "object" || given.has(o) || typeof o.timeout !== "number" || o.timeout < 1000) return o; const m = { ...o, timeout: o.timeout * SLOWER }; given.add(m); return m; })); };
    }
  };
  const waits = (page: any) => { for (const one of [page.mainFrame(), page.locator("html")]) longer(Object.getPrototypeOf(one)); const own = Object.getPrototypeOf(page); if (!own.lgWaits) { own.lgWaits = true; done.delete(own); longer(own); } return page; };
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async options => {
    const browser: any = await launch(options), proto = Object.getPrototypeOf(browser);
    if (!done.has(proto)) {
      done.add(proto);
      const context = proto.newContext, page = proto.newPage;
      proto.newContext = async function (...a: any[]) {
        const c = more(await context.apply(this, a)), own = Object.getPrototypeOf(c);
        if (!own.lgPages) { const open = own.newPage; own.lgPages = true; own.newPage = async function (...b: any[]) { return waits(more(await open.apply(this, b))); }; }
        return c;
      };
      proto.newPage = async function (...a: any[]) { return waits(more(await page.apply(this, a))); };
    }
    return browser;
  };
}
