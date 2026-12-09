import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import type { Cell, Connector, PresetKey } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { buildCellRequests, resolveSecrets, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";

type Values = Record<string, unknown>;
interface LiveEnvelope {
  eventId: string;
  eventName?: string;
  occurredAt: string;
  operation?: "identify";
  userProperties?: { $set?: Values; $setOnce?: Values };
  destinations: string[];
}
interface DestinationBuilders {
  amplitudeRequest(event: LiveEnvelope, config: typeof env): Request | undefined;
  metaCapiRequests(event: LiveEnvelope, config: typeof env): Request[] | undefined;
  sgtmRequest(event: LiveEnvelope, config: typeof env, includeMeta: boolean): Request | undefined;
}
const pixels = ["123456789", "987654321"];
const env = {
  AMPLITUDE_API_KEY: "k".repeat(32), FACEBOOK_CAPI_ACCESS_TOKEN: "k", META_PIXEL_IDS: pixels.join(","),
  GA4_MEASUREMENT_ID: "G-GN0KVZK55V", SGTM_INGEST_URL: "https://fixture.run.app/g/collect",
};
const ts = Date.parse("2025-04-21T19:10:23.456Z");
const page = { url: "https://walk.example/quiz?campaign=walk", referrer: "https://ref.example/start", userAgent: "Fixture Mobile" };
const device = "device-743", visitor = "Visitor-310", session = "session-627", account = "account-225";
const email = "Walk+fixture@Example.com", firstName = " Ada ", lastName = "Lane";
const planId = "walk-plan-4", planType = "4_week", planName = "Four weeks", amount = 12.75, predicted = 32.5;
const transaction = "order-walk-493", provider = "stripe", currency = "USD";
const fbclid = "fb-456", fbp = "fb.1.100.200", fbc = "fb.1.100.fb-456";
const ads = {
  first: { at: "2025-04-20", source: "social", utm: { utm_source: "social", utm_medium: "paid" }, click_ids: { fbclid } },
  latest: { at: "2025-04-21", source: "search", utm: { utm_source: "search" }, click_ids: { gclid: "g-123" } }, fbp, fbc,
};
const liveAttribution = {
  utm_source: "social", utm_medium: "paid", last_utm_source: "search", fbclid, gclid: "g-123", fbp, fbc, external_id: visitor,
};

// Drive the reference lifecycle with an in-memory transport. This gives the destination
// builders the actual canonical properties (including implicit traits and the acquisition
// decision), independently of the CMS's picker bindings and its envelope functions.
async function referenceWalk(root: string): Promise<LiveEnvelope[]> {
  const { createAnalyticsClient, createAnalyticsControllerHooks } = await import(/* @vite-ignore */ join(root, "src/client/analytics.ts"));
  const captured: LiveEnvelope[] = [];
  const storage = new Map([["mtw_amplitude_device_id", device]]);
  let step = "motivation";
  let userId: string | undefined;
  const client = createAnalyticsClient({
    locale: "en", funnelSource: "Join-funnel", sessionId: session, getStep: () => step, getUserId: () => userId,
    getAttribution: () => liveAttribution, now: () => new Date(ts),
    getClientContext: () => ({ page_location: page.url, page_referrer: page.referrer, client_user_agent: page.userAgent }),
    storage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) },
    meta: { initialize() {}, track: () => true }, googleAds: { configured: true, track: () => true },
    fetch: async (path: string, init: { body: string }) => {
      expect(path).toBe("/events");
      captured.push(JSON.parse(init.body));
      return { ok: true, status: 204 };
    },
  });
  const hooks = createAnalyticsControllerHooks(client, {
    stepOrder: ["motivation", "email_capture", "results", "paywall", "payment", "create_account"], now: () => ts,
    getPagePath: () => new URL(page.url).pathname, getAttribution: () => liveAttribution,
    getSubscriptionStatus: async () => ({ success: true, data: { firstAcquisition: "first" } }),
  });
  hooks.onStepView(step, {});
  step = "email_capture";
  hooks.lifecycle("emailCaptured", { email, firstName });
  userId = account;
  step = "results";
  hooks.onStepView(step, {});
  step = "paywall";
  hooks.lifecycle("checkoutStarted", { planId, planType, displayPrice: amount, currency, paymentProvider: provider });
  step = "payment";
  await hooks.lifecycle("planPurchased", {
    email, firstName, planId, planType, planName, amount, currency, provider, paymentProvider: provider,
    transactionId: transaction, predicted_ltv: predicted, ltv_model: "join_b_flat", firstAcquisition: "unknown",
  });
  step = "create_account";
  hooks.lifecycle("accountCreated", { email, firstName, lastName, paymentProvider: provider });
  await client.flush();
  return captured;
}

