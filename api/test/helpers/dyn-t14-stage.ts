// The set-up of T14.1 around the rig of T11 (used unchanged): its database, its bindings and its admin routes; on top of them
// three made-up partners, a visitor's browser at 390, and a line between page and server that can lose, cut or swallow a request.
//
// How the cut works. What developers.cloudflare.com says (Workers: runtime-apis/context, platform/limits): when the client goes
// away the tasks of the request are cancelled, except what was given to waitUntil, which has up to 30 seconds more. Here every
// server request runs under a name of its own (AsyncLocalStorage). At the cut the page's request fails, and as soon as nothing
// given to waitUntil is still running (or 30 s are over) the request is frozen: whatever it asks of the database, of KV or of
// the network from then on, or is still waiting for there, never comes back. As in the real thing the whole request lives on
// while something in waitUntil does. What a partner had already received it has.
//
// Two tries never share memory: the visitor routes are loaded twice, as on two machines, and the tries of one visitor take
// turns between them. Only what goes through a binding can tell the second try about the first.
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { chromium, type Page, type Route } from "playwright";
import { vi } from "vitest";
import { startRig } from "./dyn-t11-rig";
import { markNewerEngine, markOlderEngine } from "./dyn-look-engine-marker";

type Obj = Record<string, any>;
export type Partner = "A" | "B" | "C";
type Fate = "answered" | "answer lost" | "cut" | "never arrived" | "running";
type Plan = "lose the answer" | "cut after 200 ms" | "never arrives" | "by hand";
type Plans = Plan[] | "lose every answer" | "never arrive";
interface Setup {
  partners: Partner[]; answerAfterMs: number; engine?: "older" | "newer";
  choices?: { email: string; other: string; preselected: boolean };
}
interface Running { waits: Set<Promise<unknown>>; frozen: boolean }
interface Lead { partner: Partner; email: string; answered: boolean; number: number }
export interface Try { fate: Fate; body: Obj; headers: Record<string, string>; url: string; sid?: string; serverStatus?: number; answer?: string; atCut?: { asked: Partner[]; answered: Partner[] }; partnersAnsweredAtArrival: Partner[] }
export interface Seen { fromTryOfA: number[]; hasCardOfB: boolean; clickLinks: string[] }
export interface Line { plan(p: Plans): void; tries: Try[]; fates(): Fate[]; sameAnswersAs(o: Line): boolean; answerShape(i: number): Obj }
export interface Visitor {
  line: Line; answerAndContinue(o?: { twice?: boolean; email?: string }): Promise<void>; pressContinue(): Promise<void>;
  reload(cutAfterMs?: number): Promise<void>; deleteSid(): Promise<void>; close(): Promise<void>;
  seesOffers(): Promise<Seen>; seesThankYou(): Promise<string>; seesErrorSentence(): Promise<string>;
  presses(): number; msBetweenPresses(): number; picture(name: string): Promise<void>;
}
export interface Funnel { slug: string; thankYouOfC: string; leadsAt(email: string): Partial<Record<Partner, number>>; partnerAnswers(): Partial<Record<Partner, string[]>>; auctionsInLog(): Promise<number>; leadsBooked(): Promise<Array<{ partner: string; usd: number }>> }
export interface Stage {
  funnel(o: Setup): Promise<Funnel>; visitor(f: Funnel, email: string, width?: 390 | 1280): Promise<Visitor>;
  /** The time between a release and its migration: `work` runs while the table isn't there; afterwards it is there again. */
  withoutTable<T>(name: string, work: () => Promise<T>): Promise<T>;
  meet(v: Visitor[]): void; quiet(): Promise<void>; changedTokens(token: string): string[]; offersIn(text: string): string[];
  sendByHand(first: Try, body: Obj): Promise<{ status: number; text: string }>; close(): Promise<void>;
}

const HOST = "visitor.localhost";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const UA_DESK = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CARD_A = ["Harborline Cover", "Fernhill Mutual"], CARD_B = "Birchgate Direct", THANKS = "Tamarack has your details";
const RECORD = fileURLToPath(new URL("./dyn-t14-answer-662c1adf1.json", import.meta.url));

/** Row 7's answer at 662c1adf1: its status and its fields with their types. */
export function recordedAnswer(): Obj { return existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, "utf8")) : { missing: RECORD }; }

