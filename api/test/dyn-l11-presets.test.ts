import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DYN_MOMENT_LABELS, DYN_MOMENTS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Cell, CellField, Connector, ConnectorsArea, PlanRow, PresetKey } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsArea, validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";

const keys = Object.keys(PRESETS) as PresetKey[];
const pixels = ["123456789", "987654321"];
type WalkCell = Omit<Cell, "key" | "connector_id">;
function connector(key: PresetKey): Connector {
  const preset = PRESETS[key];
  const base = { id: "aaaaaaaa-aaaa-4aaa-8aaa-00000000000" + keys.indexOf(key), name: preset.label, kind: preset.kind, preset: key };
  if (key === "app_account") return { ...base, app_account: { base_url: "https://account.example" } };
  if (key === "facebook_server") return { ...base, facebook: { ...preset.facebook!, pixel_ids: pixels }, web: preset.defaults };
  return { ...base, web: { ...preset.defaults, url: preset.defaults.url || "https://analytics.example/g/collect" } };
}
function area(keys: PresetKey[]): ConnectorsArea {
  const connectors = keys.map(connector);
  const plan: PlanRow[] = [];
  for (const moment of DYN_MOMENTS) {
    const cells = connectors.flatMap(c => (PRESETS[c.preset!].defaultCells[moment] ?? []).map((cell, i) => ({
      ...cell, connector_id: c.id, key: [c.preset, moment, i].join("-"),
    })));
    if (cells.length) plan.push({ moment, cells });
  }
  return { v: 1, connectors, plan };
}
const context: EventContext = {
  envelope: { event_id: "a7ecc888-abcd-4444-abcd-000000000001", moment: "purchase", quote_id: "quote", variant_id: "v",
    visitor_id: "Device-L11", ts: 1782387654321, test: false, props: {} },
  values: {}, page: { url: "https://walk.example/offer", clientIp: "192.0.2.1", userAgent: "Local fixture" },
};
function build(key: PresetKey, cell: WalkCell, ctx = context) {
  const c = connector(key);
  return buildCellRequests(c, { ...cell, key: "walk-cell", connector_id: c.id }, ctx, PRESETS[key]);
}
function given(name: string, value: string | boolean, group?: CellField["group"]): CellField {
  return { name, source: { const: value }, group };
}
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