interface Sample {
  moment: DynMoment;
  step: string;
  props: Values;
  account?: boolean;
}
const samples = {
  page_view: { moment: "quote_started", step: "motivation", props: {} },
  results_viewed: { moment: "screen_seen", step: "results", props: { screen_id: "results", position: 3 }, account: true },
  begin_checkout: { moment: "checkout_opened", step: "paywall", props: { plan_id: planId, plan_type: planType, price: amount, currency, provider }, account: true },
  purchase: { moment: "purchase", step: "payment", props: { transaction_id: transaction, kind: "plan", plan_id: planId, plan_type: planType,
    plan_name: planName, amount, currency, provider, content_name: "plan_4_week", first_purchase: "first", predicted_value: predicted }, account: true },
  account_created: { moment: "account_made", step: "create_account", props: { email, first_name: firstName }, account: true },
} satisfies Record<string, Sample>;
const identifyRows = {
  I1: { sample: samples.page_view, trait: "initial_utm_source", group: "$setOnce" },
  I3: { sample: { moment: "email_given", step: "email_capture", props: { email } }, trait: "first_identified_at", group: "$setOnce" },
  I5: { sample: samples.purchase, trait: "paid_user", group: "$set" },
} as const;
const facebookNames = { results_viewed: "ViewContent", begin_checkout: "InitiateCheckout", purchase: "Purchase", account_created: "CompleteRegistration" };

async function walkRequests(key: PresetKey, sample: Sample, live: LiveEnvelope, select: (cell: Omit<Cell, "key" | "connector_id">) => boolean) {
  const preset = PRESETS[key];
  const c: Connector = { id: "walk-" + key, name: preset.label, kind: preset.kind, preset: key, web: preset.defaults };
  if (key === "facebook_server") c.facebook = { ...preset.facebook!, pixel_ids: pixels };
  if (key === "ga4_server") c.web = { ...preset.defaults, url: env.SGTM_INGEST_URL };
  const matches = preset.defaultCells[sample.moment]?.filter(select);
  expect(matches, key + " walk cell on " + sample.moment).toHaveLength(1);
  const cell = { ...matches![0]!, key: "walk-cell", connector_id: c.id };
  const values: Values = {
    // contract B1, L9b-24. The browser core reads the site's measurement ID from the published config.
    "ready:ga4_measurement_id": env.GA4_MEASUREMENT_ID,
    // contract B7, L9b-04: the walk's step is the screen name picked in Flow.
    "ready:language": "en", "ready:screen_report_name": sample.step, "ready:device_id": device, "ready:session_id": session,
    "ready:visitor_id": visitor, "ready:ad_ids": ads, "ready:ad_first_source": "social", "ready:ad_first_medium": "paid",
    "ready:click_fbclid": fbclid, "ready:click_gclid": "g-123", "ready:fbp": fbp, "ready:fbc": fbc,
    "answer:first_name": firstName, "answer:last_name": lastName,
    ...Object.fromEntries(Object.entries(sample.props).map(([k, v]) => ["ready:m_" + k, v])),
  };
  if (sample.account) Object.assign(values, { "ready:account_email": email, "ready:payment_provider": provider, "ready:app_user_id": account });
  if (sample.moment === "purchase") values["ready:predicted_value"] = predicted;
  const props = { ...sample.props, attribution: ads, ...(sample.moment === "purchase" && { google_conversion: "sent" }) };
  const picked: Values = {};
  for (const { source } of cell.fields) {
    if ("spans" in source) for (const { var: ref } of Object.values(source.spans)) {
      if (values[ref] !== undefined) picked[ref] = values[ref];
    }
  }
  const ctx: EventContext = { envelope: { event_id: live.eventId, moment: sample.moment, quote_id: "q", variant_id: "walk", visitor_id: device,
    ts, test: false, props }, values: picked, page };
  const built = await buildCellRequests(c, cell, ctx, preset);
  expect(built).toHaveLength(key === "facebook_server" ? pixels.length : 1);
  return Promise.all(built.map(async request => {
    const fixtureKeys: Record<string, string> = { api_key: env.AMPLITUDE_API_KEY, capi_token: env.FACEBOOK_CAPI_ACCESS_TOKEN };
    const r = await resolveSecrets(request, async name => fixtureKeys[name]);
    return new Request(r.url, { method: r.method, headers: r.headers, body: r.body });
  }));
}

