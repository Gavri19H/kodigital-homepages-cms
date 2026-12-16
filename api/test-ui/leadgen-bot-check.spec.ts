// Ticket #13 "Bot score" — Stream C2 (real browser). Contract §5 C2 (a)-(d).
// Runs on the worker started by hand on PW_PORT=8713 (with the three RECAPTCHA_* vars), reusing it.
// (a) end to end and (b) speed use REAL Google on <slug>.localhost pages; (c) admin and (d) wiring use
// <slug>.e2e.test pages, which never get a real token ((d) routes Google's script to a stub).
// Local D1 is read ONLY through `wrangler d1 execute --local` (d1Query).
// Env: BOT_SPEED_RUNS (10), BOT_SPEED_SCREENS (44 = longest live funnel), BASE_URL + PERFSTAGE_HOST (perfstage
// target for (b): BASE_URL is the perfstage worker; the x-perfstage-host header carries PERFSTAGE_HOST,
// default the seeded quote's own host), RECAPTCHA_TOKEN_LEN (stub token length for (d), default 2276 = D1 real token).

import { mkdirSync, writeFileSync } from "node:fs";
import { devices, expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { seedQuote, type SeededQuote } from "./dyn-l6-seed";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { LG_API, ORIGIN, PORT, REAL_CHROME_UA, d1Query, ready } from "./leadgen-rework-acceptance-helpers";
import { seedActiveSite } from "./listicles-p6-seed";

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
  baseURL: ORIGIN, userAgent: REAL_CHROME_UA, serviceWorkers: "block",
});
test.beforeEach(({ browserName }) => test.skip(browserName !== "chromium", "chromium only (CDP, host rules)"));

