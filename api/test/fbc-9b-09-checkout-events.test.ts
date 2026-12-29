import { afterEach, expect, it, vi } from "vitest";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Cell, Connector, ConnectorsArea, PlanRow } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PIXEL_WALK, PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Post = EventContext & { cells: string[]; fb_fired: string[] };
const dynamic = "../src/public/leadgen/dynamic/";
const amp: Connector = { id: crypto.randomUUID(), name: "Amplitude", kind: "web", preset: "amplitude",
  web: { ...PRESETS.amplitude.defaults, url: "https://amplitude.test/2/httpapi" } };
const ga: Connector = { id: crypto.randomUUID(), name: "GA4", kind: "web", preset: "ga4_server",
  web: { ...PRESETS.ga4_server.defaults, url: "https://analytics.test/g/collect" } };
const al: Connector = { id: crypto.randomUUID(), name: "AppLovin", kind: "applovin", applovin: { event_key: "fixture" } };
const fb: Connector = { id: crypto.randomUUID(), name: "Facebook", kind: "facebook", preset: "facebook_server",
  facebook: { ...PRESETS.facebook_server.facebook!, pixel_ids: ["123456789"] } };

function walkRow(moment: DynMoment, ...connectors: Connector[]): PlanRow {
  const cells = connectors.flatMap(connector => {
    const walk = connector === al ? PIXEL_WALK.applovin : PRESETS[connector.preset!].defaultCells;
    return (walk[moment] ?? []).map(cell => ({
      ...cell, connector_id: connector.id, key: connector.name + "-" + cell.event,
    }));
  });
  return { moment, cells };
}

const cardFailure = walkRow("payment_form_failed", amp);
// A builder can also attach a browser/server cell to the same failure.
cardFailure.cells.push({ key: "card-unavailable", connector_id: fb.id, event: "CardUnavailable", rules: {}, fields: [] });
const retry = walkRow("payment_retried", amp);
const paymentInfo = walkRow("payment_info_added", amp, ga);

function tabStorage() {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
}

class PaymentNode extends MiniNode {
  get isConnected() { return !!this.closest("body"); }
  override remove() { this.parentNode?.removeChild(this); }
}

interface Runtime {
  emit(moment: DynMoment, props: Fields): void;
  vars(ref: string): unknown;
  loadPack(url: string): Promise<void>;
  c(name: "boot", engine: unknown): void;
  payment: {
    mount(el: MiniNode, req: Fields, callbacks: { success(): void; fail(reason: string): void }): void;
    checkoutTools: { publish(req: Fields, receipt: Fields, planId: string): void };
  };
}

const packUrl = (name: string) => "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-" + name]!.file;
const product = { id: "lgpi_week", key: "weekly", name: "Join one week" };
const planId = "100000000000000000000001";
const amount = 5.99;
const planType = "trial_1_week";

