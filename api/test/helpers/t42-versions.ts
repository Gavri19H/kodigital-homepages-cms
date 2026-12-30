import { createHash } from "node:crypto";
import type { Page, Route } from "playwright";
import { expect, vi } from "vitest";
import { injectLeadgenAssignment } from "../../src/edge/leadgen-gateway";
import { buildLeadgenSnapshot, selectLeadgenEntry } from "../../src/edge/leadgen-select";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./leadgen-analytics-harness";
import { EDITOR, VISITOR, openKit } from "./t02-nothing-lost";
import { addSite, type SqliteDb } from "./x06-a2-sqlite";
import { pinIds, records } from "./t42-records";

type Kit = Awaited<ReturnType<typeof openKit>>;
type Quote = Awaited<ReturnType<typeof records>>;
type Split = "25/75" | "50/50" | "Z/B" | "draft";
type Letter = "A" | "Z" | "B";
type Press = "save" | "cancel" | "repeat while pending";
export type Versions = Awaited<ReturnType<typeof startVersions>>;
export type Copy = Awaited<ReturnType<Versions["stopped"]>>;

async function studio() {
  const kit = await openKit({ seedOffers: false });
  addSite(kit.database as SqliteDb, "sample", "Example", "finance");
  kit.database.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample','sample.example','active')").run();
  return kit;
}

async function publicGet(kit: Kit, url: URL, headers: Headers) {
  headers.set("cf-connecting-ip", "192.0.2.1");
  const req = new Request(url, { headers });
  Object.defineProperty(req, "cf", { value: geo });
  const { ctx, promises } = ctxCapture();
  vi.useFakeTimers({ toFake: ["Date"], now: fixedClock });
  try {
    const res = await leadgenPublicRouter.fetch(req, { ...kit.env, EDGE_INNER: "1" }, ctx);
    await Promise.all(promises);
    return res;
  } finally { vi.useRealTimers(); }
}

const fixedClock = new Date("2026-12-26T12:00:00Z");
const geo = { country: "US", region: "Texas", regionCode: "TX", timezone: "America/Chicago" };

// Each open() creates a new private context. Intercept the document only. Runtime files,
// attempts and events go to the kit's ordinary visitor router in both lanes.
async function visit(kit: Kit, width: number, slug: string, lane: "direct" | "fast", sid: string = crypto.randomUUID()) {
  const page = await kit.open(width);
  try {
    await page.clock.setFixedTime(fixedClock);
    await page.context().addCookies([{ name: "ko_sid", value: sid, url: VISITOR }]);
    const url = new URL("/lg/" + slug, VISITOR);
    let pick: string | undefined;
    await page.route(url.href, async route => {
      const headers = new Headers(await route.request().allHeaders());
      const choice = lane === "fast" ? selectLeadgenEntry((await buildLeadgenSnapshot(kit.env.DB, "sample"))[slug], {
        url, headers, cf: geo, cookies: { ko_sid: sid }, sid, nowMs: fixedClock.getTime(),
      }) : undefined;
      if (choice?.kind === "render") {
        pick = choice.funnelVariantId;
        headers.set("x-cms-variant", "lg:" + pick);
      } else pick = choice?.kind;
      const shell = await publicGet(kit, url, headers);
      const result = choice?.kind === "render" ? await injectLeadgenAssignment(shell, choice) : shell;
      await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: Buffer.from(await result.arrayBuffer()) });
    });
    const attempts: { vid: string | null; status: number }[] = [];
    page.on("response", res => {
      const u = new URL(res.url());
      if (u.origin === VISITOR && u.pathname === "/lg/attempt") attempts.push({ vid: u.searchParams.get("vid"), status: res.status() });
    });
    const response = await page.goto(url.href);
    if (response?.status() !== 200) throw Error(`${lane} picked ${pick}, document returned ${response?.status()}`);
    const html = createHash("sha256").update(await response.body()).digest("hex");
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await expect.poll(() => attempts.length, { timeout: 8000 }).toBeGreaterThan(0);
    const visible = page.locator("[data-lg-section]:visible");
    const names = async () => (await visible.allInnerTexts()).map(text => text.match(/\b(Door|Red|Blue)\b/)?.[1] ?? text);
    const pages = await names();
    await visible.locator("[data-lg-choice]:visible").filter({ hasText: /^\s*Yes\s*$/ }).click();
    await visible.locator("[data-lg-continue]:visible").filter({ hasText: /^\s*Continue\s*$/ }).click();
    await visible.getByText(/^(Red|Blue)$/).first().waitFor();
    pages.push(...await names());
    return { pages, pick, attempts, html };
  } finally { await page.context().close(); }
}

