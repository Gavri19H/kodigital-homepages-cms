import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintPublicId } from "../src/leadgen/ids";
import { forgetConnectorsArea, loadConnectorsArea } from "../src/public/leadgen/dynamic/l11/server/area-cache";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import type { Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const router = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);
const amp: Connector = {
  id: crypto.randomUUID(), name: "Amplitude", kind: "web", preset: "amplitude", web: PRESETS.amplitude.defaults,
};
const pixels = ["123456", "654321"];
const fb: Connector = {
  id: crypto.randomUUID(), name: "Facebook", kind: "facebook", preset: "facebook_server",
  facebook: { browser: true, server: true, api_version: "v20.0", pixel_ids: pixels },
};
const area: ConnectorsArea = {
  v: 1, connectors: [amp, fb], plan: [{ moment: "screen_seen", cells: [
    { key: "screen", connector_id: amp.id, event: "screen_seen", rules: {}, fields: [
      { name: "marked", source: { template: "{{v:visit}}", spans: { visit: { var: "ready:test_visit" } } } },
    ] },
    { key: "view", connector_id: fb.id, event: "ViewContent", fields: [], rules: { only_if_browser_fired: true } },
  ] }],
};

const quoteId = 17;
let quote: string;
let db: SqliteDb;
let bindings: Env;

function saveFlow(json: string) {
  return bindings.DB.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'flow', ?)
    ON CONFLICT (quote_id, area) DO UPDATE SET json = excluded.json`).bind(quoteId, json).run();
}

beforeEach(async () => {
  db = createDb("0092");
  bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "fixture-only-test-all" };
  quote = mintPublicId("quote");
  await bindings.DB.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, 'Test visits', 'quote_funnel', '[]')`).bind(quoteId, quote).run();
  await bindings.DB.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)")
    .bind(quoteId, JSON.stringify(area)).run();
});

afterEach(() => {
  vi.unstubAllGlobals();
  db.close();
});

it("marks Amplitude and sends test CAPI for both pixels on an unsigned visit when Flow marks every visit", async () => {
  await saveFlow('{"v":1,"test_all":true}');
  const code = "fixture-test-all-code";
  for (const [id, name, value] of [
    [amp.id, "api_key", "fixture-amplitude"], [fb.id, "capi_token", "fixture-facebook"], [fb.id, "test_event_code", code],
  ] as const) {
    await vaultPut(bindings.DB, bindings, { kind: "connector", id }, name, value);
  }
  const fetchPartner = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchPartner);
  const { ctx, promises } = ctxCapture();
  const eventId = crypto.randomUUID();
  const response = await router.request("/lg/dyn/events", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      envelope: { moment: "screen_seen", event_id: eventId, quote_id: quote, variant_id: mintPublicId("funnel_variant"),
        visitor_id: "visitor", ts: Date.now(), props: {}, test: false },
      cells: ["screen", "view"], values: { "ready:test_visit": false }, fb_fired: [],
      page: { url: "https://quote.example/lg/test", referrer: "" },
    }),
  }, bindings, ctx);
  await Promise.all(promises);
  expect(response.status).toBe(202);
  expect(await response.json()).toEqual({ accepted: 2 });
  const sends = fetchPartner.mock.calls.map(([url, init]) => ({
    url: new URL(String(url)), body: JSON.parse(String(init?.body)),
  }));
  expect(sends).toHaveLength(3);
  expect(sends.find(send => send.url.hostname === "api2.amplitude.com")?.body.events).toMatchObject([
    { event_type: "screen_seen", event_properties: { test: true, marked: true } },
  ]);
  for (const id of pixels) {
    const capi = sends.find(send => send.url.hostname === "graph.facebook.com" && send.url.pathname === "/v20.0/" + id + "/events");
    expect(capi?.body).toMatchObject({ test_event_code: code, data: [{ event_name: "ViewContent", event_id: eventId }] });
  }
});

it.each([
  ["missing flow", null], ["unset", '{"v":1}'], ["false", '{"test_all":false}'],
  ["a string", '{"test_all":"true"}'], ["invalid JSON", "{broken"],
] as const)("keeps the connector area usable and test marking off for %s", async (_name, json) => {
  if (json !== null) await saveFlow(json);
  expect(await loadConnectorsArea(bindings.DB, quote)).toEqual({ quoteId, area, testAll: false });
});

it("refreshes the cached test setting when Flow invalidates this quote", async () => {
  expect((await loadConnectorsArea(bindings.DB, quote))?.testAll).toBe(false);
  await saveFlow('{"v":1,"test_all":true}');
  forgetConnectorsArea(quote);
  expect((await loadConnectorsArea(bindings.DB, quote))?.testAll).toBe(true);
  await saveFlow('{"v":1}');
  forgetConnectorsArea(quote);
  expect((await loadConnectorsArea(bindings.DB, quote))?.testAll).toBe(false);
});
