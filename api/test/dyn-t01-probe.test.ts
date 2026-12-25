// T01: visitors reach the right funnel after an answer, and the lead goes there (ROUTING-05; X93 (4), (11), (13); X92 (3)).
// Funnels, rules and the offer are made through the real admin routes; a real browser visits the real visitor routes over
// http, so cookies, reloads and the events sent in the background behave as for a person. Only the partner and the event
// stream are stand-ins. Written from the contract, before the code was read.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ctxCapture, stubLeadgenFetch, type FetchStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const HOST = "visitor.localhost", END = "We will call you", GOAL = "GOAL";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
/** Every screen but the shared first page asks for one number; this is what the visitor types there. */
const TYPED: Record<string, string> = { A1: "11", A2: "12", B1: "21", B2: "22", C1: "31", C2: "32", X: "41", Y: "42", C: "43" };

let db: SqliteDb, bindings: Obj, server: Server, browser: Browser, origin: string, net: FetchStub, offerPlacement: unknown;
const screens: Record<string, any> = {};

function kvStore() {
  const m = new Map<string, string>();
  return {
    get: async (k: string, how?: unknown) => { const v = m.get(k) ?? null; return v !== null && (how === "json" || (how as Obj)?.type === "json") ? JSON.parse(v) : v; },
    put: async (k: string, v: string) => { m.set(k, String(v)); },
    delete: async (k: string) => { m.delete(k); },
    list: async (o: { prefix?: string } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(o.prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null }),
  };
}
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
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${words.slice(0, 500)}`);
  return words ? JSON.parse(words) : {};
}
const go = (id: string) => ({ type: "ContinueButton", question_id: "b_" + id, props: { label: "Continue" } });
async function screen(name: string, question: Obj) {
  const s = await api("POST", "/sections", { section_name: "Screen " + name, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "SCREEN " + name, continue_mode: "button", content_json: { components: [question, go(name)] },
    selected_offers: [offerId], answer_maps: [{ question_id: question.question_id, question_key: question.question_key, internal_field: question.internal_field, answer_type: question.answer_type, offer_id: offerId, offer_payload_field_path: "lead." + question.internal_field, provider_expected_type: name === GOAL ? "string" : "number", required_for_offer: false }] });
  screens[name] = { id: s.id, pid: s.public_id };
}

let count = 0, offerId: unknown;
/** One quote with the shared first page and these funnels: the first one is the default. Rules: [answer, funnel, number]. */
async function quote(funnels: Record<string, string[]>, rules: [string, string, number][]) {
  const slug = "t" + ++count, q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] });
  const auction = await api("POST", "/auctions", { auction_name: "Split " + slug, quote_id: q.id, status: "active" });
  await api("PUT", `/auctions/${auction.id}/offers`, { offers: [{ offer_placement_id: offerPlacement, static_order: 0, enabled: true }] });
  const ids: Record<string, any> = {};
  for (const [name, own] of Object.entries(funnels)) {
    const f = Object.keys(ids).length ? await api("POST", `/quotes/${q.public_id}/funnels`, { funnel_name: "Funnel " + name }) : q.funnels[0];
    ids[name] = { id: f.id, pid: f.public_id };
    await api("PUT", "/variants/" + f.variants[0].public_id, { sections: own.map((s, position) => ({ section_id: screens[s].id, position })) });
    await api("PATCH", "/variants/" + f.variants[0].public_id, { auction_id: auction.id }).catch(() => api("PUT", "/variants/" + f.variants[0].public_id, { auction_id: auction.id }));
    await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  }
  const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
  await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: screens[GOAL].id }] });
  await api("PUT", `/quotes/${q.public_id}/default-funnel`, { funnel_id: Object.values(ids)[0].pid });
  for (const [value, target, priority] of rules) await api("POST", `/quotes/${q.public_id}/routing-rules`, { status: "active", match_mode: "all", priority, rule_name: `${value} to ${target} (${priority})`, conditions_json: { groups: [{ field: "goal", op: "eq", value }] }, target_funnel_id: ids[target].pid });
  await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
  return { slug, ids };
}

/** What a person sees: the names of the screens that are visible, or the end. */
const seen = (page: Page): Promise<string> => page.evaluate(end => {
  const g = globalThis as any, out = new Set<string>(), walk = g.document.createTreeWalker(g.document.body, 4);
  while (walk.nextNode()) {
    const words = walk.currentNode.data, el = walk.currentNode.parentElement, m = /SCREEN (\w+)/.exec(words) ?? (words.includes(end) ? [end, end] : null);
    if (!m || /SCRIPT|STYLE|TEMPLATE/.test(el.tagName) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.width && box.right > 0 && box.left < g.innerWidth) out.add(m[1]);
  }
  return [...out].join("+");
}, END).catch(() => "");
/** The screen the page rests on; `not`: the one that is left. A page that stays is answered with the same name. */
async function rests(page: Page, not?: string): Promise<string> {
  let last = "", now = "";
  for (let i = 0; i < 40; i++) {
    now = await seen(page);
    if (now && now === last && now !== not) return now;
    last = now;
    await page.waitForTimeout(200);
  }
  return now || "nothing";
}
/** The answer shown on the open screen: the picked choice on the first page, the typed number elsewhere. */
const answer = (page: Page, on: string): Promise<string> => page.evaluate(first => {
  const all = (css: string) => [...(globalThis as any).document.querySelectorAll(css)].filter((e: any) => e.checkVisibility());
  if (!first) return all("input:not([type=radio]):not([type=checkbox]):not([type=hidden])").map((e: any) => e.value).join("+");
  const picked = [...(globalThis as any).document.querySelectorAll("input:checked")].map((e: any) => e.closest("label") ?? e.labels?.[0]).filter((e: any) => e?.checkVisibility());
  return [...new Set([...picked, ...all('[aria-checked="true"],[aria-pressed="true"],[aria-selected="true"]')].map((e: any) => e.innerText.trim()))].join("+");
}, on === GOAL);
const progress = (page: Page): Promise<number | null> => page.evaluate(() => {
  const bar = [...(globalThis as any).document.querySelectorAll('[role="progressbar"]')].find((e: any) => e.checkVisibility()) as any;
  return bar?.hasAttribute("aria-valuenow") ? Math.round(1000 * Number(bar.getAttribute("aria-valuenow")) / Number(bar.getAttribute("aria-valuemax") ?? 100)) / 10 : null;
});

async function visit(slug: string) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: UA }), page = await ctx.newPage(), errors: string[] = [];
  page.setDefaultTimeout(8000);
  page.on("pageerror", e => errors.push(String(e)));
  const given: Record<string, string> = {}, lost: string[] = [];
  const res = await page.goto(`${origin}/lg/${slug}`);
  if (res?.status() !== 200) throw new Error("visitor page: " + res?.status());
  let at = await rests(page);
  const tap = (words: string) => page.locator("button:visible, label:visible, [role=radio]:visible, a:visible").filter({ hasText: new RegExp(`^\\s*${words}\\s*$`) }).first().click();
  /** On every screen that was answered before, the answer still stands. */
  const check = async () => {
    if (at in given) { const now = await answer(page, at); if (now !== given[at]) lost.push(`${at}: "${now}" instead of "${given[at]}"`); }
    return at;
  };
  return {
    page, errors, lost, given, at: () => at,
    /** Answers the open screen (or leaves the answer as it stands) and presses Continue; the screen that comes. */
    async on(choice?: string) {
      const from = at;
      if (choice) { await tap(choice); given[GOAL] = choice; }
      else if (from in TYPED && !(from in given)) { await page.locator("input:visible").first().fill(TYPED[from]!); given[from] = TYPED[from]!; }
      await tap("Continue");
      at = await rests(page, from);
      return check();
    },
    async back() {
      const from = at, button = page.locator("[data-lg-back]:visible").first();
      if (await button.count()) await button.click(); else await page.goBack();
      at = await rests(page, from);
      return check();
    },
    canGoOn: () => page.getByRole("button", { name: "Continue" }).first().isVisible(),
    async reload() { await page.reload(); at = await rests(page); return check(); },
    close: () => ctx.close(),
  };
}

describe.skipIf(!hasSqlite)("T01 the funnel follows the answer", { timeout: 180_000 }, () => {
  beforeAll(async () => {
    net = stubLeadgenFetch(() => new Response('{"status":"ok"}', { status: 200, headers: { "content-type": "application/json" } }));
    db = createDb();
    addSite(db, "visitor", "Example", "finance");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', ?, 'active')").run(HOST);
    bindings = { ...env(db), CACHE: kvStore(), LEADGEN_CONFIG_SIGNING_KEY: "test-only", AWS_ACCESS_KEY_ID: "k", AWS_SECRET_ACCESS_KEY: "s", LEADGEN_EVENTS_FIREHOSE_STREAM: "events" };
    // One partner that only receives the lead and pays 5 dollars for it.
    const offer = await api("POST", "/offers", { offer_name: "Receiver", provider: "Receiver", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["pl-receiver"], calls_provider_api: true, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
    await api("PATCH", "/offers/" + offer.id, { endpoint_production: "https://partner.example/p", endpoint_staging: "https://partner.example/p", request_method: "POST", static_logo_url: "/media/x.png", static_brand_name: "Receiver", static_headline: END, static_subheadline: "Within a day", send_only_json: { display: "send_only", accept: { kind: "any_ok" } } });
    offerId = offer.id;
    const fields = ["goal", ...Object.keys(TYPED).map(s => "n_" + s.toLowerCase())];
    await api("POST", `/offers/${offer.id}/payload-schemas`, { schema_json: { version: 1, root: { type: "object", children: fields.map(f => ({ path: "lead." + f, name: f, type: f === "goal" ? "string" : "number", required: false, source: "answer", internal_field: f })) } },
      carrier_parse_json: { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid" } } });
    await api("POST", `/offers/${offer.id}/test`, { environment: "production", sample_answers: { goal: "Stay" } });
    offerPlacement = (await api("GET", "/offers/" + offer.id)).placements[0].id;
    await screen(GOAL, { type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum", required: true, props: { label: "SCREEN " + GOAL, auto_advance: false },
      choices: ["Stay", "Switch", "Third"].map(v => ({ label: v, value: v, analytics_id: "goal_" + v.toLowerCase() })) });
    for (const s of Object.keys(TYPED)) await screen(s, { type: "NumberInputQuestion", question_id: "q_" + s, question_key: "n_" + s.toLowerCase(), internal_field: "n_" + s.toLowerCase(), answer_type: "number", required: true, props: { label: "SCREEN " + s } });

    server = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on("data", d => parts.push(d));
      req.on("end", async () => {
        const url = new URL(req.url!, origin), body = Buffer.concat(parts), { ctx, promises } = context();
        const ask = new Request(url, { method: req.method, headers: Object.entries(req.headers).filter(([k]) => k !== "connection").map(([k, v]) => [k, String(v)] as [string, string]), body: body.length ? body : undefined });
        Object.defineProperty(ask, "cf", { value: { country: "US", region: "Texas", regionCode: "TX", city: "Austin", postalCode: "78701", timezone: "America/Chicago" } });
        try {
          const page = req.method === "GET" && !url.pathname.startsWith("/lg/runtime/");
          const out = await leadgenPublicRouter.fetch(ask, { ...bindings, ...(page && { EDGE_INNER: "1" }) } as never, ctx);
          out.headers.forEach((v, k) => { if (k !== "set-cookie") res.setHeader(k, v); });
          if (out.headers.getSetCookie().length) res.setHeader("set-cookie", out.headers.getSetCookie());
          res.writeHead(out.status).end(Buffer.from(await out.arrayBuffer()));
        } catch (e) { res.writeHead(500).end(String(e)); }
        await Promise.all(promises);
      });
    });
    await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
    origin = `http://${HOST}:${(server.address() as AddressInfo).port}`;
    browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });
  }, 180_000);
  afterAll(async () => { await browser?.close(); server?.close(); db?.close(); vi.unstubAllGlobals(); });

  // ---- T01.1 -------------------------------------------------------------------------------------------------------
  const three = { A: ["A1", "A2"], B: ["B1", "B2"], C: ["C1", "C2"] };
  type Step = [does: string, comes: string];
  const T1: { what: string; rules: [string, string, number][]; off?: string; steps: Step[] }[] = [
    { what: "the answer with the rule opens Funnel B, the answers stay", rules: [["Switch", "B", 1]], steps: [["Switch", "B1"], ["on", "B2"], ["back", "B1"], ["back", GOAL], ["on", "B1"], ["on", "B2"], ["on", END]] },
    { what: "the other answer goes on in Funnel A", rules: [["Switch", "B", 1]], steps: [["Stay", "A1"], ["on", "A2"], ["on", END]] },
    { what: "two rules fit, the smallest number stands last", rules: [["Switch", "C", 20], ["Switch", "B", 10]], steps: [["Switch", "B1"], ["on", "B2"], ["on", END]] },
    { what: "two rules fit, the smallest number stands first", rules: [["Switch", "B", 10], ["Switch", "C", 20]], steps: [["Switch", "B1"], ["on", "B2"], ["on", END]] },
    { what: "Back and another answer moves to that answer's funnel, without a rule to the first one", rules: [["Switch", "B", 1], ["Third", "C", 2]],
      steps: [["Switch", "B1"], ["on", "B2"], ["back", "B1"], ["back", GOAL], ["Third", "C1"], ["back", GOAL], ["Stay", "A1"], ["on", "A2"], ["back", "A1"], ["back", GOAL], ["Switch", "B1"], ["on", "B2"], ["on", END]] },
    { what: "Back and the same answer changes nothing", rules: [["Switch", "B", 1], ["Third", "C", 2]], steps: [["Switch", "B1"], ["back", GOAL], ["Switch", "B1"], ["back", GOAL], ["on", "B1"], ["on", "B2"], ["on", END]] },
    { what: "PROBE reload in Funnel A, no change of funnel", rules: [["Switch", "B", 1]], steps: [["Stay", "A1"], ["on", "A2"], ["back", "A1"], ["reload", "A1"]] },
    { what: "a reload in Funnel B stays there", rules: [["Switch", "B", 1]], steps: [["Switch", "B1"], ["reload", "B1"], ["on", "B2"], ["reload", "B2"], ["back", "B1"], ["back", GOAL], ["on", "B1"], ["on", "B2"], ["on", END]] },
    { what: "a target in draft: the default funnel goes on", rules: [["Switch", "B", 1]], off: "draft", steps: [["Switch", "A1"], ["on", "A2"], ["on", END]] },
    { what: "an archived target: the default funnel goes on", rules: [["Switch", "B", 1]], off: "archived", steps: [["Switch", "A1"], ["on", "A2"], ["on", END]] },
  ];
  it.each(T1)("T01.1 $what", async ({ rules, off, steps }) => {
    const q = await quote(three, rules);
    if (off) {
      await api("PATCH", "/funnels/" + q.ids.B.pid, { status: off });
      expect(db.prepare("SELECT status FROM leadgen_funnels WHERE public_id = ?").get(q.ids.B.pid)).toMatchObject({ status: off });
    }
    const v = await visit(q.slug);
    try {
      expect(v.at()).toBe(GOAL);
      const came: Step[] = [];
      for (const [does] of steps) {
        came.push([does, does === "on" ? await v.on() : does === "back" ? await v.back() : does === "reload" ? await v.reload() : await v.on(does)]);
        if (came.at(-1)![1] !== steps[came.length - 1]![1]) break;
      }
      expect({ came, lost: v.lost, errors: v.errors }).toEqual({ came: steps, lost: [], errors: [] });
    } finally { await v.close(); }
  });

  // ---- T01.2 -------------------------------------------------------------------------------------------------------
  const orders = [["Y", "X"], ["C", "Y", "X"], ["Y", "C", "X"], ["X"]];
  it.each(orders.flatMap(own => [false, true].map(before => ({ own, order: own.join(" "), before, how: before ? "after X and Y of Funnel A" : "at once" }))))("T01.2 Funnel B = $order, reached $how", async ({ own, before }) => {
    const q = await quote({ A: ["X", "Y"], B: own }, [["Switch", "B", 1]]), v = await visit(q.slug);
    try {
      if (before) expect([await v.on("Stay"), await v.on(), await v.back(), await v.back()]).toEqual(["X", "Y", "X", GOAL]);
      const way: string[] = [], bar: (number | null)[] = [await progress(v.page)];
      let at = await v.on("Switch");
      while (way.length < 7 && at !== END && at !== "nothing") {
        way.push(at);
        bar.push(await progress(v.page));
        if (way.length === own.length) break;
        at = await v.on();
      }
      expect(way).toEqual(own);
      expect(bar.every(n => n !== null), "a progress bar on every screen: " + bar).toBe(true);
      expect([...bar].sort((a, b) => a! - b!), "progress never goes backwards").toEqual(bar);
      expect(bar.at(-1), "full on the last screen: " + bar).toBe(100);
      const home: string[] = [];
      for (let i = 0; i < own.length; i++) home.push(await v.back());
      expect(home).toEqual([...own.slice(0, -1).reverse(), GOAL]);
      const again: string[] = [];
      for (let i = 0; i <= own.length; i++) again.push(await v.on());
      expect({ again, lost: v.lost, errors: v.errors }).toEqual({ again: [...own, END], lost: [], errors: [] });
    } finally { await v.close(); }
  });

  it.each([["Funnel A, no change", "Stay", ["X", "Y"]], ["Funnel B, after the change", "Switch", ["C", "Y", "X"]]] as [string, string, string[]][])("T01.2 Back from the end: the last screen, then the others in reverse (%s)", async (_, pick, own) => {
    const q = await quote({ A: ["X", "Y"], B: ["C", "Y", "X"] }, [["Switch", "B", 1]]), v = await visit(q.slug);
    try {
      await v.on(pick);
      for (let i = 0; i < own.length; i++) await v.on();
      expect(v.at()).toBe(END);
      const home: string[] = [];
      for (let i = 0; i <= own.length; i++) home.push(await v.back());
      expect(home).toEqual([...own].reverse().concat(GOAL));
    } finally { await v.close(); }
  });

  // ---- T01.3 -------------------------------------------------------------------------------------------------------
  const T3 = [
    { what: "each funnel has its own screens", funnels: { A: ["A1", "A2"], B: ["B1", "B2"] }, way: ["Stay", "on", "back", "back", "Switch", "on", "on"], answers: { goal: "Switch", n_b1: 21, n_b2: 22 } },
    { what: "the funnels share screens in another order", funnels: { A: ["X", "Y"], B: ["C", "Y", "X"] }, way: ["Stay", "back", "Switch", "on", "on", "on"], answers: { goal: "Switch", n_x: 41, n_y: 42, n_c: 43 } },
    { what: "changed there, back and there again", funnels: { A: ["A1", "A2"], B: ["B1", "B2"] }, way: ["Switch", "back", "Stay", "on", "back", "back", "Switch", "on", "on"], answers: { goal: "Switch", n_b1: 21, n_b2: 22 } },
  ] as { what: string; funnels: Record<string, string[]>; way: string[]; answers: Obj }[];
  it.each(T3)("T01.3 one lead for Funnel B: $what", async ({ funnels, way, answers }) => {
    const q = await quote(funnels, [["Switch", "B", 1]]), rows = (sql: string) => db.prepare(sql).all() as Obj[];
    const marks = { calls: net.providerCalls.length, log: rows("SELECT rowid FROM leadgen_auction_result_log").length, money: rows("SELECT id FROM leadgen_revenue_raw").length, booked: rows("SELECT id FROM leadgen_conversion_log").length };
    /** What was stored and sent since the visit began. */
    const state = () => ({
      sent: net.providerCalls.slice(marks.calls).filter(c => c.url.includes("partner.example")).map(c => JSON.parse(String(c.init.body)).lead),
      stored: rows("SELECT funnel_id, winner_json FROM leadgen_auction_result_log ORDER BY rowid").slice(marks.log).filter(r => /lead_sent/.test(r.winner_json)).map(r => r.funnel_id),
      money: rows("SELECT revenue FROM leadgen_revenue_raw ORDER BY id").slice(marks.money).map(r => r.revenue),
      booked: rows("SELECT id FROM leadgen_conversion_log").length - marks.booked,
    });
    const v = await visit(q.slug);
    try {
      for (const does of way) does === "on" ? await v.on() : does === "back" ? await v.back() : await v.on(does);
      expect(v.at()).toBe(END);
      await v.page.waitForTimeout(1500);
      const one = { sent: [answers], stored: [q.ids.B.pid], money: [5], booked: 1 };
      expect(state(), "after the first finish").toEqual(one);
      // How the page looks after the end is T01.2's; here the visitor goes back and presses Continue through to the end again.
      let at = await v.back();
      expect(at, "Back from the end shows a screen of Funnel B").toMatch(new RegExp(`^(${funnels.B!.join("|")})\\b`));
      for (let i = 0; i < funnels.B!.length + 1 && await v.canGoOn(); i++) at = await v.on();
      expect(at, "finished again").toContain(END);
      await v.page.waitForTimeout(1500);
      expect(state(), "after finishing again without a change").toEqual(one);
      expect({ lost: v.lost, errors: v.errors }).toEqual({ lost: [], errors: [] });
    } finally { await v.close(); }
  });

  /** The screens in the order the stream of events counted them (the report adds these up). */
  const counted = (from: number) => net.firehoseRecords.slice(from).filter(r => /"section_view"/.test(JSON.stringify(r)))
    .map(r => Object.keys(screens).find(s => JSON.stringify(r).includes(screens[s].pid)) ?? "unknown screen");
  async function changeAndFinish() {
    const q = await quote({ A: ["A1", "A2"], B: ["B1", "B2"] }, [["Switch", "B", 1]]), from = net.firehoseRecords.length, v = await visit(q.slug), shown = [v.at()];
    try { for (const does of ["Stay", "back", "Switch", "on"]) shown.push(does === "on" ? await v.on() : does === "back" ? await v.back() : await v.on(does)); await v.on(); await v.page.waitForTimeout(1500); await v.page.goto("about:blank"); await v.page.waitForTimeout(1000); }
    finally { await v.close(); }
    return { shown, counted: counted(from) };
  }
  it("T01.3 every time a screen is shown it is counted once, none twice at the change of funnel", async () => {
    const { shown, counted } = await changeAndFinish();
    expect(shown).toEqual([GOAL, "A1", GOAL, "B1", "B2"]);
    expect([...counted].sort()).toEqual([...shown].sort());
  });
  it("T01.3 each screen the visitor saw is counted once, also one that is seen again by Back", async () => {
    const { counted } = await changeAndFinish();
    expect([...counted].sort()).toEqual(["A1", "B1", "B2", GOAL]);
  });
});
