import { setImmediate as settleRequests } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL12AdminRoutes } from "../src/admin/leadgen/dynamic/l12/flow-routes";
import { registerL12FlowTab } from "../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { questionRuleFields } from "../src/admin/leadgen/rule-fields";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l12 from "../src/public/leadgen/dynamic/l12";
import { flowArea, L12_AREA, registerL12Area, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { registerL12Clone } from "../src/public/leadgen/dynamic/l12/clone";
import { L12_AB_REPORT_NAME } from "../src/public/leadgen/dynamic/l12/report-name";
import { l12RuleFields } from "../src/public/leadgen/dynamic/l12/rules";
import {
  __resetDynamicRegistryForTests, dynReadyVariables, dynServerRuleEvaluators, registerDynamicLanes,
} from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const names: L12Settings["ab_names"] = [{ variant: "lgn_a", name: "control" }, { variant: "lgn_b", name: "twelve_default" }];

describe("A/B version names in reports: validation and public settings", () => {
  it("accepts one name per version and publishes them", () => {
    const settings = { v: 1, ab_names: names };
    expect(flowArea.validate(settings)).toEqual([]);
    expect(flowArea.project(settings)).toEqual(settings);
    expect(flowArea.project({ v: 1, ab_names: [] })).toEqual({ v: 1 });
  });

  const invalid: Array<[string, unknown, string, string]> = [
    ["names outside a list", {}, "ab_names", "Enter A/B version names as a list."],
    ["too many names", Array.from({ length: 51 }, (_, i) => ({ variant: `v${i}`, name: "x" })), "ab_names",
      "Use names for up to 50 A/B versions."],
    ["an empty row", [null], "ab_names[0]", "Enter an A/B version with its name in reports."],
    ["an unknown key", [{ variant: "a", name: "x", label: "A" }], "ab_names[0].label", "Remove this unrecognized A/B version setting."],
    ["a blank version", [{ variant: " ", name: "x" }], "ab_names[0].variant", "Choose an A/B version with an id of 1 to 64 characters."],
    ["a repeated version", [{ variant: "a", name: "x" }, { variant: "a", name: "y" }], "ab_names[1].variant",
      "Give each A/B version one name."],
    ...["", " control", "x".repeat(65), "a\tb", 7].map((name): [string, unknown, string, string] => [
      `name ${JSON.stringify(name)}`, [{ variant: "a", name }], "ab_names[0].name",
      "Enter a name in reports of 1 to 64 characters, without spaces at the start or end."]),
  ];
  it.each(invalid)("rejects %s", (_name, value, path, message) => {
    expect(flowArea.validate({ v: 1, ab_names: value })).toEqual([{ path, code: expect.any(String), message }]);
    expect(flowArea.project({ v: 1, ab_names: value })).toBeUndefined();
  });
});

describe("registered picks", () => {
  beforeEach(() => {
    __resetDynamicRegistryForTests();
    // Register the lane here as well, independent of the setup's file-name pattern.
    registerDynamicLanes([foundation, l12]);
  });
  afterEach(__resetDynamicRegistryForTests);

  it("offers A/B version name for reports under Visit and claims the dyn:l12: rule prefix", () => {
    expect(dynReadyVariables().filter(v => v.id === "ready:ab_report_name")).toEqual([L12_AB_REPORT_NAME]);
    expect(L12_AB_REPORT_NAME).toEqual({
      lane: "l12", id: "ready:ab_report_name", label: "A/B version name for reports", group: "Visit", valueType: "text",
    });
    expect(dynServerRuleEvaluators().filter(entry => entry.lane === "l12").map(entry => entry.prefix)).toEqual(["dyn:l12:"]);
  });
});

describe("saving, rule fields and quote copies", () => {
  let sqlite: SqliteDb;
  let db: D1Database;
  beforeEach(() => {
    sqlite = createDb("0084");
    db = env(sqlite).DB;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, l12]);
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  type Entity = { id: number; public_id: string };
  type Quote = Entity & { funnels: Array<Entity & { variants: Entity[] }> };
  async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const result = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    expect(result.status, JSON.stringify(result.json)).toBe(status);
    return result.json as T;
  }
  async function quoteWithTwoVersions() {
    const quote = await request<Quote>("POST", "/quotes", { quote_name: "Walk", activity: "quote_funnel", verticals: ["life"] }, 201);
    const funnel = quote.funnels[0]!;
    const first = funnel.variants[0]!;
    // A second A/B version of the same funnel, as the A/B tab adds it.
    sqlite.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label) VALUES ('lgn_second', ?, 'B')")
      .run(funnel.id);
    const funnelName = (sqlite.prepare("SELECT funnel_name FROM leadgen_funnels WHERE id = ?").get(funnel.id) as { funnel_name: string }).funnel_name;
    return { quote, first, funnelName };
  }
  async function stored(quoteId: number) {
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, L12_AREA).first<{ json: string }>();
    return row?.json;
  }

  it("lists the quote's active versions and saves names only for them", async () => {
    const { quote, first, funnelName } = await quoteWithTwoVersions();
    sqlite.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, status) VALUES ('lgn_old', ?, 'C', 'archived')")
      .run(quote.funnels[0]!.id);
    const path = `/dyn/l12/flow?quote_id=${quote.public_id}`;
    const read = await request<{ versions: unknown }>("GET", path);
    expect(read.versions).toEqual([
      { public_id: first.public_id, label: "A", funnel: funnelName },
      { public_id: "lgn_second", label: "B", funnel: funnelName },
    ]);
    const settings: L12Settings = { v: 1, ab_names: [{ variant: first.public_id, name: "control" }, { variant: "lgn_second", name: "twelve_default" }] };
    expect(await request("PUT", path, settings)).toEqual({ settings });
    expect(JSON.parse((await stored(quote.id))!)).toEqual(settings);
    expect(await request("PUT", path, { v: 1, ab_names: [{ variant: "lgn_elsewhere", name: "x" }] }, 400)).toEqual({ issues: [
      // contract C28, L10-02
      { path: "ab_names[0].variant", code: "unknown_ab_version", message: "Choose an A/B version from this funnel for name row 1." },
    ] });
    expect(JSON.parse((await stored(quote.id))!)).toEqual(settings);
  });

  it("offers the Opened with Back rule field only for a quote with saved Flow settings", async () => {
    const { quote } = await quoteWithTwoVersions();
    expect(await l12RuleFields.fields({ db, quoteId: quote.id })).toEqual([]);
    expect(await l12RuleFields.fields({ db, quoteId: 0 })).toEqual([]);
    // INT-F10 ruling: no-op save writes nothing. Saving the empty default stores no Flow settings…
    await request("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, { v: 1 });
    expect(await l12RuleFields.fields({ db, quoteId: quote.id })).toEqual([]);
    // …a real setting does.
    await request("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, { v: 1, codes: true });
    const field = {
      internal_field: "dyn:l12:opened_with_back", label: "Opened with Back", group: "visitor",
      choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
      stored_choices: [{ label: "Yes", stored: "yes" }, { label: "No", stored: "no" }],
    };
    expect(await l12RuleFields.fields({ db, quoteId: quote.id })).toEqual([field]);
    const builder = await questionRuleFields([], { db, quoteId: quote.id });
    expect(builder.filter(entry => entry.internal_field === field.internal_field)).toEqual([field]);
  });

  it("saves a section whose show-when uses Opened with Back", async () => {
    await request("POST", "/sections", {
      section_name: "Results", activity: "quote_funnel", vertical: "life", headline_text: "Results",
      content_json: { components: [{
        type: "TwoButtonYesNo", question_id: "q1", question_key: "k", internal_field: "f", answer_type: "boolean",
        conditional: { when: "dyn:l12:opened_with_back", op: "eq", value: "yes" },
      }] },
    }, 201);
  });

  it("starts a quote copy without A/B version names, as A/B tests are not copied", async () => {
    const { quote, first } = await quoteWithTwoVersions();
    const settings = { v: 1, remember: { days: 30 }, ab_names: [{ variant: first.public_id, name: "control" }] };
    await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
      .bind(quote.id, L12_AREA, JSON.stringify(settings)).run();
    const copy = await request<Quote>("POST", `/quotes/${quote.public_id}/duplicate`, { copy_sections: true }, 201);
    expect(JSON.parse((await stored(copy.id))!)).toEqual({ v: 1, remember: { days: 30 } });
    expect(await stored(quote.id)).toBe(JSON.stringify(settings));
  });
});

