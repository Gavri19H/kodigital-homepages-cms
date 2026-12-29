import { expect } from "vitest";
import { slower } from "./github-limits";

export function setDynamicLanesForTestFile(testPath: string | undefined): void {
  globalThis.__LG_DYN_LANES_OFF__ = !/\/dyn-[a-z0-9-]+\.test\.ts$/.test(testPath ?? "");
}

// Vitest 4.1.10 exposes the worker's current file here before test collection.
setDynamicLanesForTestFile(expect.getState().testPath);

if (process.env.GITHUB_ACTIONS === "true") (globalThis as any).__LG_SLOWER__ = slower;

// GitHub's machines are up to three times slower than a Mac now and then: a page that loads in 3 s took more than 9 s there
// (runs 52425498473 and 52440104874). Only loading a page gets more time; what a test waits for on the page keeps its own limit.
if (process.env.GITHUB_ACTIONS === "true" && /\/dyn-[a-z0-9-]+\.test\.ts$/.test(expect.getState().testPath ?? "")) {
  const { chromium } = await import("playwright"), LOAD = 45_000, done = new WeakSet<object>();
  const more = (one: any) => {
    const proto = Object.getPrototypeOf(one);
    if (!done.has(proto)) {
      done.add(proto);
      const all = proto.setDefaultTimeout, load = proto.setDefaultNavigationTimeout;
      proto.setDefaultNavigationTimeout = function (ms: number) { return load.call(this, ms === 0 ? 0 : Math.max(ms, LOAD)); };
      proto.setDefaultTimeout = function (ms: number) { const out = all.call(this, ms); load.call(this, ms === 0 ? 0 : Math.max(ms, LOAD)); return out; };
    }
    return one;
  };
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async options => {
    const browser: any = await launch(options), proto = Object.getPrototypeOf(browser);
    if (!done.has(proto)) {
      done.add(proto);
      const context = proto.newContext, page = proto.newPage;
      proto.newContext = async function (...a: any[]) {
        const c = more(await context.apply(this, a)), own = Object.getPrototypeOf(c);
        if (!own.lgPages) { const open = own.newPage; own.lgPages = true; own.newPage = async function (...b: any[]) { return more(await open.apply(this, b)); }; }
        return c;
      };
      proto.newPage = async function (...a: any[]) { return more(await page.apply(this, a)); };
    }
    return browser;
  };
}
