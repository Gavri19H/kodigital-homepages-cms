import { describe, expect, it, onTestFinished } from "vitest";
import {
  BROWSER_KINDS, type Cell, type CellField, type Connector, type ConnectorsArea, type FieldSource,
} from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsForSave as validateConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { fillSpans } from "../src/public/leadgen/dynamic/shared/variables";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { metaPixelShellScript } from "../src/public/leadgen/serve";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";

function id(n: number): string {
  return "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
}

// The seven destinations in the walk event map. All addresses here are fixtures.
const partners = {
  amplitude: {
    id: id(1), name: "Amplitude", kind: "web", preset: "amplitude",
    web: { method: "POST", url: "https://amplitude.example/2/httpapi", headers: [], body: "json" },
  },
  facebook: {
    id: id(2), name: "Facebook", kind: "facebook", preset: "facebook_server",
    facebook: { pixel_ids: ["123456", "654321"], browser: true, server: true, api_version: "v20.0" },
  },
  ga4: {
    id: id(3), name: "Google Analytics", kind: "web", preset: "ga4_server",
    web: { method: "GET", url: "https://analytics.example/g/collect", headers: [], body: "query" },
  },
  loops: {
    id: id(4), name: "Loops", kind: "web", preset: "loops",
    web: {
      method: "POST", url: "https://loops.example/events/send", body: "json",
      headers: [{ name: "Authorization", vault: "loops_key" }], test_addresses_only: true,
      test_address_pattern: "@(example|test)\\.com$",
    },
  },
  ads: { id: id(5), name: "Google Ads", kind: "google_ads", google_ads: { tag_id: "AW-123456" } },
  applovin: { id: id(6), name: "AppLovin", kind: "applovin", applovin: { event_key: "walk-events" } },
  account: {
    id: id(7), name: "App account", kind: "app_account", preset: "app_account",
    app_account: { base_url: "https://account.example/api" },
  },
} satisfies Record<string, Connector>;

function picked(name: string, ref: string, options: Pick<CellField, "group" | "transforms"> = {}): CellField {
  return { name, source: { template: "{{v:s1}}", spans: { s1: { var: ref } } }, ...options };
}

function cell(key: string, connector: Connector, event: string, options: Partial<Cell> = {}): Cell {
  const fields: CellField[] = [];
  if (connector.kind === "google_ads") {
    fields.push({ name: "transaction_id", source: { event: "event_id" } });
  }
  return { key, connector_id: connector.id, event, rules: {}, ...options, fields: fields.concat(options.fields ?? []) };
}

function one(connector: Connector = partners.amplitude, options: Partial<Cell> = {}): ConnectorsArea {
  return { v: 1, connectors: [connector], plan: [{ moment: "screen_seen", cells: [cell("seen", connector, "ScreenSeen", options)] }] };
}

const { amplitude, facebook, ga4, loops, ads, applovin, account } = partners;
const walk: ConnectorsArea = {
  v: 1, connectors: Object.values(partners), secret_answers: ["account_password"],
  plan: [
    { moment: "screen_seen", cells: [cell("amp-view", amplitude, "screen_view", {
      fields: [picked("device_id", "ready:device_id"), { name: "time", source: { event: "ts_ms" } }],
    })] },
    { moment: "answer", cells: [cell("amp-answer", amplitude, "question_answered", {
      fields: [picked("goal", "answer:primary_goal")],
    })] },
    { moment: "button_tapped", cells: [cell("button", amplitude, "tap", { rules: { parts: ["continue"] } })] },
    { moment: "popup_shown", cells: [cell("popup", amplitude, "offer_presented")] },
    { moment: "email_given", cells: [
      cell("register", account, "register", {
        op: "register", fields: [picked("email", "answer:email")], rules: { on_existing: "reset_password" },
      }),
      cell("identify", amplitude, "$identify", {
        op: "identify", fields: [picked("email", "answer:email", { group: "set", transforms: ["trim", "lower"] })],
      }),
      cell("loops-lead", loops, "lead_captured", {
        fields: [picked("email", "answer:email", { group: "contact" })], rules: { new_accounts_only: true },
      }),
    ] },
    { moment: "paywall_seen", cells: [cell("al-view", applovin, "view_item", { fields: [
      picked("value", "ready:price"), picked("currency", "ready:currency"), picked("items[0].item_id", "ready:plan_id"),
    ] })] },
    { moment: "checkout_opened", cells: [
      cell("ga-checkout", ga4, "begin_checkout", { fields: [{ name: "tid", source: { const: "G-WALK" } }] }),
      cell("app-checkout", account, "checkoutOpened", { op: "checkout_opened" }),
    ] },
    { moment: "purchase", cells: [
      cell("fb-purchase", facebook, "Purchase", {
        fields: [picked("value", "ready:predicted_value", { group: "custom", transforms: ["number"] })],
        rules: { first_purchase_only: true, only_if_browser_fired: true },
      }),
      cell("ads-purchase", ads, "conversion", {
        fields: [picked("value", "ready:m_actual_amount")], rules: { first_purchase_only: true, plans_only: true },
      }),
    ] },
    { moment: "addon_accepted", cells: [cell("loops-addon", loops, "coachingPurchased")] },
    { moment: "account_made", cells: [cell("set-password", account, "save", {
      op: "set_password", fields: [picked("password", "answer:account_password")],
    })] },
    { moment: "app_link_opened", cells: [cell("app-link", amplitude, "store_link_tapped")] },
  ],
};

