import { appendFileSync } from "node:fs";
import type { CDPSession } from "playwright";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { answered, js, only, startWorld, type Which, type World } from "./helpers/dyn-t119-menu";

// startWorld looks up Walk even when opening only Bay. Supply just that unused
// ID instead of loading the configuration snapshot into the in-memory store.
vi.mock("../scripts/dyn-guard/seed-sql", () => ({
  snapshotToSql: () => `INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json)
    VALUES ('lgq_unused', 'Walk challenge (CMS build)', 'quote_funnel', '["life"]');`,
}));

// All timestamps below are relative to this navigation. Observe the promises
// the editor already reads, without consuming another copy of the response.
const WATCH = String.raw`(() => {
  if (window !== top) return;
  const now = () => performance.now();
  const which = url => /\/check-save(?:\?|$)/.test(url) ? "own" : /[?&]scope=quotes\b/.test(url) ? "funnel" : null;
  const requests = [], order = [], changes = [], saves = [];
  let secondMs = null, tickMs = null, stopMs = null, finish;
  const done = new Promise(resolve => { finish = resolve; });
  function stop() {
    if (stopMs !== null) return;
    stopMs = now();
    finish();
  }
  function arrived(r, error) {
    // endMs is delivery to fetch in page JS. parsedMs is after saveFetch's
    // body drain and JSON decoding. Keep callback order even on clock ties.
    r.endMs = now();
    order.push(r.which + r.n);
    if (error) r.error = error.name;
    if (secondMs === null && ["own", "funnel"].every(k =>
        requests.some(x => x.which === k && x.n === 1 && x.endMs != null))) {
      secondMs = r.endMs;
      setTimeout(stop, 15000);
    }
  }
  const original = window.fetch;
  window.fetch = function(input, init) {
    const url = input.url || String(input), kind = which(url);
    if (/^(PATCH|PUT)$/.test(init?.method || input.method)) saves.push(now());
    if (!kind) return original.apply(this, arguments);
    const r = { which: kind, n: 1 + requests.filter(x => x.which === kind).length, startMs: now() };
    requests.push(r);
    const pending = original.apply(this, arguments);
    pending.then(reply => {
      arrived(r);
      r.status = reply.status;
      const json = reply.json.bind(reply);
      reply.json = function() {
        const read = json();
        read.then(() => { r.parsedMs = now(); }, e => { r.error = e.name; });
        return read;
      };
    }, e => arrived(r, e));
    return pending;
  };

  const selector = "[data-studio-validation-chip]";
  let button = null, generation = 0;
  function record(text) {
    const ms = now();
    changes.push({ ms, generation, text, title: button?.title });
    if (secondMs !== null && stopMs === null && ms <= secondMs + 15000 && text === "Checks ✓") {
      tickMs = ms;
      stop();
    }
  }
  // textContent replaces the text node. Read the added nodes individually so
  // two renders in one microtask checkpoint don't collapse to the last one.
  const badge = new MutationObserver(records => {
    for (const m of records) {
      if (m.type === "childList") record(Array.from(m.addedNodes, n => n.textContent).join(""));
      else record(m.target.data);
    }
  });
  // Follow replacements without walking unrelated editor mutations or forcing layout.
  new MutationObserver(() => {
    if (button?.isConnected) return;
    const next = document.querySelector(selector);
    if (next === button) return;
    badge.disconnect();
    button = next;
    if (button) {
      generation++;
      badge.observe(button, { subtree: true, childList: true, characterData: true });
    }
    record(button?.textContent ?? null);
  }).observe(document, { subtree: true, childList: true });

  window.__tick = {
    requests,
    async result() {
      await done;
      const final = T119.count();
      // Resource Timing also exposes network completion while JS was busy.
      const resources = performance.getEntriesByType("resource").filter(e => which(e.name))
        .map(e => ({ which: which(e.name), startMs: e.startTime, endMs: e.responseEnd }));
      return { requests, resources, order, changes, saves, secondMs, tickMs, stopMs,
        tickAfterSecondMs: tickMs === null ? null : tickMs - secondMs,
        staysChecks: tickMs === null && final?.text === "Checks" && !final.tick,
        finalText: final?.text ?? null, state: window.__studio?.checks?.state() };
    }
  };
})();`;

// The same visible-button lookup as badgeIs, in the same evaluation as the timestamp.
const READ = `(() => {
  const oldReadMs = performance.now(), b = T119.count();
  return { oldReadMs, oldRead: !b ? "no button" : b.tick ? "tick" : b.text, oldText: b?.text ?? null };
})()`;