const RUNS = Number(process.env["BOT_SPEED_RUNS"] ?? 10);
const SCREENS = Number(process.env["BOT_SPEED_SCREENS"] ?? 44);
const BASE_URL = process.env["BASE_URL"] ?? "";
const TARGET = BASE_URL === "" ? "local" : "perfstage";
const PROOF_DIR = "/Users/tal/work/kodigital/cms-fixes/proof/13";
const GOOGLE = /^https:\/\/www\.(google|gstatic)\.com\/recaptcha\//;
const AUCTION = (u: string) => new URL(u).pathname === "/lg/auction";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const q = (s: string) => s.replace(/'/g, "''");
// The running worker holds the local D1; a CLI read can briefly hit SQLITE_BUSY, so retry a few times.
function d1<T>(sql: string): T[] {
  for (let i = 0; ; i++) {
    try { return d1Query<T>(sql); } catch (e) { if (i >= 5 || !String(e).includes("SQLITE_BUSY")) throw e; }
  }
}
const funnelRow = (funnelId: string) => d1<{ bot_check: number; meta_pixel_id: string | null }>(`SELECT bot_check, meta_pixel_id FROM leadgen_funnels WHERE public_id = '${q(funnelId)}'`)[0]!;
const logRowByAttempt = (attempt: string) => d1<{ bot_score: number | null; bucket_json: string | null }>(`SELECT bot_score, bucket_json FROM leadgen_auction_result_log WHERE funnel_attempt_id = '${q(attempt)}' ORDER BY rowid DESC LIMIT 1`)[0];
const bucketNameOf = (row?: { bucket_json: string | null }) => (JSON.parse(row?.bucket_json ?? "null") as { bucket_name?: string } | null)?.bucket_name;

async function setBotCheck(request: APIRequestContext, funnelId: string, on: boolean) {
  const res = await request.patch(`${LG_API}/funnels/${funnelId}`, { data: { bot_check: on } });
  expect(res.ok(), `PATCH bot_check: ${res.status()} ${await res.text()}`).toBe(true);
}

// N pass-through screens (the shared first page + N-1 variant pages); the last button submits.
async function seedFunnel(request: APIRequestContext, n: number): Promise<SeededQuote> {
  const screens = Array.from({ length: n }, (_, i) => ({ name: `Screen ${i + 1}`, ...(i === n - 1 ? { continueLabel: "Submit" } : {}) }));
  return seedQuote(request, screens, { auction: true });
}

// The same quote on a second site, <slug>.localhost, where real Google tokens are accepted.
async function activateOnLocalhost(request: APIRequestContext, quote: SeededQuote): Promise<string> {
  const host = `${quote.slug}.localhost`;
  const siteId = await seedActiveSite(request, host, `${quote.slug}-localhost`);
  await activateQuoteOnSite(request, quote.quoteId, siteId, quote.slug);
  return host;
}

// Buckets "Low bot score" (Bot score < 0.5) then "Default", built from the field id the rule-fields API returns.
// ponytail: through the admin API, not the Buckets tab; the tab's drag/condition widgets are covered by other specs.
async function addBuckets(request: APIRequestContext, quote: SeededQuote): Promise<void> {
  const auctionPublic = d1<{ public_id: string }>(`SELECT public_id FROM leadgen_auctions WHERE auction_name = '${q(quote.slug)}'`)[0]!.public_id;
  const fields = (await (await request.get(`${LG_API}/auctions/${auctionPublic}/rule-fields`)).json()) as { fields: Array<{ internal_field: string; label: string }> };
  const field = fields.fields.find((f) => f.label === "Bot score")!.internal_field;
  const low = await request.post(`${LG_API}/auctions/${auctionPublic}/buckets`, { data: { name: "Low bot score", conditions_json: { groups: [{ field, op: "lt", value: 0.5 }] } } });
  expect(low.status(), await low.text()).toBe(201);
  expect((await request.post(`${LG_API}/auctions/${auctionPublic}/buckets`, { data: { name: "Default" } })).status()).toBe(201);
}

// ---- admin dialog helpers --------------------------------------------------------------------
const editorUrl = (quote: SeededQuote) => `${ORIGIN}/admin/leadgen/quotes/${quote.quoteId}/edit`;
async function openSettings(page: Page, quote: SeededQuote) {
  await page.goto(editorUrl(quote), { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-board]")).toBeVisible({ timeout: 20_000 });
  await page.locator(".lg-col-funnel").first().locator("[data-funnel-kebab]").click();
  await page.locator('[data-board-menu="funnel"] [data-menu-action="funnel-settings"]').click();
  await expect(page.locator("[data-funnel-settings]")).toBeVisible();
}
// Click Save; collect every admin write the dialog makes.
async function saveDialog(page: Page, reloads: boolean): Promise<Array<{ method: string; url: string; body: Record<string, unknown> }>> {
  const writes: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];
  const onReq = (r: import("@playwright/test").Request) => {
    // POSTs on this page are only the board's previews, never a save.
    if (["PATCH", "PUT"].includes(r.method()) && r.url().includes(LG_API)) writes.push({ method: r.method(), url: r.url(), body: (r.postDataJSON() ?? {}) as Record<string, unknown> });
  };
  page.on("request", onReq);
  const wrote = reloads ? page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/funnels/"), { timeout: 30_000 }) : Promise.resolve(null);
  await page.locator("[data-funnel-settings-save]").click();
  await wrote;
  // A save that wrote hides the dialog and refreshes the page; a no-change Save writes nothing and (as on the
  // base commit) leaves the dialog as it is, so that path only waits for stray requests.
  if (reloads) await expect(page.locator("[data-funnel-settings]")).toBeHidden({ timeout: 20_000 });
  else await sleep(1500);
  await sleep(300); // let any stray request show up
  page.off("request", onReq);
  return writes;
}
const patchBodies = (w: Array<{ method: string; body: Record<string, unknown> }>) => w.filter((x) => x.method === "PATCH").map((x) => x.body);

// ================================================================================================
test.describe("C2(a) end to end, real Google, <slug>.localhost", () => {
  test("C2-a ko_rc rides the results request, the reply clears it, the log row has a numeric bot_score and a matching Bucket", async ({ page, request, context }) => {
    test.setTimeout(240_000);
    test.skip(TARGET !== "local", "reads the local D1");
    const quote = await seedFunnel(request, 2);
    const host = await activateOnLocalhost(request, quote);
    await addBuckets(request, quote);

    // switch the funnel on through the real Funnel settings dialog
    await openSettings(page, quote);
    await expect(page.locator("#lg-funnel-bot-check")).not.toBeChecked();
    await page.locator("#lg-funnel-bot-check").check();
    await saveDialog(page, true);
    expect(funnelRow(quote.funnelId).bot_check).toBe(1);

    // a real visitor on <slug>.localhost (real Google; nothing is blocked)
    const visitor = await context.newPage();
    await visitor.goto(`http://${host}:${PORT}/lg/${quote.slug}?_cb=${Date.now()}`);
    await ready(visitor);
    const auctionUrl = `http://${host}:${PORT}/lg/auction`;
    await expect.poll(async () => (await context.cookies(auctionUrl)).some((c) => c.name === "ko_rc" && c.path === "/lg/auction"), { timeout: 30_000, message: "Google token in ko_rc" }).toBe(true);
    await visitor.locator("[data-lg-section]:visible [data-lg-continue]").click();
    await expect(visitor.locator("[data-lg-section]:visible [data-lg-continue]")).toHaveText(/Submit/);
    const [req, res] = await Promise.all([
      visitor.waitForRequest((r) => r.method() === "POST" && AUCTION(r.url())),
      visitor.waitForResponse((r) => r.request().method() === "POST" && AUCTION(r.url())),
      visitor.locator("[data-lg-section]:visible [data-lg-continue]").click(),
    ]);
    expect(res.status()).toBe(200);
    expect((await req.allHeaders())["cookie"]).toMatch(/ko_rc=/);
    expect((await res.allHeaders())["set-cookie"] ?? "").toMatch(/ko_rc=;[^]*Max-Age=0/i);
    const attempt = (req.postDataJSON() as { funnel_attempt_id: string }).funnel_attempt_id;
    await expect.poll(() => logRowByAttempt(attempt)?.bot_score ?? null, { timeout: 20_000 }).not.toBeNull();
    const row = logRowByAttempt(attempt)!;
    expect(typeof row.bot_score).toBe("number");
    expect(bucketNameOf(row)).toBe(row.bot_score! < 0.5 ? "Low bot score" : "Default");
  });
});

// ================================================================================================
// C2(b) speed
// ================================================================================================
interface Run {
  fcp: number; resultsMs: number; screenMedian: number; bytes: number; requests: number;
  googleRequests: number; recaptchaJs: number | null; firstGoogleAfterLoad: boolean | null; complete: boolean; attempt: string;
}
const median = (a: number[]) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length === 0 ? NaN : s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2; };
const fmt = (n: number) => (Number.isFinite(n) ? n.toFixed(0) : "n/a");
type Clock = { __seen: string[]; __seenAt: number[]; __clicks: number[]; __done: number };