describe("walk connector presets", () => {
  it.each(keys)("%s has a valid editable event plan", key => {
    expect(PRESETS[key].key).toBe(key);
    expect(PRESETS[key].help.trim().length).toBeGreaterThan(0);
    const walk = area([key]);
    expect(walk.plan.length).toBeGreaterThan(0);
    expect(validateConnectorsArea(walk, { secretAnswerKeys: ["password"] })).toEqual([]);
  });

  it("saves all five presets together within the quote's field, cell and size limits", () => {
    expect([...keys].sort()).toEqual(["amplitude", "app_account", "facebook_server", "ga4_server", "loops"]);
    expect(validateConnectorsForSave(area(keys), { secretAnswerKeys: ["password"] })).toEqual([]);
  });

  it("requires a configured GA4 collection path and permits the two HTTP mock hosts", () => {
    expect(PRESETS.ga4_server.defaults.url).toBe("");
    for (const [url, valid] of [
      ["", false], ["https://analytics.example", false], ["https://analytics.example/g/collect/other", false],
      ["https://analytics.example/send?path=/g/collect", false], ["http://analytics.example/g/collect", false],
      ["http://localhost.example/g/collect", false], ["ftp://localhost/g/collect", false],
      ["http://127.0.0.1:8800/g/collect", true], ["http://localhost:8800/mock/g/collect", true],
      ["https://analytics.example/nested/g/collect", true],
    ] as const) {
      const c = connector("ga4_server");
      c.web!.url = url;
      const issues = validateConnectorsArea({ v: 1, connectors: [c], plan: [] });
      expect(issues.map(i => [i.path, i.code]), url).toEqual(valid ? [] : [["connectors[0].web.url", "invalid_url"]]);
    }
  });

  it("marks both kinds of Amplitude event on a test visit", async () => {
    const ctx = { ...context, envelope: { ...context.envelope, test: true } };
    for (const cell of PRESETS.amplitude.defaultCells.quote_started!) {
      const [req] = await build("amplitude", cell, ctx);
      const body = JSON.parse(req!.body!);
      expect(body.api_key).toBe("{{vault:api_key}}");
      expect(body.events[0].event_properties.test).toBe(true);
      const [ordinary] = await build("amplitude", cell);
      expect(JSON.parse(ordinary!.body!).events[0].event_properties?.test).toBeUndefined();
    }
  });

  it.each([
    ["email_given", context.envelope.event_id],
    ["purchase", "order-walk-493"],
  ] as const)("gives each Amplitude cell on %s a distinct ID that survives retries", async (moment, eventId) => {
    const walk = area(["amplitude"]);
    const cells = walk.plan.find(row => row.moment === moment)!.cells;
    async function insertIds(id: string) {
      const ctx = { ...context, envelope: { ...context.envelope, moment, event_id: id } };
      return Promise.all(cells.map(async cell => {
        const [request] = await buildCellRequests(walk.connectors[0]!, cell, ctx, PRESETS.amplitude);
        return JSON.parse(request!.body!).events[0].insert_id as string;
      }));
    }
    const ids = await insertIds(eventId);
    expect(ids.length).toBe(moment === "purchase" ? 2 : 3);
    expect(new Set(ids).size).toBe(cells.length);
    expect(await insertIds(eventId)).toEqual(ids);
    const next = await insertIds(eventId + "-next");
    for (const [i, cell] of cells.entries()) {
      expect(ids[i]).not.toBe(next[i]);
      if (cell.event === "purchase") expect(ids[i]).toBe(eventId);
      else {
        expect(ids[i]).not.toBe(eventId);
        expect(ids[i]).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i);
      }
    }
  });

  it.each(["amplitude", "ga4_server"] as const)("fills one funnel_version per %s event and sends v3", async key => {
    const cells = Object.values(PRESETS[key].defaultCells).flat().filter(cell => cell.op !== "identify");
    for (const cell of cells) {
      expect(cell.fields.filter(f => f.name === "funnel_version"), cell.event).toHaveLength(1);
      const [request] = await build(key, cell);
      const version = key === "amplitude" ? JSON.parse(request!.body!).events[0].event_properties.funnel_version
        : new URL(request!.url).searchParams.get("ep.funnel_version");
      expect(version, cell.event).toBe("v3");
    }
  });

  it("keeps an untagged session anonymous and unsets its current acquisition traits", async () => {
    const identify = PRESETS.amplitude.defaultCells.quote_started!.find(c => c.op === "identify")!;
    const [req] = await build("amplitude", identify, { ...context, values: {
      "ready:ad_first_source": "direct", "ready:app_user_id": "returning-user",
      "ready:ad_ids": { first: { source: "direct", click_ids: {}, utm: {} } },
    } });
    const [entry] = JSON.parse(req!.body!).events;
    expect(entry.user_id).toBeUndefined();
    expect(entry.user_properties.$set).toBeUndefined();
    expect(entry.user_properties.$setOnce.initial_utm_source).toBe("EMPTY");
    expect(entry.user_properties.$unset.utm_source).toBe("-");
  });

  it("combines the two walk barrier answers on quiz completion and on its identify update", async () => {
    const values = { "answer:stress_symptoms": ["stress"], "answer:physical_barriers": ["knees"] };
    for (const cell of PRESETS.amplitude.defaultCells.quote_completed!) {
      const [req] = await build("amplitude", cell, { ...context, values });
      const [entry] = JSON.parse(req!.body!).events;
      if (cell.op === "identify") expect(entry.user_properties.$set.pain_points).toEqual(["stress", "knees"]);
      else {
        expect(entry.event_properties.pain_points).toEqual(["stress", "knees"]);
        expect(entry.user_properties.pain_points).toEqual(["stress", "knees"]);
      }
    }
  });

  it("fills browser-only Facebook PageView and Lead with the walk's frequency and matching picks", () => {
    const walk = area(["facebook_server"]);
    const fills = PRESETS.facebook_server.defaultCells;
    expect(fills.quote_started).toEqual([{ event: "PageView", fields: [], rules: { how_often: "page", browser_only: true } }]);
    const lead = fills.email_given![0]!;
    expect(lead.event).toBe("Lead");
    expect(lead.rules).toEqual({ how_often: "session", browser_only: true });
    expect(lead.fields.map(f => [f.name, f.group, "spans" in f.source && f.source.spans.x?.var, f.transforms])).toEqual([
      ["external_id", "user_data", "ready:visitor_id", ["trim", "lower", "sha256"]],
      ["em", "user_data", "ready:m_email", ["trim", "lower", "sha256"]],
      ["fn", "user_data", "answer:first_name", ["trim", "lower", "sha256"]],
    ]);
    const channels = () => {
      const moments = projectConnectorsArea(walk)!.m;
      return [moments.quote_started, moments.email_given, moments.purchase].map(row => row?.map(c => c.c) ?? []);
    };
    expect(channels()).toEqual([["fb"], ["fb"], ["fb", "s"]]);
    walk.connectors[0]!.facebook!.browser = false;
    expect(channels()).toEqual([[], [], ["s"]]);
  });

  it("builds no CAPI request when a queued Facebook preset cell is now browser-only", async () => {
    const cell: WalkCell = { event: "Lead", rules: { browser_only: true }, fields: [] };
    for (const test of [false, true]) {
      expect(await build("facebook_server", cell, { ...context, envelope: { ...context.envelope, test } })).toEqual([]);
    }
  });

  it("sends picked Facebook custom data and hashed user data to each test pixel", async () => {
    const ctx = { ...context, envelope: { ...context.envelope, test: true }, values: {
      "ready:m_email": " Walker@Example.com ", "ready:m_first_name": " Ada ", "answer:last_name": " Lane ",
      "ready:visitor_id": "Device-L11", "ready:fbp": "fb.1.100.200", "ready:fbc": "fb.1.100.click", "calc:bmi": 25.9,
    } };
    const registration = PRESETS.facebook_server.defaultCells.account_made![0]!;
    const fields: CellField[] = [
      { name: "bmi", source: { template: "{{v:x}}", spans: { x: { var: "calc:bmi" } } } },
      given("currency", "EUR"), given("ref", "default group"), ...registration.fields, given("ref", "promo", "custom"),
      given("ph", "+1 (202) 555-0100", "user_data"), given("unexpected", "hidden", "user_data"),
      given("em", "old misplaced email", "custom"),
    ];
    const requests = await build("facebook_server", { ...registration, fields }, ctx);
    expect(requests.map(r => r.url)).toEqual(pixels.map(id => "https://graph.facebook.com/v20.0/" + id + "/events?access_token={{vault:capi_token}}"));
    for (const req of requests) {
      const body = JSON.parse(req.body!);
      expect(body.test_event_code).toBe("{{vault:test_event_code}}");
      expect(body.data[0].custom_data).toEqual({ value: 0, currency: "USD", bmi: 25.9, ref: "promo", status: true });
      expect(Object.keys(body.data[0].custom_data)).toEqual(["value", "currency", "bmi", "ref", "status"]);
      expect(body.data[0].user_data).toEqual({
        em: digest("walker@example.com"), fn: digest("ada"), ln: digest("lane"), external_id: digest("device-l11"),
        ph: digest("12025550100"),
        client_user_agent: context.page.userAgent, client_ip_address: context.page.clientIp, fbp: "fb.1.100.200", fbc: "fb.1.100.click",
      });
    }
    const [view] = await build("facebook_server", { ...registration, event: "ViewContent", fields: [given("status", true, "custom")] });
    expect(JSON.parse(view!.body!).data[0].custom_data).toEqual({ content_name: "quiz_v3_results", status: true });
  });

  it("keeps GA4 product names and hashed person fields, including inside picked objects", async () => {
    const ctx = { ...context, values: { "answer:items": [{ item_name: "Starter", name: "Four weeks", firstName: "Private" }] } };
    const fields: CellField[] = [
      given("content_name", "plan_4_week"), given("coupon_display_name", "Summer"), given("has_email", true),
      given("email", "private@example.com"), given("firstName", "Private"), given("phone_number", "010101"),
      given("payment_provider", "stripe"), given("paypro_arm_reason", "some-arm"),
      { ...given("em", " Private@Example.com "), transforms: ["trim", "lower", "sha256"] },
      { ...given("attribution.external_id", "d1"), transforms: ["sha256"] },
      given("attribution.contact_email", "private@example.com"),
      { name: "items", source: { template: "{{v:i}}", spans: { i: { var: "answer:items" } } } },
    ];
    const [req] = await build("ga4_server", { event: "custom_event", rules: {}, fields }, ctx);
    const params = new URL(req!.url).searchParams;
    expect(req!.method).toBe("POST");
    expect(req!.headers["Content-Type"]).toBe("text/plain;charset=UTF-8");
    expect(params.get("ep.content_name")).toBe("plan_4_week");
    expect(params.get("ep.coupon_display_name")).toBe("Summer");
    expect(params.get("ep.has_email")).toBe("true");
    for (const key of ["email", "firstName", "phone_number", "payment_provider", "paypro_arm_reason"]) expect(params.has("ep." + key)).toBe(false);
    expect(params.get("ep.em")).toBe(digest("private@example.com"));
    expect(JSON.parse(params.get("ep.attribution")!)).toEqual({ external_id: digest("d1") });
    expect(JSON.parse(params.get("ep.items")!)).toEqual([{ item_name: "Starter", name: "Four weeks" }]);
  });

  it.each(["sent", "withheld_unknown", undefined])("reads the browser's conversion result %s from purchase props", async result => {
    const ctx = { ...context, envelope: { ...context.envelope, props: result ? { google_conversion: result } : {} } };
    const cell = (key: PresetKey) => PRESETS[key].defaultCells.purchase!.find(c => c.event === "purchase")!;
    const [amp] = await build("amplitude", cell("amplitude"), ctx);
    const [ga] = await build("ga4_server", cell("ga4_server"), ctx);
    expect(JSON.parse(amp!.body!).events[0].event_properties.google_conversion).toBe(result ?? "withheld_unknown");
    expect(new URL(ga!.url).searchParams.get("ep.google_conversion")).toBe(result ?? "withheld_unknown");
  });

  it("places Loops lead answers on the contact and capture details under eventProperties", async () => {
    const cell = PRESETS.loops.defaultCells.email_given![0]!;
    const [req] = await build("loops", cell, { ...context, values: {
      "ready:m_email": " Walker@Example.com ", "ready:language": "en", "answer:primary_goal": "confidence",
      "answer:physical_barriers": ["knee_pain", "foot_pain"], "ready:ad_first_source": "newsletter",
      "ready:unit_current_weight": "alt", "answer:current_weight": 70,
    } });
    expect(cell.rules.new_accounts_only).toBe(true);
    expect(req!.url).toBe("https://app.loops.so/api/v1/events/send");
    expect(req!.headers.Authorization).toBe("Bearer {{vault:api_key}}");
    expect(JSON.parse(req!.body!)).toEqual({
      eventName: "lead_captured", email: "walker@example.com", funnelLocale: "en", funnelSource: "Join-funnel",
      primaryGoal: "feel confident in your own skin", physicalBarriers: "Knee or joint pain, Foot or ankle issues",
      weightUnit: "lb", weight: 154, utmSource: "newsletter",
      eventProperties: { submissionId: "1782387654321-a7ecc888", quizCompleted: true, captureDate: new Date(context.envelope.ts).toISOString() },
    });
  });

  it("defines four browser account operations and confines the password pick to the profile password update", async () => {
    const preset = PRESETS.app_account, ops = preset.operations!;
    expect(Object.fromEntries(Object.entries(ops).map(([op, d]) => [op, [d.method, d.path]]))).toEqual({
      register: ["POST", "/auth/register"], checkout_opened: ["POST", "/users/checkout-opened"],
      profile: ["PUT", "/users/profile"], set_password: ["PUT", "/users/profile"],
    });
    expect(ops.checkout_opened.fields.map(f => f.name)).toEqual(["source", "medium", "campaign", "content", "term"].map(k => "visit.utm_" + k));
    expect(ops.profile.fields.map(f => f.name)).toEqual(expect.arrayContaining(["firstName", "lastName", "goal", "metaFbp", "metaFbc"]));
    for (const cell of Object.values(preset.defaultCells).flat()) {
      if (cell.op === "profile") expect(cell.fields.map(f => f.name)).toEqual(expect.arrayContaining(["weightGoal", "ageGroup", "funnelSource"]));
      else expect(cell.fields).toEqual(ops[cell.op as keyof typeof ops].fields);
      expect(cell.fields.some(f => f.name === "password")).toBe(cell.op === "set_password");
      if (cell.op === "set_password") expect(cell.rules.how_often).toBe("page");
      expect(await build("app_account", cell)).toEqual([]);
    }
  });
});