type Scenario = { action: "natural" | "delay" | "redraw" | "edit" | "retry"; late?: Which };
const scenarios: Scenario[] = [
  { action: "natural" },
  { action: "delay", late: "own" }, { action: "delay", late: "funnel" },
  { action: "redraw", late: "own" }, { action: "redraw", late: "funnel" },
  { action: "edit", late: "own" }, { action: "retry", late: "funnel" },
];

function release(w: World) {
  w.hold = null;
  for (const h of w.held.splice(0)) h.go();
}

async function measure(w: World, { action, late }: Scenario) {
  const { page } = w;
  const repeat = action === "edit" || action === "retry";
  w.hold = late ? (which, n) => n === 1 ? which === late : repeat : null;
  await w.open("One", false);
  // Start the original 100 ms poll immediately after DOMContentLoaded, even
  // when a route is held. The helper adds 350 ms once it sees both routes done.
  const read = answered(w).then(() => js(page, READ));
  async function force() {
    if (!late) return;
    const parsed = (which: Which) => page.waitForFunction(
      `window.__tick.requests.some(r => r.which === "${which}" && r.n === 1 && r.parsedMs != null)`);
    await parsed(late === "own" ? "funnel" : "own");
    // In particular, the first funnel reply can precede the 400 ms own timer.
    const held = await vi.waitUntil(() => w.held.find(h => h.which === late && h.n === 1),
      { timeout: 10_000, interval: 10 });
    const forcedMs = await page.evaluate((action) => {
      const win = globalThis as any, ms = win.performance.now();
      if (action === "redraw") win.__studio.checks.draw();
      // Fire the real change listener without changing or storing the name.
      if (action === "edit") win.document.querySelector("#lg-section-name").dispatchEvent(new win.Event("input", { bubbles: true }));
      if (action === "retry") win.document.querySelector("[data-studio-check-panel] [data-check-again]").click();
      return ms;
    }, action);
    // Let the obsolete reply reach the guard before any replacement reply.
    w.held.splice(w.held.indexOf(held), 1);
    held.go();
    if (repeat) await parsed(late);
    return forcedMs;
  }
  // A failed intervention must not leave the helper polling the next navigation.
  const [reading, forced] = await Promise.allSettled([read, force().finally(() => release(w))]);
  if (forced.status === "rejected") throw forced.reason;
  if (reading.status === "rejected") throw reading.reason;
  const old = reading.value;
  const trace = await js(page, "window.__tick.result()");
  return { ...trace, ...old, forcedMs: forced.value, oldAfterSecondMs: old.oldReadMs - trace.secondMs };
}

// Opt in with OUT. Each navigation has its own name for Vitest -t.
describe.skipIf(!process.env.OUT)("390 Bay One nothing found", { concurrent: false }, () => {
  let w: World, cdp: CDPSession;
  let deadline: NodeJS.Timeout, expired = false;
  beforeAll(async () => {
    deadline = setTimeout(() => { expired = true; void w?.page.close().catch(() => {}); }, 335_000);
    w = await startWorld(390, { bay: true });
    w.change = only({});
    await w.page.addInitScript(WATCH);
    cdp = await w.page.context().newCDPSession(w.page);
  }, 30_000);
  afterAll(async () => {
    clearTimeout(deadline);
    await w?.close();
    if (expired) throw new Error("Incomplete tick run. Use -t to select the remaining trials.");
  }, 15_000);

  for (const scenario of scenarios) for (const rate of [1, 4, 8]) {
    const mode = [scenario.action, scenario.late].filter(Boolean).join("-");
    const count = scenario.late ? 3 : 12;
    for (let trial = 1; trial <= count; trial++) {
      it(`${mode} ${rate}x ${trial}`, { timeout: 50_000 }, async ctx => {
        if (expired) ctx.skip("Run budget exhausted");
        const row = { rate, mode, trial };
        try {
          await cdp.send("Emulation.setCPUThrottlingRate", { rate });
          const result = await measure(w, scenario);
          appendFileSync(process.env.OUT!, JSON.stringify({ ...row, ...result }) + "\n");
        } catch (error) {
          appendFileSync(process.env.OUT!, JSON.stringify({ ...row, error: String(error) }) + "\n");
          throw error;
        } finally { release(w); }
      });
    }
  }
});