describe("Flow tab A/B version rows", () => {
  const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=41";
  const versions = [{ public_id: "lgn_a", label: "A", funnel: "Walk" }, { public_id: "lgn_b", label: "B", funnel: "Walk" }];

  async function open(settings: L12Settings, listed: unknown = versions) {
    __resetDynamicRegistryForTests();
    registerL12FlowTab();
    const tab = dynQuoteTabs().find(entry => entry.key === "flow")!;
    const html = await tab.render({ db: {} as D1Database, quoteId: 41 });
    const document = miniDocument(`<div data-quote-public-id="lgq_walk">${html}</div>`);
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === flowUrl && (init.method ?? "GET") === "GET") {
        return Response.json({ settings, screens: [], activations: [], has_signing_key: true, ...(listed !== null && { versions: listed }) });
      }
      if (url === flowUrl) return Response.json({ settings: JSON.parse(String(init.body)) });
      return Response.json({ items: [] });
    });
    runInNewContext(tab.script!, { document, fetch, navigator: {} });
    await settleRequests();
    __resetDynamicRegistryForTests();
    const panel = document.querySelector("section[data-l12-flow]")!;
    return { panel, fetch, html, script: tab.script! };
  }

  it("shows one typed name per version, fills saved names and saves only filled rows", async () => {
    const { panel, fetch, html, script } = await open({ v: 1, ab_names: [{ variant: "lgn_b", name: "twelve_default" }] });
    expect(html).toContain("A/B version names in reports");
    expect(html).toContain("Opened with Back");
    expect(/^[\x00-\x7f]*$/.test(script)).toBe(true);
    const rows = panel.querySelectorAll("[data-l12-version]");
    expect(rows.map(row => row.getAttribute("data-l12-version"))).toEqual(["lgn_a", "lgn_b"]);
    expect(rows.map(row => row.querySelector("[data-l12-version-name]")!.textContent)).toEqual(["Walk - version A", "Walk - version B"]);
    expect(rows[1]!.querySelector('[name="ab_name"]')!.value).toBe("twelve_default");
    rows[0]!.querySelector('[name="ab_name"]')!.value = " control ";
    panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
    panel.querySelectorAll("button").find(node => node.textContent === "Save flow settings")!.click();
    await settleRequests();
    const put = fetch.mock.calls.find(([, init]) => init?.method === "PUT")!;
    expect(JSON.parse(String(put[1]!.body))).toEqual({ v: 1, ab_names: [
      { variant: "lgn_a", name: "control" }, { variant: "lgn_b", name: "twelve_default" },
    ] });
  });

  it("keeps working when the read has no version list", async () => {
    const { panel, fetch } = await open({ v: 1 }, null);
    expect(panel.querySelectorAll("[data-l12-version]")).toEqual([]);
    // INT-F10 ruling: no-op save writes nothing. A real edit saves without a version list.
    panel.querySelector('[name="codes"]')!.checked = true;
    panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
    panel.querySelectorAll("button").find(node => node.textContent === "Save flow settings")!.click();
    await settleRequests();
    const put = fetch.mock.calls.find(([, init]) => init?.method === "PUT")!;
    expect(JSON.parse(String(put[1]!.body))).toEqual({ v: 1, codes: true });
  });
});
