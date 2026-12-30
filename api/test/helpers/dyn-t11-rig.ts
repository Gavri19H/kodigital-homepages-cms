// The set-up of T11.1: one funnel per kind of box, made through the real admin routes and visited by a real browser on the
// real visitor routes over http. Both partners are made up; every request the site sends them is written down as it leaves,
// from the server and from the page. The set-up of the server follows dyn-t01-answer-opens-funnel.test.ts.
import { mkdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { vi } from "vitest";
import admin from "../../src/admin/router";
import { DYN_MOMENTS } from "../../src/public/leadgen/dynamic/shared/moments";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./leadgen-analytics-harness";
import { reads, readsFirst } from "./reads-first";
import { addSite, createDb, env, type SqliteDb } from "./x06-a2-sqlite";

type Obj = Record<string, any>;
export type Kind = "email" | "text" | "number";
export interface PartnerRequest { partner: 1 | 2; at: number; method: string; url: string; headers: Record<string, string>; body: string }
type Slow = "at once" | "after 10 s" | "never";
export interface Visit {
  requests(): PartnerRequest[];
  screen(): Promise<number>; untilScreen(n: number): Promise<void>;
  type(value: string): Promise<void>; leaveField(how: "Tab" | "a tap beside it"): Promise<void>;
  pressSkip(): Promise<number>; pressContinue(): Promise<number>; pressBack(): Promise<number>;
  tapSkipTwice(): Promise<{ first: number; second: number }>;
  reload(): Promise<void>; quiet(): Promise<void>; end(): Promise<void>; close(name: string, kind: Kind): Promise<void>;
  isAnswerMoment(r: PartnerRequest, question: string): boolean; answerIn(r: PartnerRequest): unknown;
  momentsSeen(): string[]; momentsOffered(): string[]; story(): string[];
}
export interface Rig { open(o: { kind: Kind; skip: boolean; partner1: Slow }): Promise<Visit>; recordedAtBase(kind: Kind, value: string): string[]; everything(): PartnerRequest[]; stop(): Promise<void>; origin: string; bindings: Obj; funnel(kind: Kind, skip: boolean): Promise<{ slug: string; quote: string }> }

const HOST = "visitor.localhost", END = "We will call you";
const ONE = "https://partner-one.example/moments", TWO = "https://partner-two.example/lead";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const BOX: Record<Kind, [string, string]> = { email: ["EmailInputQuestion", "string"], text: ["FreeTextQuestion", "string"], number: ["NumberInputQuestion", "number"] };
/** The moments a funnel of three plain questions can have at all; the others need a pop-up, a price or a payment. */
const HERE = ["quote_started", "screen_seen", "part_seen", "answer", "button_tapped", "time_on_screen", "quote_completed"];

export async function startRig(): Promise<Rig> {
  const all: PartnerRequest[] = [];
  let slow: Slow = "at once", last = Date.now();
  const note = (r: Omit<PartnerRequest, "at">) => { last = Date.now(); all.push({ ...r, at: last }); };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const ask = new Request(input, init), signal = init?.signal ?? ask.signal, partner = ask.url.startsWith("https://partner-one.example/") ? 1 : ask.url.startsWith("https://partner-two.example/") ? 2 : 0;
    if (partner) {
      note({ partner: partner as 1 | 2, method: ask.method, url: ask.url, headers: Object.fromEntries(ask.headers), body: await ask.text() });
      if (partner === 1 && slow !== "at once") await new Promise<void>((done, fail) => {
        const t = slow === "never" ? undefined : setTimeout(done, 10_000);
        signal?.addEventListener("abort", () => { clearTimeout(t); fail(new DOMException("aborted", "AbortError")); });
      });
    }
    return new Response('{"status":"ok"}', { status: 200, headers: { "content-type": "application/json" } });
  });

  const kept = new Map<string, string>();
  const CACHE = {
    get: async (k: string, how?: unknown) => { const v = kept.get(k) ?? null; return v !== null && (how === "json" || (how as Obj)?.type === "json") ? JSON.parse(v) : v; },
    put: async (k: string, v: string) => { kept.set(k, String(v)); }, delete: async (k: string) => { kept.delete(k); },
    list: async (o: { prefix?: string } = {}) => ({ keys: [...kept.keys()].filter((k) => k.startsWith(o.prefix ?? "")).map((name) => ({ name })), list_complete: true, cacheStatus: null })
  };
  const db: SqliteDb = createDb();
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', ?, 'active')").run(HOST);
  const bindings: Obj = { ...env(db), CACHE, LEADGEN_CONFIG_SIGNING_KEY: "test-only", AWS_ACCESS_KEY_ID: "k", AWS_SECRET_ACCESS_KEY: "s", LEADGEN_EVENTS_FIREHOSE_STREAM: "events" };
  const context = () => {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    return { ctx, promises };
  };
  async function api(method: string, path: string, body?: unknown): Promise<Obj> {
    const { ctx, promises } = context();
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, bindings, ctx);
    await Promise.all(promises);
    const words = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${res.status === 409 ? JSON.stringify((JSON.parse(words).problems ?? [words]).filter((p: Obj) => p.severity !== "warning")) : words.slice(0, 700)}`);
    return words ? JSON.parse(words) : {};
  }

  // Partner 2 only receives the lead; each answer is an optional field of it.
  const offer = await api("POST", "/offers", { offer_name: "Receiver", provider: "Receiver", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["pl-receiver"], calls_provider_api: true, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
  await api("PATCH", "/offers/" + offer.id, { endpoint_production: TWO, endpoint_staging: TWO, request_method: "POST", static_logo_url: "/media/x.png", static_brand_name: "Receiver", static_headline: END, static_subheadline: "Within a day", send_only_json: { display: "send_only", accept: { kind: "any_ok" } } });
  await api("POST", `/offers/${offer.id}/payload-schemas`, {
    schema_json: { version: 1, root: { type: "object", children: ["email", "text", "number", "two", "three"].map((f) => ({ path: "lead." + f, name: f, type: f === "number" ? "number" : "string", required: false, source: "answer", internal_field: f })) } },
    carrier_parse_json: { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid" } }
  });
  await api("POST", `/offers/${offer.id}/test`, { environment: "production", sample_answers: { two: "x", three: "y" } });
  const placement = (await api("GET", "/offers/" + offer.id)).placements[0].id;

  const screens: Obj = {};
  async function screen(name: string, key: string, type: string, answerType: string, skip: boolean) {
    const question = { type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type: answerType, required: !skip, props: { label: "SCREEN " + name.slice(0, 1) } };
    const buttons: Obj[] = [{ type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }];
    if (skip) buttons.push({ type: "ContinueButton", question_id: "b_skip", props: { label: "Skip", dyn: { button_action: { do: "skip" } } } });
    screens[name] ??= await api("POST", "/sections", {
      section_name: "Screen " + name, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "SCREEN " + name.slice(0, 1), continue_mode: "button", content_json: { components: [question, ...buttons] }, selected_offers: [offer.id],
      answer_maps: [{ question_id: question.question_id, question_key: key, internal_field: key, answer_type: answerType, offer_id: offer.id, offer_payload_field_path: "lead." + key, provider_expected_type: answerType, required_for_offer: false }]
    });
    return screens[name];
  }

  const funnels: Record<string, Promise<{ slug: string; quote: string }>> = {};
  const make = async (kind: Kind, skip: boolean) => {
    const slug = `t11-${kind}${skip ? "" : "-noskip"}`;
    const own = [await screen(`1 ${kind} ${skip}`, kind, BOX[kind][0], BOX[kind][1], skip), await screen("2", "two", "FreeTextQuestion", "string", false), await screen("3", "three", "FreeTextQuestion", "string", false)];
    const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] });
    const auction = await api("POST", "/auctions", { auction_name: "Split " + slug, quote_id: q.id, status: "active" });
    await api("PUT", `/auctions/${auction.id}/offers`, { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true }] });
    const f = q.funnels[0], v = f.variants[0].public_id;
    await api("PUT", "/variants/" + v, { sections: own.slice(1).map((s, position) => ({ section_id: s.id, position })) });
    await api("PATCH", "/variants/" + v, { auction_id: auction.id }).catch(() => api("PUT", "/variants/" + v, { auction_id: auction.id }));
    await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    // Every quote opens with its shared first page: screen 1 stands there.
    const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
    await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: own[0].id }] });
    // Partner 1: one request for every moment the editor offers.
    const answer = (name: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: "answer:" + name } } } });
    const ready = (name: string, ref: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: "ready:" + ref } } } });
    const area = {
      v: 1, connectors: [{ id: "11111111-1111-4111-8111-111111111111", name: "Partner one", kind: "web", web: { method: "POST", url: ONE, headers: [], body: "json" } }],
      plan: DYN_MOMENTS.map((moment) => ({ moment, cells: [{ key: "cell-" + moment, connector_id: "11111111-1111-4111-8111-111111111111", event: moment, rules: {}, fields: [
        { name: "moment", source: { const: moment } }, { name: "id", source: { event: "event_id" } }, { name: "page", source: { event: "page_url" } },
        answer(kind), answer("two"), answer("three"), ...(moment === "answer" ? [ready("question", "m_question_key"), ready("given", "m_answer"), ready("words", "m_answer_words")] : [])
      ] }] }))
    };
    const at = `/dyn/l11/quotes/${q.public_id}/connectors`, now = await api("GET", at);
    await api("PUT", at, "revision" in now ? { ...area, revision: now.revision } : area);
    await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
    return { slug, quote: q.public_id };
  };
  const funnel = (kind: Kind, skip: boolean) => funnels[kind + skip] ??= make(kind, skip);

  let origin = "";
  const server: Server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", async () => {
      const url = new URL(req.url!, origin), body = Buffer.concat(parts), { ctx, promises } = context();
      const ask = new Request(url, { method: req.method, headers: Object.entries(req.headers).filter(([k]) => k !== "connection").map(([k, v]) => [k, String(v)] as [string, string]), body: body.length ? body : undefined });
      Object.defineProperty(ask, "cf", { value: { country: "US", region: "Texas", regionCode: "TX", city: "Austin", postalCode: "78701", timezone: "America/Chicago" } });
      try {
        const page = req.method === "GET" && !url.pathname.startsWith("/lg/runtime/");
        const from = url.pathname.startsWith("/admin") || url.pathname.startsWith("/api/admin") ? admin : leadgenPublicRouter;
        const out = await from.fetch(ask, { ...bindings, ...(page && { EDGE_INNER: "1" }) } as never, ctx);
        out.headers.forEach((v, k) => { if (k !== "set-cookie") res.setHeader(k, v); });
        if (out.headers.getSetCookie().length) res.setHeader("set-cookie", out.headers.getSetCookie());
        res.writeHead(out.status).end(Buffer.from(await out.arrayBuffer()));
      } catch (e) { res.writeHead(500).end(String(e)); }
      await Promise.allSettled(promises);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://${HOST}:${(server.address() as AddressInfo).port}`;
  const browser: Browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });

  async function open(o: { kind: Kind; skip: boolean; partner1: Slow }): Promise<Visit> {
    const { slug } = await funnel(o.kind, o.skip);
    slow = o.partner1;
    const began = all.length, trail: string[] = [], t0 = Date.now();
    const ctx: BrowserContext = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: UA, hasTouch: true, isMobile: true });
    const page: Page = await ctx.newPage(); page.setDefaultTimeout(8000); await readsFirst(page);
    let open = 0;
    const under = (what: string) => trail.push(`${Date.now() - t0} ${what}`);
    page.on("pageerror", (e) => under("PAGE ERROR " + e));
    page.on("request", (r) => {
      open++; last = Date.now();
      if (r.method() !== "GET") under(`${r.method()} ${new URL(r.url()).pathname} ${r.postData()?.slice(0, 900) ?? ""}`);
      const partner = /^https:\/\/partner-(one|two)\.example\//.exec(r.url());
      if (partner) note({ partner: partner[1] === "one" ? 1 : 2, method: r.method() + " from the page", url: r.url(), headers: r.headers(), body: r.postData() ?? "" });
    });
    for (const ends of ["requestfinished", "requestfailed"] as const) page.on(ends as "requestfinished", () => { open = Math.max(0, open - 1); last = Date.now(); });
    const response = await page.goto(`${origin}/lg/${slug}`);
    if (response?.status() !== 200) throw new Error("visitor page: " + response?.status());
    const box = () => page.locator("input:visible, textarea:visible").first();
    const button = (words: string) => page.locator("button:visible, a:visible").filter({ hasText: new RegExp(`^\\s*${words}\\s*$`) }).first();
    const screen = async (): Promise<number> => {
      const words = await page.evaluate(() => {
        const g = globalThis as any, walk = g.document.createTreeWalker(g.document.body, 4);
        while (walk.nextNode()) {
          const el = walk.currentNode.parentElement, m = /SCREEN (\d)/.exec(walk.currentNode.data);
          if (!m || /SCRIPT|STYLE|TEMPLATE/.test(el.tagName) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
          const b = el.getBoundingClientRect();
          if (b.width && b.right > 0 && b.left < g.innerWidth) return m[1];
        }
        return "0";
      }).catch(() => "0");
      return Number(words);
    };
    // A request sent while the page goes away never tells that it ended, so an open one holds this up for 2.5 seconds at most.
    const quiet = async () => {
      const until = Date.now() + 20_000;
      while (Date.now() < until && Date.now() - last < (open > 0 ? 2500 : 1200)) await page.waitForTimeout(100);
    };
    /** One real tap in the middle of a button that already stands still; the moment is taken just before the finger goes down.
     *  On a screen that has just come the visitor reads first; the two taps of tapSkipTwice don't come through here. */
    const spot = async (words: string) => { const b = button(words); await b.scrollIntoViewIfNeeded(); const r = (await b.boundingBox())!; return [r.x + r.width / 2, r.y + r.height / 2] as const; };
    const tap = async (words: string) => { await reads(page); const [x, y] = await spot(words), at = Date.now(); under("tap " + words); await page.touchscreen.tap(x, y); return at; };
    const mine = () => all.slice(began);
    const json = (r: PartnerRequest): Obj => { try { return JSON.parse(r.body); } catch { return {}; } };
    const moment = (r: PartnerRequest) => String(json(r).moment ?? "?");
    const story = () => [...mine()].sort((a, b) => a.partner - b.partner).map((r) => `partner ${r.partner} ${r.method} ${r.url} ${JSON.stringify(json(r), (k, v) => (/^(id|event_id|page)$/.test(k) ? "-" : v))}`);
    return {
      requests: mine, screen, quiet, story,
      async untilScreen(n) { const until = Date.now() + 8000; while (await screen() !== n) { if (Date.now() > until) throw new Error(`screen ${n} did not come; the page stands on ${await screen()}`); await page.waitForTimeout(25); } },
      async type(value) { const b = box(); await b.tap(); await b.press("Control+a"); await b.press("Delete"); under("types " + value); await b.pressSequentially(value, { delay: 15 }); },
      async leaveField(how) {
        if (how === "Tab") await page.keyboard.press("Tab"); else await page.touchscreen.tap(195, 830);
        under("leaves by " + how);
        if (await page.evaluate(() => /INPUT|TEXTAREA/.test((globalThis as any).document.activeElement?.tagName ?? ""))) throw new Error("the field was not left by " + how);
      },
      pressSkip: () => tap("Skip"), pressContinue: () => tap("Continue"),
      async pressBack() { const at = Date.now(); under("tap Back"); await page.locator("[data-lg-back]:visible").first().tap(); return at; },
      async tapSkipTwice() {
        const [x, y] = await spot("Skip"), first = Date.now(); under("two taps on Skip");
        await page.touchscreen.tap(x, y); await page.waitForTimeout(80);
        const second = Date.now(); await page.touchscreen.tap(x, y);
        return { first, second };
      },
      async reload() { under("reload"); await page.reload(); },
      async end() { await page.getByText(END).first().waitFor(); await quiet(); under("leaves the page"); await page.goto("about:blank"); await quiet(); },
      async close(name, kind) {
        if (process.env.T11_STORY) {
          mkdirSync(process.env.T11_STORY, { recursive: true });
          const { writeFileSync } = await import("node:fs");
          writeFileSync(`${process.env.T11_STORY}/${name.replace(/\W+/g, "-")}-${kind}.txt`, [...trail.map((l) => [Number(l.split(" ")[0]), "page    " + l] as const), ...mine().map((r) => [r.at - t0, `PARTNER ${r.at - t0} ${r.partner} ${r.method} ${r.url} ${r.body}`] as const)].sort((a, b) => a[0] - b[0]).map((l) => l[1]).join("\n"));
        }
        await ctx.close();
      },
      isAnswerMoment: (r, question) => moment(r) === "answer" && json(r).question === (question === "one" ? o.kind : question),
      answerIn: (r) => { const v = r.partner === 1 ? json(r)[o.kind] : json(r).lead?.[o.kind]; return v === undefined ? undefined : String(v); },
      momentsSeen: () => HERE.filter((m) => mine().some((r) => r.partner === 1 && moment(r) === m)), momentsOffered: () => HERE
    };
  }
  return {
    open, origin, bindings, everything: () => all, funnel, recordedAtBase: base,
    async stop() { await browser.close(); server.closeAllConnections(); server.close(); db.close(); vi.unstubAllGlobals(); }
  };
}

/** Row 8, written down at c9c4771bd: the moments, their order and values; ids and the page address aside. */
function base(kind: Kind, value: string): string[] {
  const told = (moment: string, more: Obj) => `partner 1 POST ${ONE} ${JSON.stringify({ event: moment, moment, id: "-", page: "-", ...more })}`;
  const one = { [kind]: value }, two = { ...one, two: "Tamberlyn" }, three = { ...two, three: "Wexcombe" };
  const comes = (have: Obj) => [told("screen_seen", have), told("part_seen", have), told("part_seen", have)];
  const left = (have: Obj, question: string, given: string) => [told("answer", { ...have, question, given, words: "" }), told("time_on_screen", have)];
  return [
    told("quote_started", {}), ...comes({}), ...(kind === "email" ? [told("email_given", one)] : []), ...left(one, kind, value), ...comes(one),
    ...left(two, "two", "Tamberlyn"), ...comes(two), ...left(three, "three", "Wexcombe"), told("quote_completed", three),
    `partner 2 POST ${TWO} ${JSON.stringify({ lead: { ...three, [kind]: kind === "number" ? Number(value) : value } })}`
  ];
}
