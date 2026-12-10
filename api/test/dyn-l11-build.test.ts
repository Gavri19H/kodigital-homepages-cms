import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildCellRequests, MissingKeyError, requestShapeForRetry, resolveSecrets, resolveSource, setPath,
  type EventContext, type PresetDef,
} from "../src/public/leadgen/dynamic/l11/server/build";
import { applyTransforms } from "../src/public/leadgen/dynamic/l11/server/transforms";
import type { Cell, Connector, FieldSource, Transform, WebSpec } from "../src/public/leadgen/dynamic/l11/shared/model";

const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const iso = "2024-05-12T15:20:10.125Z";
const ms = Date.parse(iso);
const seconds = Math.floor(ms / 1000);

describe("ordered field transforms", () => {
  const cases: [string, unknown, Transform[] | undefined, unknown][] = [
    ["no transforms", [0, false], undefined, [0, false]],
    ["exact UTF-8 bytes", " Zoë 雪 ", ["sha256"], digest(" Zoë 雪 ")],
    ["empty hash input", "", ["sha256"], ""],
    ["absent hash input", undefined, ["sha256"], undefined],
    ["lower keeps whitespace", " AÉ ", ["lower"], " aé "],
    ["upper keeps whitespace", " aß ", ["upper"], " ASS "],
    ["trim keeps case", "\n A\t", ["trim"], "A"],
    ["trim then lower then hash", " ÉM@Example.COM ", ["trim", "lower", "sha256"], digest("ém@example.com")],
    ["US phone", "(212) 555-0123", ["e164"], "+12125550123"],
    ["international phone", "+44 (20) 7946-0958", ["e164"], "+442079460958"],
    ["other digit lengths and leading zeros", "00-32", ["e164"], "+0032"],
    ["phone without digits", " - ", ["e164"], ""],
    ["empty phone", "", ["e164"], ""],
    ["finite number", " 12.75 ", ["number"], 12.75],
    ["zero", "0", ["number"], 0],
    ["nonfinite number", Infinity, ["number"], undefined],
    ["invalid number", "unknown", ["number"], undefined],
    ["number to text", 0, ["text"], "0"],
    ["boolean to text", false, ["text"], "false"],
    ["true word", " Yes ", ["bool"], true],
    ["false word", "false", ["bool"], false],
    ["boolean zero", 0, ["bool"], false],
    ["UTC ISO", ms, ["iso_date"], iso],
    ["seconds", iso, ["unix_s"], seconds],
    ["milliseconds", iso, ["unix_ms"], ms],
    ["epoch zero", 0, ["iso_date"], "1970-01-01T00:00:00.000Z"],
    ["invalid date", "not a date", ["iso_date"], undefined],
    ["absent default", undefined, [{ default: " USD " }, "trim", "lower"], "usd"],
    ["empty default", "", [{ default: "USD" }], "USD"],
    ["default after invalid conversion", "abc", ["number", { default: "7" }, "number"], 7],
    ["keep zero", 0, [{ default: "1" }], 0],
    ["keep false", false, [{ default: "true" }], false],
    ["keep null", null, [{ default: "USD" }], null],
  ];
  it.each(cases)("%s", async (_label, input, transforms, expected) => {
    expect(await applyTransforms(input, transforms)).toEqual(expected);
  });
});

const ctx: EventContext = {
  envelope: {
    event_id: "purchase-123", moment: "purchase", quote_id: "q1", variant_id: "v1",
    visitor_id: "visitor-1", ts: ms, test: false, props: { test: true },
  },
  values: { "calc:price": 0, "answer:plans": ["week", "month"], "ready:new": false },
  page: { url: "https://walk.example/quote", referrer: "https://walk.example/", userAgent: "Test agent", clientIp: "192.0.2.8" },
};
const testVisit: EventContext = { ...ctx, envelope: { ...ctx.envelope, test: true } };
const web: WebSpec = { method: "POST", url: "https://partner.example/events", body: "json", headers: [] };
function connector(spec: Partial<WebSpec> = {}): Connector {
  return { id: "partner", name: "Partner", kind: "web", web: { ...web, ...spec } };
}
function cell(fields: Cell["fields"] = []): Cell {
  return { key: "purchase-cell", connector_id: "partner", event: "PartnerPurchase", fields, rules: {} };
}
const picked = (ref: string): FieldSource => ({ template: "{{v:pick}}", spans: { pick: { var: ref } } });

