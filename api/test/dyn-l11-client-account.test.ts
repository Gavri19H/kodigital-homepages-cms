import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectedCell, PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { ACTION_SECRET } from "../src/public/leadgen/dynamic/l2/shared/secret-rules";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import type { AdIds } from "../src/public/leadgen/dynamic/shared/attribution";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { miniDocument } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Field = NonNullable<ProjectedCell["f"]>[number];
type Op = NonNullable<ProjectedCell["op"]>;
type Context = {
  plan: PublicConnectorsPlan; props: Fields; values(ref: string): unknown; quotePublicId: string;
  answers(): Fields; emit(moment: DynMoment, props: Fields): void;
};
type Run = (cell: ProjectedCell, ctx: Context) => Promise<void>;
interface FetchOptions {
  method: string; body: string; headers: Record<string, string>; signal: AbortSignal;
  mode: string; credentials: string; redirect: string;
}

const base = "https://account.example/app";
const quote = "q_account";
const key = "lg-dyn-acct:" + quote;
const submittedEmail = "visitor@example.com";
const account = { email: "canonical@example.com", userId: "user-1", accessToken: "fixture-access", isReturning: false };
const refreshToken = "fixture-refresh";
const passwordRef = "answer:chosen-code";
const internalField = "field_739";
const config = { quote_id: quote, sections: [{ components: [{ type: "QuestionGrid", children: [
  { type: "FreeTextQuestion", question_key: "chosen-code", internal_field: internalField, dyn: { hidden_typing: { secret: true } } },
] }] }] };
const first = { at: "2026-01-01", source: "first", click_ids: {}, utm: { utm_source: "first", utm_campaign: "one" } };
const ads: AdIds = { first, latest: { ...first, utm: { utm_source: "latest" } }, fbp: "browser-id", fbc: "click-id" };

const pick = (n: string, ref: string, t?: Field["t"]): Field => ({
  n, s: { template: "{{v:a}}", spans: { a: { var: ref } } }, t,
});
const fixed = (n: string, value: string | boolean | number): Field => ({ n, s: { const: value } });
const cell = (op: Op, f: Field[] = [], r?: ProjectedCell["r"]): ProjectedCell => ({ k: op, c: "app", op, f, r });
const registration = cell("register", [pick("email", "ready:m_email", ["trim", "lower"])]);
const setPassword = cell("set_password", [pick("password", passwordRef), pick("firstName", "answer:given-name")]);
const response = (status: number, data: unknown = { success: true }) => new Response(JSON.stringify(data), { status });
function registered(id: "id" | "_id" = "id", isReturning = false) {
  return response(200, { success: true, data: { user: {
    [id]: account.userId, email: account.email, password: "ignored-response-field",
  }, accessToken: account.accessToken, refreshToken, isReturningUser: isReturning } });
}

function storage() {
  const entries = new Map<string, string>();
  return {
    getItem: (k: string) => entries.get(k) ?? null, removeItem: (k: string) => entries.delete(k),
    setItem: vi.fn((k: string, value: string) => { entries.set(k, value); }),
  };
}
class Browser extends EventTarget {
  sessionStorage = storage();
  localStorage = storage();
  location = new URL("https://quote.example/start");
  [GLOBAL_ACCOUNT]?: typeof account;
  [DYN_READY_GLOBAL]: Fields = {};
  [DYN_ADS_GLOBAL]?: AdIds;
}

