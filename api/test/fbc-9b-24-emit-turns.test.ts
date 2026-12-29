import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Provider = "paypro" | "stripe";
type Post = EventContext & { cells: string[]; fb_fired: string[] };
const dynamic = "../src/public/leadgen/dynamic/";
const appBase = "https://fixture.test/app";
const email = "member@example.test";
const hosted = "https://store.payproglobal.com/checkout";
const product = { id: "lgpi_week", key: "week", name: "One week" };
const packUrl = (name: string) => "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-" + name]!.file;
const flush = () => vi.advanceTimersByTimeAsync(0);

function walkArea(withAccount: boolean): ConnectorsArea {
  const connectors: Connector[] = [
    { id: "amp", name: "Amplitude", preset: "amplitude", kind: "web", web: PRESETS.amplitude.defaults },
    { id: "ga4", name: "GA4", preset: "ga4_server", kind: "web", web: { ...PRESETS.ga4_server.defaults, url: "https://ga.test/g/collect" } },
  ];
  if (withAccount) connectors.push(
    { id: "app", name: "Account", preset: "app_account", kind: "app_account", app_account: { base_url: appBase } },
    { id: "fb", name: "Facebook", preset: "facebook_server", kind: "facebook", facebook: { ...PRESETS.facebook_server.facebook!, pixel_ids: ["12345"] } },
    { id: "loops", name: "Loops", preset: "loops", kind: "web", web: PRESETS.loops.defaults },
  );
  const plan = DYN_MOMENTS.map(moment => ({ moment, cells: connectors.flatMap(connector => {
    if (connector.kind !== "app_account" && !["account_made", "payment_info_added", "payment_form_failed", "payment_retried"].includes(moment)) return [];
    return (PRESETS[connector.preset!].defaultCells[moment] ?? []).map(cell => ({
      ...cell, connector_id: connector.id, key: connector.id + "-" + (cell.op || cell.event),
    }));
  }) })).filter(row => row.cells.length);
  return { v: 1, connectors, plan, secret_answers: ["password"] };
}

async function partnerRequests(area: ConnectorsArea, post: Post) {
  const row = area.plan.find(row => row.moment === post.envelope.moment)!;
  return Object.fromEntries(await Promise.all(post.cells.map(async key => {
    const cell = row.cells.find(cell => cell.key === key)!;
    const connector = area.connectors.find(connector => connector.id === cell.connector_id)!;
    const built = await buildCellRequests(connector, cell, post, PRESETS[connector.preset!]);
    expect(built).toHaveLength(1);
    return [key, built[0]!] as const;
  })));
}

function accountForm(area: ConnectorsArea) {
  const pages: LeadgenComponentNode[][] = [
    [{ type: "ContinueButton", question_id: "choose-plan" }],
    [{ type: "FreeTextQuestion", question_id: "private-input", question_key: "password", internal_field: "pass", answer_type: "string",
      props: { dyn: { hidden_typing: { min_length: 8 }, secret: true } } },
    { type: "ContinueButton", question_id: "save-account", props: { label: "Save account" } }],
    [{ type: "ContinueButton", question_id: "continue-elsewhere" }],
    [],
  ];
  const resolved = makeResolved(pages.map(() => ({ public_id: mintPublicId("section"), content_version: 1 })));
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.ga4_measurement_id = "G-FIXTURE";
  resolved.dyn = { quote: { connectors: projectConnectorsArea(area)! } };
  const design = getFunnelDesign("default");
  const markup = resolved.sections.map(({ section }, i) => {
    section.content_json = JSON.stringify({ components: pages[i] });
    section.continue_mode = "button";
    return '<section data-lg-section data-lg-index="' + i + '" data-lg-section-id="' + section.public_id + '"' +
      (i ? ' hidden' : '') + '>' + renderSectionComponents(pages[i]!, design) + '</section>';
  }).join("");
  return { config: buildPublicConfig(resolved, design), markup: '<main id="lg-funnel-root">' + markup + '<button data-lg-back>Back</button></main>' };
}

class PageNode extends MiniNode {
  override get id() { return super.id; }
  override set id(value: string) { this.setAttribute("id", value); }
  get isConnected() { return !!this.closest("body"); }
  get dataset() { return { lgDynId: this.getAttribute("data-lg-dyn-id") }; }
  override remove() { this.parentNode?.removeChild(this); }
}

function storage() {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    key: (i: number) => [...entries.keys()][i] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
}

interface PageRuntime {
  c(hook: string, ...args: unknown[]): void;
  vars(ref: string): unknown;
  loadPack(url: string): Promise<void>;
}