describe("field sources and paths", () => {
  it("keeps the type of a lone picker and interpolates mixed and repeated spans as text", () => {
    expect(resolveSource(picked("answer:plans"), ctx)).toBe(ctx.values["answer:plans"]);
    expect(resolveSource(picked("calc:price"), ctx)).toBe(0);
    expect(resolveSource(picked("ready:new"), ctx)).toBe(false);
    expect(resolveSource(picked("ready:absent"), ctx)).toBeUndefined();
    expect(resolveSource({ template: " {{v:p}}:{{v:p}}/{{v:x}}", spans: {
      p: { var: "calc:price" }, x: { var: "ready:absent" },
    } }, ctx)).toBe(" 0:0/");
    expect(resolveSource({ template: "{{v:p}}\n", spans: { p: { var: "ready:new" } } }, ctx)).toBe("false\n");
    expect(resolveSource({ const: false }, ctx)).toBe(false);
    expect(resolveSource({ vault: "api_key" }, ctx)).toBe("{{vault:api_key}}");
  });

  it("reads every event fact from the envelope or page", () => {
    const facts: Record<Extract<FieldSource, { event: unknown }>["event"], unknown> = {
      event_id: "purchase-123", event_name: "purchase", ts_ms: ms, ts_s: seconds, ts_iso: iso,
      page_url: ctx.page.url, referrer: ctx.page.referrer, user_agent: ctx.page.userAgent, client_ip: ctx.page.clientIp, test: false,
    };
    for (const key of Object.keys(facts) as Array<keyof typeof facts>) {
      expect(resolveSource({ event: key }, ctx)).toEqual(facts[key]);
    }
    expect(resolveSource({ event: "test" }, testVisit)).toBe(true);
    expect(resolveSource({ event: "page_url" }, { ...ctx, page: {} })).toBeUndefined();
  });

  it("sets sibling fields and nested array indexes without creating parents for missing values", () => {
    const fields = {};
    setPath(fields, "events[0].event_properties.plan_type", "monthly");
    setPath(fields, "events[0].event_properties.prices[0][0]", 0);
    setPath(fields, "events[1].trial", false);
    setPath(fields, "events[2].unused.leaf", undefined);
    setPath(fields, "absent[0].value", undefined);
    expect(fields).toEqual({ events: [{ event_properties: { plan_type: "monthly", prices: [[0]] } }, { trial: false }] });
  });

  it("extends an object field without changing its source or inherited properties", () => {
    const fields: Record<string, unknown> = {};
    const source = { initial: "yes" };
    setPath(fields, "first", source);
    setPath(fields, "first.next", 2);
    setPath(fields, "constructor.name", "partner");
    expect(source).toEqual({ initial: "yes" });
    expect(fields).toEqual({ first: { initial: "yes", next: 2 }, constructor: { name: "partner" } });
    expect(Object.name).toBe("Object");
  });
});