/** Waits for something named; the ceiling is only there so that a hang gets a name too. */
async function until<T>(what: string, look: () => T | Promise<T>, ceiling = 90_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ceiling; ;) {
    const v = await look();
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error("did not come: " + what);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const never = () => new Promise<never>(() => {});
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function openStage(): Promise<Stage> {
  const rig = await startRig();
  const inside = new AsyncLocalStorage<Running>(), running = new Set<Running>();
  /** Every way out of a request goes through here, and every way back in. */
  const gate = async <T>(work: () => T | Promise<T>): Promise<T> => {
    const me = inside.getStore();
    if (me?.frozen) return never();
    const v = await work();
    return me?.frozen ? never() : v;
  };

  // ---- partners
  const leads: Lead[] = [], needs = new Map<string, { ms: number; hold?: () => boolean }>();
  // Number A's answers across both choices, so the old cards cannot pass for the new ones.
  const group = new Map<string, string>();
  const key = (email: string) => group.get(email) ?? email;
  const emailIn = (v: unknown): string => /[\w.+-]+@example\.com/.exec(decodeURIComponent(String(v)))?.[0] ?? "";
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => gate(async () => {
    const ask = new Request(input, init), who = /^https:\/\/partner-([abc])\.example\//.exec(ask.url)?.[1]?.toUpperCase() as Partner | undefined;
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
    if (!who) return json({ status: "ok" });
    const email = emailIn(ask.url + " " + (await ask.text()));
    const lead: Lead = { partner: who, email, answered: false, number: leads.filter((l) => l.partner === who && key(l.email) === key(email)).length + 1 };
    leads.push(lead);
    const need = needs.get(email);
    if (need) {
      await wait(need.ms);
      // Row 2: on a slow machine the second try may take longer to come; the partners then take longer too, up to 8 s.
      for (const end = Date.now() + 8000; need.hold?.() && Date.now() < end;) await wait(20);
    }
    lead.answered = true;
    if (who === "A") return json({ list: CARD_A.map((name, i) => ({ name: `${name} n.${lead.number}`, price: 20 - i * 5, link: `https://partner-a.example/go/${i}` })) });
    return json({ status: "accepted", link: "https://partner-b.example/go" });
  }));
  const partnersOf = (email: string, answeredOnly: boolean) => [...new Set(leads.filter((l) => l.email === email && (!answeredOnly || l.answered)).map((l) => l.partner))].sort();

  // The database of the rig gives no rows for a SELECT inside a batch, so an auction would run as if it had no Buckets. D1 gives
  // them; so does this one, for the admin's routes and the visitor's.
  const base = rig.bindings.DB, words = new WeakMap<object, string>(), prepare = base.prepare.bind(base);
  base.prepare = (sql: string) => { const st = prepare(sql); words.set(st, sql); return st; };
  base.batch = async (all: Obj[]) => {
    await prepare("BEGIN").run();
    try {
      const out: unknown[] = [];
      for (const st of all) out.push(await (/^\s*(SELECT|WITH)\b/i.test(words.get(st) ?? "") ? st.all() : st.run()));
      await prepare("COMMIT").run();
      return out;
    } catch (e) { await prepare("ROLLBACK").run(); throw e; }
  };

  // ---- bindings: one statement or batch after the other, as D1 does it
  let lane: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const mine = lane.then(work, work); lane = mine.catch(() => undefined); return mine; };
  const plain = rig.bindings.DB, inner = new WeakMap<object, Obj>();
  const statement = (st: Obj): Obj => {
    const out: Obj = { bind: (...a: unknown[]) => statement(st.bind(...a)) };
    for (const how of ["first", "all", "run", "raw"]) out[how] = (...a: unknown[]) => gate(() => inTurn(() => st[how](...a)));
    inner.set(out, st);
    return out;
  };
  const DB = { prepare: (sql: string) => statement(plain.prepare(sql)), batch: (all: Obj[]) => gate(() => inTurn(() => plain.batch(all.map((s) => inner.get(s))))) };
  const CACHE = Object.fromEntries(["get", "put", "delete", "list"].map((how) => [how, (...a: unknown[]) => gate(() => rig.bindings.CACHE[how](...a))]));
  const bindings = { ...rig.bindings, DB, CACHE };

  // ---- the server, on two "machines"
  type Routes = { fetch(r: Request, env: never, ctx: never): Promise<Response> };
  const load = async () => (await import("../../src/public/leadgen/runtime-routes")).leadgenPublicRouter as unknown as Routes;
  const machines: Routes[] = [await load()];
  vi.resetModules();
  machines.push(await load());
  if (machines[0] === machines[1]) throw new Error("the two machines share their memory");

  /** Runs one request on a machine. `me` tells when it has done everything, `status` and `text` are its answer. */
  function serve(machine: number, o: { method: string; url: string; headers: Record<string, string>; body?: string | Buffer }): { me: Running; answer: Promise<Response> } {
    const me: Running = { waits: new Set(), frozen: false }, url = new URL(o.url);
    running.add(me);
    const ctx = {
      waitUntil(p: Promise<unknown>) { const w: Promise<unknown> = Promise.resolve(p).catch(() => undefined).then(() => void me.waits.delete(w)); me.waits.add(w); },
      passThroughOnException() {}, exports: { PublicPage: { purgeTags: async () => ({ success: true }) } }
    };
    const ask = new Request(url, { method: o.method, headers: Object.entries(o.headers).filter(([k]) => !/^(connection|content-length|host|:.*)$/i.test(k)), body: o.body?.length ? new Uint8Array(Buffer.from(o.body as string)) : undefined });
    Object.defineProperty(ask, "cf", { value: { country: "US", region: "Texas", regionCode: "TX", city: "Austin", postalCode: "78701", timezone: "America/Chicago" } });
    const page = o.method === "GET" && !url.pathname.startsWith("/lg/runtime/");
    const answer = inside.run(me, async () => machines[machine]!.fetch(ask, { ...bindings, ...(page && { EDGE_INNER: "1" }) } as never, ctx as never));
    void answer.catch(() => undefined).then(() => rest(me)).then(() => running.delete(me));
    return { me, answer };
  }
  async function rest(me: Running) { while (me.waits.size) await Promise.all(me.waits); }
  /** The visitor is gone: what waitUntil holds may go on for 30 seconds, then the request stands still for good. */
  async function cut(me: Running) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>(resolve => { timer = setTimeout(resolve, 30_000); });
    await Promise.race([rest(me), limit]);
    clearTimeout(timer);
    me.frozen = true;
    running.delete(me);
  }

  let origin = "";
  const server: Server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", async () => {
      try {
        const out = await serve(0, { method: req.method!, url: origin + req.url!, headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])), body: Buffer.concat(parts) }).answer;
        out.headers.forEach((v, k) => { if (k !== "set-cookie") res.setHeader(k, v); });
        if (out.headers.getSetCookie().length) res.setHeader("set-cookie", out.headers.getSetCookie());
        res.writeHead(out.status).end(Buffer.from(await out.arrayBuffer()));
      } catch (e) { res.writeHead(500).end(String(e)); }
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://${HOST}:${(server.address() as AddressInfo).port}`;
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });

  // ---- the admin's part
  async function api(method: string, path: string, body?: unknown): Promise<Obj> {
    const res = await new Promise<{ status: number; text: string }>((done, fail) => {
      void import("node:http").then(({ request }) => {
        const at = new URL(rig.origin);
        const r = request({ host: "127.0.0.1", port: at.port, method, path: "/api/admin/leadgen" + path, headers: { host: at.host, "content-type": "application/json" } }, (m) => {
          const got: Buffer[] = []; m.on("data", (d) => got.push(d)); m.on("end", () => done({ status: m.statusCode!, text: Buffer.concat(got).toString() }));
        });
        r.on("error", fail); r.end(body === undefined ? undefined : JSON.stringify(body));
      });
    });
    if (res.status >= 300) {
      let why = res.text.slice(0, 600);
      try { why = JSON.stringify(JSON.parse(res.text).problems.filter((p: Obj) => p.severity !== "warning")); } catch { /* the words as they came */ }
      throw new Error(`${method} ${path}: ${res.status} ${why}`);
    }
    return res.text ? JSON.parse(res.text) : {};
  }
  async function makeOffer(p: Partner) {
    const url = `https://partner-${p.toLowerCase()}.example/lead`, name = "Partner " + p;
    const bid = p === "A" ? { bid_source: "response", offer_type: "cpc" } : { bid_source: "static", offer_type: "cpl", static_bid_value: p === "B" ? 12 : 30, static_bid_currency: "USD" };
    const offer = await api("POST", "/offers", { offer_name: name, provider: name, activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", placements: ["pl-" + p], calls_provider_api: true, cap_enabled: false, ...bid });
    await api("PATCH", "/offers/" + offer.id, {
      endpoint_production: url, endpoint_staging: url, request_method: "POST",
      ...(p === "C" && { static_logo_url: "/media/c.png", static_brand_name: "Tamarack", static_headline: THANKS, static_subheadline: "Within a day", send_only_json: { display: "send_only", accept: { kind: "any_ok" } } })
    });
    await api("POST", `/offers/${offer.id}/payload-schemas`, {
      schema_json: { version: 1, root: { type: "object", children: [{ path: "lead.email", name: "email", type: "string", required: false, source: "answer", internal_field: "email" }] } },
      carrier_parse_json: p === "A" ? { carriers_path: "list", fields: { carrier_name: "name", bid: "price", click_url: "link" } } : { fields: { carrier_name: p === "B" ? CARD_B : "Tamarack", click_url: "{response:link}" } }
    });
    await api("POST", `/offers/${offer.id}/test`, { environment: "production", sample_answers: { email: "sample@example.com" } });
    const full = await api("GET", "/offers/" + offer.id);
    return { id: offer.id as number, publicId: (full.public_id ?? offer.public_id) as string, placement: full.placements[0].id as number };
  }
  const offers = { A: await makeOffer("A"), B: await makeOffer("B"), C: await makeOffer("C") };
  const letter = (publicId: string) => (Object.entries(offers).find(([, o]) => o.publicId === publicId)?.[0] ?? publicId);

  type Known = Funnel & { partners: Partner[]; ms: number; attempts: Set<string>; auction: Obj; choices?: Setup["choices"] };
  let count = 0, greeting: Obj | undefined;
  async function funnel(o: Setup): Promise<Funnel> {
    const slug = "t14-" + ++count;
    const { choices } = o, answer_type = choices ? "enum" : "string";
    if (choices) group.set(choices.other, choices.email);
    const question = { question_id: "q_email", question_key: "email", internal_field: "email", answer_type, required: true };
    const section = await api("POST", "/sections", {
      section_name: "Screen " + slug, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "Where can we reach you?", continue_mode: "button",
      content_json: { components: [
        choices ? {
          ...question, type: "ButtonAnswerGroup", props: { label: "Your e-mail", auto_advance: false, ...(choices.preselected && { defaultValue: choices.email }) },
          choices: [choices.email, choices.other].map((value, i) => ({ value, label: value, analytics_id: "mail_" + i }))
        } : { ...question, type: "EmailInputQuestion", props: { label: "Your e-mail" } },
        { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }
      ] },
      selected_offers: o.partners.map((p) => offers[p].id),
      answer_maps: o.partners.map((p) => ({ question_id: "q_email", question_key: "email", internal_field: "email", answer_type, offer_id: offers[p].id, offer_payload_field_path: "lead.email", provider_expected_type: "string", required_for_offer: false }))
    });
    const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] });
    const auction = await api("POST", "/auctions", { auction_name: "Auction " + slug, quote_id: q.id, status: "active" });
    await api("PUT", `/auctions/${auction.id}/offers`, { offers: o.partners.map((p, static_order) => ({ offer_placement_id: offers[p].placement, static_order, enabled: true })) });
    // Ten seconds for a partner, so that a slow machine never turns a slow partner into a silent one. The limit belongs to the
    // Bucket's share; the auction's own route drops it without a word, so it is read back.
    const shares = async () => ((await api("GET", `/auctions/${auction.id}/buckets`)).items as Obj[]);
    for (const b of await shares()) await api("PATCH", `/auctions/${auction.id}/buckets/${b.public_id}`, { shares: b.shares.map((s: Obj) => ({ public_id: s.public_id, name: s.name, share_pct: s.share_pct, settings: { ...s.settings, timeout_ms: 10_000 } })) });
    const limits = (await shares()).flatMap((b) => b.shares.map((s: Obj) => s.settings.timeout_ms));
    if (!limits.length || limits.some((l) => l !== 10_000)) throw new Error("the partners' time limit was not saved: " + limits.join(", "));
    const f = q.funnels[0], v = f.variants[0].public_id;
    // A funnel can't go live without a shared first page: it greets and asks nothing, so the one question is the last screen.
    greeting ??= await api("POST", "/sections", { section_name: "Greeting", activity: "quote_funnel", vertical: "life", status: "active", headline_text: "Welcome", continue_mode: "button", content_json: { components: [{ type: "ContinueButton", question_id: "b_start", props: { label: "Start" } }] }, selected_offers: [], answer_maps: [] });
    const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
    await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: greeting.id }] });
    await api("PUT", "/variants/" + v, { sections: [{ section_id: section.id, position: 0 }] });
    await api("PATCH", "/variants/" + v, { auction_id: auction.id }).catch(() => api("PUT", "/variants/" + v, { auction_id: auction.id }));
    await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    if (o.engine === "older") await markOlderEngine(plain, f.public_id);
    if (o.engine === "newer") await markNewerEngine(plain, f.public_id);
    await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
    // T32 runs one funnel at a time. Include malformed and missing answers in the count.
    const began = leads.length;
    const attempts = new Set<string>(), rows = async (sql: string) => (await plain.prepare(sql).all()).results as Obj[];
    const made: Known = {
      slug, thankYouOfC: THANKS, partners: o.partners, ms: o.answerAfterMs, attempts, auction, choices,
      partnerAnswers: () => Object.fromEntries(o.partners.map(p => [p, leads.slice(began).filter(l => l.partner === p).map(l => l.email)])),
      leadsAt: (email) => Object.fromEntries(o.partners.map((p) => [p, leads.filter((l) => l.partner === p && l.email === email).length])),
      auctionsInLog: async () => (await rows("SELECT * FROM leadgen_auction_result_log")).filter((r) => attempts.has(r.funnel_attempt_id)).length,
      leadsBooked: async () => (await rows("SELECT * FROM leadgen_revenue_raw")).filter((r) => attempts.has(r.click_id)).map((r) => ({ partner: letter(r.offer_public_id), usd: r.currency === "USD" ? r.revenue : NaN }))
    };
    return made;
  }

  // ---- a visitor
  const doors = new WeakMap<Visitor, { hold?: Promise<void>; here: () => void }>();
  const manual = new WeakMap<Try, Route>();
  async function visitor(at: Funnel, email: string, width: 390 | 1280 = 390): Promise<Visitor> {
    const f = at as Known, tries: Try[] = [];
    let next: Plans = [], cutHere = false;
    let pending: { me: Running; t: Try; started: number; detach(): void } | undefined;
    needs.set(email, { ms: f.ms, hold: () => cutHere && tries.length < 2 });
    const context = await browser.newContext({
      serviceWorkers: "block",
      ...(width === 390 ? { viewport: { width, height: 844 }, userAgent: UA, hasTouch: true, isMobile: true } : { viewport: { width, height: 800 }, userAgent: UA_DESK })
    });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(60_000);
    await context.route((u) => u.origin !== origin, (r) => r.abort());
    const door: { hold?: Promise<void>; here: () => void } = { here: () => {} };

    await context.route((u) => u.origin === origin && u.pathname === "/lg/auction", async (route: Route) => {
      const r = route.request(), what = next === "lose every answer" ? "lose the answer" : next === "never arrive" ? "never arrives" : next.shift();
      const t: Try = { fate: "running", body: r.postDataJSON() as Obj, headers: await r.allHeaders(), url: r.url(), partnersAnsweredAtArrival: partnersOf(email, true) };
      t.sid = (await context.cookies(origin)).find(c => c.name === "ko_sid")?.value;
      if (what === "cut after 200 ms") cutHere = true;
      const machine = tries.push(t) % 2 === 1 ? 0 : 1;
      f.attempts.add(String(t.body.funnel_attempt_id));
      // Hold this exact browser request until the unmodified hand submission answers it.
      if (what === "by hand") { manual.set(t, route); return; }
      door.here();
      await door.hold;
      if (what === "never arrives") { t.fate = "never arrived"; return route.abort("connectionrefused"); }
      const started = Date.now();
      const { me, answer } = serve(machine, { method: "POST", url: t.url, headers: t.headers, body: r.postData() ?? "" });
      const whole = answer.then(async (res) => { t.serverStatus = res.status; t.answer = await res.clone().text(); return res; });
      if (what === "cut after 200 ms") {
        void whole.catch(() => undefined);
        await wait(200);
        await until("the lead at every partner of the cut try", () => partnersOf(email, false).length === f.partners.length);
        t.atCut = { asked: partnersOf(email, false), answered: partnersOf(email, true) };
        t.fate = "cut";
        void cut(me);
        return route.abort("connectionreset");
      }
      // Reload cancels the browser fetch itself. Detach even if a frozen worker never settles.
      const detached = new Promise<void>(detach => { pending = { me, t, started, detach }; });
      const res = await Promise.race([whole, detached]);
      if (!res) return;
      pending = undefined;
      if (what === "lose the answer") { t.fate = "answer lost"; return route.abort("connectionreset"); }
      t.fate = "answered";
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: t.answer });
    });

    const start = page.locator("button:visible, a:visible").filter({ hasText: /^\s*Start\s*$/ }).first();
    const box = page.locator("input:visible").first();
    const choice = (value: string) => page.locator(`[data-lg-choice="${value}"]:visible`).first();
    async function openQuestion() {
      // The shared greeting returns after completion. A restored session can already be on the question.
      const field = f.choices ? choice(email) : box;
      await start.or(field).first().waitFor();
      if (await start.isVisible()) await start.click();
      await field.waitFor();
      if (f.choices?.preselected) await page.locator(`[data-lg-choice="${email}"][aria-checked=true]:visible`).first().waitFor();
      await page.evaluate(() => { const g = globalThis as any; g.t14 = []; g.addEventListener("pointerdown", () => g.t14.push(g.performance.now()), true); });
    }
    const opened = await page.goto(`${origin}/lg/${f.slug}`);
    if (opened?.status() !== 200) throw new Error("visitor page: " + opened?.status());
    await openQuestion();
    let pressed: number[] = [];
    const readPresses = async () => { pressed = await page.evaluate(() => (globalThis as any).t14 as number[]); };
    const go = page.locator("button:visible, a:visible").filter({ hasText: /^\s*Continue\s*$/ }).first();
    const auctionState = () => page.evaluate(() => { const g = globalThis as any; return g.document.querySelector("[data-lg-auction]")?.getAttribute("data-lg-auction") ?? ""; });
    const press = async (twice = false) => {
      await go.click({ trial: true });
      const b = (await go.boundingBox())!, before = tries.length;
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { clickCount: twice ? 2 : 1 });
      await until("the offers request after Continue", () => tries.length > before);
      await readPresses();
    };
    /** Waits for `selector`, but says so at once when the page gives up instead. */
    const comes = async (what: string, selector: string) => until(what, async () => {
      if (await page.locator(selector).first().isVisible()) return true;
      if (await auctionState() === "error") throw new Error(`instead of ${what} the page shows its error sentence; tries: ${tries.map((t) => `${t.fate} ${t.serverStatus ?? ""}`).join(", ")}`);
      return false;
    });
    const me: Visitor = {
      line: {
        plan: (p) => { next = Array.isArray(p) ? [...p] : p; }, tries, fates: () => tries.map((t) => t.fate),
        sameAnswersAs: (o) => JSON.stringify(tries[0]!.body.answers) === JSON.stringify(o.tries[0]!.body.answers),
        answerShape(i) {
          const fields = new Set<string>();
          const walk = (v: unknown, at: string): void => {
            if (Array.isArray(v)) { fields.add(at + "[]"); for (const x of v) walk(x, at + "[]"); }
            else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, at ? `${at}.${k}` : k);
            else fields.add(`${at}: ${v === null ? "null" : typeof v}`);
          };
          walk(JSON.parse(tries[i]!.answer!), "");
          const shape = { status: tries[i]!.serverStatus, fields: [...fields].sort() };
          if (process.env.T14_RECORD) writeFileSync(process.env.T14_RECORD, JSON.stringify(shape, null, 2) + "\n");
          return shape;
        }
      },
      close: () => context.close(),
      deleteSid: () => context.clearCookies({ name: "ko_sid" }),
      async reload(cutAfterMs) {
        if (cutAfterMs !== undefined) {
          const active = pending;
          if (!active) throw new Error("no request to cut on reload");
          await wait(Math.max(0, active.started + cutAfterMs - Date.now()));
          if (pending !== active) throw new Error("request ended before reload");
          active.t.atCut = { asked: partnersOf(email, false), answered: partnersOf(email, true) };
          active.t.fate = "cut";
          active.detach();
          pending = undefined;
          void cut(active.me);
        }
        next = [];
        const [attempt, opened] = await Promise.all([
          page.waitForResponse(r => new URL(r.url()).pathname === "/lg/attempt" && r.ok()),
          page.reload({ waitUntil: "domcontentloaded" })
        ]);
        if (!opened?.ok()) throw new Error("reload: " + opened?.status());
        const failure = await attempt.finished();
        if (failure) throw failure;
        await openQuestion();
      },
      async answerAndContinue(o) {
        const value = o?.email ?? email;
        if (f.choices) await choice(value).tap();
        else if (tries.length) {
          if (await box.inputValue() !== value) await box.fill(value);
        } else {
          await box.focus();
          await box.pressSequentially(value);
        }
        await press(o?.twice);
      },
      pressContinue: () => press(),
      async seesOffers() {
        await comes("the offers on the page", "a.lg-banner");
        const cards = await page.locator("a.lg-banner:visible").evaluateAll((all) => (all as any[]).map((a) => ({ words: a.innerText as string, link: a.href as string })));
        const words = cards.map((c) => c.words).join("\n");
        return { fromTryOfA: [...new Set([...words.matchAll(/ n\.(\d+)/g)].map((m) => Number(m[1])))].sort(), hasCardOfB: words.includes(CARD_B), clickLinks: cards.map((c) => c.link) };
      },
      async seesThankYou() { await comes("the thank-you banner", ".lg-lead-sent"); return page.locator(".lg-lead-sent:visible").first().innerText(); },
      async seesErrorSentence() {
        const s = page.locator("[role=alert]:visible");
        await until("the page's error sentence", async () => await auctionState() === "error" && await s.count() > 0);
        return (await s.first().innerText()).trim();
      },
      presses: () => pressed.length, msBetweenPresses: () => pressed[1]! - pressed[0]!,
      async picture(name) {
        const to = process.env.T14_PICTURES;
        if (to) { mkdirSync(to, { recursive: true }); await page.screenshot({ path: `${to}/${name}-${width}.png`, fullPage: true }); }
      }
    };
    doors.set(me, door);
    return me;
  }

  return {
    funnel, visitor,
    async withoutTable(name, work) {
      const made = (await plain.prepare("SELECT type, name, sql FROM sqlite_master WHERE tbl_name = ? AND sql IS NOT NULL ORDER BY type DESC").bind(name).all()).results as Obj[];
      if (!made.some((m) => m.type === "table")) throw new Error("no such table to take away: " + name);
      await plain.prepare(`DROP TABLE ${name}`).run();
      try { return await work(); } finally { for (const m of made) await plain.prepare(m.sql).run(); }
    },
    meet(all) {
      let missing = all.length, open!: () => void;
      const hold = new Promise<void>((r) => (open = r));
      for (const v of all) { const d = doors.get(v)!; d.hold = hold; d.here = () => { d.here = () => {}; if (--missing === 0) open(); }; }
    },
    async quiet() { await until("the end of everything the server had to do", async () => { if (running.size) return false; await wait(100); return running.size === 0; }); },
    changedTokens: (token) => token.split(".").map((part, i, all) => {
      const m = Math.floor(part.length / 2);
      return [...all.slice(0, i), part.slice(0, m) + (part[m] === "A" ? "B" : "A") + part.slice(m + 1), ...all.slice(i + 1)].join(".");
    }),
    offersIn(text) {
      let o: Obj = {};
      try { o = JSON.parse(text); } catch { /* not json: only the words count */ }
      return [...(o.banners ?? []).map((b: Obj) => String(b.offer_public_id)), ...(text.match(/lg-banner\b|lg-lead-sent|Harborline Cover|Fernhill Mutual|Birchgate Direct|Tamarack/g) ?? [])];
    },
    async sendByHand(first, body) {
      const res = await serve(1, { method: "POST", url: first.url, headers: first.headers, body: JSON.stringify(body) }).answer;
      const text = await res.text(), route = manual.get(first);
      if (route && body === first.body) {
        manual.delete(first);
        first.fate = "answered";
        first.answer = text;
        first.serverStatus = res.status;
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: text });
      }
      return { status: res.status, text };
    },
    async close() { await browser.close(); server.closeAllConnections(); server.close(); await rig.stop(); }
  };
}
