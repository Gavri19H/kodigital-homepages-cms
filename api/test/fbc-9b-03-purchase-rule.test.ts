import { afterEach, expect, it, vi } from "vitest";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { CellRules, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PIXEL_WALK, PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { miniDocument } from "./helpers/mini-dom";

const pixelId = "123456789";
const facebook: Connector = { id: crypto.randomUUID(), kind: "facebook", name: "Facebook", preset: "facebook_server",
  facebook: { ...PRESETS.facebook_server.facebook!, pixel_ids: [pixelId] } };
const google: Connector = { id: crypto.randomUUID(), kind: "google_ads", name: "Google Ads", google_ads: { tag_id: "AW-1234" } };
const applovin: Connector = { id: crypto.randomUUID(), kind: "applovin", name: "AppLovin", applovin: { event_key: "fixture" } };
const destinations = [
  { connector: facebook, walk: PRESETS.facebook_server.defaultCells },
  { connector: google, walk: PIXEL_WALK.google_ads },
  { connector: applovin, walk: PIXEL_WALK.applovin },
];

function walkArea(): ConnectorsArea {
  const plan = DYN_MOMENTS.map(moment => ({
    moment,
    cells: destinations.flatMap(({ connector, walk }) => (walk[moment] ?? []).map((cell, i) => ({
      ...cell, connector_id: connector.id, key: [connector.kind, moment, i].join("-"),
    }))),
  }));
  return { v: 1, connectors: destinations.map(d => d.connector), plan: plan.filter(row => row.cells.length) };
}

type Answer = "first" | "returning" | "unknown" | undefined;
const transaction = "receipt-1";

async function dispatch(area: ConnectorsArea, answer: Answer, kind = "plan") {
  vi.resetModules();
  const ready: Record<string, unknown> = {};
  const fbq = vi.fn(), gtag = vi.fn(), axon = vi.fn();
  const win = Object.assign(new EventTarget(), { [DYN_READY_GLOBAL]: ready, fbq, gtag, axon,
    location: new URL("https://quote.example/checkout") });
  const doc = Object.assign(miniDocument("<html><head></head><body></body></html>"), { cookie: "", referrer: "" });
  const post = vi.fn(async (_url: string, _init: { body: string }) => ({ ok: true }));
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("fetch", post);

  // Load the browser sources under Vitest's window stand-in.
  const dynamic = "../src/public/leadgen/dynamic/";
  const { createCore } = await import(dynamic + "l11/client/core");
  const { runPixelCell } = await import(dynamic + "l11/client/pixels");
  const { buildPurchaseProps } = await import(dynamic + "l9/client/pay");
  const plan = projectConnectorsArea(area);
  expect(plan).toBeDefined();
  createCore({ config: { quote_id: "quote", funnel_variant_id: "variant", sections: [] }, current: () => 0 },
    plan, { vars: (ref: string) => ready[ref] }, { account() {}, pixel: runPixelCell });
  const props = buildPurchaseProps({ transactionId: transaction, amount: 19, currency: "USD", provider: "stripe",
    contentName: "plan_4_week", firstPurchase: answer }, "walk");
  if (answer === undefined) expect(props).not.toHaveProperty("first_purchase");
  if (kind === "addon") props.purchase_kind = "addon";
  win.dispatchEvent(new CustomEvent("purchase", { detail: { ...props, plan_id: "walk" } }));

  return {
    facebook: fbq.mock.calls.filter(([op]) => op === "trackSingle"),
    google: gtag.mock.calls.filter(([op]) => op === "event"),
    applovin: axon.mock.calls.filter(([op]) => op === "track"),
    label: ready["ready:m_google_conversion"],
    deliveries: post.mock.calls.map(([url, init]) => {
      expect(url).toBe("/lg/dyn/events");
      return JSON.parse(init.body);
    }),
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

// Walk 6620ff0 src/client/analytics.ts:1177–1183 (Meta), 446–453 (Ads/labels), 574–576 and 1187–1195 (AppLovin).
it.each([
  { name: "first", answer: "first", kind: "plan", fb: true, ads: true, al: true, label: "sent" },
  { name: "returning", answer: "returning", kind: "plan", fb: false, ads: false, al: false, label: "withheld_returning" },
  { name: "no answer", answer: undefined, kind: "plan", fb: true, ads: false, al: false, label: "withheld_unknown" },
  { name: "unknown fallback", answer: "unknown", kind: "plan", fb: true, ads: false, al: false, label: "withheld_unknown" },
  { name: "add-on", answer: "first", kind: "addon", fb: false, ads: false, al: false, label: "not_eligible" },
] as const)("dispatches the projected walk purchase for $name", async ({ answer, kind, fb, ads, al, label }) => {
  const area = walkArea();
  expect(validateConnectorsForSave(area)).toEqual([]);
  const sent = await dispatch(area, answer, kind);
  expect(sent.facebook).toEqual(fb ? [["trackSingle", pixelId, "Purchase", expect.any(Object), { eventID: transaction }]] : []);
  expect(sent.google).toEqual(ads ? [["event", "conversion", expect.objectContaining({ transaction_id: transaction })]] : []);
  expect(sent.applovin).toEqual(al ? [["track", "purchase", expect.objectContaining({ transaction_id: transaction })]] : []);
  expect(sent.deliveries).toMatchObject(fb ? [{
    cells: ["facebook-purchase-0"], fb_fired: [pixelId], envelope: { event_id: transaction, props: { google_conversion: label } },
  }] : []);
  expect(sent.label).toBe(label);
});

it.each([
  { rules: { first_purchase_only: true }, answer: undefined, sends: 0 },
  { rules: { first_purchase_only: true }, answer: "returning", sends: 0 },
  { rules: { first_purchase_only: false }, answer: undefined, sends: 1 },
  { rules: {}, answer: undefined, sends: 1 },
] satisfies { rules: CellRules; answer: Answer; sends: number }[])("preserves the saved rules $rules for answer $answer", async ({ rules, answer, sends }) => {
  const cell = { ...PRESETS.facebook_server.defaultCells.purchase![0]!, key: "saved", connector_id: facebook.id, rules };
  const saved: ConnectorsArea = { v: 1, connectors: [facebook], plan: [{ moment: "purchase", cells: [cell] }] };
  const before = JSON.stringify(saved);
  expect(validateConnectorsForSave(saved)).toEqual([]);
  expect(projectConnectorsArea(saved)!.m.purchase!.map(c => c.r)).toEqual([rules, rules]);
  const sent = await dispatch(saved, answer);
  expect(sent.facebook).toHaveLength(sends);
  expect(sent.deliveries).toHaveLength(sends);
  expect(sent.label).toBe("withheld_unknown");
  expect(JSON.stringify(saved)).toBe(before);
});

it("records a Google conversion sent by an operator's unrestricted cell", async () => {
  const area = walkArea();
  const purchase = area.plan.find(row => row.moment === "purchase")!;
  const googleCell = purchase.cells.find(cell => cell.connector_id === google.id)!;
  googleCell.rules = { plans_only: true };
  const sent = await dispatch(area, "returning");
  expect(sent.google).toHaveLength(1);
  expect(sent.facebook).toHaveLength(0);
  expect(sent.applovin).toHaveLength(0);
  expect(sent.label).toBe("sent");
});

it("accepts the returning-buyer rule only on purchase events", () => {
  const rules = PRESETS.facebook_server.defaultCells.purchase![0]!.rules;
  expect(rules.on_existing).toBe("skip_returning_purchase");
  const account: Connector = { id: crypto.randomUUID(), name: "App account", kind: "app_account",
    app_account: { base_url: "https://account.example" } };
  const area: ConnectorsArea = { v: 1, connectors: [facebook, account], plan: [
    { moment: "email_given", cells: [{ key: "lead", connector_id: facebook.id, event: "Lead", fields: [], rules }] },
    { moment: "purchase", cells: [{ key: "account", connector_id: account.id, event: "", op: "register", fields: [],
      rules: { on_existing: rules.on_existing } }] },
  ] };
  expect(validateConnectorsForSave(area).map(({ path, code }) => [path, code])).toEqual([
    ["plan[0].cells[0].rules.on_existing", "invalid_existing_rule"],
    ["plan[1].cells[0].rules.on_existing", "invalid_existing_rule"],
  ]);
});

it("rechecks the saved walk rule when building a queued Facebook server purchase", async () => {
  const cell = { ...PRESETS.facebook_server.defaultCells.purchase![0]!, key: "facebook-purchase-0", connector_id: facebook.id };
  const ctx: EventContext = {
    envelope: { event_id: transaction, moment: "purchase", quote_id: "quote", variant_id: "variant",
      visitor_id: "visitor", ts: 1, test: false, props: { kind: "plan" } },
    values: {}, page: { url: "https://quote.example/checkout" },
  };
  const requests = () => buildCellRequests(facebook, cell, ctx, PRESETS.facebook_server);
  expect(await requests()).toHaveLength(1);
  ctx.envelope.props.first_purchase = "returning";
  expect(await requests()).toEqual([]);
});