async function page() {
  vi.resetModules();
  const win = new Browser();
  const doc = miniDocument('<script type="application/json" id="lg-config"></script>');
  doc.getElementById("lg-config")!.textContent = JSON.stringify(config);
  const fetch = vi.fn(async (_url: string, _init: FetchOptions) => response(200));
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("fetch", fetch);
  const changes = vi.fn((event: Event) => ({
    detail: (event as CustomEvent).detail, ready: { ...win[DYN_READY_GLOBAL] },
  }));
  win.addEventListener(EVENT_DYN_VARS, changes);
  const vars: Fields = { "ready:m_email": "  VISITOR@Example.COM  ", "answer:given-name": "Jo" };
  const answers: Fields = {};
  const ctx = {
    plan: { app: { base_url: base + "/" }, m: {} } as PublicConnectorsPlan, quotePublicId: quote,
    props: {} as Fields, values: vi.fn((ref: string) => vars[ref] ?? win[DYN_READY_GLOBAL][ref]),
    answers: vi.fn(() => answers), emit: vi.fn<Context["emit"]>(),
  };
  // The Worker typecheck uses its own standard library. The source module is
  // typechecked with the DOM library by tsconfig.runtime.json.
  const modulePath = "../src/public/leadgen/dynamic/l11/client/account";
  const { runAccountCell }: { runAccountCell: Run } = await import(modulePath);
  const run = (entry: ProjectedCell, props = ctx.props) => runAccountCell(entry, { ...ctx, props });
  const seedSession = () => {
    win[GLOBAL_ACCOUNT] = { ...account };
    win.sessionStorage.setItem(key, JSON.stringify({ ...account, refreshToken }));
  };
  const calls = () => fetch.mock.calls.map(([url, options]) => ({
    url, ...options, body: JSON.parse(options.body), auth: options.headers.Authorization,
  }));
  return { win, doc, fetch, changes, vars, answers, ctx, run, seedSession, calls };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("L11 browser app-account actions", () => {
  // S0-0193: the page address and "Came from" without personal parameters.
  it.each([
    ["?fbclid=x&email=pat%40example.com&utm_source=y#phone=555", "?fbclid=x&utm_source=y"],
    ["?utm_source=News%20Letter&plan_name=Gold&a=&&c#top", "?utm_source=News%20Letter&plan_name=Gold&a=&&c#top"],
  ])("sends %s as %s", async (from, to) => {
    const b = await page(), site = "https://quote.example/start";
    b.win.location = new URL(site + from);
    Object.defineProperty(b.doc, "referrer", { value: site + from });
    Object.assign(b.vars, { "ready:page_url": site + from, "ready:referrer": site + from });
    b.fetch.mockResolvedValueOnce(registered());
    await b.run(cell("register", [...registration.f!, { n: "page", s: { event: "page_url" } }, { n: "came", s: { event: "referrer" } },
      pick("ready_page", "ready:page_url"), pick("ready_came", "ready:referrer")]));
    expect(b.calls()[0]!.body).toMatchObject({ page: site + to, came: site + to, ready_page: site + to, ready_came: site + to });
  });

  it.each(["id", "_id"] as const)("publishes the register reply using user.%s and saves only the quote's session credentials and identity", async id => {
    const b = await page();
    const returning = id === "_id";
    b.fetch.mockResolvedValueOnce(registered(id, returning));
    await b.run(cell("register", [...registration.f!, fixed("referralCode", "walk")]));
    expect(b.calls()).toHaveLength(1);
    expect(b.calls()[0]).toMatchObject({
      url: base + "/auth/register", body: { name: "", email: submittedEmail, referralCode: "walk" },
      method: "POST", mode: "cors", credentials: "omit", headers: { "Content-Type": "application/json" },
    });
    expect(b.calls()[0]!.body).toEqual({ name: "", email: submittedEmail, referralCode: "walk" });
    expect(b.calls()[0]!.auth).toBeUndefined();
    const identity = { ...account, isReturning: returning };
    expect(b.win[GLOBAL_ACCOUNT]).toEqual(identity);
    expect(b.win.sessionStorage.setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(b.win.sessionStorage.getItem(key)!)).toEqual({ ...identity, refreshToken });
    expect(b.win.localStorage.setItem).not.toHaveBeenCalled();
    const ready = { "ready:account_email": account.email, "ready:app_user_id": account.userId, "ready:already_customer": returning };
    expect(b.changes.mock.results.map(r => r.value)).toEqual([{ detail: { ids: Object.keys(ready) }, ready }]);
    expect(b.ctx.answers).not.toHaveBeenCalled();
    expect(b.ctx.emit).not.toHaveBeenCalled();
  });

  it("requires the mapped email and prerequisites, and sends an ordinary registration password only when explicitly mapped", async () => {
    const b = await page();
    await b.run(cell("register", [fixed("name", "No email")]), { email: submittedEmail });
    await b.run(cell("register", [fixed("email", " ")]));
    await b.run(cell("register", registration.f, { require: ["referralCode"] }));
    expect(b.fetch).not.toHaveBeenCalled();
    b.fetch.mockResolvedValueOnce(registered());
    await b.run(cell("register", [...registration.f!, fixed("name", "Jo"), fixed("password", "mapped-at-registration")]));
    expect(b.calls()[0]!.body).toEqual({ name: "Jo", email: submittedEmail, password: "mapped-at-registration" });
    expect(b.ctx.answers).not.toHaveBeenCalled();
    expect(b.win.sessionStorage.getItem(key)).not.toMatch(/password|mapped-at-registration/);
  });

  it("retains the account on the page and can save its profile when session storage is unavailable", async () => {
    const b = await page();
    b.win.sessionStorage.setItem.mockImplementation(() => { throw new Error("storage denied"); });
    b.fetch.mockResolvedValueOnce(registered());
    await b.run(registration);
    await b.run(cell("profile", [pick("email", "ready:account_email")]));
    expect(b.win[GLOBAL_ACCOUNT]).toEqual(account);
    expect(b.calls()[1]).toMatchObject({ url: base + "/users/profile", auth: "Bearer " + account.accessToken, body: { email: account.email } });
    expect(b.win.localStorage.setItem).not.toHaveBeenCalled();
  });

  it.each([
    [409, undefined, true], [401, "reset_password", true], [409, "none", false],
  ] as const)("publishes an existing account on HTTP %i and honors the %s reset rule", async (status, on_existing, reset) => {
    const b = await page();
    b.seedSession();
    b.fetch.mockResolvedValueOnce(response(status));
    await b.run(cell("register", registration.f, { on_existing }));
    await b.run(cell("profile", [fixed("firstName", "New visitor")]));
    const calls = b.calls();
    expect(calls.map(c => c.url)).toEqual((reset ? ["/auth/register", "/auth/forgot-password"] : ["/auth/register"]).map(p => base + p));
    if (reset) {
      expect(calls[1]!.body).toEqual({ email: submittedEmail });
      expect(calls[1]!.auth).toBeUndefined();
    }
    expect(b.win[GLOBAL_ACCOUNT]).toBeUndefined();
    expect(b.win.sessionStorage.getItem(key)).toBeNull();
    expect(b.win[DYN_READY_GLOBAL]["ready:already_customer"]).toBe(true);
    expect(b.changes.mock.lastCall?.[0]).toMatchObject({ detail: { ids: ["ready:already_customer"] } });
  });

  it.each(["carrier", "ready"])("saves typed answer picks, first-touch UTMs and Meta IDs from the L12 %s", async source => {
    const b = await page();
    b.seedSession();
    b.win[DYN_READY_GLOBAL]["ready:ad_ids"] = source === "ready" ? ads : { first: ads.latest };
    if (source === "carrier") b.win[DYN_ADS_GLOBAL] = ads;
    Object.assign(b.vars, { "answer:years": 0, "answer:barriers": ["weather", "work"], "answer:active": false });
    await b.run(cell("profile", [
      pick("age", "answer:years"), pick("physicalBarriers", "answer:barriers"), pick("active", "answer:active"),
      { n: "note", s: { template: "Hello {{v:n}}", spans: { n: { var: "answer:given-name" } } } },
      pick("unanswered", "answer:other"),
    ], { require: ["age", "active"] }));
    expect(b.calls()).toHaveLength(1);
    expect(b.calls()[0]).toMatchObject({ url: base + "/users/profile", method: "PUT", auth: "Bearer " + account.accessToken });
    expect(b.calls()[0]!.body).toEqual({ age: 0, active: false, physicalBarriers: ["weather", "work"], note: "Hello Jo",
      utm_source: "first", utm_campaign: "one", metaFbp: ads.fbp, metaFbc: ads.fbc });
    expect(b.ctx.answers).not.toHaveBeenCalled();
  });

  it("retries the same profile at 500 ms and 1500 ms, then resolves after the third failure", async () => {
    const b = await page();
    b.seedSession();
    vi.useFakeTimers();
    b.fetch.mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(response(503))
      .mockResolvedValueOnce(response(200, { success: false }));
    const saving = b.run(cell("profile", [pick("firstName", "answer:given-name")]));
    await vi.advanceTimersByTimeAsync(499);
    expect(b.fetch).toHaveBeenCalledTimes(1);
    b.vars["answer:given-name"] = "Changed";
    await vi.advanceTimersByTimeAsync(1);
    expect(b.fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1499);
    expect(b.fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await saving;
    expect(b.calls().map(c => c.body)).toEqual(Array(3).fill({ firstName: "Jo" }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refreshes a restored account once on 401, updates L10's carrier, and retries with the new bearer", async () => {
    const b = await page();
    b.seedSession();
    b.fetch.mockResolvedValueOnce(response(401)).mockResolvedValueOnce(response(200, { data: { accessToken: "new-access" } }));
    await b.run(cell("profile", [fixed("goal", 0)]));
    expect(b.calls().map(c => [c.method, c.url, c.body, c.auth])).toEqual([
      ["PUT", base + "/users/profile", { goal: 0 }, "Bearer " + account.accessToken],
      ["POST", base + "/auth/refresh", { refreshToken }, undefined],
      ["PUT", base + "/users/profile", { goal: 0 }, "Bearer new-access"],
    ]);
    expect(b.win[GLOBAL_ACCOUNT]).toEqual({ ...account, accessToken: "new-access" });
    expect(JSON.parse(b.win.sessionStorage.getItem(key)!)).toEqual({ ...account, accessToken: "new-access", refreshToken });
    expect(JSON.stringify(b.win[DYN_READY_GLOBAL])).not.toContain("new-access");
    expect(b.calls().every(c => c.mode === "cors" && c.credentials === "omit")).toBe(true);
  });

  it("stops on a second 401 and never refreshes against another account's session", async () => {
    const b = await page();
    b.seedSession();
    b.fetch.mockResolvedValueOnce(response(401)).mockResolvedValueOnce(response(200, { data: { accessToken: "new" } }))
      .mockResolvedValueOnce(response(401));
    await b.run(cell("profile"));
    expect(b.fetch).toHaveBeenCalledTimes(3);
    b.win[GLOBAL_ACCOUNT] = { ...account, userId: "a-different-user" };
    b.fetch.mockResolvedValueOnce(response(401));
    await b.run(cell("profile"));
    expect(b.calls().slice(3).map(c => c.url)).toEqual([base + "/users/profile"]);
  });

  it("claims checkout once per account per page, including concurrent cells, and omits an unknown visit", async () => {
    const b = await page();
    b.seedSession();
    b.win[DYN_ADS_GLOBAL] = ads;
    const checkout = cell("checkout_opened", [fixed("ignored", true)]);
    await Promise.all([b.run(checkout), b.run(checkout)]);
    const firstAccount = b.win[GLOBAL_ACCOUNT];
    b.win[GLOBAL_ACCOUNT] = { ...account, userId: "second-account" };
    delete b.win[DYN_ADS_GLOBAL];
    await b.run(checkout);
    b.win[GLOBAL_ACCOUNT] = firstAccount;
    await b.run(checkout);
    expect(b.calls().map(c => c.body)).toEqual([{ visit: first.utm }, {}]);
    expect(b.calls().every(c => c.url === base + "/users/checkout-opened" && c.method === "POST" && c.auth)).toBe(true);
    const nextPage = await page();
    nextPage.seedSession();
    await nextPage.run(cell("checkout_opened", [fixed("visit.utm_medium", "email")]));
    expect(nextPage.calls().map(c => c.body)).toEqual([{ visit: { utm_medium: "email" } }]);
  });

  it("reads the picked question's internal field at submit time and confines its typed value to the profile PUT", async () => {
    const b = await page();
    const typed = "synthetic-private-value";
    b.answers[internalField] = "before-submit";
    b.answers["chosen-code"] = "wrong-storage-key";
    b.fetch.mockResolvedValueOnce(registered());
    await b.run(registration);
    await b.run(cell("profile", [pick("firstName", "answer:given-name")]));
    await b.run(cell("checkout_opened"));
    expect(b.ctx.answers).not.toHaveBeenCalled();
    b.answers[internalField] = typed;
    let finish!: (r: Response) => void;
    b.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const setting = b.run(setPassword);
    await settle();
    expect(b.ctx.emit).not.toHaveBeenCalled();
    expect(b.ctx.answers).toHaveBeenCalledTimes(1);
    expect(b.ctx.values).not.toHaveBeenCalledWith(passwordRef);
    finish(response(200));
    await setting;
    const calls = b.calls();
    expect(calls).toHaveLength(4);
    expect(calls[3]).toMatchObject({ method: "PUT", url: base + "/users/profile", redirect: "error", auth: "Bearer " + account.accessToken });
    expect(calls[3]!.body).toEqual({ firstName: "Jo", password: typed });
    expect(b.ctx.emit).toHaveBeenCalledExactlyOnceWith("account_made", { email: account.email, first_name: "Jo" });
    delete calls[3]!.body.password;
    expect(JSON.stringify([calls, b.win.sessionStorage.setItem.mock.calls, b.win.localStorage.setItem.mock.calls,
      b.ctx.emit.mock.calls, b.changes.mock.results, b.win[GLOBAL_ACCOUNT], b.win[DYN_READY_GLOBAL]])).not.toContain(typed);
  });

  it("reads a hidden-typing answer only through the secret action and only for the password PUT", async () => {
    const b = await page();
    const typed = "hidden-typing-private";
    const asked: string[] = [];
    Object.assign(b.win, { __LG_DYN__: { actions: { [ACTION_SECRET]: (arg: { ref: string; use(value?: string): void }) => {
      asked.push(arg.ref);
      arg.use(arg.ref === passwordRef ? typed : undefined);
    } } } });
    b.seedSession();
    await b.run(cell("profile", [pick("firstName", "answer:given-name"), pick("note", passwordRef)]));
    await b.run(setPassword);
    expect(asked).toEqual([passwordRef]);
    expect(b.ctx.answers).not.toHaveBeenCalled();
    const calls = b.calls();
    expect(calls.map(c => [c.method, c.url])).toEqual([["PUT", base + "/users/profile"], ["PUT", base + "/users/profile"]]);
    expect(calls[0]!.body).toEqual({ firstName: "Jo" });
    expect(calls[1]!.body).toEqual({ firstName: "Jo", password: typed });
    expect(b.ctx.emit).toHaveBeenCalledExactlyOnceWith("account_made", { email: account.email, first_name: "Jo" });
    delete calls[1]!.body.password;
    expect(JSON.stringify([calls, b.win.sessionStorage.setItem.mock.calls, b.ctx.emit.mock.calls,
      b.changes.mock.results, b.win[DYN_READY_GLOBAL]])).not.toContain(typed);
  });

  it("skips absent password mappings and emits no account_made for HTTP or application-level failure", async () => {
    const b = await page();
    b.answers["chosen-code"] = "wrong-field";
    b.seedSession();
    await b.run(setPassword);
    await b.run(cell("set_password", [pick("password", "answer:missing")]));
    expect(b.fetch).not.toHaveBeenCalled();
    b.answers[internalField] = "private-fixture";
    b.fetch.mockResolvedValueOnce(response(403)).mockResolvedValueOnce(response(200, { success: false }))
      .mockResolvedValueOnce(response(200, { error: "rejected" }));
    await b.run(setPassword);
    await b.run(setPassword);
    await b.run(setPassword);
    expect(b.fetch).toHaveBeenCalledTimes(3);
    expect(b.ctx.emit).not.toHaveBeenCalled();
  });

  // Drive finding 2026-12-08: the service took about 7 s and an 8 s abort lost every new account.
  // contract B14, L9a-04
  it("keeps the account when a slow registration answers within its 15-second deadline", async () => {
    const b = await page();
    vi.useFakeTimers();
    let answer!: (reply: Response) => void;
    b.fetch.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    const registering = b.run(registration);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(b.calls()[0]!.signal.aborted).toBe(false);
    answer(registered());
    await registering;
    expect(vi.getTimerCount()).toBe(0);
    expect(b.win[GLOBAL_ACCOUNT]).toEqual(account);
    expect(b.ctx.emit).not.toHaveBeenCalled();
  });

  it("keeps an overlapping email moment's profile tied to its own registration", async () => {
    const b = await page();
    let finish!: (r: Response) => void;
    b.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const earlier = { email: "first@example.com" };
    const slow = b.run(cell("register", [fixed("email", earlier.email)]), earlier);
    const staleProfile = b.run(cell("profile", [fixed("firstName", "First")]), earlier);
    await settle();
    expect(b.calls().map(c => c.url)).toEqual([base + "/auth/register"]);
    b.fetch.mockResolvedValueOnce(registered());
    const later = { email: submittedEmail };
    await b.run(registration, later);
    await b.run(cell("profile", [fixed("firstName", "Second")]), later);
    finish(response(200, { data: { user: { id: "stale", email: earlier.email }, accessToken: "stale-token" } }));
    await Promise.all([slow, staleProfile]);
    expect(b.calls().filter(c => c.method === "PUT").map(c => c.body)).toEqual([{ firstName: "Second" }]);
    expect(b.win[GLOBAL_ACCOUNT]).toEqual(account);
    expect(JSON.parse(b.win.sessionStorage.getItem(key)!)).toEqual({ ...account, refreshToken });
  });

  it.each([["l11", "l11-account"], ["l11-account", "l11"]])("registers before profile and delivers safe replies with deferred %s then %s", async (firstPack, secondPack) => {
    const b = await page();
    const typed = "in-memory-only";
    b.answers[internalField] = typed;
    let boot!: (engine: unknown) => void;
    b.ctx.emit.mockImplementation((name, detail) => { b.win.dispatchEvent(new CustomEvent(name, { detail })); });
    b.ctx.values.mockImplementation(ref => b.win[DYN_READY_GLOBAL][ref] ?? b.vars[ref]);
    Object.assign(b.win, { __LG_DYN__: {
      register: (_name: string, hooks: { boot: typeof boot }) => { boot = hooks.boot; },
      emit: b.ctx.emit, vars: b.ctx.values, actions: {},
    } });
    Object.assign(b.doc, { referrer: "", cookie: "" });
    const globals = { window: b.win, document: b.doc, fetch: b.fetch, crypto: { randomUUID }, AbortController,
      CustomEvent, setTimeout, clearTimeout };
    for (const name of [firstPack, secondPack]) runInNewContext(LG_DYN_PACKS[name]!.js, globals);
    const plan: PublicConnectorsPlan = { app: { base_url: base }, m: {
      email_given: [registration, cell("profile", [pick("email", "ready:account_email")]),
        { k: "contact", c: "s", v: ["ready:app_user_id", "ready:already_customer"] }],
      button_tapped: [setPassword],
      account_made: [cell("profile", [fixed("firstName", "Jo")]), { ...setPassword, k: "also-on-account-made" },
        { k: "created", c: "s", v: [passwordRef] }],
    } };
    boot({ config: { ...config, funnel_variant_id: "fv_account", dyn: { quote: { connectors: plan } } },
      answers: b.ctx.answers, current: () => 0, sectionEl: () => null });
    b.fetch.mockImplementation(async url => {
      if (url === "/lg/dyn/events") return response(202, { accepted: 1 });
      if (url === base + "/auth/register") return registered();
      if (url === base + "/users/profile") return response(200);
      throw new Error("Unexpected request " + url);
    });
    b.ctx.emit("email_given", { email: submittedEmail });
    await settle();
    // contract B6, L9b-05 (updated by L9b-INT1)
    // Walk 6620ff0 controller.ts:1495,1525–1526 and analytics.ts:1754 send the lead while sign-up is pending.
    const emailCalls = b.calls();
    expect(emailCalls.map(c => [c.method, c.url])).toEqual([
      ["POST", "/lg/dyn/events"], ["POST", base + "/auth/register"], ["PUT", base + "/users/profile"],
    ]);
    expect(emailCalls[0]!.body).toMatchObject({ cells: ["contact"], envelope: { moment: "email_given", props: { email: submittedEmail } } });
    expect(emailCalls[0]!.body.values).toEqual({});
    expect(emailCalls[2]!.body).toEqual({ email: account.email });

    b.ctx.emit("button_tapped", {});
    await settle();
    expect(b.calls().slice(3).map(c => c.url)).toEqual([base + "/users/profile", base + "/users/profile", "/lg/dyn/events"]);
    expect(b.calls()[3]!.body.password).toBe(typed);
    expect(b.calls()[4]!.body).toEqual({ firstName: "Jo" });
    expect(b.calls()[5]!.body.cells).toEqual(["created"]);
    expect(b.calls()[5]!.body.envelope.props).toEqual({ email: account.email, first_name: "Jo" });
    expect(b.calls()[5]!.body.values).toEqual({});
    expect(b.ctx.emit.mock.calls.filter(([name]) => name === "account_made")).toHaveLength(1);
    expect(JSON.stringify([b.win.sessionStorage.setItem.mock.calls, b.win.localStorage.setItem.mock.calls,
      b.ctx.emit.mock.calls, b.calls().filter((_, i) => i !== 3)])).not.toContain(typed);
  });
});