async function openPage(rows: PlanRow[], provider: "stripe" | "paypro" = "stripe", tab = tabStorage()) {
  vi.resetModules();
  const area: ConnectorsArea = { v: 1, connectors: [amp, ga, al, fb], plan: rows };
  const plan = projectConnectorsArea(area);
  expect(plan).toBeDefined();
  const config = { quote_id: "fixture", funnel_variant_id: "variant", variant_label: "A",
    ga4_measurement_id: "G-FIXTURE", sections: [], dyn: { quote: { connectors: plan } } };
  const ready: Fields = { "ready:price": amount, "ready:currency": "USD" };
  const location = Object.assign(new URL("https://quote.test/checkout"), { assign: vi.fn() });
  const win = Object.assign(new EventTarget(), { location, sessionStorage: tab, localStorage: tabStorage(),
    setTimeout, clearTimeout, axon: vi.fn(), fbq: vi.fn(), [DYN_READY_GLOBAL]: ready,
    [GLOBAL_ACCOUNT]: { accessToken: "mock-token", userId: "member" } });
  const doc = Object.assign(miniDocument("<html><head></head><body></body></html>"), { referrer: "", cookie: "" });
  doc.createElement = tag => new PaymentNode(tag);
  const host = doc.body!.appendChild(doc.createElement("div"));
  const posts: Post[] = [];
  const mints: Fields[] = [];
  const moments: Array<{ name: DynMoment; props: Fields }> = [];
  for (const name of DYN_MOMENTS) {
    win.addEventListener(name, event => { moments.push({ name, props: (event as CustomEvent<Fields>).detail }); });
  }
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (url === "/lg/dyn/events") {
      posts.push(body);
      return new Response(null, { status: 204 });
    }
    if (url === "/lg/dyn/pay/prepare") {
      return Response.json({
        provider, mode: provider === "paypro" ? "live" : "test", identity: "app_account", productKind: "subscription", productName: product.name,
        appPlanId: planId, planType, amountCents: 599, currency: "usd", wallets: { apple_pay: false, google_pay: false },
        publishableKey: "pk_test_fixture", stripePackUrl: packUrl("stripe"), payproPackUrl: packUrl("paypro"),
        paypro: { delivery: "redirect" },
      }, { headers: { "X-Lg-Checkout-Pack": packUrl("checkout"), "X-Lg-Form-Pack": packUrl("form") } });
    }
    if (url === "/lg/dyn/pay/paypro/mint") {
      mints.push(body);
      return Response.json({ checkoutUrl: "https://store.payproglobal.com/checkout", delivery: "redirect", attemptId: body.attempt_id });
    }
    throw new Error("Unexpected fetch " + url);
  });

  await import(dynamic + "client/registry");
  const runtime = (win as typeof win & { __LG_DYN__: Runtime }).__LG_DYN__;
  runtime.vars = ref => ready[ref];
  // Stand in for script downloads. The host, providers, projected plan and pixel runner execute their source.
  runtime.loadPack = async url => {
    const name = ["checkout", "form", "stripe", "paypro"].find(name => url === packUrl(name));
    if (!name) throw new Error("Unexpected pack " + url);
    await import(dynamic + "l10/client/pack-" + name);
  };
  await import(dynamic + "l11/client/pack");
  await import(dynamic + "l11/client/pack-pixels");
  await import(dynamic + "l10/client/pack");
  runtime.c("boot", { config, answers: () => ({}), current: () => 0, sectionEl: () => null });
  const { buildPaymentRequest } = await import(dynamic + "l9/client/pay");
  const request: Fields = buildPaymentRequest({ offer: { id: "lgpo_week" }, ticket: "mock-ticket", currency: { code: "USD" } },
    product, { cents: 599 }, config);
  function mount(req = request) {
    const fail = vi.fn();
    runtime.payment.mount(host, req, { success: vi.fn(), fail });
    return fail;
  }
  return { win, doc, host, runtime, request, mount, posts, mints, moments };
}

type Page = Awaited<ReturnType<typeof openPage>>;
async function failStripeLoader(page: Page) {
  for (const delay of [400, 1200, 0]) {
    const script = () => page.doc.head!.querySelector('script[src="https://js.stripe.com/v3/"]');
    await vi.waitFor(() => expect(script()).toBeTruthy());
    script()!.fire("error");
    await vi.advanceTimersByTimeAsync(delay);
  }
  expect(page.host.querySelector(".lg-dyn-pay-retry")?.hidden).toBe(false);
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// Walk 6620ff0 controller.ts:314 and analytics.ts:1715–1716 (row 20).
it.each([true, false])("sends each failure cell once per failed Stripe load with a retry cell present = %s", async hasRetry => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const page = await openPage(hasRetry ? [cardFailure, retry] : [cardFailure]);
  const fail = page.mount();
  await failStripeLoader(page);
  expect(fail).toHaveBeenCalledExactlyOnceWith("technical");
  expect(page.posts.map(post => post.cells)).toEqual([["Amplitude-stripe_load_failed", "card-unavailable"]]);
  page.host.querySelector(".lg-dyn-pay-retry")!.click();
  await failStripeLoader(page);
  expect(fail).toHaveBeenCalledTimes(2);
  expect(page.posts.map(post => post.envelope.moment)).toEqual(hasRetry
    ? ["payment_form_failed", "payment_retried", "payment_form_failed"] : ["payment_form_failed", "payment_form_failed"]);
  const failures = page.posts.filter(post => post.envelope.moment === "payment_form_failed");
  const ids = failures.map(post => post.envelope.event_id);
  expect(new Set(ids).size).toBe(2);
  for (const post of failures) {
    expect(post).toMatchObject({
      cells: ["Amplitude-stripe_load_failed", "card-unavailable"], fb_fired: ["123456789"],
      envelope: { props: { provider: "stripe", reason: "load_failure" } },
    });
  }
  expect(page.win.fbq.mock.calls.filter(([op]) => op === "trackSingle")).toEqual(ids.map(eventID =>
    ["trackSingle", "123456789", "CardUnavailable", {}, { eventID }]));
});

