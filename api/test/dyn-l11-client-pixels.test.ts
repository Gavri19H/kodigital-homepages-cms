import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectedCell, PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { miniDocument } from "./helpers/mini-dom";

declare const document: ReturnType<typeof miniDocument>;
type Fields = Record<string, unknown>;
type Field = NonNullable<ProjectedCell["f"]>[number];
type Context = { plan: PublicConnectorsPlan; eventId: string; values(ref: string): unknown; props: Fields; test: boolean };
type Call = (...args: unknown[]) => void;
interface PixelHost {
  location: URL;
  fbq?: Call & { queue?: IArguments[]; callMethod?: Call };
  _fbq?: Call;
  gtag?: Call;
  dataLayer?: IArguments[];
  axon?: Call & { operationQueue?: IArguments[]; performOperation?: Call; eventKey?: string };
}

const plan: PublicConnectorsPlan = {
  fb: { pixel_ids: ["11111", "22222"] }, gads: { tag_id: "AW-123456" }, al: { event_key: "test-axon-key" }, m: {},
};
const fbUrl = "https://connect.facebook.net/en_US/fbevents.js";
const adsUrl = "https://www.googletagmanager.com/gtag/js?id=AW-123456";
const axonUrl = "https://s.axon.ai/pixel.js";
const fixed = (n: string, value: string | boolean | number, g?: Field["g"]): Field => ({ n, s: { const: value }, g });
const pick = (n: string, ref: string, t?: Field["t"], g?: Field["g"]): Field => ({
  n, s: { template: "{{v:a}}", spans: { a: { var: ref } } }, t, g,
});
const cell = (c: ProjectedCell["c"], e: string, f: Field[] = []): ProjectedCell => ({ k: c + "-cell", c, e, f });