// waitToken: like a real visitor on N screens, the results click comes after Google has issued a token, so the
// results wait includes the server's Google check (and Google's own script is loaded and counted).
async function oneRun(browser: Browser, quote: SeededQuote, pageHost: string, mode: "normal" | "blocked" | "delayed", waitToken: boolean): Promise<Run> {
  const origin = BASE_URL === "" ? `http://${pageHost}:${PORT}` : BASE_URL;
  const perfHost = process.env["PERFSTAGE_HOST"] ?? quote.host;
  const context: BrowserContext = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" }); // fresh: cold caches
  try {
    if (BASE_URL !== "") {
      // the header goes only to the perfstage worker, never to Google
      await context.route(`${BASE_URL}/**`, (r) => r.continue({ headers: { ...r.request().headers(), "x-perfstage-host": perfHost } }));
    }
    if (mode !== "normal") {
      await context.route(GOOGLE, async (r) => {
        if (mode === "blocked") return r.abort();
        await sleep(3000);
        return r.continue();
      });
    }
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Page.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1e6) / 8, uploadThroughput: (750 * 1e3) / 8 });
    const urls = new Map<string, string>();
    const sizes = new Map<string, number>();
    let firstGoogleAt: number | null = null;
    let loadAt: number | null = null;
    cdp.on("Network.requestWillBeSent", (e) => {
      urls.set(e.requestId, e.request.url);
      if (firstGoogleAt === null && e.request.url.includes("/recaptcha/")) firstGoogleAt = e.timestamp;
    });
    cdp.on("Network.loadingFinished", (e) => void sizes.set(e.requestId, e.encodedDataLength));
    cdp.on("Page.loadEventFired", (e) => { loadAt = e.timestamp; });

    await page.goto(`${origin}/lg/${quote.slug}?_cb=${Date.now()}-${Math.random()}`);
    await ready(page);
    await page.waitForLoadState("load");
    const fcp = await page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? NaN);

    // in-page stopwatch, frame-polled, so Playwright's own polling adds no noise
    await page.evaluate(() => {
      const w = window as unknown as Clock;
      w.__seen = []; w.__seenAt = []; w.__clicks = []; w.__done = NaN;
      document.addEventListener("click", (e) => { if ((e.target as Element).closest("[data-lg-continue]")) w.__clicks.push(performance.now()); }, true);
      const tick = () => {
        for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-lg-section]"))) {
          const id = el.getAttribute("data-lg-section-id") ?? "";
          if (el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && !w.__seen.includes(id)) { w.__seen.push(id); w.__seenAt.push(performance.now()); }
        }
        if (Number.isNaN(w.__done) && document.getElementById("lg-funnel-root")?.getAttribute("data-lg-complete") === "1") w.__done = performance.now();
        requestAnimationFrame(tick);
      };
      tick();
    });
    for (let i = 0; i < SCREENS - 1; i++) {
      await page.locator("[data-lg-section]:visible [data-lg-continue]").first().click();
      await page.waitForFunction((n) => (window as unknown as Clock).__seen.length > n, i + 1, { timeout: 30_000 });
    }
    if (waitToken) {
      const auctionUrl = `${origin}/lg/auction`;
      await expect.poll(async () => (await context.cookies(auctionUrl)).some((c) => c.name === "ko_rc"), { timeout: 20_000 }).toBe(true).catch(() => undefined);
    }
    const auctionReq = page.waitForRequest((r) => r.method() === "POST" && AUCTION(r.url()), { timeout: 30_000 });
    await page.locator("[data-lg-section]:visible [data-lg-continue]").first().click();
    const attempt = ((await auctionReq).postDataJSON() as { funnel_attempt_id: string }).funnel_attempt_id;
    let complete = true;
    try { await page.waitForFunction(() => !Number.isNaN((window as unknown as Clock).__done), undefined, { timeout: 30_000 }); } catch { complete = false; }
    const t = await page.evaluate(() => { const w = window as unknown as Clock; return { seenAt: w.__seenAt, clicks: w.__clicks, done: w.__done }; });

    let bytes = 0;
    let googleRequests = 0;
    let recaptchaJs: number | null = null;
    for (const [id, url] of urls) {
      bytes += sizes.get(id) ?? 0;
      if (url.includes("/recaptcha/")) googleRequests++;
      if (url.includes("recaptcha__en.js")) recaptchaJs = Math.max(recaptchaJs ?? 0, sizes.get(id) ?? 0);
    }
    return {
      fcp,
      // the last click is the results click (clicks[SCREENS-1]); screens 1..N-1 are the gaps before it
      resultsMs: t.done - (t.clicks[t.clicks.length - 1] ?? NaN),
      screenMedian: median(t.clicks.slice(0, -1).map((c, i) => (t.seenAt[i + 1] ?? NaN) - c)),
      bytes, requests: urls.size, googleRequests, recaptchaJs,
      firstGoogleAfterLoad: firstGoogleAt === null || loadAt === null ? null : firstGoogleAt >= loadAt,
      complete, attempt,
    };
  } finally {
    await context.close();
  }
}