async function locks(kit: Kit, width: number, q: Quote) {
  const page = await kit.open(width);
  const seen: Record<string, boolean> = {};
  const open = new Map<any, number>(); const slow: string[] = [];
  page.on("request", r => open.set(r, Date.now()));
  const end = (r: any) => { const ms = Date.now() - (open.get(r) ?? Date.now()); open.delete(r); if (ms > 1500) slow.push(`${ms} ms ${new URL(r.url()).pathname}`); };
  page.on("requestfinished", end); page.on("requestfailed", r => { slow.push("FAILED " + new URL(r.url()).pathname); end(r); });
  page.on("pageerror", e => slow.push("ERROR " + e.message));
  try {
    for (const [name, screen] of Object.entries(q.screens)) {
      await page.goto(EDITOR + "/admin/leadgen/sections?search=" + q.slug);
      await page.locator(`a[href="/admin/leadgen/sections/${screen.publicId}/edit"]`).click();
      await page.reload();
      const key = name.toLowerCase();
      const panel = page.locator('[data-insp-entry="part-yes-no"]:visible');
      const row = page.locator(`[data-outline-qid="q_${key}"] [data-outline-row=part]`).first();
      const t0 = Date.now(), rows = () => page.locator("[data-outline-row]").count();
      const ok = await row.waitFor({ state: "attached", timeout: 10000 }).then(() => true, () => false);
      console.log(`DIAG ${width} ${name} row ${ok ? "came" : "MISSING"} after ${Date.now() - t0} ms, rows ${await rows()}, of this question ${await page.locator(`[data-outline-qid="q_${key}"]`).count()}, slow [${slow.join("; ")}], still open [${[...open].map(([r, s]) => Date.now() - s + " ms " + new URL(r.url()).pathname).join("; ")}]`);
      if (!ok) { await row.waitFor({ state: "attached", timeout: 30000 }).catch(() => {}); console.log(`DIAG later: ${Date.now() - t0} ms, rows ${await rows()}, title ${await page.title()}, text ${(await page.locator("body").innerText()).slice(0, 300).replace(/\s+/g, " ")}`); throw Error("row missing after 10 s"); }
      if (!await row.isVisible()) await page.locator('[data-rail-tab="layers"]').click();
      await row.click();
      await panel.locator('[data-insp-tab-btn="Content"]').click();
      const field = panel.locator('[data-insp-control$="/save-the-answer-as"]');
      const input = field.getByLabel("Saves to", { exact: true });
      await input.waitFor();
      expect(await input.inputValue()).toBe(key);
      const unlock = field.getByRole("button", { name: /Unlock/ });
      seen[name] = await unlock.isVisible();
      expect(await input.isEditable(), name).toBe(!seen[name]);
      if (seen[name]) expect(await unlock.isEnabled(), name).toBe(true);
    }
    return seen;
  } finally { await page.context().close(); }
}

async function abEditor(kit: Kit, page: Page, q: Quote) {
  const address = EDITOR + "/admin/leadgen/quotes/" + q.id + "/edit#tab=ab";
  const tab = page.locator('.lg-qpanel.active[data-panel="ab"]');
  const input = (letter: Letter) => tab.locator(`[data-alloc-input][data-variant-label="${letter}"]`);
  // Stop flashes after reload. T325.1 reports a successful save beside the shares.
  const stopMessage = page.locator("#lg-quote-ok:visible");
  const saveMessage = tab.locator("[data-ab-shares-line][data-good]:visible");
  const questions: string[] = [];
  let cancel = false;
  page.removeAllListeners("dialog"); // replace the kit's automatic yes
  page.on("dialog", async dialog => {
    if (dialog.type() === "confirm") {
      questions.push(dialog.message());
      if (cancel) return dialog.dismiss();
    }
    await dialog.accept(dialog.type() === "prompt" ? "50" : undefined);
  });

  const pressAndLoad = async (selector: string) => {
    await Promise.all([page.waitForEvent("load"), tab.locator(selector).click()]);
  };
  const restart = async () => {
    await pressAndLoad("[data-start-experiment]");
    await tab.locator('[data-ab-status="running"]').waitFor();
  };
  const stop = async () => {
    await pressAndLoad("[data-stop-experiment]");
    await tab.locator('[data-ab-status="stopped"]').waitFor();
    return await stopMessage.isVisible() ? stopMessage.innerText() : "";
  };
  const reload = async () => {
    await page.reload();
    const shown = await Promise.all([input("A").or(input("Z")), input("B")].map(async box => Number(await box.inputValue())));
    const stored = kit.database.prepare(`SELECT v.traffic_allocation_bp AS bp FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.id`).all(q.funnel) as { bp: number }[];
    expect(shown, "reloaded older and newer shares").toEqual(stored.map(row => row.bp / 100));
    return shown;
  };

  async function save(a: number, press: Press = "save") {
    await input("A").fill(String(a));
    await input("B").fill(String(100 - a));
    const button = tab.locator("#lg-save-allocations");
    const previous = await saveMessage.isVisible() ? await saveMessage.innerText() : "";
    questions.length = 0;
    cancel = press === "cancel";
    const traffic = /\/traffic(?:\?.*)?$/;
    let writes = 0, replied = false;
    let atFirstPress: string[] = [], release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    // The real write has finished before the second press. Only its response is delayed.
    const intercept = async (route: Route) => {
      const req = route.request(), url = new URL(req.url());
      writes++;
      const res = await kit.ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() });
      const body = Buffer.from(await res.arrayBuffer());
      replied = true;
      if (press === "repeat while pending") await held;
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    };
    await page.route(traffic, intercept);
    try {
      await button.click();
      if (press === "repeat while pending") {
        await expect.poll(() => replied, { timeout: 8000 }).toBe(true);
        atFirstPress = questions.slice();
        // Playwright's locator.click waits for an enabled button. A real second press
        // lands now even if the control is temporarily disabled.
        const box = await button.boundingBox();
        if (!box) throw Error("Save allocations disappeared");
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        release();
      }
      // A cancelled switch leaves the shares unsaved and has no success line.
      if (cancel) await expect.poll(() => questions.length, { timeout: 8000 }).toBeGreaterThan(0).catch(() => {});
      if (cancel && questions.length) {
        // Let the click finish and the browser deliver any request made despite Cancel.
        await page.waitForLoadState("networkidle", { timeout: 5000 });
      } else {
        await expect.poll(async () => await saveMessage.isVisible() && (await saveMessage.innerText()) !== previous,
          { timeout: 8000, message: "the editor shows the result of this save" }).toBe(true);
      }
      return { questions: questions.slice(), atFirstPress, writes, sentence: await saveMessage.isVisible() ? await saveMessage.innerText() : "" };
    } finally {
      release();
      cancel = false;
      await page.unroute(traffic, intercept);
    }
  }

  await page.goto(address);
  await pressAndLoad("#lg-create-experiment");
  await restart();
  await pressAndLoad("#lg-add-variant"); // the fork takes the editor back to the board
  await page.goto(address);
  const b = await input("B").getAttribute("data-variant-id");
  if (!b) throw Error("No second version after Add variant");
  await q.place(b, "Blue");
  await q.enable(true);
  await reload();
  return { b, save, restart, stop, reload };
}