async function browser() {
  vi.resetModules();
  const win: PixelHost = { location: new URL("https://quote.example/visit") };
  const doc = miniDocument("<html><head></head><body></body></html>");
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  // Keep this DOM module under the runtime TypeScript project.
  const path = "../src/public/leadgen/dynamic/l11/client/pixels";
  const { runPixelCell }: { runPixelCell(cell: ProjectedCell, ctx: Context): string[] } = await import(path);
  const vars: Fields = {};
  const values = vi.fn((ref: string) => vars[ref]);
  const ctx: Context = { plan, eventId: "tx-42", values, props: {}, test: false };
  const run = (entry: ProjectedCell) => runPixelCell(entry, ctx);
  return { win, vars, ctx, run, values, scripts: () => doc.querySelectorAll("script").map(s => s.getAttribute("src")) };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("L11 event-plan browser pixels", () => {
  // S0-0193: a partner's pixel gets the page address and "Came from" without personal parameters.
  it.each([
    ["?fbclid=x&email=pat%40example.com&who=Pat&g=walk&utm_source=y#phone=555", "?fbclid=x&g=walk&utm_source=y"],
    ["?utm_source=News%20Letter&gclid=Cj0K-_x&plan_name=Gold&a=&&c#top", "?utm_source=News%20Letter&gclid=Cj0K-_x&plan_name=Gold&a=&&c#top"],
  ])("sends %s as %s", async (from, to) => {
    const b = await browser(), site = "https://quote.example/visit";
    const config = document.createElement("script");
    config.setAttribute("id", "lg-config");
    config.textContent = JSON.stringify({ dyn: { quote: { flow: { prefill: [{ param: "Who", question: "answer:reach" }, { param: "g", question: "answer:goal", personal: false }] } } } });
    document.head!.appendChild(config);
    b.win.location = new URL(site + from);
    Object.assign(b.vars, { "ready:page_url": site + from, "ready:referrer": site + "/before" + from });
    b.run(cell("fb", "Lead", [{ n: "page", s: { event: "page_url" } }, pick("ready_page", "ready:page_url"), pick("came", "ready:referrer")]));
    expect(Array.from(b.win.fbq!.queue!.at(-1)!)).toContainEqual({ page: site + to, ready_page: site + to, came: site + "/before" + to });
  });
  // S0-0189: Google Ads without an Analytics id. Google's tag reads the address by itself unless it is given one.
  it("gives Google Ads a clean address and referrer before its config and after each change of screen, and a clean visit nothing", async () => {
    const site = "https://quote.example/visit", purchase = cell("gads", "label", [fixed("transaction_id", "order")]);
    const calls = (b: { win: PixelHost }) => b.win.dataLayer!.map(args => Array.from(args as ArrayLike<unknown>));
    const visit = async (query: string) => {
      const b = await browser(), page = b.win as unknown as Record<string, unknown>;
      const move = (to: string) => { b.win.location = new URL(to, site); };
      page.document = { referrer: site + "/before" + query };
      page.history = { pushState: (_state: unknown, _title: string, to: string) => move(to) };
      page.addEventListener = vi.fn();
      move(site + query);
      b.run(purchase);
      (page.history as { pushState(state: unknown, title: string, to: string): void }).pushState(null, "", query + "&step=2");
      b.run(purchase);
      return calls(b);
    };
    const personal = await visit("?gclid=x&email=pat%40example.com");
    const set = (query: string) => ["set", { page_location: site + query, page_referrer: site + "/before?gclid=x" }];
    expect(personal.map(args => args[0])).toEqual(["js", "set", "config", "event", "set", "event"]);
    expect([personal[1], personal[4]]).toEqual([set("?gclid=x"), set("?gclid=x&step=2")]);
    expect((await visit("?gclid=x")).map(args => args[0])).toEqual(["js", "config", "event", "event"]);
  });
  it("loads only the SDK of each dispatched cell and drains the vendor bootstrap queues in order", async () => {
    const b = await browser();
    expect(b.scripts()).toEqual([]);
    b.run(cell("s", "server"));
    b.run(cell("app", "register"));
    expect(b.scripts()).toEqual([]);
    b.run(cell("fb", "Lead"));
    expect(b.scripts()).toEqual([fbUrl]);
    const fbq = b.win.fbq!;
    expect(b.win._fbq).toBe(fbq);
    expect({ ...fbq }).toMatchObject({ loaded: true, version: "2.0", push: fbq });
    expect(Array.from(fbq.queue![0]!)).toEqual(["dataProcessingOptions", []]);
    expect(fbq.queue!.filter(args => args[0] === "trackSingle").map(args => args[2])).toEqual(["Lead", "Lead"]);
    fbq.callMethod = vi.fn();
    b.run(cell("fb", "ViewContent"));
    expect(fbq.callMethod).toHaveBeenCalledTimes(2);
    expect(b.win.gtag).toBeUndefined();
    expect(b.win.axon).toBeUndefined();

    b.run(cell("gads", "first", [fixed("transaction_id", "order")]));
    expect(b.scripts()).toEqual([fbUrl, adsUrl]);
    expect(b.win.dataLayer!.map(args => args[0])).toEqual(["js", "config", "event"]);
    expect(b.win.axon).toBeUndefined();

    const view = cell("al", "page_view", [fixed("value", 0), fixed("currency", "USD")]);
    b.run(view);
    const axon = b.win.axon!;
    expect(axon.eventKey).toBe(plan.al!.event_key);
    expect(axon.operationQueue!.map(args => Array.from(args))).toEqual([
      ["init", plan.al!.event_key], ["track", "page_view", { currency: "USD", value: 0 }],
    ]);
    axon.performOperation = vi.fn();
    b.run(view);
    expect(axon.performOperation).toHaveBeenCalledExactlyOnceWith("track", "page_view", { currency: "USD", value: 0 });
    expect(b.scripts()).toEqual([fbUrl, adsUrl, axonUrl]);
  });

  it("re-initializes every PageView pixel with Lead matching before tracking, on each event with matches", async () => {
    const b = await browser();
    const fbq = b.win.fbq = vi.fn<Call>();
    b.run(cell("fb", "PageView"));
    expect(fbq.mock.calls.filter(([op]) => op === "init")).toHaveLength(plan.fb!.pixel_ids.length);
    const email = pick("em", "ready:m_email", ["trim", "lower", "sha256"], "user_data");
    b.vars["ready:m_email"] = "  WALKER@Example.com ";
    for (const event of ["Lead", "CompleteRegistration"]) {
      fbq.mockClear();
      b.ctx.eventId = "id-" + event;
      b.run(cell("fb", event, [email]));
      expect(fbq.mock.calls).toEqual(plan.fb!.pixel_ids.flatMap(id => [
        ["init", id, { em: "walker@example.com" }],
        ["trackSingle", id, event, {}, { eventID: "id-" + event }],
      ]));
    }
    fbq.mockClear();
    b.vars["ready:m_email"] = " ";
    b.run(cell("fb", "ViewContent", [email]));
    expect(fbq.mock.calls.map(([op]) => op)).toEqual(["trackSingle", "trackSingle"]);
  });

  it("passes picked Facebook custom fields after the standard keys and keeps matching in init", async () => {
    const b = await browser();
    const fbq = b.win.fbq = vi.fn<Call>();
    Object.assign(b.vars, { "ready:forecast": " 42.5 ", "answer:plans": ["walk"], "answer:email": "  PERSON@Example.COM ",
      "answer:given": "  WALKER ", "ready:id": "  EXT-12 ", "ready:label": "WEEKLY", "calc:bmi": 24.5 });
    const purchase = cell("fb", "Purchase", [
      pick("bmi", "calc:bmi"), fixed("first_ad", "walk", "custom"), fixed("gclid", "click", "event"),
      pick("em", "answer:email", ["trim", "lower", "sha256"], "user_data"), pick("fn", "answer:given", undefined, "user"),
      fixed("ln", "  LAST ", "user"), pick("external_id", "ready:id", undefined, "user"),
      { ...fixed("ph", "15551234567", "user_data"), t: ["sha256"] },
      pick("value", "ready:forecast", ["number"], "custom"), fixed("currency", "USD", "custom"),
      { n: "content_name", s: { template: "Plan {{v:name}}", spans: { name: { var: "ready:label" } } }, t: ["lower"] },
      pick("content_ids", "answer:plans"), fixed("content_type", "product"), { n: "transaction_id", s: { event: "event_id" } },
      fixed("order_id", "order"), fixed("predicted_ltv", 42.5), fixed("actual_amount", 12.75), fixed("ltv_model", "v1"),
      fixed("first_ad", "default group"), fixed("visits", 0), fixed("returning", false),
      fixed("fbp", "user-only", "user_data"), fixed("em", "wrong group"), pick("absent", "ready:missing"),
    ]);
    expect(b.run(purchase)).toEqual(plan.fb!.pixel_ids);
    const init = fbq.mock.calls.filter(([op]) => op === "init");
    const matching = { em: "person@example.com", fn: "walker", ln: "last", external_id: "ext-12", ph: "15551234567" };
    const custom = { value: 42.5, currency: "USD", content_name: "plan weekly", content_ids: ["walk"], content_type: "product",
      order_id: "order", transaction_id: "tx-42", predicted_ltv: 42.5, actual_amount: 12.75, ltv_model: "v1",
      bmi: 24.5, gclid: "click", first_ad: "walk", visits: 0, returning: false };
    const tracks = fbq.mock.calls.filter(([op]) => op === "trackSingle");
    expect(tracks).toEqual(
      plan.fb!.pixel_ids.map(id => ["trackSingle", id, "Purchase", custom, { eventID: "tx-42" }]),
    );
    expect(Object.keys(tracks[0]![3] as Fields)).toEqual(Object.keys(custom));
    expect(init).toEqual(plan.fb!.pixel_ids.map(id => ["init", id, matching]));
    expect(fbq.mock.calls.filter(([op]) => op === "dataProcessingOptions")).toEqual([["dataProcessingOptions", []]]);
  });

  it("uses event facts and the closed transforms and reports only successful Facebook copies", async () => {
    const b = await browser();
    vi.spyOn(Date, "now").mockReturnValue(12345);
    b.win.location.search = "?lg_test=link-marker&from=grid";
    const fbq = b.win.fbq = vi.fn<Call>((op, id) => {
      if (op === "trackSingle" && id === "11111") throw new Error("blocked");
    });
    const view = cell("fb", "ViewContent", [
      { n: "content_name", s: { event: "page_url" } }, { n: "order_id", s: { event: "ts_ms" }, t: ["text"] },
      { ...fixed("currency", " usd "), t: ["trim", "upper"] }, pick("value", "ready:missing", ["number"]),
    ]);
    expect(b.run({ ...view, r: { require: ["value"] } })).toEqual([]);
    expect(fbq).not.toHaveBeenCalled();
    expect(b.run(view)).toEqual(["22222"]);
    expect(fbq).toHaveBeenLastCalledWith("trackSingle", "22222", "ViewContent",
      { content_name: "https://quote.example/visit?lg_test=&from=grid", order_id: "12345", currency: "USD" }, { eventID: "tx-42" });
  });

  it("sends a Google conversion with the selected charge, label, transaction and matching email", async () => {
    const b = await browser();
    const gtag = b.win.gtag = vi.fn<Call>();
    b.ctx.props = { google_conversion: "withheld_unknown", value: 999, transaction_id: "unmapped" };
    b.vars["ready:charge"] = 12.75;
    const fields = [pick("value", "ready:charge"), fixed("currency", "eur"), fixed("user_data.email_address", "  BUYER@Example.org "),
      pick("transaction_id", "ready:receipt"), fixed("send_to", "ignored")];
    expect(b.run(cell("gads", "plan-label", fields))).toEqual([]);
    expect(b.ctx.props.google_conversion).toBe("withheld_unknown");
    expect(gtag.mock.calls.filter(([op]) => op === "event")).toEqual([]);
    b.vars["ready:receipt"] = "order-1";
    expect(b.run(cell("gads", "plan-label", fields))).toEqual([]);
    expect(gtag.mock.calls).toContainEqual(["config", "AW-123456", { send_page_view: false }]);
    expect(gtag).toHaveBeenLastCalledWith("event", "conversion", {
      send_to: "AW-123456/plan-label", value: 12.75, currency: "EUR", transaction_id: "order-1",
      user_data: { email_address: "buyer@example.org" },
    });
    expect(b.ctx.props.google_conversion).toBe("sent");
    b.run(cell("gads", "another-label", fields));
    expect(gtag.mock.calls.filter(([op]) => op === "config")).toHaveLength(1);
    expect(b.scripts()).toEqual([adsUrl]);
  });

  it("builds the AppLovin purchase item and user data from grid field paths", async () => {
    const b = await browser();
    const axon = b.win.axon = vi.fn<Call>();
    const fields = [
      fixed("value", 12.75), fixed("currency", " usd "), { n: "transaction_id", s: { event: "event_id" } } as Field,
      fixed("items[0].item_id", "walk-4"), fixed("items[0].item_name", "4_week"), fixed("items[0].price", 12.75),
      fixed("items[0].quantity", 1), fixed("shipping", 0), fixed("tax", 0), fixed("is_new_customer", true),
      fixed("user_data.email", " BUYER@Example.org "), pick("user_id", "ready:user", undefined, "user_data"),
    ];
    b.vars["ready:user"] = "user-11";
    expect(b.run(cell("al", "purchase", fields))).toEqual([]);
    const payload = { items: [{ item_id: "walk-4", item_name: "4_week", price: 12.75, quantity: 1 }],
      value: 12.75, currency: "USD", transaction_id: "tx-42", shipping: 0, tax: 0, is_new_customer: true };
    expect(axon.mock.calls).toEqual([["init", plan.al!.event_key],
      ["track", "purchase", { ...payload, user_data: { email: "buyer@example.org", user_id: "user-11" } }]]);
    b.vars["ready:user"] = "short";
    b.run(cell("al", "purchase", fields));
    expect(axon).toHaveBeenLastCalledWith("track", "purchase", { ...payload, user_data: { email: "buyer@example.org" } });
  });

  it("requires a recognized currency, nonnegative finite amount and item IDs for AppLovin commerce cells", async () => {
    const b = await browser();
    const axon = b.win.axon = vi.fn<Call>();
    const fields = [pick("items", "ready:items"), pick("value", "ready:price"), pick("currency", "ready:currency")];
    b.vars["ready:items"] = [{ item_id: "basic" }, { item_id: "extra", price: 4, quantity: 2 }];
    for (const [currency, value] of [
      ["ZZZ", 10], ["XXX", 10], ["XTS", 10], ["US", 10], ["u\u017fd", 10],
      ["USD", -1], ["USD", Infinity], ["USD", undefined],
    ]) {
      Object.assign(b.vars, { "ready:currency": currency, "ready:price": value });
      b.run(cell("al", "begin_checkout", fields));
    }
    Object.assign(b.vars, { "ready:currency": "CHF", "ready:price": 0 });
    b.run(cell("al", "purchase", fields)); // No mapped transaction.
    expect(axon).not.toHaveBeenCalled();
    for (const event of ["view_item", "add_to_cart", "begin_checkout"]) {
      b.run(cell("al", event, fields));
      expect(axon).toHaveBeenLastCalledWith("track", event, { value: 0, currency: "CHF", items: [
        { item_id: "basic", price: 0, quantity: 1 }, { item_id: "extra", price: 4, quantity: 2 },
      ] });
    }
    b.vars["ready:items"] = [{ item_name: "no ID" }];
    b.run(cell("al", "view_item", fields));
    expect(axon.mock.calls.filter(([op]) => op === "track")).toHaveLength(3);
  });

  it("skips every SDK, field lookup and loader on test visits", async () => {
    const b = await browser();
    const calls = vi.fn<Call>();
    Object.assign(b.win, { fbq: calls, gtag: calls, axon: calls });
    b.ctx.test = true;
    const fields = [fixed("transaction_id", "order"), fixed("value", 0), fixed("currency", "USD"), pick("order_id", "ready:id")];
    for (const entry of [cell("fb", "PageView", fields), cell("gads", "label", fields), cell("al", "page_view", fields)]) {
      expect(b.run(entry)).toEqual([]);
    }
    expect(calls).not.toHaveBeenCalled();
    expect(b.values).not.toHaveBeenCalled();
    expect(b.scripts()).toEqual([]);
  });
});