async function compareRequest(actual: Request, expected: Request, preset: PresetKey) {
  expect(actual.method).toBe(expected.method);
  expect(Object.fromEntries(actual.headers)).toEqual(Object.fromEntries(expected.headers));
  const url = new URL(actual.url), target = new URL(expected.url);
  const json = expected.headers.get("Content-Type") === "application/json";
  const body = json ? await actual.json<Record<string, unknown>>() : await actual.text();
  const referenceBody = json ? await expected.json<Record<string, unknown>>() : await expected.text();
  if (preset === "facebook_server" && typeof referenceBody === "object") {
    // T3 puts this credential in the Graph URL. The reference puts it in JSON.
    expect(url.searchParams.getAll("access_token")).toEqual([referenceBody.access_token]);
    url.searchParams.delete("access_token");
    delete referenceBody.access_token;
  }
  expect([...url.searchParams].sort()).toEqual([...target.searchParams].sort());
  url.search = target.search = "";
  expect(url.href).toBe(target.href);
  if (preset === "amplitude" && typeof body === "object" && typeof referenceBody === "object") {
    // The reference uses its own event ID. Check the per-cell IDs before comparing the rest of the body.
    const events = body.events as Array<{ event_type: string; insert_id: string }>;
    const referenceEvents = referenceBody.events as Array<{ insert_id: string }>;
    const insertIds = events.map(event => event.insert_id);
    for (const [index, event] of events.entries()) {
      if (event.event_type === "purchase") continue;
      expect(typeof event.insert_id).toBe("string");
      expect(event.insert_id.length).toBeLessThanOrEqual(36);
      expect(insertIds.filter(id => id === event.insert_id)).toHaveLength(1);
      event.insert_id = referenceEvents[index]!.insert_id;
    }
  }
  expect(body).toEqual(referenceBody);
}

const referenceRoot = process.env.DYN_L11_REF;
describe.skipIf(!referenceRoot || !existsSync(referenceRoot))("walk preset parity with the funnel's own request builders", () => {
  let builders: DestinationBuilders;
  let events: LiveEnvelope[];
  beforeAll(async () => {
    const root = referenceRoot!;
    builders = await import(/* @vite-ignore */ join(root, "src/events/destinations.ts"));
    events = await referenceWalk(root);
  });

  it.each(Object.keys(samples) as Array<keyof typeof samples>)("matches every server leg of %s", async name => {
    const live = events.find(e => e.eventName === name);
    expect(live, "reference lifecycle emitted " + name).toBeDefined();
    const shared = name !== "page_view";
    expect([...live!.destinations].sort()).toEqual(shared ? ["amplitude", "ga4", "meta_capi"] : ["amplitude"]);
    if (name === "purchase") expect(live!.eventId).toBe(transaction);
    const sample = samples[name];
    const [amp] = await walkRequests("amplitude", sample, live!, c => c.event === name);
    await compareRequest(amp!, builders.amplitudeRequest(live!, env)!, "amplitude");
    if (!shared) return;
    const fb = await walkRequests("facebook_server", sample, live!, c => c.event === facebookNames[name]);
    const reference = builders.metaCapiRequests(live!, env)!;
    expect(fb).toHaveLength(pixels.length);
    expect(reference).toHaveLength(pixels.length);
    for (const [i, request] of fb.entries()) await compareRequest(request, reference[i]!, "facebook_server");
    const [ga] = await walkRequests("ga4_server", sample, live!, c => c.event === name);
    await compareRequest(ga!, builders.sgtmRequest(live!, env, false)!, "ga4_server");
  });

  it.each(Object.keys(identifyRows) as Array<keyof typeof identifyRows>)("matches the complete %s identify request", async row => {
    const { sample, group, trait } = identifyRows[row];
    const live = events.find(e => e.operation === "identify" && e.userProperties?.[group]?.[trait] !== undefined);
    expect(live, "reference lifecycle emitted " + row).toBeDefined();
    const [request] = await walkRequests("amplitude", sample, live!, c => c.op === "identify" && c.fields.some(f => f.name === trait));
    await compareRequest(request!, builders.amplitudeRequest(live!, env)!, "amplitude");
  });
});
