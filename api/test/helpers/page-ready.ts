import { performance } from "node:perf_hooks";
import { clearTimeout, setTimeout } from "node:timers";
import type { Frame, Page, Request } from "playwright";
import { onGitHub, SLOWER } from "../github-limits";

// GitHub's machines are up to three times slower: run 52505982998 said "ready" while the editor still waited for its page frame.
export const HELD = 1500 * (onGitHub() ? SLOWER : 1), MOST = onGitHub() ? 10_000 : 5000;

// A rejection handler on the page's fetch promise would suppress pageerror.
// Page events also cover subframes and requests delegated by a replacement fetch.
const network = new WeakMap<Page, { pending: Map<Request, number>, changes: number }>();
export function watchRequests(page: Page) {
  const state = { pending: new Map<Request, number>(), changes: 0 };
  network.set(page, state);
  page.on("request", request => {
    if (request.resourceType() === "fetch" || request.resourceType() === "xhr") {
      state.pending.set(request, performance.now());
    }
  });
  function done(request: Request) {
    if (state.pending.delete(request)) state.changes++;
  }
  page.on("requestfinished", done);
  page.on("requestfailed", done);
}

// Serialized by Playwright. Keep all state (including clocks) local to this document.
export function installReady(wider: number) {
  const w = globalThis as any;
  if (w.__lgRest) return w.__lgRest.sameDocument();
  let doc = w.document;
  const now = w.performance.now.bind(w.performance), frame = w.requestAnimationFrame.bind(w);
  const timers = new Map<number, number>();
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

  // Let the browser call the actual handler. A trampoline adds a frame to every
  // error stack and can run a callback from a document that has gone away.
  w.setTimeout = new Proxy(w.setTimeout, {
    apply(set, self, args) {
      // Let Web IDL coerce a non-numeric delay once, in its usual argument order.
      let ms = args[1] ?? 0;
      if (typeof ms !== "number") {
        const delay = args[1];
        args[1] = { valueOf: () => (ms = +delay) };
      }
      const id = Reflect.apply(set, self, args) as number;
      ms = Math.max(0, ms | 0);
      if (ms <= 1000) timers.set(id, now() + ms);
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

  function sample() {
    sameDocument();
    const t = now();
    for (const [id, end] of timers) if (end <= t) {
      timers.delete(id);
      changes++;
    }
    // Only lg-dyn-failsafe (l5/theme-motion.ts) is no motion while it waits: it shows a part whose script never came, after
    // ten seconds. Counted as motion it kept every page with such a part "moving" for its whole delay.
    if (timers.size || doc.getAnimations().some((a: any) => {
      if (!a.pending && a.playState !== "running") return false;
      const time = a.effect?.getComputedTiming();
      if (a.animationName === "lg-dyn-failsafe" && time.delay - (Number(a.currentTime) || 0) > 1000) return false;
      return Number.isFinite(time?.endTime);
    }) || doc.fonts.status !== "loaded") return -1;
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
export async function ready(page: Page, { most = MOST } = {}): Promise<boolean> {
  const end = performance.now() + most;
  const state = network.get(page);
  let alarm: NodeJS.Timeout;
  const deadline = new Promise<false>(resolve => { alarm = setTimeout(() => resolve(false), most); });
  try {
    while (!page.isClosed() && performance.now() < end) {
      try {
        const before = state?.changes;
        const stable = await Promise.race([deadline, page.evaluate(
          ms => (globalThis as any).__lgRest.rest(ms) as Promise<boolean>, end - performance.now(),
        )]);
        if (!stable || !state) return stable;
        // Give response handlers a fresh pair of frames, even for requests that
        // started and finished during rest(). A held route only counts for a while (HELD).
        const now = performance.now();
        for (const [request, start] of state.pending) if (now - start >= HELD) state.pending.delete(request);
        if (!state.pending.size && before === state.changes) return true;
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
    void missed; // diagnosis: a fixed wait is only a fixed wait again
  };
}