async function openPage(provider: Provider, options: {
  delivery?: "iframe" | "redirect"; blockedPack?: Provider; rejectMint?: boolean; saveOk?: boolean | (() => boolean);
} = {}) {
  vi.resetModules();
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const area = walkArea(options.saveOk !== undefined);
  const form = options.saveOk !== undefined ? accountForm(area) : undefined;
  const doc = Object.assign(miniDocument('<html><head></head><body><script id="lg-config"></script>' + (form?.markup ?? "") + '</body></html>'),
    { cookie: "", referrer: "", readyState: "loading" });
  const trace: string[] = [];
  doc.createElement = tag => {
    if (tag === "iframe") trace.push("iframe");
    return new PageNode(tag);
  };
  const host = doc.body!.appendChild(doc.createElement("div"));
  host.setAttribute("data-lg-dyn-id", "checkout");
  const location = Object.assign(new URL("https://quote.test/start"), { assign: vi.fn() });
  const ready: Fields = {};
  const win = Object.assign(new EventTarget(), { location, sessionStorage: storage(), localStorage: storage(), setTimeout, clearTimeout,
    [DYN_READY_GLOBAL]: ready, [GLOBAL_ACCOUNT]: { userId: "member", email, accessToken: "fixture-token" }, fbq: vi.fn() });
  const moments: { name: DynMoment; props: Fields }[] = [];
  const posts: Post[] = [];
  const mints: Fields[] = [];
  const requests: { url: string; method: string; body: Fields }[] = [];
  for (const name of DYN_MOMENTS) win.addEventListener(name, event => {
    moments.push({ name, props: (event as CustomEvent<Fields>).detail });
    trace.push(name);
  });
  location.assign.mockImplementation(() => trace.push("redirect"));
  vi.stubGlobal("window", win);
  vi.stubGlobal("sessionStorage", win.sessionStorage);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push({ url, method: init.method!, body });
    switch (url) {
      case "/lg/dyn/events":
        posts.push(body);
        return new Response(null, { status: 204 });
      case "/lg/dyn/pay/prepare":
        return Response.json({ provider, identity: "app_account", productKind: "subscription", productName: product.name,
          appPlanId: "app-week", planType: "weekly", amountCents: 1450, currency: "usd", wallets: { apple_pay: false, google_pay: false },
          stripePackUrl: packUrl("stripe"), publishableKey: "pk_test_fixture", payproPackUrl: packUrl("paypro") },
        { headers: { "X-Lg-Checkout-Pack": packUrl("checkout"), "X-Lg-Form-Pack": packUrl("form") } });
      case "/lg/dyn/pay/paypro/mint":
        mints.push(body);
        trace.push("mint");
        if (options.rejectMint) return Response.json({ error: { code: "PAYPRO_PENDING" } }, { status: 409 });
        return Response.json({ checkoutUrl: hosted, delivery: options.delivery ?? "redirect", attemptId: body.attempt_id });
      case "/lg/dyn/pay/paypro/technical-failure": return Response.json({ accepted: true }, { status: 202 });
      case appBase + "/users/profile": return Response.json({ success: typeof options.saveOk === "function" ? options.saveOk() : options.saveOk });
      default: throw new Error("Unexpected fixture request " + url);
    }
  });
  const offer = { id: "lgpo_plan" };
  const source = { offer: offer.id };
  const checkout = { type: "Checkout", dyn_id: "checkout", props: { source } };
  const sections = [{ section_public_id: "paywall", components: [checkout] }];
  const config = form?.config ?? { quote_id: "quote", funnel_variant_id: "variant", variant_label: "A", ga4_measurement_id: "G-FIXTURE",
    sections, dyn: { quote: { connectors: projectConnectorsArea(area)! } } };
  doc.getElementById("lg-config")!.textContent = JSON.stringify(config);
  await import(dynamic + "client/registry");
  const runtime = (win as typeof win & { __LG_DYN__: PageRuntime }).__LG_DYN__;
  runtime.vars = ref => ref === "answer:email" ? email : ready[ref];
  runtime.loadPack = async url => {
    const name = ["checkout", "form", "stripe", "paypro"].find(name => url === packUrl(name));
    if (!name || name === options.blockedPack) throw new Error("Blocked fixture pack " + url);
    await import(dynamic + "l10/client/pack-" + name);
  };
  await import(dynamic + "l10/client/pack");
  await import(dynamic + "l11/client/pack");
  const engine = { config, current: () => 0, sectionEl: () => null, answers: () => ({}) };
  if (form) {
    vi.stubGlobal("location", location);
    vi.stubGlobal("addEventListener", win.addEventListener.bind(win));
    vi.stubGlobal("CSS", { escape: String });
    for (const name of ["Element", "HTMLElement", "HTMLInputElement"]) vi.stubGlobal(name, MiniNode);
    for (const node of doc.querySelectorAll("[data-question-id]")) {
      Object.assign(node, { dataset: {} });
      Object.assign(node.style, { removeProperty(name: string) { delete node.style[name]; } });
    }
    Object.assign(doc.head!, { append: (node: MiniNode) => doc.head!.appendChild(node) });
    await import(dynamic + "l2/client/pack-secret");
    await import(dynamic + "l11/client/pack-account");
    await import(dynamic + "l11/client/pack-pixels");
    const { LgEngine } = await vi.importActual<{ LgEngine: new (root: MiniNode, cfg: ReturnType<typeof buildPublicConfig>, preview: boolean) => { init(): Promise<void> } }>(
      "../src/public/leadgen/runtime/engine");
    await new LgEngine(doc.getElementById("lg-funnel-root")!, form.config, true).init();
    await flush();
  } else runtime.c("boot", engine);
  const { bindPaymentOffers, buildPaymentRequest, mountPayment, paymentState } = await import(dynamic + "l9/client/pay");
  bindPaymentOffers({ setPaymentInFlight: vi.fn() });
  const request = buildPaymentRequest({ offer, ticket: "signed-fixture", currency: { code: "USD" } }, product, { cents: 1450 }, config);
  const fail = vi.fn();
  paymentState.subscribers.add(() => { if (paymentState.lastError) fail(paymentState.lastError); });
  function mount(extra: Fields = {}) {
    host.textContent = "";
    mountPayment(host, runtime, engine, {}, source, { ...request, ...extra }, Date.now(), 0, () => true, vi.fn(), { offer_id: offer.id });
  }
  return { win, doc, host, posts, trace, requests, mints, mount, fail, area,
    emitted: (name: DynMoment) => moments.filter(moment => moment.name === name).map(moment => moment.props),
  };
}

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