function expectInvalid(value: unknown) {
  const issues = validateConnectorsArea(value);
  expect(issues).toEqual(expect.arrayContaining([{
    path: expect.any(String), code: expect.stringMatching(/\S/), message: expect.stringMatching(/\S/),
  }]));
}

describe("connectors area validation", () => {
  it("accepts the walk event map's seven partners and the app-account password action", () => {
    expect(validateConnectorsArea(walk, { secretAnswerKeys: ["account_password"] })).toEqual([]);
    expect(validateConnectorsArea(walk)).toEqual([]);
    expect([...BROWSER_KINDS].sort()).toEqual(["app_account", "applovin", "google_ads"]);
  });

  it("accepts every foundation moment and rejects an unknown moment", () => {
    const plan = DYN_MOMENTS.map(moment => ({ moment, cells: [cell(moment, loops, "send")] }));
    expect(validateConnectorsArea({ v: 1, connectors: [loops], plan })).toEqual([]);
    expectInvalid({ ...one(), plan: [{ moment: "arbitrary_event", cells: [] }] });
  });

  it.each([
    ["a missing area", null],
    ["a different version", { ...one(), v: 2 }],
    ["a non-list plan", { ...one(), plan: {} }],
    ["duplicate connector IDs", { ...one(), connectors: [amplitude, { ...loops, id: amplitude.id }] }],
    ["a malformed connector ID", one({ ...amplitude, id: "connector" })],
    ["a missing connector", one(loops, { connector_id: id(99) })],
    ["an empty name", one({ ...amplitude, name: "" })],
    ["a 61-character name", one({ ...amplitude, name: "a".repeat(61) })],
    ["a blank partner event name", one(ads, { event: "  " })],
    ["a 61-character partner event name", one(ads, { event: "e".repeat(61) })],
    ["duplicate keys on different moments", {
      ...one(), plan: ["answer", "screen_seen"].map(moment => ({ moment, cells: [cell("reused", amplitude, "send")] })),
    }],
    ["a space in a header name", one({ ...loops, web: { ...loops.web, headers: [{ name: "Bad Header", value: "a" }] } })],
    ["a malformed header vault name", one({ ...loops, web: { ...loops.web, headers: [{ name: "Key", vault: "Bad-Key" }] } })],
    ["an invalid vault name in a header value", one({ ...loops, web: {
      ...loops.web, headers: [{ name: "Authorization", value: "Bearer {{vault:a}}" }],
    } })],
    ["an invalid vault name in a web address", one({ ...ga4, web: { ...ga4.web, url: "https://ga4.example/g/collect?key={{vault:Bad}}" } })],
    ["an invalid vault name in a fixed field", one(loops, { fields: [{ name: "key", source: { const: "{{vault:bad-key}}" } }] })],
    ["a single-letter vault name", one(loops, { fields: [{ name: "key", source: { vault: "a" } }] })],
    ["a 49-character vault name", one(loops, { fields: [{ name: "key", source: { vault: "a".repeat(49) } }] })],
    ["a non-digit pixel ID", one({ ...facebook, facebook: { ...facebook.facebook, pixel_ids: ["12345x"] } })],
    ["a four-digit pixel ID", one({ ...facebook, facebook: { ...facebook.facebook, pixel_ids: ["1234"] } })],
    ["a 21-digit pixel ID", one({ ...facebook, facebook: { ...facebook.facebook, pixel_ids: ["1".repeat(21)] } })],
    ["eleven pixel IDs", one({ ...facebook, facebook: {
      ...facebook.facebook, pixel_ids: Array.from({ length: 11 }, (_, i) => String(10000 + i)),
    } })],
    ["a malformed Google Ads tag", one({ ...ads, google_ads: { tag_id: "AW-123x" } })],
  ])("rejects %s", (_label, value) => expectInvalid(value));

  it.each([
    ["https://partner.example/path", true],
    ["http://localhost:8171/mock", true],
    ["http://127.0.0.1:8171/mock", true],
    ["http://partner.example/path", false],
    ["http://localhost.partner.example/mock", false],
    ["ftp://127.0.0.1/mock", false],
    ["/relative/path", false],
  ] as const)("checks %s for web and app-account connectors", (url, valid) => {
    for (const connector of [{ ...loops, web: { ...loops.web, url } }, { ...account, app_account: { base_url: url } }]) {
      if (valid) expect(validateConnectorsArea(one(connector))).toEqual([]);
      else expectInvalid(one(connector));
    }
  });

  it("accepts the name, header, vault and pixel ID boundaries", () => {
    expect(validateConnectorsArea(one({
      ...amplitude, name: "a".repeat(60), web: { ...amplitude.web, headers: [{ name: "X-Event_1", vault: "a".repeat(48) }] },
    }))).toEqual([]);
    const pixel_ids = Array.from({ length: 10 }, (_, i) => String(10000 + i));
    pixel_ids[9] = "1".repeat(20);
    expect(validateConnectorsArea(one({ ...facebook, name: "F", facebook: { ...facebook.facebook, pixel_ids } }))).toEqual([]);
  });

  it.each([
    ["an uppercase key", "Bad", "answer:age"],
    ["a key containing a complete token", "x}}extra{{v:s1", "answer:age"],
    ["a 33-character key", "s".repeat(33), "ready:age"],
    ["a typed variable name", "s1", "age"],
    ["an unknown variable kind", "s1", "other:age"],
  ])("rejects %s in a field span", (_label, key, ref) => {
    const source = { template: "{{v:" + key + "}}", spans: { [key]: { var: ref } } };
    expectInvalid(one(amplitude, { fields: [{ name: "age", source }] }));
  });

  it("enforces the 40-field limit per cell", () => {
    const fields = Array.from({ length: 40 }, (_, i) => picked("f" + i, "answer:age"));
    expect(validateConnectorsArea(one(loops, { fields }))).toEqual([]);
    expectInvalid(one(loops, { fields: [...fields, picked("extra", "answer:age")] }));
  });

  it("counts the 300-cell limit across rows", () => {
    const cells = Array.from({ length: 300 }, (_, i) => cell("k" + i, loops, "send"));
    const area: ConnectorsArea = { ...one(loops), plan: [
      { moment: "answer", cells: cells.slice(0, 150) }, { moment: "screen_seen", cells: cells.slice(150) },
    ] };
    expect(validateConnectorsArea(area)).toEqual([]);
    area.plan[1]!.cells.push(cell("extra", loops, "send"));
    expectInvalid(area);
  });

  it("accepts exactly 200,000 JSON characters", () => {
    const source = { const: "" };
    const area = one(loops, { fields: [{ name: "text", source }] });
    source.const = "x".repeat(200_000 - JSON.stringify(area).length);
    expect(validateConnectorsArea(area)).toEqual([]);
    source.const += "x";
    expectInvalid(area);
  });

  it.each([true, false])("restricts only_if_browser_fired=%s to Facebook cells", setting => {
    const options = { rules: { only_if_browser_fired: setting } };
    expect(validateConnectorsArea(one(facebook, options))).toEqual([]);
    expectInvalid(one(ads, options));
  });

  it("restricts on_existing to app-account registration", () => {
    const rules = { on_existing: "none" } as const;
    expect(validateConnectorsArea(one(account, { op: "register", rules }))).toEqual([]);
    expectInvalid(one(account, { op: "profile", rules }));
    expectInvalid(one(loops, { op: "register", rules }));
  });

  it("treats an omitted operation and an undefined optional operation alike", () => {
    expect(validateConnectorsArea(one(amplitude, { op: undefined }))).toEqual([]);
    expect(validateConnectorsArea(one(ads, { event: "e".repeat(60) }))).toEqual([]);
    expect(validateConnectorsArea(one(account, { op: "register", event: "" }))).toEqual([]);
  });

  it("validates the source, transform, group and rule choices on incoming JSON", () => {
    const base = cell("view", loops, "view");
    for (const field of [
      { name: "input", source: { vault: "api_key", const: 0 } },
      { name: "input", source: { event: "unknown_fact" } },
      { name: "input", source: { template: "{{v:s1}}", spans: {} } },
      { name: "input", source: { const: true }, transforms: ["custom_script"] },
      { name: "input", source: { const: true }, group: "other_group" },
    ]) expectInvalid({ ...one(loops), plan: [{ moment: "screen_seen", cells: [{ ...base, fields: [field] }] }] });
    expectInvalid({ ...one(loops), plan: [{ moment: "screen_seen", cells: [{ ...base, rules: { how_often: "sometimes" } }] }] });
  });
});