// contract B13, L9a-41
it("sends a second load failure after the visitor retries the Stripe fallback form", async ({ annotate }) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const page = await openPage([cardFailure, retry]);
  // L10's PayPro fallback remount keeps the L9 request and selects the Stripe provider.
  const fail = page.mount({ ...page.request, use_fallback: true });
  await failStripeLoader(page);
  expect(fail).toHaveBeenCalledExactlyOnceWith("technical");
  page.host.querySelector(".lg-dyn-pay-retry")!.click();
  await failStripeLoader(page);
  expect(fail.mock.calls).toEqual([["technical"], ["technical"]]);
  const retried = page.moments.filter(moment => moment.name === "payment_retried").length;
  const ids = page.posts.filter(post => post.envelope.moment === "payment_form_failed").map(post => post.envelope.event_id);
  await annotate(`Two fallback loads failed. The producer emitted ${retried} retry moments and the core posted ${ids.length} failure events.`);
  expect(ids, "raw payment_retried moments at the event core: " + retried).toHaveLength(2);
  expect(retried).toBe(1);
  expect(new Set(ids).size).toBe(2);
});

it("starts a fresh failure window on a new page in the same tab", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const tab = tabStorage();
  const ids: string[] = [];
  for (let visit = 0; visit < 2; visit++) {
    const page = await openPage([cardFailure], "stripe", tab);
    page.mount();
    await failStripeLoader(page);
    expect(page.posts).toHaveLength(1);
    ids.push(page.posts[0]!.envelope.event_id);
  }
  expect(new Set(ids).size).toBe(2);
});

it("keeps the existing retry post when the plan contains only that cell", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const page = await openPage([retry]);
  page.mount();
  await failStripeLoader(page);
  expect(page.posts).toEqual([]);
  page.host.querySelector(".lg-dyn-pay-retry")!.click();
  await failStripeLoader(page);
  expect(page.posts).toMatchObject([{ cells: ["Amplitude-stripe_retry_clicked"], envelope: { moment: "payment_retried", props: { provider: "stripe" } } }]);
  expect(page.win.axon).not.toHaveBeenCalled();
  expect(page.win.fbq).not.toHaveBeenCalled();
});

// Walk 6620ff0 controller.ts:2190–2195 and analytics.ts:59,1719–1723 (row 14).
it("routes an emitted PayPro payment-info moment to both Walk destinations", async ({ annotate }) => {
  async function primaryTap(enableMoments: boolean) {
    const page = await openPage([paymentInfo], "paypro");
    page.mount(enableMoments ? { ...page.request, emit_moments: true } : page.request);
    const pay = () => page.host.querySelector(".lg-dyn-pay-submit");
    await vi.waitFor(() => expect(pay()).toBeTruthy());
    expect(page.posts).toEqual([]);
    pay()!.click();
    await vi.waitFor(() => expect(page.win.location.assign).toHaveBeenCalledOnce());
    expect(page.mints).toMatchObject([{ kind: "primary", product_id: product.id, ticket: "mock-ticket" }]);
    const emitted = page.moments.filter(moment => moment.name === "payment_info_added");
    const source = enableMoments ? "PayPro with emit_moments enabled" : "PayPro with the standard L9 request";
    await annotate(`${source} reached the hosted handoff with ${emitted.length} payment_info_added moments and ${page.posts.length} event posts.`);
    expect(emitted.length).toBeLessThanOrEqual(1);
    expect(page.posts.map(post => post.cells)).toEqual(emitted.map(() => ["Amplitude-add_payment_info", "GA4-add_payment_info"]));
    return page;
  }
  // The real L9 request and the control go through the same button, mint and core. L9b-24 owns the producer gate.
  await primaryTap(false);
  const control = await primaryTap(true);
  expect(control.posts).toMatchObject([{ envelope: { moment: "payment_info_added", props: {
    provider: "paypro", payment_method: expect.any(String), plan_id: planId, plan_type: planType, amount, currency: "USD",
  } } }]);
  const post = control.posts[0]!;
  const [ampRequest] = await buildCellRequests(amp, paymentInfo.cells[0]!, post, PRESETS.amplitude);
  expect(JSON.parse(ampRequest!.body!).events).toMatchObject([{ event_type: "add_payment_info", event_properties: {
    provider: "paypro", payment_method: post.envelope.props.payment_method, plan_type: planType, amount, currency: "USD",
  } }]);
  const [gaRequest] = await buildCellRequests(ga, paymentInfo.cells[1]!, post, PRESETS.ga4_server);
  expect(Object.fromEntries(new URL(gaRequest!.url).searchParams)).toMatchObject({
    en: "add_payment_info", tid: "G-FIXTURE", "ep.provider": "paypro", "ep.plan_type": planType, "ep.amount": String(amount),
    "ep.payment_method": post.envelope.props.payment_method,
  });
});