// Walk 6620ff0 controller.ts:2151–2168,2190–2195 and analytics.ts:59,1719–1723 (row 14).
it.each(["iframe", "redirect"] as const)("reports one PayPro handoff per Checkout attempt with %s delivery", async delivery => {
  const p = await openPage("paypro", { delivery });
  for (let attempt = 1; attempt <= 2; attempt++) {
    p.mount();
    await vi.waitFor(() => expect(p.host.querySelector('.lg-dyn-pay-submit[data-lg-pay-confirm="true"]')?.disabled).toBe(false));
    const pay = p.host.querySelector(".lg-dyn-pay-submit")!;
    pay.click();
    pay.click();
    await flush();
    expect(p.mints).toHaveLength(attempt);
    expect(p.mints.at(-1)).toMatchObject({ kind: "primary", offer_id: "lgpo_plan", product_id: product.id, ticket: "signed-fixture" });
    if (delivery === "redirect") expect(p.win.location.assign).toHaveBeenNthCalledWith(attempt, hosted);
    else expect(p.host.querySelector("iframe")?.getAttribute("src")).toBe(hosted + "?exfo=742");
    const info = p.emitted("payment_info_added");
    expect(info).toHaveLength(attempt);
    expect(info.at(-1)).toMatchObject({ provider: "paypro", payment_method: "hosted_checkout", plan_id: "app-week", plan_type: "weekly", amount: 14.5, currency: "USD" });
  }
  expect(new Set(p.mints.map(mint => mint.attempt_id)).size).toBe(2);
  expect(p.trace.filter(step => ["mint", "payment_info_added", delivery].includes(step))).toEqual(
    p.mints.flatMap(() => ["mint", "payment_info_added", delivery]));
  expect(p.posts.map(post => post.cells)).toEqual(p.mints.map(() => ["amp-add_payment_info", "ga4-add_payment_info"]));
  for (const post of p.posts) {
    const built = await partnerRequests(p.area, post);
    expect(JSON.parse(built["amp-add_payment_info"]!.body!).events).toMatchObject([{ event_type: "add_payment_info",
      event_properties: { payment_method: "hosted_checkout", amount: 14.5, currency: "USD" } }]);
    expect(Object.fromEntries(new URL(built["ga4-add_payment_info"]!.url).searchParams)).toMatchObject({
      en: "add_payment_info", tid: "G-FIXTURE", "ep.payment_method": "hosted_checkout",
    });
  }
});