describe("secret answers", () => {
  const fields = [picked("credential", "answer:account_password")];
  const ctx = { secretAnswerKeys: ["account_password"] };

  it.each([amplitude, facebook, ga4, loops, ads, applovin])("rejects set_password on $name", connector => {
    const issues = validateConnectorsArea(one(connector, { op: "set_password", fields }), ctx);
    expect(issues).toContainEqual(expect.objectContaining({ code: "secret_answer" }));
  });

  it.each([undefined, "event", "identify", "register", "profile", "checkout_opened"] as const)(
    "rejects the secret on an app-account cell with op %s", op => {
      const issues = validateConnectorsArea(one(account, { op, fields }), ctx);
      expect(issues).toContainEqual(expect.objectContaining({ code: "secret_answer" }));
    },
  );

  it("uses the stored secret keys during validation without save context", () => {
    const area = { ...one(loops, { fields }), secret_answers: ["account_password"] };
    expect(validateConnectorsArea(area)).toContainEqual(expect.objectContaining({ code: "secret_answer" }));
    expect(validateConnectorsArea(one(account, { op: "set_password", fields }), ctx)).toEqual([]);
  });

  it("checks every saved span and distinguishes answer keys from other variable kinds", () => {
    const source = { template: "{{v:a}}", spans: { a: { var: "ready:account_password" }, old: { var: "answer:account_password" } } };
    expect(validateConnectorsArea(one(loops, { fields: [{ name: "v", source }] }), ctx))
      .toContainEqual(expect.objectContaining({ code: "secret_answer" }));
    expect(validateConnectorsArea(one(loops, { fields: [picked("v", "ready:account_password")] }), ctx)).toEqual([]);
  });
});

