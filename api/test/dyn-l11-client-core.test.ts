import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, GLOBAL_ACCOUNT, GLOBAL_TEST_TOKEN } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS, type DynEventEnvelope, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import type { AdIds } from "../src/public/leadgen/dynamic/shared/attribution";
import { projectConnectorsArea, type ProjectedCell, type PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import type { LgComponentConfig, LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Values = Record<string, unknown>;
type Emit = (moment: DynMoment, props: Values) => void;
type Context = { props: Values; values(ref: string): unknown; plan: PublicConnectorsPlan };
interface ClientModule {
  setAccountRunner(fn: (cell: ProjectedCell, ctx: Context & {
    quotePublicId: string; emit: Emit; answers(): Values;
  }) => void | Promise<void>): void;
  setPixelRunner(fn: (cell: ProjectedCell, ctx: Context & { eventId: string; test: boolean }) => string[], parts?: unknown): void;
}
interface Hooks {
  boot(engine: unknown): void;
  screenEnter(index: number, section: LgSectionConfig, el: MiniNode): void;
  screenLeave(index: number, section: LgSectionConfig): void;
  answer(key: string, value: unknown): void;
  beforeNext(): unknown;
  ruleValue(id: string): unknown;
}
interface Post {
  envelope: DynEventEnvelope; cells: string[]; values: Values; fb_fired: string[];
  page: { url: string; referrer: string }; test_token?: string;
}

const quote = "q_l11";
const queueKey = "lg-dyn-evq:" + quote;
const question = (key: string, type: string, extra: Partial<LgComponentConfig> & { dyn?: Values } = {}): LgComponentConfig =>
  ({ type, question_id: "part-" + key, question_key: key, internal_field: "field_" + key, props: {}, ...extra });
const section = (id: string, index: number, components: LgComponentConfig[]): LgSectionConfig => ({
  section_public_id: id, section_index: index, headline: id + " title", components,
  continue_mode: "button", address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1",
});
const sections = [
  section("welcome", 0, [
    question("goal", "ButtonAnswerGroup", {
      choices: [{ label: "Walk", value: 0, analytics_id: "walk" }, { label: "Run", value: 1, analytics_id: "run" }],
    }),
    question("email", "EmailInputQuestion"),
  ]),
  section("account", 1, [question("goal", "ButtonAnswerGroup", {
    question_id: "other-goal", internal_field: "field_other_goal",
    choices: [{ label: "Maintain", value: 0, analytics_id: "maintain" }],
  }), {
    type: "QuestionGrid", question_id: "grid", props: {}, children: [
      question("code", "FreeTextQuestion", { dyn: { hidden_typing: { secret: true } } }),
      question("confirmation", "EmailInputQuestion", { dyn: { secret: true } }),
    ],
  }]),
  section("result", 2, [{ type: "TextBlock", question_id: "blurb", props: {} }]),
];
const html = `<html><head></head><body><main id="lg-funnel-root">
  <section id="welcome"><div data-lg-question="part-goal" data-question-id="part-goal" data-question-key="goal"></div>
    <div data-lg-question="part-email" data-question-key="email"><input id="email" type="email"></div>
    <div data-lg-dyn-id="hero"></div><div data-lg-dyn-id="unused"></div></section>
  <section id="account"><div data-lg-question="part-confirmation" data-question-key="confirmation"><input id="secret"></div></section>
  <section id="result"></section></main></body></html>`;

function storage() {
  const entries = new Map<string, string>();
  return {
    entries, getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value), removeItem: (key: string) => entries.delete(key),
  };
}
type Storage = ReturnType<typeof storage>;
class Browser extends EventTarget {
  location = new URL("https://quote.example/visit");
  [DYN_READY_GLOBAL]?: Values;
  [DYN_ADS_GLOBAL]?: AdIds;
  [GLOBAL_TEST_TOKEN]?: string;
  [GLOBAL_ACCOUNT]?: Values;
  localStorage = storage();
  constructor(public sessionStorage: Storage) { super(); }
}
type Intersection = { target: MiniNode; intersectionRatio: number; isIntersecting: boolean };
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const server = (k: string, v: string[] = [], r?: ProjectedCell["r"]): ProjectedCell => ({ c: "s", k, v, r });

function browserPage(session = storage(), cookie = "") {
  vi.resetModules();
  const win = new Browser(session);
  const doc = Object.assign(miniDocument(html), { cookie, referrer: "https://source.example/" });
  const root = Object.assign(doc.documentElement, { scrollHeight: 500, clientHeight: 100, scrollTop: 0 });
  const on = vi.spyOn(win, "addEventListener");
  const fetch = vi.fn(async (_url: string, _init: { headers: Record<string, string>; body: string; keepalive: boolean; method: string }) => ({ ok: true }));
  const beacon = vi.fn((_url: string, _data: Blob) => true);
  const observers: Observer[] = [];
  class Observer {
    targets = new Set<MiniNode>();
    constructor(public callback: (entries: Intersection[]) => void, public options: { threshold: number }) { observers.push(this); }
    observe(el: MiniNode) { this.targets.add(el); }
    unobserve(el: MiniNode) { this.targets.delete(el); }
    disconnect() { this.targets.clear(); }
  }
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("navigator", { sendBeacon: beacon });
  vi.stubGlobal("IntersectionObserver", Observer);
  const answers: Values = {};
  const vars = vi.fn((ref: string) => ref.startsWith("answer:")
    ? answers["field_" + ref.slice(7)] : win[DYN_READY_GLOBAL]?.[ref]);
  const emit = vi.fn<Emit>((name, detail) => { win.dispatchEvent(new CustomEvent(name, { detail })); });
  let hooks!: Hooks;
  const register = vi.fn((_lane: string, value: Hooks) => { hooks = value; });
  Object.assign(win, { __LG_DYN__: { emit, vars, register, actions: Object.create(null) } });
  let current = 0;
  const host = (i: number) => doc.getElementById(sections[i]!.section_public_id)!;
  const engine = {
    config: { quote_id: quote, funnel_variant_id: "fv_11", sections, dyn: {} as { quote?: { connectors: PublicConnectorsPlan } } },
    answers: () => ({ ...answers }), current: () => current, sectionEl: host,
  };
  const boot = (m?: PublicConnectorsPlan["m"], destinations?: Omit<PublicConnectorsPlan, "m">) => {
    if (m) engine.config.dyn.quote = { connectors: { ...destinations, m } };
    hooks.boot(engine);
  };
  return {
    win, doc, root, on, fetch, beacon, observers, register, emit, vars, answers, boot, host,
    get hooks() { return hooks; },
    loadPacks(...names: string[]) {
      const pageGlobals = { window: win, document: doc, fetch, crypto: { randomUUID }, setTimeout, clearTimeout };
      for (const name of names) runInNewContext(LG_DYN_PACKS[name]!.js, pageGlobals);
    },
    enter(i: number) { current = i; hooks.screenEnter(i, sections[i]!, host(i)); },
    leave(i: number, next: number) { current = next; hooks.screenLeave(i, sections[i]!); },
    answer(key: string, value: unknown) { answers["field_" + key] = value; hooks.answer(key, value); },
    posts: (): Post[] => fetch.mock.calls.map(([, init]) => JSON.parse(init.body)),
    queued: (): Post[] => JSON.parse(session.getItem(queueKey) ?? "[]"),
  };
}
async function browser(session = storage(), cookie = "") {
  const page = browserPage(session, cookie);
  // Import the source pack at runtime for its runner setters. The Worker
  // typecheck retains its DOM-free standard library.
  const clientPath = "../src/public/leadgen/dynamic/l11/client/pack";
  const pack: ClientModule = await import(clientPath);
  return { ...page, pack };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("L11 connector pack", () => {
  it("stays dormant without a projected plan, including across hook calls", async () => {
    const b = await browser();
    b.boot();
    b.enter(0);
    b.answer("email", "a@example.com");
    b.leave(0, 1);
    expect(b.register.mock.calls.map(([lane]) => lane)).toEqual(["l11"]);
    expect(b.hooks.ruleValue("dyn:l11:already_customer")).toBeUndefined();
    expect(b.on).not.toHaveBeenCalled();
    expect(b.emit).not.toHaveBeenCalled();
    expect(b.fetch).not.toHaveBeenCalled();
    expect(b.win[DYN_READY_GLOBAL]).toBeUndefined();
    expect(b.win.sessionStorage.entries.size).toBe(0);
  });

  it("listens once to every shared moment and posts one envelope with its original identity", async () => {
    const b = await browser();
    const m: PublicConnectorsPlan["m"] = {};
    for (const name of DYN_MOMENTS) m[name] = [server(name), server(name + "-copy")];
    b.boot(m);
    b.boot(m);
    for (const name of DYN_MOMENTS) {
      expect(b.on.mock.calls.filter(([type]) => type === name)).toHaveLength(1);
      if (name !== "quote_started") b.emit(name, { transaction_id: "txn-" + name });
    }
    await settle();
    const posts = b.posts();
    expect(posts.map(p => p.envelope.moment)).toEqual(DYN_MOMENTS);
    expect(new Set(posts.map(p => p.envelope.event_id)).size).toBe(posts.length);
    for (const { envelope, cells } of posts) {
      expect(envelope).toMatchObject({ quote_id: quote, variant_id: "fv_11", test: false, ts: expect.any(Number) });
      if (envelope.moment === "purchase" || envelope.moment === "addon_accepted") {
        expect(envelope.event_id).toBe("txn-" + envelope.moment);
      } else {
        expect(envelope.event_id).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
      }
      if (envelope.moment === "purchase") expect(envelope.props.google_conversion).toBe("withheld_unknown");
      expect(cells).toEqual([envelope.moment, envelope.moment + "-copy"]);
    }
    expect(b.fetch.mock.calls.every(([url, init]) => url === "/lg/dyn/events" && init.keepalive && init.method === "POST")).toBe(true);
  });

  it("starts a session and posts moments without crypto.randomUUID", async () => {
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const b = await browser();
    b.boot({ quote_started: [server("start")], screen_seen: [server("seen")] });
    b.enter(0);
    await settle();

    const uuidV4 = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;
    const session = b.win.sessionStorage.getItem("lg-dyn-sid");
    expect(session).toMatch(uuidV4);
    expect(b.posts()).toMatchObject([
      { envelope: { moment: "quote_started", event_id: expect.stringMatching(uuidV4), visitor_id: session }, cells: ["start"] },
      { envelope: { moment: "screen_seen", event_id: expect.stringMatching(uuidV4), visitor_id: session }, cells: ["seen"] },
    ]);
    expect(b.fetch.mock.calls.every(([url, init]) => url === "/lg/dyn/events" && init.method === "POST")).toBe(true);
  });

  it("restores the quote's account and reads L12 identity and first/latest attribution for every delivery", async () => {
    const session = storage();
    const acct = { accessToken: "fixture-access", userId: "user-4", email: "a@example.com", isReturning: true };
    session.setItem("lg-dyn-acct:" + quote, JSON.stringify(acct));
    const b = await browser(session, "ko_sid=cookie");
    const first = { source: "facebook", at: "2026-12-01", click_ids: { fbclid: "fb", gclid: "g" }, utm: { campaign: "one" } };
    const latest = { source: "tiktok", at: "2026-12-02", click_ids: { ttclid: "tt", aleid: "al" }, utm: { campaign: "two" } };
    b.win[DYN_READY_GLOBAL] = {
      "ready:visitor_id": "lgv_visitor", "ready:ad_ids": { first },
      get "ready:page_url"() { return b.win.location.href; },
      get "ready:referrer"() { return b.doc.referrer; },
    };
    const cell = [server("partner", ["ready:device_id"])];
    b.boot({ quote_started: cell, purchase: cell });
    b.win[DYN_ADS_GLOBAL] = { first, latest, fbp: "fbp", fbc: "fbc" };
    b.emit("purchase", { transaction_id: "T-1" });
    expect(b.win[GLOBAL_ACCOUNT]).toEqual(acct);
    expect(b.hooks.ruleValue("dyn:l11:already_customer")).toBe(true);
    b.win[DYN_READY_GLOBAL]!["ready:already_customer"] = "true";
    expect(b.hooks.ruleValue("dyn:l11:already_customer")).toBe(false);
    expect(b.hooks.ruleValue("some-other-rule")).toBeUndefined();
    expect(b.win[DYN_READY_GLOBAL]).toMatchObject({
      "ready:app_user_id": acct.userId, "ready:account_email": acct.email, "ready:page_url": b.win.location.href,
      "ready:referrer": b.doc.referrer, "ready:session_id": session.getItem("lg-dyn-sid"), "ready:device_id": "lgv_visitor",
    });
    for (const post of b.posts()) {
      expect(post.values["ready:device_id"]).toBe(post.envelope.visitor_id);
      expect(post.envelope.visitor_id).toBe("lgv_visitor");
      expect(post.page).toEqual({ url: b.win.location.href, referrer: b.doc.referrer });
    }
    expect(b.posts().map(p => p.envelope.props.attribution)).toEqual([{ first }, b.win[DYN_ADS_GLOBAL]]);
    expect(b.win.localStorage.entries.size).toBe(0);
  });

  it("falls back to the exact ko_sid cookie, then to the tab's stable session id", async () => {
    const tab = storage();
    const a = await browser(tab, "xko_sid=wrong; ko_sid=cookie%2Dvalue");
    a.boot({});
    expect(a.win[DYN_READY_GLOBAL]?.["ready:device_id"]).toBe("cookie-value");
    const b = await browser(tab);
    b.boot({});
    expect(tab.getItem("lg-dyn-sid")).toMatch(/^[\da-f-]{36}$/);
    expect(b.win[DYN_READY_GLOBAL]?.["ready:device_id"]).toBe(a.win[DYN_READY_GLOBAL]?.["ready:session_id"]);
  });

  it("redacts secret answers before emission, variable lookup, delivery or persistence", async () => {
    const b = await browser();
    b.fetch.mockResolvedValue({ ok: false });
    const marker = "synthetic-secret";
    b.answers.field_goal = "ordinary";
    b.boot({ answer: [
      server("safe", ["answer:code", "answer:confirmation", "ready:m_answer", "ready:m_answer_words", "answer:goal"]),
      server("also-safe", ["answer:goal"]), server("other-screen", ["answer:unneeded"], { screens: ["result"] }),
    ] });
    b.answer("code", marker);
    // A typed answer is reported once, when the visitor moves on from its screen.
    expect(b.emit.mock.calls.filter(([moment]) => moment === "answer")).toHaveLength(0);
    b.enter(1);
    expect(b.hooks.beforeNext()).toBeUndefined();
    // contract B18, L9b-07
    expect(b.emit.mock.calls.filter(([moment]) => moment === "answer")).toHaveLength(0);
    b.leave(1, 2);
    expect(b.emit.mock.calls.filter(([moment]) => moment === "answer")).toEqual([["answer", {
      question_key: "code", answer: "", answer_words: "", first_answer: true, position: 2, screen_id: "account",
    }]]);
    b.enter(1);
    // Also defend the public event receiver if another emitter supplies the raw answer.
    b.emit("answer", { question_key: "confirmation", answer: marker, answer_words: marker });
    await settle();
    expect(b.posts()).toHaveLength(2);
    for (const post of b.posts()) {
      expect(post.values).toEqual({ "ready:m_answer": "", "ready:m_answer_words": "", "answer:goal": "ordinary" });
      expect(post.envelope.props).toMatchObject({ answer: "", answer_words: "" });
    }
    expect(b.vars.mock.calls.flat()).toEqual(Array(2).fill(["ready:m_answer", "ready:m_answer_words", "answer:goal"]).flat());
    expect(JSON.stringify(b.queued())).not.toContain(marker);
    expect(b.win[DYN_READY_GLOBAL]?.["ready:m_answer"]).toBe("");
  });

  it("shares a Facebook cell's session decision across projections and preserves it across reload", async () => {
    const plan = projectConnectorsArea({ v: 1,
      connectors: [{ id: "fb", name: "Facebook", kind: "facebook",
        facebook: { pixel_ids: ["1", "2"], browser: true, server: true, api_version: "v20.0" } }],
      plan: [{ moment: "purchase", cells: [{ key: "both", event: "Purchase", connector_id: "fb", fields: [], rules: { how_often: "session" } }] }],
    })!;
    plan.m.purchase!.push(server("per-page", [], { how_often: "page" }));
    const tab = storage();
    const b = await browser(tab);
    const pixel = vi.fn((_c: ProjectedCell, ctx: Context & { eventId: string }) => { expect(ctx.eventId).toBe("first"); return ["1", "2"]; });
    b.pack.setPixelRunner(pixel);
    b.boot(plan.m);
    b.emit("purchase", { transaction_id: "first" });
    b.emit("purchase", { transaction_id: "second" });
    await settle();
    expect(pixel).toHaveBeenCalledTimes(1);
    expect(b.posts()).toMatchObject([{ envelope: { event_id: "first" }, cells: ["both", "per-page"], fb_fired: ["1", "2"] }]);
    expect(tab.getItem("lg-dyn-once:both")).toBeTruthy();
    const reloaded = await browser(tab);
    reloaded.pack.setPixelRunner(pixel);
    reloaded.boot(plan.m);
    reloaded.emit("purchase", { transaction_id: "third" });
    expect(reloaded.posts()).toMatchObject([{ cells: ["per-page"], fb_fired: [] }]);
    expect(pixel).toHaveBeenCalledTimes(1);
  });

  it("filters by the emitting screen, part, first plan purchase and returning-account state", async () => {
    const b = await browser();
    const pixel = vi.fn(() => []);
    b.pack.setPixelRunner(pixel);
    const r = { first_purchase_only: true, plans_only: true, new_accounts_only: true };
    b.boot({
      button_tapped: [server("welcome-button", [], { screens: ["welcome"], parts: ["go"] })],
      time_on_screen: [server("left-welcome", [], { screens: ["welcome"] })],
      purchase: [server("paid", [], r), { k: "ad", c: "al", r }],
    });
    b.enter(0);
    b.emit("button_tapped", { part: "skip" });
    b.emit("button_tapped", { part: "go" });
    b.leave(0, 1);
    b.enter(1);
    b.emit("button_tapped", { part: "go", section: "welcome" });
    for (const [first_purchase, kind] of [["returning", "plan"], ["first", "addon"], ["first", "plan"]]) {
      b.emit("purchase", { first_purchase, kind, transaction_id: "ok" });
    }
    b.win[DYN_READY_GLOBAL]!["ready:already_customer"] = true;
    b.emit("purchase", { first_purchase: "first", kind: "plan", transaction_id: "existing" });
    expect(b.posts().map(p => p.cells)).toEqual([["welcome-button"], ["left-welcome"], ["paid"]]);
    expect(pixel).toHaveBeenCalledTimes(1);
  });

  it("awaits accounts in cell order, then fires pixels and collects only the allowed server values", async () => {
    const b = await browser();
    const order: string[] = [];
    let release!: () => void;
    const accountDone = new Promise<void>(resolve => { release = resolve; });
    b.answers.field_code = "only-for-account";
    b.pack.setAccountRunner(async (cell, ctx) => {
      order.push(cell.k);
      if (cell.k === "register") {
        await accountDone;
        expect(ctx.quotePublicId).toBe(quote);
        expect(ctx.answers().field_code).toBe(b.answers.field_code);
        expect(ctx.values("answer:code")).toBeUndefined();
        ctx.emit("account_made", { email: "account@example.com" });
        b.win[DYN_READY_GLOBAL]!["ready:already_customer"] = true;
        b.win[DYN_READY_GLOBAL]!["ready:app_user_id"] = "registered";
      }
    });
    b.pack.setPixelRunner((_cell, ctx) => {
      order.push("pixel-" + ctx.eventId);
      expect(ctx.values("ready:m_label")).toBe("Pay");
      return ["one", "two"];
    });
    b.fetch.mockImplementation(async () => { order.push("post"); return { ok: true }; });
    b.boot({ purchase: [
      server("report", ["ready:m_label", "ready:app_user_id"]), server("new", ["answer:never"], { new_accounts_only: true }),
      { k: "px", c: "fb" }, { k: "register", c: "app" }, { k: "profile", c: "app" },
    ] });
    b.emit("purchase", { transaction_id: "order", label: "Pay" });
    expect(order).toEqual(["register"]);
    b.emit("slide_changed", { index: 2 });
    expect(b.win[DYN_READY_GLOBAL]).not.toHaveProperty("ready:m_label");
    release();
    await settle();
    expect(order).toEqual(["register", "profile", "pixel-order", "post"]);
    expect(b.posts()).toMatchObject([{ cells: ["report"], values: { "ready:m_label": "Pay", "ready:app_user_id": "registered" }, fb_fired: ["one", "two"] }]);
    expect(b.win[DYN_READY_GLOBAL]).toHaveProperty("ready:m_email", "account@example.com");
    expect(b.win[DYN_READY_GLOBAL]).not.toHaveProperty("ready:m_index");
    expect(b.vars.mock.calls.flat()).not.toContain("answer:never");
  });

  it("caps the account stage at six seconds and isolates connector failures", async () => {
    const b = await browser();
    vi.useFakeTimers();
    const account = vi.fn((c: ProjectedCell) => {
      if (c.k === "delayed") return new Promise<void>(() => {});
      throw new Error("unavailable");
    });
    b.pack.setAccountRunner(account);
    b.pack.setPixelRunner(() => { throw new Error("blocked"); });
    b.boot({ quote_started: [{ c: "app", k: "delayed" }, { c: "app", k: "other" }, { c: "al", k: "pixel" }, server("server")] });
    await vi.advanceTimersByTimeAsync(5999);
    expect(b.posts()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(account.mock.calls.map(([c]) => c.k)).toEqual(["delayed", "other"]);
    expect(b.posts()).toMatchObject([{ cells: ["server"], fb_fired: [] }]);
  });

  it("keeps the generated core's purchase delivery independent of the optional pixels pack", () => {
    const b = browserPage();
    b.loadPacks("l11");
    const gtag = vi.fn();
    Object.assign(b.win, { gtag });
    b.boot({ purchase: [
      { k: "ads", c: "gads", e: "buy", f: [{ n: "transaction_id", s: { event: "event_id" } }] },
      server("measurement", ["ready:m_google_conversion"]),
    ] }, { gads: { tag_id: "AW-123456" } });
    b.emit("purchase", { transaction_id: "paid" });
    expect(gtag).not.toHaveBeenCalled();
    expect(b.doc.querySelectorAll("script")).toHaveLength(0);
    expect(b.posts()).toMatchObject([{
      envelope: { props: { google_conversion: "withheld_unknown" } },
      values: { "ready:m_google_conversion": "withheld_unknown" },
    }]);
  });

  it.each([["l11", "l11-pixels"], ["l11-pixels", "l11"]])("records the Google Ads result before delivery (%s then %s)", (first, second) => {
    const b = browserPage();
    b.loadPacks(first, second);
    expect(b.register.mock.calls.map(([lane]) => lane)).toEqual(["l11"]);
    const fbq = vi.fn();
    const gtag = vi.fn((operation: string, _name: string, payload: Values) => {
      if (operation === "event" && payload.transaction_id === "blocked") throw new Error("blocked");
    });
    Object.assign(b.win, { fbq, gtag });
    const transaction = { template: "{{v:tx}}", spans: { tx: { var: "ready:m_receipt" } } };
    b.boot({
      quote_started: [{ k: "page", c: "fb", e: "PageView" }, server("page-report")],
      purchase: [
        server("measurement", ["ready:m_google_conversion"]),
        { k: "ads", c: "gads", e: "purchase-label", r: { first_purchase_only: true },
          f: [{ n: "transaction_id", s: transaction }] },
      ],
    }, { fb: { pixel_ids: ["1", "2"] }, gads: { tag_id: "AW-123456" } });
    for (const [id, first] of [["ok", "first"], ["blocked", "first"], ["missing", "first"], ["repeat", "returning"], ["test", "first"]]) {
      if (id === "test") b.win[GLOBAL_TEST_TOKEN] = "test-link";
      b.emit("purchase", {
        transaction_id: id, receipt: id === "missing" ? "" : id, first_purchase: first, google_conversion: "sent",
      });
    }
    const expected = ["sent", "withheld_unknown", "withheld_unknown", "withheld_unknown", "withheld_unknown"];
    const [page, ...purchases] = b.posts();
    expect(page?.fb_fired).toEqual(["1", "2"]);
    expect(fbq.mock.calls.filter(([op]) => op === "trackSingle")).toEqual(["1", "2"].map(id =>
      ["trackSingle", id, "PageView", {}, { eventID: page!.envelope.event_id }]));
    expect(purchases.map(p => p.envelope.props.google_conversion)).toEqual(expected);
    expect(purchases.map(p => p.values["ready:m_google_conversion"])).toEqual(expected);
    expect(b.queued()).toEqual(b.posts());
    expect(gtag.mock.calls.filter(([op]) => op === "event").map(([, , p]) => p.transaction_id)).toEqual(["ok", "blocked"]);
  });

  it("beacons the withheld result if navigation interrupts a purchase before its pixel stage", async () => {
    const b = await browser();
    let release!: () => void;
    b.pack.setAccountRunner(() => new Promise<void>(resolve => { release = resolve; }));
    const pixel = vi.fn(() => []);
    b.pack.setPixelRunner(pixel);
    b.boot({ purchase: [
      { k: "account", c: "app" }, { k: "ads", c: "gads" }, server("measurement", ["ready:m_google_conversion"]),
    ] });
    b.emit("purchase", { transaction_id: "interrupted", google_conversion: "sent" });
    b.win.dispatchEvent(new Event("pagehide"));
    expect(JSON.parse(await b.beacon.mock.calls[0]![1].text())).toMatchObject({
      envelope: { props: { google_conversion: "withheld_unknown" } },
      values: { "ready:m_google_conversion": "withheld_unknown" },
    });
    release();
    await settle();
    expect(pixel).not.toHaveBeenCalled();
    expect(b.fetch).not.toHaveBeenCalled();
  });

  it("keeps failed and in-flight envelopes, retries on an unmapped moment and recovers after reload", async () => {
    const tab = storage();
    const b = await browser(tab);
    b.fetch.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: false });
    b.boot({ quote_started: [server("partner")] });
    b.emit("slide_changed", {});
    expect(b.fetch).toHaveBeenCalledTimes(1);
    await settle();
    const original = b.queued();
    expect(original).toEqual(b.posts());
    b.win[GLOBAL_TEST_TOKEN] = "fresh-header";
    b.emit("scroll_depth", {});
    await settle();
    expect(b.posts()).toEqual([...original, ...original]);
    expect(b.fetch.mock.calls[1]![1].headers["x-lg-test"]).toBe("fresh-header");
    expect(b.queued()).toEqual(original);
    const restored = await browser(tab);
    restored.boot({});
    await settle();
    expect(restored.posts()).toEqual(original);
    expect(restored.queued()).toEqual([]);
  });

  it("keeps newer navigation's queued bodies when an older keepalive request finishes", async () => {
    const tab = storage();
    const oldPage = await browser(tab);
    let acknowledge!: (res: { ok: boolean }) => void;
    oldPage.fetch.mockImplementation(() => new Promise(resolve => { acknowledge = resolve; }));
    oldPage.boot({ quote_started: [server("one")] });
    const nextPage = await browser(tab);
    nextPage.fetch.mockResolvedValue({ ok: false });
    nextPage.boot({ screen_seen: [server("two")] });
    nextPage.enter(1);
    await settle();
    expect(nextPage.queued().map(p => p.cells)).toEqual([["one"], ["two"]]);
    acknowledge({ ok: true });
    await settle();
    expect(nextPage.queued().map(p => p.cells)).toEqual([["two"]]);
    nextPage.emit("scroll_depth", { depth: 25 });
    expect(nextPage.posts().map(p => p.cells)).toEqual([["one"], ["two"], ["two"]]);
  });

  it("drops the oldest queued bodies at 50 and beacons even unacknowledged fetches", async () => {
    const b = await browser();
    b.fetch.mockImplementation(() => new Promise(() => {}));
    b.boot({ slide_changed: [server("partner")] });
    for (let index = 0; index < 52; index++) b.emit("slide_changed", { index });
    expect(b.fetch).toHaveBeenCalledTimes(52);
    expect(b.queued().map(p => p.envelope.props.index)).toEqual(Array.from({ length: 50 }, (_, i) => i + 2));
    b.win.dispatchEvent(new Event("pagehide"));
    expect(b.beacon).toHaveBeenCalledTimes(50);
    expect(b.beacon.mock.calls.every(([url]) => url === "/lg/dyn/events")).toBe(true);
    expect(JSON.parse(await b.beacon.mock.calls[0]![1].text())).toEqual(b.queued()[0]);
    expect(b.queued()).toHaveLength(50);
  });

  it("reads L12's token per transport and leaves the address bar and L12's storage alone", async () => {
    const b = await browser();
    const url = b.win.location.href + "?utm_source=example&lg_test=only-in-link#step";
    b.win.location = new URL(url);
    b.win.sessionStorage.setItem("lgd:test", "l12-only");
    b.win.localStorage.setItem("lg_dyn_vid", "l12-owned-id");
    b.fetch.mockResolvedValue({ ok: false });
    const pixel = vi.fn(() => []);
    b.pack.setPixelRunner(pixel);
    b.boot({ button_tapped: [server("report", ["ready:test_token", "ready:page_url"]), { c: "fb", k: "pixel" }] });
    b.emit("button_tapped", {});
    expect(pixel).toHaveBeenCalledTimes(1);
    expect(b.fetch.mock.calls[0]![1].headers).not.toHaveProperty("x-lg-test");
    await settle();
    b.win[DYN_READY_GLOBAL]!["ready:test_token"] = "from-ready";
    b.win[GLOBAL_TEST_TOKEN] = "from-global";
    b.emit("button_tapped", {});
    await settle();
    expect(b.fetch.mock.calls.slice(1).every(([, init]) => init.headers["x-lg-test"] === "from-global")).toBe(true);
    delete b.win[GLOBAL_TEST_TOKEN];
    b.emit("button_tapped", {});
    await settle();
    expect(b.fetch.mock.calls.at(-1)![1].headers["x-lg-test"]).toBe("from-ready");
    b.win[GLOBAL_TEST_TOKEN] = "at-hide";
    b.win.dispatchEvent(new Event("pagehide"));
    for (const [, blob] of b.beacon.mock.calls) expect(JSON.parse(await blob.text()).test_token).toBe("at-hide");
    expect(b.beacon).toHaveBeenCalledTimes(3);
    expect(b.win.location.href).toBe(url);
    expect(b.win.sessionStorage.getItem("lgd:test")).toBe("l12-only");
    expect(b.win.localStorage.entries).toEqual(new Map([["lg_dyn_vid", "l12-owned-id"]]));
    expect(JSON.stringify(b.queued())).not.toMatch(/only-in-link|from-global|from-ready|at-hide|test_token/);
    delete b.win[GLOBAL_TEST_TOKEN];
    delete b.win[DYN_READY_GLOBAL]!["ready:test_token"];
    b.win[DYN_READY_GLOBAL]!["ready:test_visit"] = true;
    b.emit("button_tapped", {});
    expect(pixel).toHaveBeenCalledTimes(1);
  });

  it("beacons a server envelope if navigation interrupts account preparation", async () => {
    const b = await browser();
    let release!: () => void;
    b.pack.setAccountRunner(() => new Promise<void>(resolve => { release = resolve; }));
    b.boot({ checkout_opened: [{ c: "app", k: "checkout" }, server("partner", ["ready:m_price"])] });
    b.emit("checkout_opened", { price: 0 });
    b.emit("screen_seen", { screen_id: "next" });
    b.win.dispatchEvent(new Event("pagehide"));
    expect(b.queued()).toMatchObject([{ values: { "ready:m_price": 0 }, cells: ["partner"] }]);
    expect(JSON.parse(await b.beacon.mock.calls[0]![1].text())).toEqual(b.queued()[0]);
    release();
    await settle();
    expect(b.fetch).not.toHaveBeenCalled();
  });

  it("emits screen identity, rounded dwell, depth crossings and named parts once per visit", async () => {
    const b = await browser();
    // Part seen ships in the pixel pack (parts.ts).
    const partsPath = "../src/public/leadgen/dynamic/l11/client/parts";
    b.pack.setPixelRunner(() => [], ((await import(partsPath)) as { watchParts: unknown }).watchParts);
    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    b.boot({ part_seen: [server("hero", [], { parts: ["hero"] }), server("goal", [], { parts: ["part-goal"] })] });
    b.enter(0);
    b.enter(0);
    expect(b.emit).toHaveBeenCalledWith("screen_seen", { screen_id: "welcome", screen_name: "welcome title", position: 1 });
    const observer = b.observers[0]!;
    const hero = b.doc.querySelector("[data-lg-dyn-id=hero]")!;
    expect(observer.options.threshold).toBe(0.3);
    expect([...observer.targets]).toEqual([b.doc.querySelector("[data-question-id=part-goal]"), hero]);
    const seen = (ratio: number) => observer.callback([{ target: hero, isIntersecting: true, intersectionRatio: ratio }]);
    seen(0.29); seen(0.3); seen(0.9);
    for (const top of [0, 99, 100, 300, 120, 400]) {
      b.root.scrollTop = top;
      b.win.dispatchEvent(new Event("scroll"));
    }
    clock.mockReturnValue(2600);
    b.leave(0, 1);
    expect(observer.targets.size).toBe(0);
    seen(1);
    expect(b.emit).toHaveBeenCalledWith("time_on_screen", { seconds: 2 });
    b.win.dispatchEvent(new Event("scroll"));
    b.enter(0);
    b.root.scrollTop = 100;
    b.win.dispatchEvent(new Event("scroll"));
    b.observers[1]!.callback([{ target: hero, intersectionRatio: 0.5, isIntersecting: true }]);
    expect(b.emit.mock.calls.filter(([m]) => m === "scroll_depth").map(([, p]) => p.depth)).toEqual([25, 50, 75, 100, 25]);
    expect(b.emit.mock.calls.filter(([m]) => m === "screen_seen")).toHaveLength(2);
    expect(b.posts().map(p => p.cells)).toEqual([["hero"], ["hero"]]);
  });

  it("emits first-answer labels, committed valid emails and one forward completion after the last question", async () => {
    const b = await browser();
    const clock = vi.spyOn(Date, "now").mockReturnValue(1200);
    b.boot({ email_given: [server("email-part", [], { parts: ["part-email"] }), server("different-part", [], { parts: ["part-goal"] })] });
    b.enter(0);
    b.answer("goal", []);
    expect(b.emit.mock.lastCall?.[1].first_answer).toBe(false);
    b.answer("goal", [1, 0]);
    expect(b.emit).toHaveBeenLastCalledWith("answer", {
      question_key: "goal", answer: [1, 0], answer_words: "Run, Walk", position: 1, first_answer: true,
    });
    const email = b.doc.getElementById("email")!;
    email.value = "unfinished@";
    email.fire("change");
    email.value = "walk@example.com";
    email.fire("input");
    b.answer("email", email.value);
    expect(b.emit.mock.calls.filter(([m]) => m === "email_given")).toHaveLength(0);
    email.fire("change");
    expect(b.emit).toHaveBeenLastCalledWith("email_given", { email: email.value });
    expect(b.posts().map(p => p.cells)).toEqual([["email-part"]]);
    b.leave(0, 1);
    b.enter(1);
    b.hooks.answer("goal", 0);
    expect(b.emit.mock.lastCall?.[1]).toMatchObject({ answer_words: "Maintain", position: 2 });
    const secret = b.doc.getElementById("secret")!;
    secret.value = "private@example.com";
    secret.fire("change");
    b.answer("confirmation", secret.value);
    b.hooks.beforeNext();
    expect(b.emit).toHaveBeenLastCalledWith("answer", {
      question_key: "confirmation", answer: "", answer_words: "", position: 2, first_answer: false,
    });
    b.leave(1, 0);
    b.enter(0);
    expect(b.emit.mock.calls.filter(([m]) => m === "quote_completed")).toHaveLength(0);
    b.leave(0, 1);
    b.enter(1);
    Object.assign(b.answers, { field_cleared: " ", field_deselected: [], field_other_goal: 0 });
    clock.mockReturnValue(4200);
    b.leave(1, 2);
    b.enter(2);
    b.leave(2, 1);
    b.enter(1);
    b.leave(1, 2);
    expect(b.emit.mock.calls.filter(([m]) => m === "quote_completed")).toEqual([
      ["quote_completed", { total_answered: 4, total_time_ms: 3000 }],
    ]);
    expect(b.emit.mock.calls.filter(([m]) => m === "email_given")).toHaveLength(1);
  });
});