// Walk 6620ff0 analytics.ts:587–589,609 (P1–P4). Each row uses its actual Walk mappings.
it("uses the nonempty plan type for pre-purchase Axon events and omits unavailable names", async () => {
  const moments = ["paywall_seen", "plan_picked", "checkout_opened"] as const;
  const rows = moments.map(moment => walkRow(moment, al));
  // A saved checkout cell may have an item ID without an item-name mapping.
  const checkout = rows[2]!.cells[0]!;
  checkout.fields = checkout.fields.filter(field => field.name !== "items[0].item_name");
  const page = await openPage(rows);
  for (const moment of moments) {
    page.runtime.emit(moment, { plan_id: planId, plan_type: "  " + planType + "  " });
    page.runtime.emit(moment, { plan_id: planId, plan_type: " ", content_name: "plan_purchase_only" });
  }
  const tracks = page.win.axon.mock.calls.filter(([op]) => op === "track");
  const item = { item_id: planId, price: amount, quantity: 1 };
  expect(tracks).toEqual(["view_item", "add_to_cart", "begin_checkout"].flatMap(name => [
    ["track", name, { value: amount, currency: "USD", items: [{ ...item, item_name: planType }] }],
    ["track", name, { value: amount, currency: "USD", items: [item] }],
  ]));
  expect(page.posts).toEqual([]);
});

it("names a purchased Axon item from the receipt plan type or the plan_ content name", async () => {
  const page = await openPage([walkRow("purchase", al)]);
  await page.runtime.loadPack(packUrl("checkout"));
  const samples = [
    { planType: "  trial_1_week  ", contentName: "plan_different", expected: planType },
    { planType: " ", contentName: "  plan_4_week  ", expected: "4_week" },
    { contentName: "plan_" },
    { contentName: "coaching" },
  ];
  for (const [i, { planType, contentName }] of samples.entries()) {
    page.runtime.payment.checkoutTools.publish({ ...page.request, emit_moments: true }, {
      transactionId: "receipt-" + i, amount, currency: "USD", provider: "stripe", firstPurchase: "first", planType, contentName,
    }, planId);
  }
  const tracks = page.win.axon.mock.calls.filter(([op]) => op === "track");
  expect(tracks.map(([, event, payload]) => [event, payload.transaction_id, payload.items])).toEqual(
    samples.map(({ expected }, i) => ["purchase", "receipt-" + i, [{
      item_id: planId, quantity: 1, price: amount, ...(expected && { item_name: expected }),
    }]]));
  expect(page.posts).toEqual([]);
});

it("keeps an operator's cart names and leaves unrelated rows unnamed", async () => {
  const row = walkRow("purchase", al);
  const cell = row.cells[0]!;
  const fields: Cell["fields"] = cell.fields.filter(field => field.name !== "items[0].item_name");
  fields.push(
    { name: "items[0].item_name", source: { const: "Operator's plan" } },
    { name: "items[1].item_id", source: { const: "bundle" } },
  );
  const page = await openPage([{ ...row, cells: [{ ...cell, fields }] }]);
  page.runtime.emit("purchase", { transaction_id: "custom", kind: "plan", first_purchase: "first", amount, currency: "USD",
    plan_id: planId, plan_type: planType, content_name: "plan_fallback" });
  const tracks = page.win.axon.mock.calls.filter(([op]) => op === "track");
  expect(tracks.map(([, , payload]) => payload.items)).toEqual([[
    { item_id: planId, item_name: "Operator's plan", quantity: 1, price: amount }, { item_id: "bundle", quantity: 1, price: amount },
  ]]);
});