export async function startVersions(width: number) {
  const kit = await studio();
  let serial = 0;
  const editors: Page[] = [];
  return {
    async stopped(split: Split) {
      const q = await records(kit, "copy-" + ++serial);
      const page = await kit.open(width);
      editors.push(page);
      const editor = await abEditor(kit, page, q);
      const ids = { A: q.a, Z: q.a, B: editor.b };
      const a = split === "50/50" || split === "Z/B" ? 50 : 25;
      await editor.save(a);
      await editor.stop();
      if (split === "Z/B") await kit.send("PUT", "/variants/" + q.a, { variant_label: "Z" });
      if (split === "draft") await kit.send("POST", `/funnels/${q.funnel}/experiments`, {});
      expect(await editor.reload()).toEqual([a, 100 - a]);
      await page.locator(`[data-ab-status="${split === "draft" ? "draft" : "stopped"}"]`).first().waitFor();
      if (split === "Z/B") await page.locator('[data-alloc-input][data-variant-label="Z"]').waitFor();
      const get = (path: string) => publicGet(kit, new URL("/lg/" + path, VISITOR),
        new Headers({ Cookie: "ko_sid=" + crypto.randomUUID() }));
      return {
        ...editor, ids,
        async config(letter: Letter) {
          const response = await get("config/" + ids[letter]);
          const status = response.status;
          if (status !== 200) return { status };
          const config = await response.json<{ funnel_variant_id: string; sections: { headline: string }[] }>();
          expect(config.funnel_variant_id).toBe(ids[letter]);
          return { status, pages: config.sections.map(s => s.headline) };
        },
        async attempt(letter: Letter) { return (await get("attempt?vid=" + ids[letter])).status; },
        visit: (lane: "direct" | "fast") => visit(kit, width, q.slug, lane),
        locks: () => locks(kit, width, q),
        disable: () => q.enable(false),
      };
    },
    async closeEditors() {
      for (const page of editors.splice(0)) await page.context().close();
    },
    async close() { await kit.close(); kit.database.close(); },
  };
}

export async function fixedSessions(width: number) {
  const kit = await studio();
  try {
    const single = await records(kit, "single");
    await single.enable(true);
    const running = await records(kit, "running");
    const page = await kit.open(width);
    const editor = await abEditor(kit, page, running);
    await editor.save(25);
    expect(await editor.reload()).toEqual([25, 75]);
    await page.context().close();
    pinIds(kit);
    return [
      await visit(kit, width, single.slug, "direct", "fixed0"),
      await visit(kit, width, running.slug, "direct", "fixed3"),
      await visit(kit, width, running.slug, "direct", "fixed1"),
    ];
  } finally { await kit.close(); kit.database.close(); }
}