it("omits payment info when a pending order prevents the hosted handoff", async () => {
  const p = await openPage("paypro", { rejectMint: true });
  p.mount();
  await vi.waitFor(() => expect(p.host.querySelector(".lg-dyn-pay-submit")).toBeTruthy());
  p.host.querySelector(".lg-dyn-pay-submit")!.click();
  await flush();
  expect(p.mints).toHaveLength(1);
  expect(p.win.location.assign).not.toHaveBeenCalled();
  expect(p.emitted("payment_info_added")).toEqual([]);
});

it("keeps one Stripe payment-info event on a card submission", async () => {
  const p = await openPage("stripe");
  const submit = vi.fn(async () => ({ error: { code: "incomplete_number" } }));
  Object.assign(p.win, { Stripe: () => ({ elements: () => ({ create: () => ({ mount() {}, on() {} }), submit }) }) });
  p.mount();
  await vi.waitFor(() => expect(p.host.querySelector(".lg-dyn-pay-submit")?.hidden).toBe(false));
  p.host.querySelector(".lg-dyn-pay-submit")!.click();
  await flush();
  expect(submit).toHaveBeenCalledOnce();
  expect(p.emitted("payment_info_added")).toEqual([expect.objectContaining({ provider: "stripe", payment_method: "card", amount: 14.5 })]);
});

// Walk 6620ff0 controller.ts:314,3015 and analytics.ts:69–70,1715–1718 (rows 20–21).
it.each([false, true])("posts one Stripe failure per load and restarts reporting on manual Retry (fallback %s)", async fallback => {
  const p = await openPage("stripe");
  p.mount({ use_fallback: fallback });
  for (let load = 1; load <= 2; load++) {
    for (const delay of [400, 1200, 0]) {
      const script = () => p.doc.head!.querySelector('script[src="https://js.stripe.com/v3/"]');
      await vi.waitFor(() => expect(script()).toBeTruthy());
      script()!.fire("error");
      await vi.advanceTimersByTimeAsync(delay);
    }
    expect(p.fail).toHaveBeenCalledTimes(load);
    expect(p.emitted("payment_form_failed")).toEqual(Array.from({ length: load }, () =>
      expect.objectContaining({ provider: "stripe", attempt_number: 1, total_attempts: 3 })));
    const failures = p.posts.filter(post => post.envelope.moment === "payment_form_failed");
    expect(failures.map(post => post.cells)).toEqual(Array.from({ length: load }, () => ["amp-stripe_load_failed"]));
    const built = await partnerRequests(p.area, failures.at(-1)!);
    expect(JSON.parse(built["amp-stripe_load_failed"]!.body!).events).toMatchObject([{ event_type: "stripe_load_failed",
      event_properties: { provider: "stripe", reason: "load_failure" } }]);
    expect(new Set(failures.map(post => post.envelope.event_id)).size).toBe(load);
    if (load === 1) p.host.querySelector(".lg-dyn-pay-retry")!.click();
  }
  expect(p.emitted("payment_retried")).toEqual([{ provider: "stripe" }]);
});

it("emits one failure when a blocked Stripe script recovers on the next automatic attempt", async () => {
  const p = await openPage("stripe");
  const script = () => p.doc.head!.querySelector('script[src="https://js.stripe.com/v3/"]');
  p.mount();
  await vi.waitFor(() => expect(script()).toBeTruthy());
  script()!.fire("error");
  await vi.advanceTimersByTimeAsync(400);
  Object.assign(p.win, { Stripe: () => ({ elements: () => ({ create: () => ({ mount() {}, on() {} }) }) }) });
  script()!.fire("load");
  await flush();
  expect(p.emitted("payment_form_failed")).toEqual([expect.objectContaining({ provider: "stripe", attempt_number: 1 })]);
  expect(p.posts.map(post => post.cells)).toEqual([["amp-stripe_load_failed"]]);
  expect(p.host.querySelector(".lg-dyn-pay-submit")?.hidden).toBe(false);
});

it.each(["stripe", "paypro"] as const)("reports a blocked %s provider pack on the Checkout part", async provider => {
  const p = await openPage(provider, { blockedPack: provider });
  p.mount();
  await vi.waitFor(() => expect(p.fail).toHaveBeenCalledExactlyOnceWith("technical"));
  expect(p.emitted("payment_form_failed")).toEqual([{ provider, reason: "load_failure" }]);
  expect(p.posts.map(post => post.cells)).toEqual([["amp-stripe_load_failed"]]);
});