const mapPath = process.env.DYN_L11_EVENT_MAP ?? "/Users/guyhaikov/a2z-workspaces/funnel-cms-plan/notes/event-map.md";
let mapText: string | undefined;
let readError = "";
try { mapText = readFileSync(mapPath, "utf8"); } catch (error) { readError = String(error); }

function tableRows(markdown: string) {
  let section = 0;
  const rows: Array<{ section: number; id: string; columns: string[] }> = [];
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^## (\d+)\./.exec(line);
    if (heading) section = Number(heading[1]);
    if (section < 1 || section > 5 || !line.startsWith("|")) continue;
    const columns = line.trim().slice(1, -1).split("|").map(c => c.trim());
    const id = columns[0]!.split(" ")[0]!;
    if (id === "#" || id === "Row" || /^-+$/.test(id)) continue;
    rows.push({ section, id, columns });
  }
  return rows;
}
function mappedMoment(raw: string): DynMoment {
  const label = raw.split(" (")[0]!.toLowerCase().replace("payment info added", "payment information added");
  const moment = DYN_MOMENTS.find(m => DYN_MOMENT_LABELS[m].toLowerCase() === label);
  if (!moment) throw new Error("Unknown event-map moment: " + raw);
  return moment;
}
const eventPartners: Record<string, PresetKey | "browser"> = {
  Amplitude: "amplitude", "Facebook server": "facebook_server", GA4: "ga4_server", Loops: "loops",
  "Facebook browser": "facebook_server", "Google Ads": "browser", AppLovin: "browser",
};
const callLabels: Record<string, string> = {
  AMP: "Amplitude", CAPI: "Facebook server", FBB: "Facebook browser", GA4: "GA4", "GAds gtag": "Google Ads",
  AL: "AppLovin", Loops: "Loops", "Loops event": "Loops",
};
const identifyTrait: Record<string, string> = {
  I1: "initial_utm_source", I2: "quiz_completed_at", I3: "first_identified_at", I4: "quiz_completed", I5: "paid_user",
};
const accountAction: Record<string, Cell["op"]> = { A1: "register", A2: "profile", A3: "checkout_opened", A4: "set_password", A5: "register" };

