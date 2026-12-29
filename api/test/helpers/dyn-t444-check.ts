import { expect } from "vitest";
import { judge, picture, type Region } from "./cms-design";
import type { Page } from "playwright";

export const widths = [390, 1280] as const;
export type Width = typeof widths[number];
export const windowAt = (width: Width) => ({ width, height: width === 390 ? 844 : 900 });

// Collect observations while the shared page is open. Each case reads only its own
// result, even under a name filter, and a missing control never hides another case.
export class Checks {
  private results = new Map<number, string[]>();
  async see(row: number, pressed: string, expected: string, read: () => Promise<string[]>) {
    const lines = this.results.get(row) ?? [];
    this.results.set(row, lines);
    let faults: string[];
    try { faults = await read(); }
    catch (e) { faults = [String(e).split("\n")[0] ?? String(e)]; }
    if (faults.length) lines.push(pressed + " → saw " + faults.join(", ") + " → expected " + expected);
  }
  async design(row: number, p: Page, state: string, region: Region) {
    await this.see(row, state, "CMS design", async () => {
      const faults = await judge(p, region);
      await picture(p, "T444-" + row + "-" + state);
      return faults.map(f => f.rule + " " + f.says);
    });
  }
  check(row: number) {
    const lines = this.results.get(row);
    const message = lines ? lines.join(" | ").replace(/\s+/g, " ") : "No observation for row " + row;
    expect(message, message).toBe("");
  }
}

import type { Locator, Route } from "playwright";
import type { Stage } from "./t39-stage";
import { settle, until } from "./dyn-t249";

export const visible = (p: Page, selector: string) => p.locator(selector).filter({ visible: true });
export const innerTabs = (p: Page) => visible(p, "[data-insp-tab-btn]");
export async function strip(p: Page, count: number) {
  const tabs = innerTabs(p);
  const bad = await tabs.evaluateAll((nodes: any[]) => {
    const row = nodes[0]?.parentElement, errors: string[] = [];
    if (!row) return ["no tabs"];
    const w = row.ownerDocument.defaultView;
    if (row.scrollWidth > row.clientWidth && !/auto|scroll/.test(w.getComputedStyle(row).overflowX)) errors.push("no scrolling");
    const boxes = nodes.map(n => n.getBoundingClientRect());
    boxes.forEach((b, i) => {
      if (Math.abs(b.y - boxes[0].y) > 1) errors.push(nodes[i].innerText + " wraps");
      if (i && b.left - boxes[i-1].right < 2.9) errors.push("gap " + (b.left - boxes[i-1].right));
    });
    if (w.document.documentElement.scrollWidth > w.innerWidth) errors.push("page scrolls sideways");
    return errors;
  });
  if (await tabs.count() !== count) bad.push("tabs " + (await tabs.allTextContents()).join("/"));
  return bad;
}

// T39 routes all requests to the local admin router. Lose a response only AFTER
// the real write and fail the immediate read too. Count writes across the retry.
export async function saves(c: Checks, row: number, s: Stage, p: Page, o: {
  path: string; button: Locator; type: (v: number) => Promise<void>; value: () => Promise<number>;
  stored: () => Promise<number>; other: () => Promise<void>; reload: () => Promise<void>;
  acknowledged?: () => Promise<string[]>;
}) {
  let mode = "normal", writes = 0, reads = 0, beforeRead = false, code = 0;
  const intercept = async (r: Route) => {
    const req = r.request(), u = new URL(req.url()), method = req.method();
    if (method === "GET") {
      if (mode === "offline") return r.abort();
      if (mode === "retry") reads++;
      return r.fallback();
    }
    if (!u.pathname.endsWith(o.path)) return r.fallback();
    writes++;
    if (mode === "retry" && !reads) beforeRead = true;
    if (mode === "refuse") return r.fulfill({ status: 400, json: { error: "PRIVATE_DB_TRACE" } });
    if (mode === "down" || mode === "lost") {
      const save = mode === "lost";
      mode = "offline";
      if (!save) return r.fulfill({ status: 503, json: { error: "PRIVATE_DB_TRACE" } });
      const res = await s.ask(u.pathname + u.search, { method, headers: req.headers(), body: req.postData() });
      code = res.status;
      return r.abort();
    }
    return r.fallback();
  };
  await p.route("**/api/admin/**", intercept);
  const body = () => p.locator("body").innerText();
  const press = async () => { await o.button.click(); await settle(p); };
  try {
    for (const scenario of ["refuse", "down", "lost", "double", "stale"]) {
      await c.see(row, "Save " + scenario, "draft on failure, confirmed value once, newer edits safe", async () => {
        mode = "normal";
        if (scenario !== "refuse") await o.reload();
        const start = await o.stored(), next = start === 71 ? 69 : 71;
        await o.type(next);
        if (scenario === "stale") await o.other();
        const previous = await o.stored();
        writes = reads = 0; beforeRead = false; mode = scenario;
        const bad: string[] = [];
        if (scenario === "double") {
          await o.button.evaluate((b: any) => { b.click(); b.click(); });
        } else await press();
        if (scenario === "refuse" || scenario === "down" || scenario === "lost") {
          const text = scenario === "refuse" ? "Not saved. Try again." : "Save not confirmed. Try again.";
          const words = await until(p, body, v => v.includes(text), 3000);
          if (!words.includes(text) || words.includes("PRIVATE_DB_TRACE")) bad.push("message " + words.slice(-130));
          if (await o.value() !== next) bad.push("draft lost");
          if (scenario !== "lost" && await o.stored() !== start) bad.push("failed write stored");
          if (scenario === "refuse") return writes === 1 ? bad : [...bad, "writes " + writes];
          if (scenario === "lost" && !(code >= 200 && code < 300)) bad.push("write " + code);
          mode = "retry"; reads = 0;
          await press();
          await until(p, body, v => !v.includes(text), 3000);
          if (!reads || beforeRead || (await body()).includes(text)) bad.push("retry did not reconcile");
        }
        await p.waitForLoadState("networkidle");
        const n = await o.stored();
        if (scenario === "stale") {
          if (previous === start || n !== previous || await o.value() !== next) bad.push("before/other/final " + [start, previous, n]);
          return bad;
        }
        if (n !== next || writes !== (scenario === "down" ? 2 : 1)) bad.push("stored " + n + ", requests " + writes);
        if (o.acknowledged) bad.push(...await o.acknowledged());
        await o.reload();
        if (await o.value() !== next) bad.push("reopened " + await o.value());
        return bad;
      });
    }
  } finally { await p.unroute("**/api/admin/**", intercept); }
}