describe("server request shapes", () => {
  // INT-F11c: a plain web address carries the cell's event name; an operator field named "event" wins.
  it("names the event for the receiver unless the operator maps a field called event", async () => {
    const [named] = await buildCellRequests(connector(), cell([{ name: "plan", source: { const: "week" } }]), ctx);
    expect(JSON.parse(named!.body!)).toEqual({ event: "PartnerPurchase", plan: "week" });
    const [own] = await buildCellRequests(connector(), cell([{ name: "event", source: { const: "my_event" } }]), ctx);
    expect(JSON.parse(own!.body!)).toEqual({ event: "my_event" });
  });

  const fields = cell([
    { name: "plan", source: { const: "week & month" }, group: "contact" },
    { name: "amount", source: picked("calc:price") },
    { name: "new", source: picked("ready:new") },
    { name: "nested[0].tier", source: { const: "A+B" } },
    { name: "absent[0].price", source: picked("ready:missing"), transforms: ["number"] },
  ]);
  const target = "https://partner.example/events?existing=1#anchor";

  it("sends the event name and the configured fields as JSON and omits undefined values on test visits", async () => {
    const [req] = await buildCellRequests(connector({ url: target, method: "PUT" }), fields, testVisit);
    expect(req).toMatchObject({ method: "PUT", url: target, contentType: "application/json", key: "purchase-123:partner:purchase-cell" });
    expect(JSON.parse(req!.body!)).toEqual({ event: "PartnerPurchase", plan: "week & month", amount: 0, new: false, nested: [{ tier: "A+B" }] });
  });

  it.each(["query", "form"] as const)("encodes %s fields with their parameter names and preserves URL state", async body => {
    const method = body === "query" ? "GET" : "POST";
    const [req] = await buildCellRequests(connector({ url: target, method, body }), fields, ctx);
    const url = new URL(req!.url);
    expect(url.hash).toBe("#anchor");
    expect(url.searchParams.get("existing")).toBe("1");
    url.searchParams.delete("existing");
    const params = body === "query" ? url.searchParams : new URLSearchParams(req!.body);
    expect(Object.fromEntries(params)).toEqual({ event: "PartnerPurchase", plan: "week & month", amount: "0", new: "false", "nested[0].tier": "A+B" });
    if (body === "query") {
      expect(req).not.toHaveProperty("body");
      expect(req).not.toHaveProperty("contentType");
    } else {
      expect(req!.contentType).toBe("application/x-www-form-urlencoded");
      expect(req!.url).toBe(target);
    }
  });

  it("retains empty picked arrays and objects as form parameters", async () => {
    const visit = { ...ctx, values: { "answer:plans": [], "ready:details": {} } };
    const [req] = await buildCellRequests(connector({ body: "form" }), cell([
      { name: "plans", source: picked("answer:plans") }, { name: "details", source: picked("ready:details") },
    ]), visit);
    expect(Object.fromEntries(new URLSearchParams(req!.body))).toEqual({ event: "PartnerPurchase", plans: "[]", details: "{}" });
  });

  it("supplies typed field groups to a preset and marks each test destination", async () => {
    const preset: PresetDef = {
      key: "amplitude", label: "Event", defaults: web,
      envelope: (_ctx, groups, c) => [
        { url: web.url, body: { name: c.event, ...groups.event, user: groups.user } },
        { url: web.url + "/identify", body: { set: groups.set } },
      ],
      testMark: (body, visit) => ({ ...body, test: visit.envelope.test }),
    };
    const mapped = cell([
      { name: "amount", source: picked("calc:price") },
      { name: "trial", source: picked("ready:new"), group: "user" },
      { name: "plans", source: picked("answer:plans"), group: "set" },
      { name: "missing", source: picked("ready:missing"), group: "set" },
    ]);
    const defs: Connector = { id: "partner", kind: "web", name: "Preset defaults" };
    const requests = await buildCellRequests(defs, mapped, testVisit, preset);
    expect(requests.map(r => r.url)).toEqual([web.url, web.url + "/identify"]);
    expect(requests.map(r => JSON.parse(r.body!))).toEqual([
      { name: "PartnerPurchase", amount: 0, user: { trial: false }, test: true },
      { set: { plans: ["week", "month"] }, test: true },
    ]);
    const live = await buildCellRequests(defs, mapped, ctx, preset);
    expect(live.map(r => JSON.parse(r.body!).test)).toEqual([undefined, undefined]);
  });

  it("keeps a mutating test hook from modifying event data shared with another cell", async () => {
    const visit = { ...testVisit, envelope: { ...testVisit.envelope, props: { tier: "monthly" } } };
    const preset: PresetDef = {
      key: "amplitude", label: "Test marking", defaults: web,
      envelope: event => ({ properties: event.envelope.props }),
      testMark(body) { (body.properties as Record<string, unknown>).test = true; },
    };
    const [req] = await buildCellRequests(connector(), cell(), visit, preset);
    expect(JSON.parse(req!.body!)).toEqual({ properties: { tier: "monthly", test: true } });
    expect(visit.envelope.props).toEqual({ tier: "monthly" });
  });

  const facebook: Connector = {
    id: "partner", name: "Facebook", kind: "facebook", preset: "facebook_server",
    facebook: { pixel_ids: ["111111", "222222"], api_version: "v20.0", server: true, browser: false },
  };
  it("shares one CAPI event across pixels and gives each pixel its own retry key", async () => {
    const fbContext: EventContext = {
      ...testVisit,
      envelope: { ...testVisit.envelope, props: { attribution: { latest: { click_ids: { fbclid: "click-1" } }, fbp: "browser-1" } } },
    };
    const mapped = cell([
      { name: "em", source: { const: " A@Example.COM " }, group: "user_data" },
      { name: "fn", source: { const: " Mary-Jane " }, group: "user_data" },
      { name: "ph", source: { const: "(212) 555-0123" }, group: "user_data" },
      { name: "external_id", source: { const: "device" }, group: "user_data", transforms: ["sha256"] },
      { name: "currency", source: { const: "USD" } },
      { name: "value", source: picked("calc:price"), group: "custom" },
    ]);
    const requests = await buildCellRequests(facebook, mapped, fbContext);
    expect(requests.map(r => r.url)).toEqual(facebook.facebook!.pixel_ids.map(id =>
      "https://graph.facebook.com/v20.0/" + id + "/events?access_token={{vault:capi_token}}"));
    expect(requests.map(r => r.key)).toEqual(["purchase-123:partner:purchase-cell:111111", "purchase-123:partner:purchase-cell:222222"]);
    for (const req of requests) {
      expect(req.method).toBe("POST");
      expect(JSON.parse(req.body!)).toEqual({ test_event_code: "{{vault:test_event_code}}", data: [{
        event_name: "PartnerPurchase", event_id: ctx.envelope.event_id, event_time: seconds,
        event_source_url: ctx.page.url, action_source: "website", custom_data: { currency: "USD", value: 0 },
        user_data: {
          em: digest("a@example.com"), fn: digest("maryjane"), ph: digest("12125550123"), external_id: digest("device"),
          fbp: "browser-1", fbc: "fb.1." + ms + ".click-1", client_user_agent: ctx.page.userAgent, client_ip_address: ctx.page.clientIp,
        },
      }] });
    }
  });

  it("uses the Facebook preset base, allows an operator override, and preserves an existing token query", async () => {
    const base = "https://graph.example/base/?region=eu&access_token={{vault:pixel_key}}";
    const preset: PresetDef = {
      key: "facebook_server", label: "Facebook", defaults: { ...web, url: base },
      envelope: (visit, _groups, c) => ({ data: [{ event_id: visit.envelope.event_id, event_name: c.event }] }),
      testMark(body) { body.test_event_code = "{{vault:test_code}}"; },
    };
    const [req] = await buildCellRequests(facebook, cell(), testVisit, preset);
    expect(req!.url).toBe("https://graph.example/base/v20.0/111111/events?region=eu&access_token={{vault:pixel_key}}");
    expect(JSON.parse(req!.body!)).toEqual({ data: [{ event_id: "purchase-123", event_name: "PartnerPurchase" }], test_event_code: "{{vault:test_code}}" });
    const [override] = await buildCellRequests({ ...facebook, web: { ...web, url: web.url + "/" } }, cell(), ctx, preset);
    expect(new URL(override!.url).pathname).toBe("/events/v20.0/111111/events");
    expect(JSON.parse(override!.body!)).not.toHaveProperty("test_event_code");
  });

  it("builds no requests for browser-only connectors", async () => {
    for (const kind of ["google_ads", "applovin", "app_account"] as const) {
      expect(await buildCellRequests({ id: "partner", name: kind, kind }, cell(), ctx)).toEqual([]);
    }
    expect(await buildCellRequests({ ...facebook, facebook: { ...facebook.facebook!, browser: true, server: false } }, cell(), ctx)).toEqual([]);
  });
});