it.skipIf(mapText === undefined)(mapText === undefined ? "event-map coverage skipped because " + readError :
  "covers every partner and event in event-map sections 1 through 5, including the part-seen ruling", () => {
  const rows = tableRows(mapText!);
  expect([1, 2, 3, 4, 5].map(s => rows.filter(r => r.section === s).length)).toEqual([39, 5, 8, 5, 7]);
  const noMoment: string[] = [], browserRows: string[] = [], chargeRows: string[] = [];
  for (const { section, id, columns } of rows) {
    const event = columns[1]!.replace(/\s+\(.+\)$/, "").replaceAll("`", "");
    const rawMoment = columns.at(-2)!;
    if (rawMoment === "NO MOMENT") { noMoment.push(event); continue; }
    // contract B1, L9b-24. A4 is the save that produces the account_made event in row 17.
    const moment = id === "A4" ? "button_tapped" : mappedMoment(rawMoment);
    const cells = (partner: PresetKey) => PRESETS[partner].defaultCells[moment] ?? [];
    const row = "event-map " + id + " " + moment;
    if (section === 1) {
      const partners = columns.at(-1)!.replace(/\([^)]*\)/g, "").split(/[;/]/)
        .map(p => p.replace(/^.*\bx\s+/, "").trim()).filter(p => p && !p.startsWith("needs "));
      expect(partners.length, row).toBeGreaterThan(0);
      // A positive call names its event in backticks. Exclusions such as "NO CAPI" are prose.
      const calls = [...columns[3]!.matchAll(/(?:^|;\s*|\band\s+)([A-Z][A-Za-z0-9 +]*?)\s+`[^`]+`/g)];
      const named = calls.flatMap(match => match[1]!.split("+").map(name => callLabels[name.trim()]));
      expect(named.sort(), row + " positive partner calls").toEqual([...partners].sort());
      for (const name of partners) {
        const partner = eventPartners[name];
        expect(partner, row + " " + name).toBeDefined();
        if (partner === "browser") continue; // The browser legs use T12.
        const target = name === "Facebook browser" ? /\bFBB `([^`]+)`/.exec(columns[3]!)?.[1]
          : name === "Facebook server" ? /\bCAPI `([^`]+)`/.exec(columns[3]!)?.[1]
          : partner === "loops" ? /\bLoops (?:event )?`([^`]+)`/.exec(columns[3]!)?.[1] : event;
        const eligible = cells(partner!).filter(c => name !== "Facebook server" || !c.rules.browser_only);
        expect(eligible.map(c => c.event), row + " " + name).toContain(target);
      }
    } else if (section === 2) {
      expect(cells("amplitude").some(c => c.op === "identify" && c.fields.some(f => f.name === identifyTrait[id])), row).toBe(true);
    } else if (section === 3) {
      expect(cells("loops").map(c => c.event), row).toContain(event);
    } else if (section === 4) {
      browserRows.push(id);
    } else if (id === "A6" || id === "A7") {
      chargeRows.push(id);
      expect(cells("app_account"), row).toEqual([]);
    } else {
      const action = accountAction[id];
      expect(action, row).toBeDefined();
      const cell = cells("app_account").find(c => c.op === action);
      expect(cell, row).toBeDefined();
      if (id === "A5") expect(cell!.rules.on_existing).toBe("reset_password");
    }
  }
  expect(browserRows).toEqual(["G1", "P1", "P2", "P3", "P4"]);
  expect(chargeRows).toEqual(["A6", "A7"]);
  expect(noMoment.sort()).toEqual(["google_first_acquisition_conflict", "ltv_lookup_response_too_large", "paywall_section_viewed"]);
  expect(PRESETS.amplitude.defaultCells.part_seen?.map(c => c.event)).toContain("paywall_section_viewed");
  const all = Object.values(PRESETS).flatMap(p => Object.values(p.defaultCells).flat().map(c => c.event));
  for (const diagnostic of noMoment.filter(e => e !== "paywall_section_viewed")) expect(all).not.toContain(diagnostic);
});
