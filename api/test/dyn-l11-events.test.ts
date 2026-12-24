import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintPublicId } from "../src/leadgen/ids";
import { loadConnectorsArea } from "../src/public/leadgen/dynamic/l11/server/area-cache";
import type { BuiltRequest, EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import { sendBuilt } from "../src/public/leadgen/dynamic/l11/server/send";
import type { Cell, CellField, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import type { DynEventEnvelope } from "../src/public/leadgen/dynamic/shared/moments";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const router = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);
const quoteId = 41;
const pixels = ["123456", "987654"];
const amplitude: Connector = {
  id: crypto.randomUUID(), name: "Amplitude", kind: "web", preset: "amplitude", web: PRESETS.amplitude.defaults,
};
const facebook: Connector = {
  id: crypto.randomUUID(), name: "Facebook", kind: "facebook", preset: "facebook_server",
  facebook: { browser: true, server: true, api_version: "v20.0", pixel_ids: pixels },
};
const loops: Connector = {
  id: crypto.randomUUID(), name: "Loops", kind: "web", preset: "loops", web: PRESETS.loops.defaults,
};
const partner: Connector = {
  id: crypto.randomUUID(), name: "Other partner", kind: "web",
  web: { method: "POST", url: "https://custom.example/events", body: "json", headers: [] },
};
const ampHost = "api2.amplitude.com", fbHost = "graph.facebook.com", loopsHost = "app.loops.so";
const capiKey = "fixture-capi-access-key", testCode = "fixture-fb-test-code";

function picked(name: string, ref: string, group?: CellField["group"]): CellField {
  return { name, group, source: { template: "{{v:pick}}", spans: { pick: { var: ref } } } };
}

function cell(key: string, connector: Connector, rules: Cell["rules"] = {}, fields: CellField[] = []): Cell {
  return { key, connector_id: connector.id, event: key, rules, fields };
}

function area(connectors: Connector[], cells: Cell[], moment: DynEventEnvelope["moment"] = "purchase"): ConnectorsArea {
  return { v: 1, connectors, plan: [{ moment, cells }] };
}

const ampCell = cell("analytics", amplitude, {}, [picked("amount", "calc:price")]);
const fbCell = cell("conversion", facebook);
const testPartners = area([amplitude, facebook], [ampCell, { ...fbCell, rules: { only_if_browser_fired: true } }]);

interface Payload {
  envelope: Omit<DynEventEnvelope, "test"> & { test?: boolean };
  cells: string[];
  values: Record<string, unknown>;
  formatContexts?: EventContext["formatContexts"];
  fb_fired?: string[];
  page: { url: string; referrer: string };
  test_token?: string;
}

describe("POST /lg/dyn/events", () => {
  let sqlite: SqliteDb;
  let bindings: Env;
  let quote: string;
  let pending: Promise<unknown>[];
  const fetchPartner = vi.fn<typeof fetch>();

  function addQuote(id: number, publicId: string) {
    return bindings.DB.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (?, ?, 'Event delivery', 'quote_funnel', '[]')`).bind(id, publicId).run();
  }

  function save(settings: ConnectorsArea | string, settingsArea: "connectors" | "flow" = "connectors") {
    return bindings.DB.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)
      ON CONFLICT (quote_id, area) DO UPDATE SET json = excluded.json`)
      .bind(quoteId, settingsArea, typeof settings === "string" ? settings : JSON.stringify(settings)).run();
  }

  beforeEach(async () => {
    sqlite = createDb("0092");
    bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "fixture-only-events-signing-key" };
    quote = mintPublicId("quote");
    await addQuote(quoteId, quote);
    for (const [connector, name, value] of [
      [amplitude, "api_key", "fixture-amplitude-key"], [facebook, "capi_token", capiKey],
      [facebook, "test_event_code", testCode], [loops, "api_key", "fixture-loops-key"],
    ] as const) {
      await vaultPut(bindings.DB, bindings, { kind: "connector", id: connector.id }, name, value);
    }
    pending = [];
    fetchPartner.mockReset().mockImplementation(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchPartner);
  });

  afterEach(async () => {
    try { await Promise.all(pending); }
    finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      sqlite.close();
    }
  });

  function visit(cells = [ampCell.key, fbCell.key]): Payload {
    return {
      envelope: { moment: "purchase", event_id: crypto.randomUUID(), quote_id: quote, variant_id: mintPublicId("funnel_variant"),
        visitor_id: "lgv-fixture", ts: Date.now(), props: {} },
      cells, values: { "calc:price": 37 }, page: { url: "https://quote.example/buy", referrer: "https://quote.example/" },
    };
  }

  function raw(body: string, headers: Record<string, string> = {}) {
    return router.request("/lg/dyn/events", { method: "POST", body, headers: { "content-type": "application/json", ...headers } },
      bindings, { waitUntil(work) { pending.push(work); }, passThroughOnException() {}, props: {} });
  }

  async function submit(body: Payload, headers?: Record<string, string>) {
    const res = await raw(JSON.stringify(body), headers);
    expect(res.status).toBe(202);
    await Promise.all(pending);
    return res.json();
  }

  function receipts(host: string) {
    return fetchPartner.mock.calls.map(([input, init]) => ({
      url: new URL(String(input)), body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    })).filter(call => call.url.hostname === host);
  }

  async function token(id = quoteId, test = true) {
    const secret = await testVisitSecret(bindings);
    if (!secret) throw new Error("Fixture needs a test signing key");
    return mintTestToken(secret, id, { test, forceOffer: test ? undefined : "forced-offer" }, Math.floor(Date.now() / 1000));
  }

  it("acknowledges two cells while Amplitude and both CAPI requests are still in flight", async () => {
    const settings = area([amplitude, facebook], [ampCell]);
    settings.plan.push({ moment: "purchase", cells: [fbCell] });
    await save(settings);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    fetchPartner.mockImplementation(async () => { await gate; return new Response(null, { status: 204 }); });
    const body = visit();
    Object.assign(body.page, { userAgent: "spoofed", clientIp: "192.0.2.99" });
    let response: Response | undefined;
    const posted = Promise.resolve(raw(JSON.stringify(body), { "user-agent": "Fixture browser", "cf-connecting-ip": "192.0.2.8" }))
      .then(res => { response = res; });
    try {
      await vi.waitFor(() => {
        expect(response?.status).toBe(202);
        expect(pending.length).toBeGreaterThan(0);
        expect(fetchPartner).toHaveBeenCalledTimes(3);
      });
    } finally { release(); await posted; }
    expect(await response!.json()).toEqual({ accepted: 2 });
    const analytics = receipts(ampHost)[0]?.body;
    expect(analytics).toMatchObject({
      events: [{ insert_id: expect.any(String), event_properties: { amount: 37 } }],
    });
    expect(analytics).not.toHaveProperty("events.0.insert_id", body.envelope.event_id);
    expect(receipts(fbHost).map(r => r.url.pathname).sort()).toEqual(pixels.map(id => "/v20.0/" + id + "/events"));
    for (const r of receipts(fbHost)) expect(r.body).toMatchObject({ data: [{
      event_id: body.envelope.event_id, event_source_url: body.page.url,
      user_data: { client_user_agent: "Fixture browser", client_ip_address: "192.0.2.8" },
    }] });
    expect(await submit(body)).toEqual({ duplicate: true });
    expect(fetchPartner).toHaveBeenCalledTimes(3);
  });

  it("intersects the requested keys with server cells for this moment", async () => {
    const browser: Connector = { ...facebook, facebook: { ...facebook.facebook!, server: false } };
    const settings = area([amplitude, browser], [ampCell, cell("unselected", amplitude), cell("browser", browser)]);
    settings.plan.push({ moment: "answer", cells: [cell("different-moment", amplitude)] });
    await save(settings);
    expect(await submit(visit([ampCell.key, ampCell.key, "browser", "different-moment", "unknown"]))).toEqual({ accepted: 1 });
    expect(fetchPartner).toHaveBeenCalledTimes(1);
    expect(receipts(ampHost)[0]?.body).toMatchObject({ events: [{ event_type: ampCell.event }] });
  });

  it("applies purchase, account and required-field rules to the selected cells", async () => {
    const cells = [
      cell("first", partner, { first_purchase_only: true }),
      cell("plan", partner, { plans_only: true }),
      cell("new", partner, { new_accounts_only: true }),
      cell("required", partner, { require: ["label", "count", "opted"] }, [
        { ...picked("label", "answer:label"), transforms: ["trim"] }, picked("count", "calc:count"), picked("opted", "ready:opted"),
      ]),
    ];
    await save(area([partner], cells));
    const rejected = visit(cells.map(c => c.key));
    rejected.envelope.props = { first_purchase: "returning", kind: "addon" };
    rejected.values = { "ready:already_customer": true, "answer:label": "  ", "calc:count": 0, "ready:opted": false };
    expect(await submit(rejected)).toEqual({ accepted: 0 });
    expect(fetchPartner).not.toHaveBeenCalled();
    const accepted = visit(rejected.cells);
    accepted.envelope.props = { first_purchase: "first", kind: "plan" };
    accepted.values = { ...rejected.values, "ready:already_customer": false, "answer:label": "  ok  " };
    expect(await submit(accepted)).toEqual({ accepted: 4 });
    expect(receipts("custom.example").map(r => r.body)).toContainEqual({ event: "required", label: "ok", count: 0, opted: false });
    expect(fetchPartner).toHaveBeenCalledTimes(4);
  });

  it("checks the final value of a required field after a later mapping overwrites it", async () => {
    const target = cell("mapped", partner, { require: ["label"] }, [
      picked("label", "answer:initial"), picked("label", "answer:replacement"),
    ]);
    await save(area([partner], [target]));
    for (const [replacement, accepted] of [["", 0], ["final", 1]] as const) {
      const body = visit([target.key]);
      body.values = { "answer:initial": "original", "answer:replacement": replacement };
      expect(await submit(body)).toEqual({ accepted });
    }
    expect(receipts("custom.example").map(r => r.body)).toEqual([{ event: "mapped", label: "final" }]);
  });

  it("uses only configured pixels reported for this event without changing the next event's destinations", async () => {
    await save(testPartners);
    for (const id of [pixels[1]!, pixels[0]!]) {
      const body = visit([fbCell.key]);
      body.fb_fired = [id, id, "555555"];
      expect(await submit(body)).toEqual({ accepted: 1 });
      expect(receipts(fbHost).at(-1)?.url.pathname).toBe("/v20.0/" + id + "/events");
    }
    expect(await submit(visit([fbCell.key]))).toEqual({ accepted: 0 });
    expect(fetchPartner).toHaveBeenCalledTimes(2);
  });

  it("requires a first name that survives Facebook user-data normalization", async () => {
    const target = cell("registration", facebook, { require: ["fn"] }, [picked("fn", "answer:first_name", "user_data")]);
    await save(area([facebook], [target]));
    for (const [name, accepted] of [["1234", 0], [" Alice ", 1]] as const) {
      const body = visit([target.key]);
      body.values = { "answer:first_name": name };
      expect(await submit(body)).toEqual({ accepted });
    }
    const calls = receipts(fbHost);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.body).toMatchObject({ data: [{ user_data: { fn: expect.stringMatching(/^[0-9a-f]{64}$/) } }] });
    }
  });

  it.each(["header", "beacon"])("marks Amplitude and both CAPI pixels for a signed %s test visit", async carrier => {
    await save(testPartners);
    const body = visit();
    body.fb_fired = [];
    body.envelope.test = false;
    const signed = await token();
    if (carrier === "beacon") body.test_token = signed;
    expect(await submit(body, carrier === "header" ? { "x-lg-test": signed } : {})).toEqual({ accepted: 2 });
    expect(receipts(ampHost)[0]?.body).toMatchObject({ events: [{ event_properties: { test: true } }] });
    expect(receipts(fbHost).map(r => r.body.test_event_code)).toEqual([testCode, testCode]);
  });

  it.each(["other quote", "offer only", "invalid signature", "no token"])("ignores a browser test flag with %s", async reason => {
    await save(testPartners);
    const body = visit();
    body.envelope.test = true;
    body.fb_fired = [pixels[0]!];
    const headers: Record<string, string> = {};
    if (reason === "other quote") {
      await addQuote(42, mintPublicId("quote"));
      headers["x-lg-test"] = await token(42);
      body.test_token = await token(); // The supplied header takes precedence.
    } else if (reason === "offer only") headers["x-lg-test"] = await token(quoteId, false);
    else if (reason === "invalid signature") headers["x-lg-test"] = (await token()).split(".")[0] + ".invalid";
    expect(await submit(body, headers)).toEqual({ accepted: 2 });
    expect(receipts(ampHost)[0]?.body).not.toHaveProperty("events.0.event_properties.test", true);
    expect(receipts(fbHost)).toHaveLength(1);
    expect(receipts(fbHost)[0]?.body).not.toHaveProperty("test_event_code");
  });

  it("treats a signed link as an ordinary visit when the test signing key is unset", async () => {
    const signed = await token();
    delete bindings.LEADGEN_CONFIG_SIGNING_KEY;
    const fact = cell("fact", partner, {}, [{ name: "test", source: { event: "test" } }]);
    await save(area([partner], [fact]));
    expect(await submit(visit([fact.key]), { "x-lg-test": signed })).toEqual({ accepted: 1 });
    expect(receipts("custom.example")[0]?.body).toEqual({ event: "fact", test: false });
  });

  it("uses the verified quote test flag when a partner field picks the test-visit variable", async () => {
    const target = cell("marker", partner, {}, [picked("testVisit", "ready:test_visit")]);
    await save(area([partner], [target]));
    await addQuote(42, mintPublicId("quote"));
    for (const [id, claimed] of [[42, true], [quoteId, false], [quoteId, undefined]] as const) {
      const body = visit([target.key]);
      body.envelope.test = claimed;
      body.values = claimed === undefined ? {} : { "ready:test_visit": claimed };
      expect(await submit(body, { "x-lg-test": await token(id) })).toEqual({ accepted: 1 });
    }
    expect(receipts("custom.example").map(r => r.body.testVisit)).toEqual([false, true, true]);
  });

  it("applies the default Loops test-address pattern to the transformed contact email", async () => {
    const target = cell("contact", loops, {}, [
      picked("email", "answer:event_email"), { ...picked("email", "answer:email", "contact"), transforms: ["trim", "lower"] },
    ]);
    await save(area([loops], [target]));
    const signed = { "x-lg-test": await token() };
    for (const [contact, event, test, accepted] of [
      ["real@customer.example", "decoy@test.com", true, 0], ["  QA@EXAMPLE.COM  ", "real@customer.example", true, 1],
      ["real@customer.example", "decoy@test.com", false, 1],
    ] as const) {
      const body = visit([target.key]);
      body.values = { "answer:event_email": event, "answer:email": contact };
      expect(await submit(body, test ? signed : {})).toEqual({ accepted });
    }
    expect(receipts(loopsHost).map(r => r.body.email)).toEqual(["qa@example.com", "real@customer.example"]);
  });

  it("sends an allowed picked Loops mailbox containing literal vault syntax", async () => {
    const target = cell("recipient", loops, {}, [picked("email", "answer:email", "contact")]);
    await save(area([loops], [target]));
    const email = "{{vault:literal}}@test.com";
    const body = visit([target.key]);
    body.values = { "answer:email": email };
    expect(await submit(body, { "x-lg-test": await token() })).toEqual({ accepted: 1 });
    expect(receipts(loopsHost).map(r => r.body.email)).toEqual([email]);
  });

  it("withholds a mutable Loops recipient on a test visit and permits it on an unrestricted visit", async () => {
    const target = cell("saved-recipient", loops, {}, [{ name: "email", group: "contact", source: { vault: "mailbox" } }]);
    await save(area([loops], [target]));
    const testMailbox = "fixture-recipient@test.com";
    await vaultPut(bindings.DB, bindings, { kind: "connector", id: loops.id }, "mailbox", testMailbox);
    expect(await submit(visit([target.key]), { "x-lg-test": await token() })).toEqual({ accepted: 0 });
    expect(fetchPartner).not.toHaveBeenCalled();
    const rows = await bindings.DB.prepare("SELECT id FROM leadgen_dyn_event_retries WHERE connector_id = ?")
      .bind(loops.id).all();
    expect(rows.results).toEqual([]);
    expect(await submit(visit([target.key]))).toEqual({ accepted: 1 });
    expect(receipts(loopsHost).map(r => r.body.email)).toEqual([testMailbox]);
  });

  it("replays a failed Loops test send to the same picked mailbox with the rotated credential", async () => {
    const target = cell("retry-recipient", loops, {}, [picked("email", "answer:email", "contact")]);
    await save(area([loops], [target]));
    const email = "stable-recipient@test.com";
    const body = visit([target.key]);
    body.values = { "answer:email": email };
    fetchPartner.mockImplementationOnce(async () => new Response("Service unavailable", { status: 500 }));
    expect(await submit(body, { "x-lg-test": await token() })).toEqual({ accepted: 1 });
    const rows = await bindings.DB.prepare("SELECT connector_id, request_json, last_status, test FROM leadgen_dyn_event_retries WHERE event_id = ?")
      .bind(body.envelope.event_id).all<{ connector_id: string; request_json: string; last_status: number; test: number }>();
    expect(rows.results).toHaveLength(1);
    const row = rows.results[0]!;
    expect(row).toMatchObject({ connector_id: loops.id, last_status: 500, test: 1 });
    const request = JSON.parse(row.request_json) as BuiltRequest;
    expect(new Headers(request.headers).get("authorization")).toBe("Bearer {{vault:api_key}}");
    expect(row.request_json).not.toContain("fixture-loops-key");
    const rotated = "fixture-rotated-loops-key";
    await vaultPut(bindings.DB, bindings, { kind: "connector", id: row.connector_id }, "api_key", rotated);
    expect(await sendBuilt(bindings, request, { connectorId: row.connector_id })).toMatchObject({ ok: true });
    expect(receipts(loopsHost).map(call => call.body.email)).toEqual([email, email]);
    expect(fetchPartner.mock.calls.map(([, init]) => new Headers(init?.headers).get("authorization")))
      .toEqual(["Bearer fixture-loops-key", "Bearer " + rotated]);
  });

  it("reads a saved Loops domain pattern as a literal email ending on ordinary visits", async () => {
    const restricted = { ...loops, web: { ...loops.web!, test_addresses_only: true, test_address_pattern: "@qa\\.invalid$" } };
    const target = cell("contact", restricted, {}, [picked("email", "answer:email")]);
    await save(area([restricted], [target]));
    for (const [email, accepted] of [["qa@example.com", 0], ["qa@qa.invalid", 1], ["qa@QA.INVALID", 1], ["qa@qaXinvalid", 0]] as const) {
      const body = visit([target.key]);
      body.values = { "answer:email": email };
      expect(await submit(body)).toEqual({ accepted });
    }
    expect(receipts(loopsHost).map(r => r.body.email)).toEqual(["qa@qa.invalid", "qa@QA.INVALID"]);
  });

  it.each(["test link", "toggle"])("matches the list of literal Loops endings for a %s", async mode => {
    const restricted = { ...loops, web: { ...loops.web!, test_addresses_only: mode === "toggle",
      test_address_pattern: " @walk.invalid , @example.com, " } };
    const target = cell("contact", restricted, {}, [picked("email", "answer:email")]);
    await save(area([restricted], [target]));
    const headers = mode === "test link" ? { "x-lg-test": await token() } : undefined;
    for (const [email, accepted] of [
      ["qa@Walk.Invalid", 1], ["qa@example.com", 1], ["{{vault:literal}}@WALK.INVALID", 1],
      ["qa@walkXinvalid", 0], ["qa@walk.invalid.other", 0], ["qa@other.invalid", 0],
    ] as const) {
      const body = visit([target.key]);
      body.values = { "answer:email": email };
      expect(await submit(body, headers)).toEqual({ accepted });
    }
    expect(receipts(loopsHost).map(r => r.body.email)).toEqual(["qa@Walk.Invalid", "qa@example.com", "{{vault:literal}}@WALK.INVALID"]);
  });

  // R7-335: "Ending entry requires "@" or exact match". Without "@" an entry is the whole domain, never the tail of a longer one.
  it.each(["test link", "toggle"])("takes a Loops test ending without an at sign as the exact domain for a %s", async mode => {
    const restricted = { ...loops, web: { ...loops.web!, test_addresses_only: mode === "toggle",
      test_address_pattern: "example.com, +qa@test.invalid" } };
    const target = cell("contact", restricted, {}, [picked("email", "answer:email")]);
    await save(area([restricted], [target]));
    const headers = mode === "test link" ? { "x-lg-test": await token() } : undefined;
    for (const [email, accepted] of [
      ["customer@not" + "example.com", 0], ["customer@shop.example.com", 0], ["qa@" + "Example.com", 1],
      ["me+qa@test.invalid", 1], ["me@test.invalid", 0],
    ] as const) {
      const body = visit([target.key]);
      body.values = { "answer:email": email };
      expect(await submit(body, headers), email).toEqual({ accepted });
    }
    expect(receipts(loopsHost).map(r => r.body.email)).toEqual(["qa@" + "Example.com", "me+qa@test.invalid"]);
  });

  it("never interprets an old unrestricted expression as a matching test address", async () => {
    const restricted = { ...loops, web: { ...loops.web!, test_addresses_only: true, test_address_pattern: ".*" } };
    const target = cell("contact", restricted, {}, [picked("email", "answer:email")]);
    await save(area([restricted], [target]));
    const body = visit([target.key]);
    body.values = { "answer:email": "ordinary@customer.invalid" };
    expect(await submit(body)).toEqual({ accepted: 0 });
    expect(fetchPartner).not.toHaveBeenCalled();
  });

  it("uses the Loops recipient for a required email on an ordinary visit", async () => {
    const target = cell("contact", loops, { require: ["email"] }, [
      picked("email", "answer:event_email"), picked("email", "answer:contact_email", "contact"),
    ]);
    await save(area([loops], [target]));
    for (const [contact, accepted] of [["", 0], ["person@customer.example", 1]] as const) {
      const body = visit([target.key]);
      body.values = { "answer:event_email": "event@customer.example", "answer:contact_email": contact };
      expect(await submit(body)).toEqual({ accepted });
    }
    expect(receipts(loopsHost).map(r => r.body.email)).toEqual(["person@customer.example"]);
  });

  it("sends public answers while withholding stale secret-answer mappings and hidden moment values", async () => {
    const hidden = "never-send-this-hidden-value";
    const fields = [picked("label", "answer:label"), picked("hidden", "answer:pin"),
      picked("answer", "ready:m_answer"), picked("words", "ready:m_answer_words")];
    const target = cell("submission", partner, {}, fields);
    const settings = area([partner], [target], "answer");
    settings.secret_answers = ["pin"];
    await save(settings);
    const body = visit([target.key]);
    body.envelope.moment = "answer";
    body.envelope.props = { question_key: "pin", answer: hidden, answer_words: hidden };
    body.values = { "answer:label": "visible", "answer:pin": hidden, "ready:m_answer": hidden, "ready:m_answer_words": hidden };
    expect(await submit(body)).toEqual({ accepted: 1 });
    const calls = receipts("custom.example");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toMatchObject({ label: "visible" });
    expect(JSON.stringify(calls)).not.toContain(hidden);
  });

  it("delivers formatted spans using the posted choice labels and currency, and preserves a raw pick of the same answer", async () => {
    const target = cell("formatted", partner, { require: ["goal"] }, [
      { name: "goal", source: { template: "{{v:g}}", spans: { g: { var: "answer:goal", format: "words" } } } },
      picked("raw", "answer:goal"),
      { name: "summary", source: { template: "{{v:weight}} / {{v:price}}", spans: {
        weight: { var: "answer:weight", format: "kg_lbs" }, price: { var: "ready:price", format: "money" },
      } } },
      { name: "hidden", source: { template: "{{v:p}}", spans: { p: { var: "answer:pin", format: "words" } } } },
    ]);
    await save({ ...area([partner], [target]), secret_answers: ["pin"] });
    const body = visit([target.key]);
    body.values = { "answer:goal": "build_strength", "answer:weight": 10, "ready:price": 0, "answer:pin": "unpublished" };
    body.formatContexts = {
      "answer:goal": { locale: "en-US", choices: [{ value: "build_strength", label: "Build strength" }] },
      "ready:price": { locale: "en-US", currency: "EUR" },
      "answer:pin": { locale: "en-US", choices: [{ value: "unpublished", label: "Hidden answer" }] },
    };
    expect(await submit(body)).toEqual({ accepted: 1 });
    expect(receipts("custom.example")[0]?.body).toEqual({ event: "formatted", goal: "Build strength", raw: "build_strength", summary: "22 lbs / €0.00" });
  });

  it("queues only a failing destination with the original vault references", async () => {
    await save(testPartners);
    const path = "/v20.0/" + pixels[0] + "/events";
    fetchPartner.mockImplementation(async input => new URL(String(input)).pathname === path
      ? new Response("Rejected " + capiKey, { status: 500 }) : new Response(null, { status: 204 }));
    const body = visit();
    expect(await submit(body, { "x-lg-test": await token() })).toEqual({ accepted: 2 });
    const failed = receipts(fbHost).find(r => r.url.pathname === path)!;
    expect(failed.url.searchParams.get("access_token")).toBe(capiKey);
    expect(failed.body.test_event_code).toBe(testCode);
    const rows = await bindings.DB.prepare("SELECT * FROM leadgen_dyn_event_retries WHERE quote_id = ?")
      .bind(quoteId).all<{ request_json: string }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]).toMatchObject({ connector_id: facebook.id, connector_name: facebook.name,
      event_id: body.envelope.event_id, moment: "purchase", last_status: 500, status: "pending", test: 1 });
    const stored = JSON.parse(rows.results[0]!.request_json) as { url: string; body: string };
    expect(new URL(stored.url).searchParams.get("access_token")).toBe("{{vault:capi_token}}");
    expect(JSON.parse(stored.body)).toMatchObject({ test_event_code: "{{vault:test_event_code}}" });
    for (const key of [capiKey, testCode]) expect(JSON.stringify(rows.results)).not.toContain(key);
  });

  it("alerts once on a permanent partner rejection without storing a retry", async () => {
    await save(area([amplitude], [ampCell]));
    Object.assign(bindings, { SLACK_BOT_TOKEN: "fixture-bot", SLACK_ALERT_CHANNEL: "fixture-channel" });
    const pickedValue = "private-fixture-amount";
    fetchPartner.mockImplementation(async input => new URL(String(input)).hostname === "slack.com"
      ? new Response('{"ok":true}') : new Response("Rejected amount " + pickedValue, { status: 401 }));
    const body = visit([ampCell.key]);
    body.values["calc:price"] = pickedValue;
    expect(await submit(body)).toEqual({ accepted: 1 });
    expect(receipts(ampHost)[0]?.body).toMatchObject({ events: [{ event_properties: { amount: pickedValue } }] });
    const alerts = receipts("slack.com");
    expect(alerts).toHaveLength(1);
    const [message, context] = String(alerts[0]!.body.text).split("\n");
    expect(message).toBe("A partner send failed and cannot be retried");
    const details = JSON.parse(context!) as Record<string, unknown>;
    expect(details).toMatchObject({ moment: "purchase", status: 401, error: expect.any(String), test: false });
    expect(Object.values(details)).toEqual(expect.arrayContaining([amplitude.name, body.envelope.event_id]));
    expect(Object.values(details).some(v => v === quoteId || v === quote)).toBe(true);
    expect(context).not.toContain(pickedValue);
    expect(context).not.toContain("fixture-amplitude-key");
    const rows = await bindings.DB.prepare("SELECT id FROM leadgen_dyn_event_retries WHERE event_id = ?")
      .bind(body.envelope.event_id).all();
    expect(rows.results).toEqual([]);
  });

  it.each([
    ["moment", "unsupported-moment"], ["event_id", "x".repeat(81)], ["quote_id", mintPublicId("funnel_variant")],
  ])("returns 400 for an invalid %s without echoing the body", async (key, value) => {
    const body = visit();
    Object.assign(body.envelope, { [key]: value });
    body.values = { "answer:pin": "client-value-that-must-not-be-echoed" };
    const res = await raw(JSON.stringify(body));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain(body.values["answer:pin"]);
    expect(fetchPartner).not.toHaveBeenCalled();
  });

  it("enforces 64 KiB on actual UTF-8 bytes and accepts the boundary", async () => {
    await save(area([amplitude], [ampCell]));
    const body = visit([ampCell.key]);
    body.envelope.event_id = "x".repeat(80);
    body.values["answer:label"] = "\u00e9".repeat(500);
    const serialized = JSON.stringify(body);
    const boundary = serialized + " ".repeat(65_536 - new TextEncoder().encode(serialized).length);
    for (const headers of [{}, { "content-length": "1" }] as Record<string, string>[]) {
      expect((await raw(boundary + " ", headers)).status).toBe(413);
    }
    expect(fetchPartner).not.toHaveBeenCalled();
    const accepted = await raw(boundary);
    expect(accepted.status).toBe(202);
    expect(await accepted.json()).toEqual({ accepted: 1 });
    await Promise.all(pending);
    expect(fetchPartner).toHaveBeenCalledTimes(1);
  });

  it("uses the quote's cached area for 30 seconds and recovers immediately after a corrupt read", async () => {
    const initial = area([amplitude], [ampCell]);
    const updated = area([facebook], [fbCell]);
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    await save(initial);
    expect(await loadConnectorsArea(bindings.DB, quote)).toEqual({ quoteId, area: initial, testAll: false });
    await save("{broken");
    clock.mockReturnValue(now + 29_999);
    expect(await loadConnectorsArea(bindings.DB, quote)).toEqual({ quoteId, area: initial, testAll: false });
    clock.mockReturnValue(now + 30_001);
    expect(await loadConnectorsArea(bindings.DB, quote)).toBeNull();
    expect(await submit(visit())).toEqual({ accepted: 0 });
    await save(updated);
    expect(await loadConnectorsArea(bindings.DB, quote)).toEqual({ quoteId, area: updated, testAll: false });
    expect(fetchPartner).not.toHaveBeenCalled();
  });

  it("loads testAll from the quote's saved flow settings", async () => {
    const connectors = area([amplitude], [ampCell]);
    await save(connectors);
    await save('{"test_all":true}', "flow");
    expect(await loadConnectorsArea(bindings.DB, quote)).toEqual({ quoteId, area: connectors, testAll: true });
  });
});
