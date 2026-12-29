import { performance } from "node:perf_hooks";
import { clearTimeout, setTimeout } from "node:timers";
import type { Frame, Page } from "playwright";

// Serialized by Playwright. Keep all state (including clocks) local to this document.
export function installReady(wider: number) {
  const w = globalThis as any;
  if (w.__lgRest) return w.__lgRest.sameDocument();
  let doc = w.document;
  const now = w.performance.now.bind(w.performance), frame = w.requestAnimationFrame.bind(w);
  const timers = new Map<number, number>(), requests = new Map<object, number>();
  let changes = 0;
  function attach(next: any) {
    doc = next;
    new w.MutationObserver(() => changes++).observe(doc, {
      subtree: true, childList: true, attributes: true, characterData: true,
    });
    // Half an em is a typical advance. Spacing also reaches fallback fonts without
    // scaling ascent, descent or line height as @font-face size-adjust would.
    if (wider) {
      const sheet = new w.CSSStyleSheet();
      sheet.replaceSync(`*, *::before, *::after { letter-spacing: ${wider / 200}em !important }`);
      doc.adoptedStyleSheets.push(sheet);
    }
  }
  attach(doc);
  // window.open(address) keeps its window from about:blank to the real page, and init scripts don't run
  // again there (measured in Chromium): the functions stay wrapped, only the document is new.
  function sameDocument() { if (w.document !== doc) attach(w.document); }

  // Keep native argument validation, receiver, return value and callback arguments.
  w.setTimeout = new Proxy(w.setTimeout, {
    apply(set, self, args) {
      const callback = args[0];
      let id: number;
      if (typeof callback === "function") args[0] = function (this: unknown, ...values: unknown[]) {
        timers.delete(id);
        return Reflect.apply(callback, this, values);
      };
      // Let Web IDL coerce a non-numeric delay once, in its usual argument order.
      let ms = args[1] ?? 0;
      if (typeof ms !== "number") {
        const delay = args[1];
        args[1] = { valueOf: () => (ms = +delay) };
      }
      id = Reflect.apply(set, self, args) as number;
      ms = Math.max(0, ms | 0);
      // String handlers must be compiled by the browser (scope and CSP).
      if (ms <= 1000) timers.set(id, typeof callback === "function" ? Infinity : now() + ms);
      return id;
    },
  });
  for (const key of ["clearTimeout", "clearInterval"]) w[key] = new Proxy(w[key], {
    apply(clear, self, args) {
      let id = args[0] ?? 0;
      if (typeof id !== "number") {
        const value = args[0];
        args[0] = { valueOf: () => (id = +value) };
      }
      const result = Reflect.apply(clear, self, args);
      timers.delete(id | 0);
      return result;
    },
  });

  const then = Promise.prototype.then;
  w.fetch = new Proxy(w.fetch, {
    apply(fetch, self, args) {
      const result = Reflect.apply(fetch, self, args) as Promise<unknown>;
      requests.set(result, now());
      const done = () => requests.delete(result);
      then.call(result, done, done);
      return result;
    },
  });
  const xhr = w.XMLHttpRequest.prototype, listen = xhr.addEventListener;
  xhr.send = new Proxy(xhr.send, {
    apply(send, self, args) {
      const result = Reflect.apply(send, self, args);
      if (self.readyState !== 4) {
        const done = () => requests.delete(done);
        requests.set(done, now());
        listen.call(self, "loadend", done, { once: true, capture: true });
      }
      return result;
    },
  });

  function sample() {
    sameDocument();
    const t = now();
    for (const [id, end] of timers) if (end <= t) timers.delete(id);
    for (const [key, start] of requests) if (t - start > 1500) requests.delete(key);
    if (timers.size || requests.size || doc.getAnimations().some((a: any) =>
      (a.pending || a.playState === "running") && Number.isFinite(a.effect?.getComputedTiming().endTime)
    ) || doc.fonts.status !== "loaded") return -1;
    return changes;
  }

  // Sample the whole tree together. A navigation replaces the sample function,
  // so even a new document with the same mutation count starts a fresh pair.
  async function rest(most: number) {
    const end = now() + most;
    let previous = new Map<Function, number>(), quiet = 0;
    while (now() < end) {
      const current = new Map<Function, number>();
      let stable = true;
      function visit(win: any) {
        let probe;
        try { probe = win.__lgRest?.sample; } catch { /* cross-origin */ }
        if (probe) {
          const count = probe();
          current.set(probe, count);
          if (count < 0 || previous.get(probe) !== count) stable = false;
        }
        for (let i = 0; i < win.length; i++) visit(win[i]);
      }
      visit(w);
      quiet = stable && previous.size === current.size ? quiet + 1 : 0;
      if (quiet === 2) return true;
      previous = current;
      await new Promise(frame);
    }
    return false;
  }
  Object.defineProperty(w, "__lgRest", { value: { rest, sample, sameDocument } });
}

// A frozen renderer cannot enforce its own deadline. Retry on navigation within
// the original budget and let the Node clock bound even a suspended rAF.
export async function ready(page: Page, { most = 5000 } = {}): Promise<boolean> {
  const end = performance.now() + most;
  let alarm: NodeJS.Timeout;
  const deadline = new Promise<false>(resolve => { alarm = setTimeout(() => resolve(false), most); });
  try {
    while (!page.isClosed() && performance.now() < end) {
      try {
        return await Promise.race([deadline, page.evaluate(
          ms => (globalThis as any).__lgRest.rest(ms) as Promise<boolean>, end - performance.now(),
        )]);
      } catch (e) {
        if (!/context was destroyed|cannot find context|navigation/i.test(String(e))) return false;
      }
    }
    return false;
  } finally { clearTimeout(alarm!); }
}

const original = Symbol("original frame wait");
export function exactWait(target: Page | Frame, ms: number): Promise<void> {
  const frame = "mainFrame" in target ? target.mainFrame() : target;
  return ((frame as any)[original] ?? frame.waitForTimeout).call(frame, ms);
}

// Page delegates to its main frame. Hook the shared Frame prototype only once.
export function wrapWait(page: Page, missed: () => void) {
  const proto = Object.getPrototypeOf(page.mainFrame());
  if (proto[original]) return;
  proto[original] = proto.waitForTimeout;
  proto.waitForTimeout = async function (this: Frame, ms: number) {
    await exactWait(this, ms);
    if (!await ready(this.page())) missed();
  };
}