describe("send-time vault lookup", () => {
  const sensitive = 'fixture"\\&+#% {{vault:other}}$&';
  const spec = {
    url: "https://partner.example/events?key={{vault:api_key}}&stay=a%2Bb#mark",
    headers: [{ name: "X-Key", vault: "api_key" }, { name: "Authorization", value: "Bearer {{vault:api_key}}" }],
  };
  const mapped = cell([
    { name: "api_key", source: { vault: "api_key" } },
    { name: "text", source: { template: "A{{vault:api_key}}/{{v:price}}/{{vault:api_key}}Z", spans: { price: { var: "calc:price" } } } },
  ]);
  it.each(["json", "form", "query"] as const)("escapes %s values in their wire context and keeps retries unresolved", async body => {
    const [req] = await buildCellRequests(connector({ ...spec, body }), mapped, ctx);
    const original = structuredClone(req!);
    expect(req!.headers["X-Key"]).toBe("{{vault:api_key}}");
    expect(req!.body ?? req!.url).toContain("{{vault:api_key}}");
    const names: string[] = [];
    const resolved = await resolveSecrets(req!, async name => {
      names.push(name);
      return sensitive;
    });
    expect(names).toEqual(["api_key"]);
    expect(resolved.headers["X-Key"]).toBe(sensitive);
    expect(resolved.headers.Authorization).toBe("Bearer " + sensitive);
    const url = new URL(resolved.url);
    expect(url.searchParams.get("key")).toBe(sensitive);
    expect(url.searchParams.get("stay")).toBe("a+b");
    expect(url.hash).toBe("#mark");
    const data = body === "json" ? JSON.parse(resolved.body!) : Object.fromEntries(body === "query" ? url.searchParams : new URLSearchParams(resolved.body));
    expect(data).toMatchObject({ api_key: sensitive, text: "A" + sensitive + "/0/" + sensitive + "Z" });
    expect(req).toEqual(original);
    expect(requestShapeForRetry(req!)).toEqual(original);
    expect(requestShapeForRetry(resolved)).toEqual(original);
    const retried = await resolveSecrets(JSON.parse(JSON.stringify(requestShapeForRetry(resolved))), async () => "rotated");
    expect(retried.headers["X-Key"]).toBe("rotated");
  });

  it.each(["json", "form", "query"] as const)("keeps visitor text literal beside a configured reference in %s", async body => {
    const visit = { ...ctx, values: {
      "answer:note": "{{vault:fixture_key}}", "answer:object": { nested: "{{vault:fixture_key}}" },
      "answer:word": "vault:fixture_key",
    } };
    const fields = cell([
      { name: "mixed", source: {
        template: "{{vault:fixture_key}} / {{v:n}}", spans: { n: { var: "answer:note" } },
      } },
      { name: "picked", source: picked("answer:object") },
      { name: "wrapped", source: { template: "{{{{v:n}}}}", spans: { n: { var: "answer:word" } } } },
      { name: "digest", source: picked("answer:note"), transforms: ["sha256"] },
    ]);
    const [req] = await buildCellRequests(connector({ body }), fields, visit);
    const send = await resolveSecrets(JSON.parse(JSON.stringify(req)), async () => "configured value");
    const data = body === "json" ? JSON.parse(send.body!) : Object.fromEntries(
      body === "form" ? new URLSearchParams(send.body) : new URL(send.url).searchParams,
    );
    expect(data.mixed).toBe("configured value / {{vault:fixture_key}}");
    expect(body === "json" ? data.picked.nested : data["picked.nested"]).toBe("{{vault:fixture_key}}");
    expect(data.wrapped).toBe("{{vault:fixture_key}}");
    expect(data.digest).toBe(digest("{{vault:fixture_key}}"));
  });

  it("throws MissingKeyError with the missing key name and leaves the request usable for retry", async () => {
    const [req] = await buildCellRequests(connector(), cell([
      { name: "available", source: { vault: "first_key" } }, { name: "needed", source: { vault: "second_key" } },
    ]), ctx);
    const promise = resolveSecrets(req!, async key => key === "first_key" ? sensitive : undefined);
    await expect(promise).rejects.toBeInstanceOf(MissingKeyError);
    await expect(promise).rejects.toMatchObject({ keyName: "second_key", message: "Key second_key is missing" });
    expect(JSON.parse(req!.body!)).toEqual({ event: "PartnerPurchase", available: "{{vault:first_key}}", needed: "{{vault:second_key}}" });
  });
});