// Inspect the JSON that actually crosses the Worker/browser boundary.
function jsonContents(plan: unknown) {
  const keys = new Set<string>();
  const strings = new Set<string>();
  function visit(value: unknown): void {
    if (typeof value === "string") strings.add(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        keys.add(key);
        visit(child);
      }
    }
  }
  visit(JSON.parse(JSON.stringify(plan)));
  return { keys, strings };
}

describe("public connector plan", () => {
  it("carries browser settings, actions, and picked fields for the walk", () => {
    const plan = projectConnectorsArea(walk)!;
    expect(plan).toMatchObject({
      fb_owned: true, fb: { pixel_ids: facebook.facebook.pixel_ids }, gads: ads.google_ads,
      al: applovin.applovin, app: account.app_account,
    });
    expect(plan.m.purchase).toEqual(expect.arrayContaining([
      expect.objectContaining({ c: "gads", e: "conversion", r: { first_purchase_only: true, plans_only: true } }),
      expect.objectContaining({ k: "fb-purchase", c: "fb", e: "Purchase", f: [
        { n: "value", s: picked("value", "ready:predicted_value").source, t: ["number"], g: "custom" },
      ] }),
      expect.objectContaining({ k: "fb-purchase", c: "s", v: ["ready:predicted_value"] }),
    ]));
    expect(plan.m.account_made).toEqual([expect.objectContaining({
      k: "set-password", c: "app", op: "set_password", f: [{ n: "password", s: picked("password", "answer:account_password").source }],
    })]);
    expect(plan.m.email_given![0]).toMatchObject({ c: "app", op: "register", r: { on_existing: "reset_password" } });
  });

  it("keeps each server cell's event, fields, required names, settings and vault names out of the JSON", () => {
    const fbServer: Connector = { ...facebook, facebook: { ...facebook.facebook, browser: false } };
    const servers = [amplitude, ga4, loops, fbServer];
    const cells = servers.map((connector, i) => cell("server-" + i, connector, "private_event_" + i, {
      fields: [
        { name: "private_field", source: { template: "{{v:s1}}/{{v:s2}}/{{v:s1}}", spans: {
          s1: { var: "answer:email" }, s2: { var: "ready:session_id" }, stale: { var: "answer:unused" },
        } } },
        picked("private_repeat", "answer:email"), { name: "private_constant", source: { const: "private_value" } },
        { name: "private_fact", source: { event: "client_ip" } }, { name: "private_key", source: { vault: "event_key_name" } },
        ...(connector.id === ga4.id ? [picked("tid", "answer:measurement_id")] : []),
      ],
      rules: { how_often: "session", require: ["private_field"] },
    }));
    const area: ConnectorsArea = {
      v: 1, connectors: [...servers, ads], secret_answers: ["unpublished_question_key"],
      plan: [{ moment: "answer", cells: [...cells, cell("browser", ads, "Conversion")] }],
    };
    expect(validateConnectorsArea(area)).toEqual([]);
    const plan = projectConnectorsArea(area)!;
    expect(plan.m.answer!.filter(entry => entry.c === "s")).toEqual(cells.map(({ key, connector_id }) => ({
      k: key, c: "s", r: { how_often: "session" }, v: [
        "answer:email", "ready:session_id",
        ...(connector_id === amplitude.id ? ["ready:device_id", "ready:app_user_id"]
          : connector_id === ga4.id ? ["answer:measurement_id", "ready:app_user_id"] : []),
      ],
    })));
    const { keys, strings } = jsonContents(plan);
    expect(plan.fb_owned).toBe(true);
    for (const key of ["url", "headers", "vault", "secret_answers", "fb"]) expect(keys.has(key), key).toBe(false);
    for (const value of [
      ...cells.map(entry => entry.event), ...cells.flatMap(entry => entry.fields.map(field => field.name)),
      ...[amplitude, ga4, loops].map(connector => connector.web.url), "Authorization", "loops_key",
      "event_key_name", "private_value", "client_ip", "unpublished_question_key", "answer:unused",
    ]) expect(strings.has(value), value).toBe(false);
  });

  it("retains the spans used by a browser template, including their chosen format", () => {
    const source: FieldSource = {
      template: "For {{v:who}}", spans: { who: { var: "answer:name", format: "words" }, old: { var: "answer:removed" } },
    };
    const plan = projectConnectorsArea(one(account, { op: "profile", fields: [{ name: "greeting", source }] }))!;
    const projected = plan.m.screen_seen![0]!.f![0]!.s;
    expect(projected).toEqual({ template: "For {{v:who}}", spans: { who: { var: "answer:name", format: "words" } } });
    if (!("template" in projected)) throw new Error("Expected a variable template");
    expect(fillSpans(projected.template, projected.spans, ref => ref === "answer:name" ? "Jo" : undefined)).toBe("For Jo");
  });

  it("keeps vault fields on the server leg of a combined Facebook cell", () => {
    const fields = [picked("value", "calc:price"), { name: "server_field", source: { vault: "server_key" } }];
    const area = one(facebook, { fields, rules: { require: ["server_field"] } });
    expect(validateConnectorsArea(area)).toEqual([]);
    const plan = projectConnectorsArea(area)!;
    expect(plan.m.screen_seen!.map(entry => entry.c).sort()).toEqual(["fb", "s"]);
    const { keys, strings } = jsonContents(plan);
    expect(keys.has("vault")).toBe(false);
    expect(strings.has("server_field")).toBe(false);
    expect(strings.has("server_key")).toBe(false);
    expectInvalid(one(ads, { fields }));
  });

  it.each([
    ["constant", { name: "private", source: { const: "Bearer {{vault:fixture_key}}" } }],
    ["template", { name: "private", source: { template: "{{v:a}}/{{vault:fixture_key}}", spans: { a: { var: "ready:device_id" } } } }],
    ["default", { ...picked("private", "ready:device_id"), transforms: [{ default: "{{vault:fixture_key}}" }] }],
  ] satisfies Array<[string, CellField]>)("keeps an inline vault reference in a %s on the server", (_label, field) => {
    const fields = [field, picked("value", "calc:price")];
    const area = one(facebook, { fields });
    expect(validateConnectorsArea(area)).toEqual([]);
    expectInvalid(one(ads, { fields }));
    const plan = projectConnectorsArea(area)!;
    expect(plan.m.screen_seen!.find(entry => entry.c === "fb")!.f!.map(entry => entry.n)).toEqual(["value"]);
    expect(plan.m.screen_seen!.some(entry => entry.c === "s")).toBe(true);
    expect(JSON.stringify(plan)).not.toContain("fixture_key");
  });

  it("keeps credentials and vault references out of public app-account addresses", () => {
    for (const base_url of ["https://example-user:sample-value@account.example/api", "https://account.example/{{vault:fixture_key}}"]) {
      const area = one({ ...account, app_account: { base_url } }, { op: "register" });
      expectInvalid(area);
      expect(projectConnectorsArea(area)?.app).toBeUndefined();
    }
  });

  it("keeps a required hidden answer private even when the same Facebook field also uses a vault key", () => {
    const source = { template: "{{vault:fixture_key}}/{{v:a}}", spans: { a: { var: "answer:account_password" } } };
    const area = {
      ...one(facebook, { fields: [{ name: "private", source }], rules: { require: ["private"] } }),
      secret_answers: ["account_password"],
    };
    expect(validateConnectorsArea(area)).toContainEqual(expect.objectContaining({ code: "secret_answer" }));
    const projected = projectConnectorsArea(area);
    expect(projected?.m.screen_seen).toEqual([{ k: "seen", c: "s", r: {}, v: [] }]);
  });

  it("keeps a missing browser prerequisite from becoming an unconditional send", () => {
    const options = { fields: [picked("currency", "ready:currency")], rules: { require: ["value"] } };
    const area = one(ads, options);
    expectInvalid(area);
    const cells = projectConnectorsArea(area)?.m.screen_seen ?? [];
    expect(cells.every(entry => entry.r?.require?.includes("value"))).toBe(true);
    const mapped = one(ads, { ...options, fields: [...options.fields, picked("value", "calc:price")] });
    expect(validateConnectorsArea(mapped)).toEqual([]);
    expect(projectConnectorsArea(mapped)!.m.screen_seen![0]!.r?.require).toEqual(["value"]);
  });

  it("omits stored secret references from non-password browser fields and server variable lists", () => {
    const source = picked("private", "answer:account_password");
    const area: ConnectorsArea = {
      v: 1, connectors: [loops, account], secret_answers: ["account_password"],
      plan: [{ moment: "email_given", cells: [
        cell("lead", loops, "lead", { fields: [source] }), cell("profile", account, "profile", { op: "profile", fields: [source] }),
      ] }],
    };
    expect(validateConnectorsArea(area)).toContainEqual(expect.objectContaining({ code: "secret_answer" }));
    expect(JSON.stringify(projectConnectorsArea(area) ?? {})).not.toContain("account_password");
  });

  it("turns off automatic Facebook events for every configured grid, exposing only its active browser destinations", () => {
    const browserOnly = { ...facebook, facebook: { ...facebook.facebook, server: false } };
    const serverOnly = { ...facebook, facebook: { ...facebook.facebook, browser: false } };
    expect(projectConnectorsArea(one(browserOnly))).toMatchObject({ fb_owned: true, m: { screen_seen: [{ c: "fb" }] } });
    const server = projectConnectorsArea(one(serverOnly))!;
    expect(server.fb_owned).toBe(true);
    expect(server).not.toHaveProperty("fb");
    expect(server.m.screen_seen).toEqual([expect.objectContaining({ c: "s" })]);
    const unused = projectConnectorsArea({ ...one(loops), connectors: [loops, facebook, ads, applovin, account] })!;
    expect(unused).toEqual({ fb_owned: true, m: { screen_seen: [{ k: "seen", c: "s", r: {}, v: [] }] } });
  });

  it("omits an empty grid and keeps ownership for a configured cell with both Facebook switches off", () => {
    expect(projectConnectorsArea({ v: 1, connectors: [], plan: [] })).toBeUndefined();
    expect(projectConnectorsArea({ ...walk, plan: [{ moment: "purchase", cells: [] }] })).toBeUndefined();
    expect(projectConnectorsArea(one({ ...facebook, facebook: { ...facebook.facebook, browser: false, server: false } })))
      .toEqual({ fb_owned: true, m: {} });
  });

  it("serves the exact legacy pixel with no event plan and suppresses it for server-only and non-Facebook plans", async () => {
    const db = createDb();
    onTestFinished(() => db.close());
    const bindings = env(db);
    bindings.DB.batch = <T>(queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all<T>()));
    Object.assign(bindings.CACHE, { getWithMetadata: async () => ({ value: null, metadata: null }) });
    const host = "pixel.example";
    const pixel = "1234567890";
    const variant = "lgn_00000000000000000000000001";
    addSite(db, "pixel", "Pixel test", "health");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('pixel', ?, 'active')").run(host);
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, ?, 'Quote', 'quote_funnel', '[]', 'active')`).run("lgq_00000000000000000000000001");
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('pixel', 1, 1, 'grid')").run();
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, meta_pixel_id)
      VALUES (1, ?, 1, 'Funnel', 'active', ?)`).run("lgf_00000000000000000000000001", pixel);
    db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, traffic_allocation_bp) VALUES (?, 1, 'A', 10000)")
      .run(variant);
    const legacyScripts = async () => {
      const response = await leadgenPublicRouter.request(`https://${host}/lg/grid`, {}, bindings);
      expect(response.status).toBe(200);
      const scripts = (await response.text()).match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
      return scripts.filter(script => script.includes("w.__lgPx"));
    };
    const save = db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'connectors', ?)");
    const legacy = metaPixelShellScript({ funnel_pixel_id: pixel, fields: {}, click_events: false, variant_id: variant });
    expect(await legacyScripts()).toEqual([legacy]);
    save.run(JSON.stringify({ v: 1, connectors: [facebook], plan: [] }));
    expect(await legacyScripts()).toEqual([legacy]);
    for (const connector of [{ ...facebook, facebook: { ...facebook.facebook, browser: false } }, amplitude]) {
      save.run(JSON.stringify(one(connector)));
      expect(await legacyScripts()).toEqual([]);
    }
  });

  it("preserves cell order across rows for the same moment", () => {
    const area: ConnectorsArea = {
      ...one(account), plan: [
        { moment: "email_given", cells: [cell("create", account, "register", { op: "register" })] },
        { moment: "email_given", cells: [cell("details", account, "profile", { op: "profile" })] },
      ],
    };
    expect(projectConnectorsArea(area)!.m.email_given!.map(entry => entry.k)).toEqual(["create", "details"]);
  });

  it("rejects conflicting active browser destinations and accepts connectors that share a destination", () => {
    const second = { ...ads, id: id(88), google_ads: { tag_id: "AW-999" } };
    const area: ConnectorsArea = { ...one(ads), connectors: [ads, second] };
    expect(validateConnectorsArea(area)).toEqual([]);
    area.plan[0]!.cells.push(cell("other", second, "conversion"));
    expectInvalid(area);
    expect(projectConnectorsArea(area)).toBeUndefined();
    second.google_ads.tag_id = ads.google_ads.tag_id;
    expect(validateConnectorsArea(area)).toEqual([]);
    expect(projectConnectorsArea(area)!.m.screen_seen).toHaveLength(2);
  });

  it("recognizes the same set of Facebook pixels in either order", () => {
    const second = { ...facebook, id: id(89), facebook: { ...facebook.facebook, pixel_ids: [...facebook.facebook.pixel_ids].reverse() } };
    const area: ConnectorsArea = {
      v: 1, connectors: [facebook, second],
      plan: [{ moment: "purchase", cells: [cell("first", facebook, "Purchase"), cell("other", second, "AddOn")] }],
    };
    expect(validateConnectorsArea(area)).toEqual([]);
    expect(projectConnectorsArea(area)?.fb).toEqual({ pixel_ids: facebook.facebook.pixel_ids });
  });
});