it("reports one PayPro open failure when the Checkout frame errors twice", async () => {
  const p = await openPage("paypro", { delivery: "iframe" });
  p.mount();
  await vi.waitFor(() => expect(p.host.querySelector(".lg-dyn-pay-submit")).toBeTruthy());
  p.host.querySelector(".lg-dyn-pay-submit")!.click();
  await flush();
  const frame = p.host.querySelector("iframe")!;
  frame.fire("error");
  frame.fire("error");
  await flush();
  expect(p.fail).toHaveBeenCalledExactlyOnceWith("technical");
  expect(p.requests.filter(req => req.url.endsWith("/technical-failure")).map(req => req.body)).toEqual([
    { quote_id: "quote", attempt_id: p.mints[0]!.attempt_id, reason: "load_failure" },
  ]);
  expect(p.emitted("payment_form_failed")).toEqual([{ provider: "paypro", reason: "load_failure" }]);
  expect(p.posts.filter(post => post.envelope.moment === "payment_form_failed").map(post => post.cells)).toEqual([["amp-stripe_load_failed"]]);
});

// Walk 6620ff0 controller.ts:3245–3256 and analytics.ts:61,1801–1809 (row 17).
it.each([true, false])("saves the password from the Walk app-account plan and reports only success (accepted %s)", async accepted => {
  const p = await openPage("paypro", { saveOk: accepted });
  p.doc.querySelector('[data-question-id="choose-plan"]')!.click();
  expect(p.doc.querySelector('[data-lg-index="1"]')!.hidden).toBe(false);
  const input = p.doc.querySelector('input[type="password"]')!;
  const save = p.doc.querySelector('[data-question-id="save-account"]')!;
  save.click();
  await flush();
  expect(p.emitted("button_tapped")).toHaveLength(0);
  expect(p.doc.querySelector('[data-lg-index="1"]')!.hidden).toBe(false);
  expect(p.requests.filter(r => r.url === appBase + "/users/profile")).toEqual([]);
  input.value = "fixture-password";
  input.fire("input");
  save.click();
  await flush();
  expect(p.doc.querySelector('[data-lg-index="2"]')!.hidden).toBe(false);
  const saves = p.requests.filter(r => r.url === appBase + "/users/profile");
  expect(saves).toEqual([{ url: appBase + "/users/profile", method: "PUT", body: expect.objectContaining({ password: "fixture-password" }) }]);
  expect(p.emitted("account_made")).toEqual(accepted ? [expect.objectContaining({ email })] : []);
  expect(p.posts.map(post => post.cells)).toEqual(accepted ? [[
    "amp-account_created", "ga4-account_created", "fb-CompleteRegistration", "loops-nameCaptured", "loops-accountCreated",
  ]] : []);
  expect(p.win.fbq.mock.calls.filter(([op]) => op === "trackSingle")).toEqual(accepted ? [
    ["trackSingle", "12345", "CompleteRegistration", expect.any(Object), { eventID: p.posts[0]!.envelope.event_id }],
  ] : []);
  if (accepted) {
    const post = p.posts[0]!;
    expect(post.fb_fired).toEqual(["12345"]);
    const built = await partnerRequests(p.area, post);
    expect(JSON.parse(built["amp-account_created"]!.body!).events).toMatchObject([{ event_type: "account_created" }]);
    expect(new URL(built["ga4-account_created"]!.url).searchParams.get("en")).toBe("account_created");
    expect(JSON.parse(built["fb-CompleteRegistration"]!.body!).data).toMatchObject([{ event_name: "CompleteRegistration", event_id: post.envelope.event_id }]);
    for (const event of ["nameCaptured", "accountCreated"]) expect(JSON.parse(built["loops-" + event]!.body!)).toMatchObject({ eventName: event, email });
  }
  expect(JSON.stringify(p.posts)).not.toContain("fixture-password");
});

it("allows a rejected account save to be retried and counts the successful save once", async () => {
  let accepted = false;
  const p = await openPage("paypro", { saveOk: () => accepted });
  p.doc.querySelector('[data-question-id="choose-plan"]')!.click();
  const input = p.doc.querySelector('input[type="password"]')!;
  const save = p.doc.querySelector('[data-question-id="save-account"]')!;
  input.value = "fixture-password";
  input.fire("input");
  save.click();
  await flush();
  expect(p.emitted("account_made")).toHaveLength(0);
  accepted = true;
  p.doc.querySelector('[data-question-id="continue-elsewhere"]')!.click();
  await flush();
  expect(p.requests.filter(r => r.url === appBase + "/users/profile")).toHaveLength(1);
  p.doc.querySelector("[data-lg-back]")!.click();
  for (let visit = 0; visit < 2; visit++) {
    p.doc.querySelector("[data-lg-back]")!.click();
    save.click();
    await flush();
  }
  expect(p.requests.filter(r => r.url === appBase + "/users/profile")).toHaveLength(2);
  expect(p.emitted("account_made")).toHaveLength(1);
});
