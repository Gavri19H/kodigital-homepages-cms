// T10.1: one of two partners fails. Written from the page alone (tasks/T10-tester.md), before any product code was read.
// The funnel is made through the real admin routes; a real browser is the visitor, over http; the two made-up partners are
// real little servers on this machine, so a refused, silent or half answer is a real one. No other address can be reached.
import { mkdirSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const WIDTHS = [390, 1280] as const;
type Width = (typeof WIDTHS)[number];
const WAYS = {
  "500": "answers 500 with a short error text", "400": "answers 400 with a short error text",
  empty: "answers 200 with an empty body", words: "answers 200 with text that isn't JSON",
  gone: "can't be reached", silent: "never answers", half: "sends the start of its answer, then nothing more"
} as const;
type Way = keyof typeof WAYS;
const ROW: Record<Way, number> = { "500": 1, "400": 1, empty: 2, words: 2, gone: 3, silent: 4, half: 5 };
const LIMIT = 3500, QUESTION = "What is your goal";
const UA: Record<Width, string> = {
  390: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  1280: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
};
const local = (u: string) => /^(127\.0\.0\.1|localhost|[a-z0-9.-]+\.localhost)$/.test(new URL(u).hostname);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The helper's database gives no rows back for reads inside one batch; the real one does. */
function batchReads(DB: Obj): Obj {
  const reads = new WeakSet<object>();
  return {
    ...DB,
    prepare(sql: string) { const s = DB.prepare(sql); if (/^\s*(SELECT|WITH)\b|\bRETURNING\b/i.test(sql)) reads.add(s); return s; },
    batch: async (all: Obj[]) => all.some((s) => reads.has(s)) && all.every((s) => reads.has(s)) ? Promise.all(all.map((s) => s.all())) : DB.batch(all)
  };
}

/** A made-up partner: a real server that answers as it is told, and counts who asked. */
async function partner(name: string, bid: number) {
  const word = name.split(" ")[0]!.toLowerCase(), open = new Set<ServerResponse>();
  let way: Way | "well" = "well", asked = 0, pressed: string[] = [], port = 0;
  const offer = () => ({ id: word, name, bid, currency: "USD", url: `http://127.0.0.1:${port}/click/${word}`, logo: `http://127.0.0.1:${port}/logo.svg`, headline: `${name} headline` });
  const server: Server = createServer((req, res) => {
    req.resume().on("end", () => {
      const path = req.url ?? "", say = (status: number, type: string, body: string) => void res.writeHead(status, { "content-type": type }).end(body);
      if (path.startsWith("/click/")) { pressed.push(path); return say(200, "text/html", `<h1>${name} landing page</h1>`); }
      if (path === "/logo.svg") return say(200, "image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="20"></svg>');
      if (path !== "/quote") return say(404, "text/plain", "");
      asked++;
      const whole = JSON.stringify({ carriers: [offer()] });
      if (way === "well") say(200, "application/json", whole);
      else if (way === "500") say(500, "text/plain", `${name}: internal error`);
      else if (way === "400") say(400, "application/json", JSON.stringify({ error: `${name}: bad request` }));
      else if (way === "empty") say(200, "application/json", "");
      else if (way === "words") say(200, "text/html", `<html><body>${name} is down for maintenance</body></html>`);
      else {
        open.add(res);
        if (way === "half") { res.writeHead(200, { "content-type": "application/json" }); res.write(whole.slice(0, -2)); }
      }
    });
  });
  const listen = () => new Promise<void>((done) => server.listen(port, "127.0.0.1", () => { port = (server.address() as AddressInfo).port; done(); }));
  const shut = () => new Promise<void>((done) => { for (const r of open) r.destroy(); open.clear(); server.close(() => done()); server.closeAllConnections(); });
  await listen();
  return {
    name, word, url: () => `http://127.0.0.1:${port}/quote`, asked: () => asked, pressed: () => pressed, port: () => port,
    async set(next: Way | "well") {
      for (const r of open) r.destroy(); open.clear();
      if (server.listening && next === "gone") await shut();
      if (!server.listening && next !== "gone") await listen();
      way = next; asked = 0; pressed = [];
    },
    stop: async () => { if (server.listening) await shut(); }
  };
}

describe.skipIf(!hasSqlite)("T10.1 one of two partners fails", () => {
  let A: Awaited<ReturnType<typeof partner>>, B: typeof A, db: SqliteDb, server: Server, browser: Browser, origin = "";
  const refused: string[] = [], tries: string[] = [];

  beforeAll(async () => {
    A = await partner("Alpha Life", 3); B = await partner("Beta Mutual", 5);
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!local(url)) { refused.push(new URL(url).hostname); throw new TypeError("not a local address"); }
      tries.push(url);
      return real(input, init);
    });
    const kept = new Map<string, string>();
    const CACHE = {
      get: async (k: string, how?: unknown) => { const v = kept.get(k) ?? null; return v !== null && (how === "json" || (how as Obj)?.type === "json") ? JSON.parse(v) : v; },
      put: async (k: string, v: string) => { kept.set(k, String(v)); }, delete: async (k: string) => { kept.delete(k); },
      list: async (o: { prefix?: string } = {}) => ({ keys: [...kept.keys()].filter((k) => k.startsWith(o.prefix ?? "")).map((name) => ({ name })), list_complete: true, cacheStatus: null })
    };
    db = createDb(); addSite(db, "visitor", "Example", "finance");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.localhost', 'active')").run();
    const base: Obj = env(db), bindings: Obj = { ...base, DB: batchReads(base.DB), CACHE, LEADGEN_CONFIG_SIGNING_KEY: "test-only" };
    const context = () => {
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      return { ctx, promises };
    };
    const api = async (method: string, path: string, body?: unknown): Promise<Obj> => {
      const { ctx, promises } = context();
      const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, bindings, ctx);
      await Promise.allSettled(promises);
      const words = await res.text();
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${words.slice(0, 900)}`);
      return words ? JSON.parse(words) : {};
    };

    const places: number[] = [];
    for (const p of [A, B]) {
      const o = await api("POST", "/offers", { offer_name: p.name, provider: p.name, activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-" + p.word], calls_provider_api: true, bid_source: "response", cap_enabled: false });
      await api("PATCH", "/offers/" + o.id, { endpoint_production: p.url(), endpoint_staging: p.url(), request_method: "POST" });
      await api("POST", `/offers/${o.id}/payload-schemas`, {
        schema_json: { version: 1, root: { type: "object", children: [{ path: "lead.goal", name: "goal", type: "string", required: false, source: "answer", internal_field: "goal" }] } },
        carrier_parse_json: { carriers_path: "carriers", fields: { provider_id: "id", carrier_name: "name", carrier_logo: "logo", bid: "bid", bid_currency: "currency", headline: "headline", click_url: "url" } }
      });
      await api("POST", `/offers/${o.id}/test`, { environment: "production", sample_answers: { goal: "fit" } });
      places.push((await api("GET", "/offers/" + o.id)).placements[0].id);
    }
    const others = db.prepare("SELECT count(*) n FROM leadgen_offers").get() as { n: number };
    if (others.n !== 2) throw new Error(`the local copy holds ${others.n} partners, not two`);

    const question = await api("POST", "/sections", {
      section_name: "Goal", activity: "quote_funnel", vertical: "life", status: "active", headline_text: QUESTION, continue_mode: "button",
      content_json: { components: [
        { type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum", required: true, props: { label: QUESTION, auto_advance: false }, choices: [{ label: "Get fit", value: "fit", analytics_id: "goal_fit" }, { label: "Sleep well", value: "sleep", analytics_id: "goal_sleep" }] },
        { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }
      ] }
    });
    // A quote needs a shared first page AND a funnel page, each with a section: a page in words opens, the one question follows.
    const hello = await api("POST", "/sections", {
      section_name: "Hello", activity: "quote_funnel", vertical: "life", status: "active", headline_text: "Two steps to your offers", continue_mode: "button",
      content_json: { components: [{ type: "TextBlock", question_id: "t_hello", props: { role: "body", text: "One question comes next." } }, { type: "ContinueButton", question_id: "b_hello", props: { label: "Start" } }] }
    });
    const q = await api("POST", "/quotes", { quote_name: "One partner fails", activity: "quote_funnel", verticals: ["life"] });
    const f = q.funnels[0], v = f.variants[0].public_id;
    const auction = await api("POST", "/auctions", { auction_name: "Two partners", quote_id: q.id, status: "active" });
    await api("PUT", `/auctions/${auction.id}/offers`, { offers: places.map((offer_placement_id, static_order) => ({ offer_placement_id, static_order, enabled: true })) });
    const bucket = (await api("GET", `/auctions/${auction.id}/buckets`)).items.at(-1);
    await api("PATCH", `/auctions/${auction.id}/buckets/${bucket.public_id}`, { shares: bucket.shares.map((s: Obj) => ({ public_id: s.public_id, name: s.name, share_pct: s.share_pct, settings: { ...s.settings, timeout_ms: 2500, winner_logic: "highest_bid", floor_type: "percentage_of_max", floor_value: 0, multi_offer: "enabled", show_at_most: 0, per_offer_at_most: 0 } })) });
    await api("PUT", "/variants/" + v, { sections: [{ section_id: question.id, position: 0 }] });
    await api("PUT", "/variants/" + v, { auction_id: auction.id });
    await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
    await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: hello.id }] });
    await api("PUT", `/quotes/${q.public_id}/default-funnel`, { funnel_id: f.public_id });
    await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug: "t10" });

    server = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on("data", (d) => parts.push(d));
      req.on("end", async () => {
        const url = new URL(req.url!, origin), body = Buffer.concat(parts), { ctx, promises } = context();
        const ask = new Request(url, { method: req.method, headers: Object.entries(req.headers).filter(([k]) => k !== "connection").map(([k, x]) => [k, String(x)] as [string, string]), body: body.length ? body : undefined });
        Object.defineProperty(ask, "cf", { value: { country: "US", region: "Texas", regionCode: "TX", city: "Austin", postalCode: "78701", timezone: "America/Chicago" } });
        try {
          const page = req.method === "GET" && !url.pathname.startsWith("/lg/runtime/");
          const out = await leadgenPublicRouter.fetch(ask, { ...bindings, ...(page && { EDGE_INNER: "1" }) } as never, ctx);
          out.headers.forEach((x, k) => { if (k !== "set-cookie") res.setHeader(k, x); });
          if (out.headers.getSetCookie().length) res.setHeader("set-cookie", out.headers.getSetCookie());
          res.writeHead(out.status).end(Buffer.from(await out.arrayBuffer()));
        } catch (e) { res.writeHead(500).end(String(e)); }
        await Promise.allSettled(promises);
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    origin = `http://visitor.localhost:${(server.address() as AddressInfo).port}`;
    browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"] });
  }, 120_000);

  afterAll(async () => {
    await browser?.close(); server?.closeAllConnections(); server?.close(); await A?.stop(); await B?.stop(); db?.close(); vi.unstubAllGlobals();
    console.log(`T10.1 addresses that aren't local, asked for and refused: ${refused.length}`);
  });

  /** Everything a person can see: words with their place, size and colours, and where visible links and pictures point. */
  const seen = (page: Page): Promise<{ words: string; look: string; points: string }> => page.evaluate(() => {
    const g = globalThis as any, walk = g.document.createTreeWalker(g.document.body, 4), words: string[] = [], look: string[] = [], points: string[] = [];
    const visible = (el: any) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement, t = walk.currentNode.data.replace(/\s+/g, " ").trim();
      if (!t || /SCRIPT|STYLE|TEMPLATE|NOSCRIPT/.test(el.tagName) || !visible(el)) continue;
      const b = el.getBoundingClientRect(), s = g.getComputedStyle(el);
      if (!b.width || !b.height) continue;
      words.push(t); look.push([t, el.tagName, Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), s.color, s.backgroundColor, s.fontSize, s.fontWeight].join(" "));
    }
    for (const el of g.document.querySelectorAll("a[href], img[src]")) if (visible(el)) points.push(el.href || el.src, el.alt ?? "");
    return { words: words.join(" | "), look: look.join("\n"), points: points.join(" ") };
  }).catch(() => ({ words: "", look: "", points: "" }));

  async function visit(width: Width, twice = 0) {
    const ctx: BrowserContext = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, userAgent: UA[width], ...(width === 390 && { hasTouch: true, isMobile: true }) });
    await ctx.route("**/*", (r) => (/^(data|blob|about):/.test(r.request().url()) || local(r.request().url()) ? r.continue() : r.abort()));
    const page = await ctx.newPage(), errors: string[] = []; page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
    let answered = 0; // when the auction's answer was in; of several the last one, since each can still change the page
    page.on("requestfinished", (r) => { if (r.method() === "POST" && /auction/.test(new URL(r.url()).pathname)) answered = Date.now(); });
    const res = await page.goto(`${origin}/lg/t10`);
    if (res?.status() !== 200) throw new Error("visitor page: " + res?.status());
    await page.locator("button:visible, a:visible").filter({ hasText: /^\s*Start\s*$/ }).first().click();
    await page.getByText("Get fit", { exact: true }).first().click();
    const start = await seen(page);
    if (!start.words.includes(QUESTION)) throw new Error("the question isn't on the screen: " + start.words.slice(0, 300));
    const go = page.locator("button:visible, a:visible").filter({ hasText: /^\s*Continue\s*$/ }).first();
    await go.scrollIntoViewIfNeeded(); await pause(300);
    const box = (await go.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
    const press = () => (width === 390 ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    const t0 = Date.now();
    await press();
    let gap = 0;
    if (twice) { await pause(Math.max(0, twice - (Date.now() - t0))); gap = Date.now() - t0; await press(); }
    return {
      ctx, page, errors, start, gap, t0,
      /** ms from the (first) press until the words stand on the screen, or -1 after `most`. */
      async until(words: string, most: number) { while (Date.now() - t0 < most) { if ((await seen(page)).words.includes(words)) return Date.now() - t0; await pause(20); } return -1; },
      /** The page that stays: the auction has answered, and nothing changes for 1.2 seconds after that answer or the last change, whichever is later. */
      async rest(most = 12_000) {
        let now = await seen(page), since = Date.now(), came = Date.now() - t0;
        while (Date.now() - t0 < most && !(answered && Date.now() - Math.max(answered, since) > 1200 && now.words)) { await pause(60); const next = await seen(page); if (next.look !== now.look) { now = next; since = Date.now(); came = since - t0; } }
        return { ...now, came, path: new URL(page.url()).pathname };
      },
      picture: async (name: string) => { if (process.env.T10_PICS) { mkdirSync(process.env.T10_PICS, { recursive: true }); await page.screenshot({ path: `${process.env.T10_PICS}/${name}-${width}.png`, fullPage: true }); } }
    };
  }

  const ofB = (s: { words: string; points: string }) => /beta/i.test(s.words) || /beta/i.test(s.points) || s.points.includes(`:${B.port()}/`);
  /** A real press on A's offer: the nearest link or button to its name; where does the visitor stand afterwards? */
  async function pressA(v: Awaited<ReturnType<typeof visit>>): Promise<string> {
    const found = await v.page.evaluate((name) => {
      const g = globalThis as any, walk = g.document.createTreeWalker(g.document.body, 4), see = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      while (walk.nextNode()) {
        if (!walk.currentNode.data.includes(name) || !see(walk.currentNode.parentElement)) continue;
        for (let el = walk.currentNode.parentElement; el && el !== g.document.body; el = el.parentElement) {
          const hit = el.matches("a[href], button") ? el : [...el.querySelectorAll("a[href], button")].find(see);
          if (hit) { hit.setAttribute("data-t10-press", ""); return true; }
        }
      }
      return false;
    }, A.name);
    if (!found) return "nothing to press";
    try { await v.page.locator("[data-t10-press]").first().click({ timeout: 3000 }); } catch (e) { return "can't be pressed: " + String(e).split("\n")[0]; }
    for (const end = Date.now() + 5000; Date.now() < end; await pause(50)) {
      for (const p of v.ctx.pages()) if (local(p.url().replace(/^about:blank$/, "http://localhost")) && p.url().startsWith(`http://127.0.0.1:${A.port()}/click/alpha`) && (await p.getByText("Alpha Life landing page").count().catch(() => 0))) return "A's own page";
    }
    return "led to " + v.ctx.pages().map((p) => p.url()).join(", ");
  }
  const asked = (from: number) => `asked A ${A.asked()}, B ${B.asked()} (tried ${tries.slice(from).filter((u) => u === B.url()).length})`;

  /** Rows 1 to 5 and 7: A works, B fails. */
  async function oneFails(row: number, way: Way, width: Width, twice = 0) {
    await A.set("well"); await B.set(way);
    const from = tries.length, v = await visit(width, twice);
    try {
      const ms = await v.until(A.name, 9000), calm = await v.rest(), b = ofB(calm);
      await v.picture(`row${row}-${way}${twice || ""}`);
      const triedB = tries.slice(from).filter((u) => u === B.url()).length, counts = asked(from), nA = A.asked();
      const led = ms < 0 ? "no offer to press" : await pressA(v);
      console.log(`T10.1 row ${row} | B ${WAYS[way]}${twice ? `, pressed twice ${v.gap} ms apart` : ""} | ${width} | A's offer ${ms < 0 ? "NOT shown" : `after ${ms} ms`} | press: ${led} | of B: ${b ? "SOMETHING" : "nothing"} | ${counts} | errors ${v.errors.length} | screen: ${calm.words.slice(0, 160)}`);
      expect(triedB, "the case is real: B was asked").toBeGreaterThan(0);
      expect(ms, "A's offer is shown").toBeGreaterThanOrEqual(0);
      if (row >= 4) expect(ms, "at most 3.5 seconds after the press").toBeLessThanOrEqual(LIMIT);
      expect(led).toBe("A's own page");
      expect(b, "nothing of B: " + calm.words).toBe(false);
      if (twice) { expect(v.gap).toBeLessThanOrEqual(300); expect(nA, "A gets one request").toBe(1); }
    } finally { await v.ctx.close(); }
  }

  describe.each(WIDTHS)("at %i", (width) => {
    it("set-up: when both answer, both are shown", async () => {
      await A.set("well"); await B.set("well");
      const from = tries.length, v = await visit(width);
      try {
        const ms = await v.until(A.name, 9000), calm = await v.rest();
        await v.picture("row0-both");
        console.log(`T10.1 set-up | both answer | ${width} | A after ${ms} ms | of B: ${ofB(calm) ? "shown" : "NOTHING"} | ${asked(from)} | screen: ${calm.words.slice(0, 200)}`);
        expect(calm.words).toContain(A.name); expect(calm.words).toContain(B.name);
      } finally { await v.ctx.close(); }
    }, 40_000);

    for (const way of Object.keys(WAYS) as Way[]) it(`row ${ROW[way]}: B ${WAYS[way]}`, () => oneFails(ROW[way], way, width), 40_000);
    for (const gap of [100, 250]) it(`row 7: B never answers, Continue pressed twice ${gap} ms apart`, () => oneFails(7, "silent", width, gap), 40_000);

    const pages = new Map<Way, { words: string; look: string; path: string }>();
    for (const way of Object.keys(WAYS) as Way[]) it(`row 6: A and B: each ${WAYS[way]}`, async () => {
      await A.set(way); await B.set(way);
      const from = tries.length, v = await visit(width);
      try {
        const calm = await v.rest(); pages.set(way, calm);
        await v.picture(`row6-${way}`);
        const before = v.start.words.split(" | "), fresh = calm.words.split(" | ").filter((w) => !before.includes(w));
        console.log(`T10.1 row 6 | A and B: each ${WAYS[way]} | ${width} | stands after ${calm.came} ms at ${calm.path} | ${asked(from)} | errors ${v.errors.length} | new words: ${fresh.join(" | ").slice(0, 220) || "NONE"}`);
        for (const p of [A, B]) expect(tries.slice(from), "the case is real: both were asked").toContain(p.url());
        expect(calm.words, "the waiting page has gone").not.toContain("Matching you with top providers");
        expect(calm.words, "the question has gone").not.toContain(QUESTION);
        expect(fresh.join(" ").split(/\s+/).filter((w) => /[a-z]{2}/i.test(w)).length, "a page in words").toBeGreaterThan(3);
        expect(calm.words + calm.points, "no offer and nothing of a partner").not.toMatch(/alpha|beta/i);
      } finally { await v.ctx.close(); }
    }, 40_000);
    it("row 6: one and the same page for each way", () => {
      const looks = new Set([...pages.values()].map((p) => p.path + "\n" + p.look));
      console.log(`T10.1 row 6 | all ways side by side | ${width} | ${pages.size} pages, ${looks.size} different`);
      expect(pages.size).toBe(Object.keys(WAYS).length);
      expect([...looks]).toHaveLength(1);
    });
  });
});