test.describe("C2(b) speed", () => {
  test("C2-b off vs on, then Google blocked and Google slowed by 3 s (pass lines J6)", async ({ browser, request }) => {
    test.setTimeout(60 * 60_000);
    const quote = await seedFunnel(request, SCREENS);
    const pageHost = TARGET === "local" ? await activateOnLocalhost(request, quote) : quote.host;
    const warm = async () => { await (await request.get(`${BASE_URL === "" ? `http://${pageHost}:${PORT}` : BASE_URL}/lg/${quote.slug}`, { headers: BASE_URL === "" ? {} : { "x-perfstage-host": process.env["PERFSTAGE_HOST"] ?? quote.host } })).body(); };

    const off: Run[] = [];
    const on: Run[] = [];
    for (let i = 0; i < RUNS; i++) { // interleaved, so drift hits both arms alike
      await setBotCheck(request, quote.funnelId, false); await warm();
      off.push(await oneRun(browser, quote, pageHost, "normal", false));
      await setBotCheck(request, quote.funnelId, true); await warm();
      on.push(await oneRun(browser, quote, pageHost, "normal", true));
    }
    const blocked: Run[] = [];
    const delayed: Run[] = [];
    for (let i = 0; i < 3; i++) {
      blocked.push(await oneRun(browser, quote, pageHost, "blocked", false));
      delayed.push(await oneRun(browser, quote, pageHost, "delayed", false)); // Google still slow at the results click
    }

    const m = (rs: Run[], k: "fcp" | "resultsMs" | "screenMedian" | "bytes" | "requests") => median(rs.map((r) => r[k]));
    const max = (rs: Run[]) => Math.max(...rs.map((r) => r.resultsMs));
    const mean = (rs: Run[], k: "bytes" | "requests") => rs.reduce((a, r) => a + r[k], 0) / rs.length;
    const googleScore = (rs: Run[]) => TARGET !== "local" ? "n/a" : rs.map((r) => logRowByAttempt(r.attempt)?.bot_score ?? null);
    const lines: Array<[string, boolean, string]> = [
      ["First screen: median FCP within 50 ms of off", m(on, "fcp") - m(off, "fcp") <= 50, `${fmt(m(off, "fcp"))} -> ${fmt(m(on, "fcp"))} ms`],
      ["No Google request before load (on runs)", on.every((r) => r.firstGoogleAfterLoad === true), `${on.filter((r) => r.firstGoogleAfterLoad === true).length}/${on.length} runs`],
      ["Results wait: median within 50 ms of off", m(on, "resultsMs") - m(off, "resultsMs") <= 50, `${fmt(m(off, "resultsMs"))} -> ${fmt(m(on, "resultsMs"))} ms`],
      ["Results wait: slowest run adds at most 300 ms", max(on) - max(off) <= 300, `slowest off ${fmt(max(off))}, on ${fmt(max(on))} ms (vs off median: +${fmt(max(on) - m(off, "resultsMs"))})`],
      ["Between screens: median within 50 ms of off", m(on, "screenMedian") - m(off, "screenMedian") <= 50, `${fmt(m(off, "screenMedian"))} -> ${fmt(m(on, "screenMedian"))} ms`],
      ["Off: 0 /recaptcha/ requests", off.every((r) => r.googleRequests === 0), `${off.reduce((a, r) => a + r.googleRequests, 0)} requests`],
      ["Blocked: results still show, at most 300 ms added, score NULL", blocked.every((r) => r.complete && r.resultsMs - m(off, "resultsMs") <= 300), `max ${fmt(max(blocked))} ms; scores ${JSON.stringify(googleScore(blocked))}`],
      ["Slowed 3 s: results still show, at most 300 ms added, score NULL", delayed.every((r) => r.complete && r.resultsMs - m(off, "resultsMs") <= 300), `max ${fmt(max(delayed))} ms; scores ${JSON.stringify(googleScore(delayed))}`],
    ];
    const scoresNull = TARGET !== "local" || [...blocked, ...delayed].every((r) => logRowByAttempt(r.attempt)?.bot_score == null);
    lines.push(["Blocked and slowed runs: bot_score NULL in the log", scoresNull, TARGET === "local" ? "read from the local D1" : "not read (perfstage)"]);

    const md = [
      `# #13 speed, target: ${TARGET}`, "",
      `N = ${SCREENS} screens, ${RUNS} runs off and on (interleaved), 3 blocked, 3 slowed. Slow 4G (150 ms, 1.6 Mbps down, 750 kbps up), Pixel 7 profile, fresh browser context per run.`, "",
      "| Measure | Off | On | Blocked | Slowed 3 s |", "|---|---|---|---|---|",
      ...(["fcp", "resultsMs", "screenMedian"] as const).map((k) => `| ${{ fcp: "First contentful paint, median (ms)", resultsMs: "Results click to results shown, median (ms)", screenMedian: "Between screens, median (ms)" }[k]} | ${fmt(m(off, k))} | ${fmt(m(on, k))} | ${fmt(m(blocked, k))} | ${fmt(m(delayed, k))} |`),
      `| Results, slowest run (ms) | ${fmt(max(off))} | ${fmt(max(on))} | ${fmt(max(blocked))} | ${fmt(max(delayed))} |`,
      `| Requests, mean | ${fmt(mean(off, "requests"))} | ${fmt(mean(on, "requests"))} | ${fmt(mean(blocked, "requests"))} | ${fmt(mean(delayed, "requests"))} |`,
      `| Bytes, mean | ${fmt(mean(off, "bytes"))} | ${fmt(mean(on, "bytes"))} | ${fmt(mean(blocked, "bytes"))} | ${fmt(mean(delayed, "bytes"))} |`,
      `| /recaptcha/ requests, mean | ${fmt(off.reduce((a, r) => a + r.googleRequests, 0) / RUNS)} | ${fmt(on.reduce((a, r) => a + r.googleRequests, 0) / RUNS)} | - | - |`,
      "", `Extra on: ${fmt(mean(on, "bytes") - mean(off, "bytes"))} bytes, ${fmt(mean(on, "requests") - mean(off, "requests"))} requests. recaptcha__en.js: ${on.map((r) => r.recaptchaJs).find((x) => x !== null) ?? "not seen"} bytes (encoded).`,
      "", "| Pass line | Result | Numbers |", "|---|---|---|",
      ...lines.map(([l, ok, n]) => `| ${l} | ${ok ? "PASS" : "FAIL"} | ${n} |`), "",
    ].join("\n");
    mkdirSync(PROOF_DIR, { recursive: true });
    writeFileSync(`${PROOF_DIR}/speed-${TARGET}.md`, md);
    for (const [l, ok, n] of lines) expect.soft(ok, `${l}: ${n}`).toBe(true);
  });
});

// ================================================================================================
// C2(c) admin dialog, <slug>.e2e.test quote
// ================================================================================================
test.describe("C2(c) admin", () => {
  test("C2-c tick/save/reload, untick, no-change save, pixel only, declined pixel question", async ({ page, request }) => {
    test.setTimeout(240_000);
    const quote = await seedFunnel(request, 2);
    const box = page.locator("#lg-funnel-bot-check");
    const PIXEL = "656145712939950";
    const PIXEL2 = "111122223333444";
    // The Conversions double-count check is a separate service, not running locally: answer it with its real
    // reply shape and no warnings (the dialog then still asks before adding a pixel, as on the base commit).
    await page.route("**/api/admin/conversions/double-count-check", (r) => r.fulfill({ json: { warnings: [] } }));

    // tick, Save, reload -> still ticked, database 1; the PATCH carries only bot_check
    await openSettings(page, quote);
    await expect(box).not.toBeChecked();
    await box.check();
    expect(patchBodies(await saveDialog(page, true))).toEqual([{ bot_check: true }]);
    expect(funnelRow(quote.funnelId).bot_check).toBe(1);
    await openSettings(page, quote);
    await expect(box).toBeChecked();

    // open, then Save with no change -> no write at all
    expect(await saveDialog(page, false)).toEqual([]);
    expect(funnelRow(quote.funnelId).bot_check).toBe(1);

    // untick, Save -> 0
    await openSettings(page, quote);
    await box.uncheck();
    expect(patchBodies(await saveDialog(page, true))).toEqual([{ bot_check: false }]);
    expect(funnelRow(quote.funnelId).bot_check).toBe(0);

    // change only the pixel -> no bot_check in the body, and the Facebook question appears
    await openSettings(page, quote);
    const asked: string[] = [];
    page.once("dialog", (d) => { asked.push(d.message()); void d.accept(); });
    await page.locator("#lg-funnel-meta-pixel").fill(PIXEL);
    const bodies = patchBodies(await saveDialog(page, true));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(`Use Facebook pixel ${PIXEL}`);
    expect(bodies).toEqual([{ meta_pixel_id: PIXEL }]);
    expect(funnelRow(quote.funnelId)).toEqual({ bot_check: 0, meta_pixel_id: PIXEL });

    // tick, change the pixel, DECLINE the question -> bot_check 1 saved, pixel unchanged
    await openSettings(page, quote);
    await box.check();
    const asked2: string[] = [];
    page.once("dialog", (d) => { asked2.push(d.message()); void d.dismiss(); });
    await page.locator("#lg-funnel-meta-pixel").fill(PIXEL2);
    expect(patchBodies(await saveDialog(page, true))).toEqual([{ bot_check: true }]);
    expect(asked2).toHaveLength(1);
    expect(funnelRow(quote.funnelId)).toEqual({ bot_check: 1, meta_pixel_id: PIXEL });
  });
});

// ================================================================================================
// C2(d) wiring, <slug>.e2e.test, Google's script replaced by a stub (no real token is made here)
// ================================================================================================
test.describe("C2(d) wiring", () => {
  test("C2-d no stub load before load; ko_rc on /lg/auction; results request carries it; reply clears it; a repeat is a 200; score NULL", async ({ page, request, context }) => {
    test.setTimeout(240_000);
    const tokenLen = Number(process.env["RECAPTCHA_TOKEN_LEN"] ?? 2276);
    const stubToken = "STUB".padEnd(tokenLen, "x");
    const quote = await seedFunnel(request, 2);
    await setBotCheck(request, quote.funnelId, true);

    let stubLoads = 0;
    await context.route(/^https:\/\/www\.google\.com\/recaptcha\/enterprise\.js/, (r) => {
      stubLoads++;
      return r.fulfill({
        contentType: "text/javascript",
        body: `window.grecaptcha={enterprise:{ready:function(f){f()},execute:function(){return Promise.resolve(${JSON.stringify(stubToken)})}}};`,
      });
    });
    await page.goto(`http://${quote.host}:${PORT}/lg/${quote.slug}?_cb=${Date.now()}`);
    await ready(page);
    // the stub is requested only after the page's load event
    await expect.poll(() => stubLoads, { timeout: 20_000 }).toBe(1);
    const timing = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const res = performance.getEntriesByType("resource").find((e) => e.name.includes("enterprise.js"));
      return { loadStart: nav.loadEventStart, stubStart: res?.startTime ?? NaN };
    });
    expect(timing.stubStart).toBeGreaterThanOrEqual(timing.loadStart);

    const auctionUrl = `http://${quote.host}:${PORT}/lg/auction`;
    await expect.poll(async () => (await context.cookies(auctionUrl)).find((c) => c.name === "ko_rc")?.path, { timeout: 20_000 }).toBe("/lg/auction");
    expect((await context.cookies(auctionUrl)).find((c) => c.name === "ko_rc")?.value).toBe(stubToken);
    expect(await page.evaluate(() => document.cookie)).not.toContain("ko_rc"); // path-scoped: the page itself never sees it

    await page.locator("[data-lg-section]:visible [data-lg-continue]").click();
    await expect(page.locator("[data-lg-section]:visible [data-lg-continue]")).toHaveText(/Submit/);
    const [req, res] = await Promise.all([
      page.waitForRequest((r) => r.method() === "POST" && AUCTION(r.url())),
      page.waitForResponse((r) => r.request().method() === "POST" && AUCTION(r.url())),
      page.locator("[data-lg-section]:visible [data-lg-continue]").click(),
    ]);
    expect(res.status()).toBe(200);
    expect((await req.allHeaders())["cookie"]).toContain(`ko_rc=${stubToken}`);
    expect((await res.allHeaders())["set-cookie"] ?? "").toMatch(/ko_rc=;[^]*Max-Age=0/i);
    const body = req.postData() ?? "{}";
    const attempt = (JSON.parse(body) as { funnel_attempt_id: string }).funnel_attempt_id;

    // a second results request, sending the same token again, still answers 200 (Google calls it unknown)
    await context.addCookies([{ name: "ko_rc", value: stubToken, url: auctionUrl }]);
    const again = await page.evaluate(async (b) => (await fetch("/lg/auction", { method: "POST", headers: { "content-type": "application/json" }, body: b })).status, body);
    expect(again).toBe(200);

    await expect.poll(() => logRowByAttempt(attempt) !== undefined, { timeout: 20_000 }).toBe(true);
    expect(logRowByAttempt(attempt)!.bot_score).toBeNull(); // Google refuses the stub token: unknown, never 0
  });
});
