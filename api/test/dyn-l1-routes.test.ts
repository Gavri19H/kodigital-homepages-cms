import { fixtureRevision } from "./helpers/variables-fixture";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL1AdminRoutes } from "../src/admin/leadgen/dynamic/l1/variables-routes";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import { variablesArea, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { __resetDynamicRegistryForTests, registerDynamicLanes, registerDynReadyVariable } from "../src/public/leadgen/dynamic/registry";
import { validateCalc, type CalcNode } from "../src/public/leadgen/dynamic/shared/variables";
import * as invalidation from "../src/public/leadgen/invalidate";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/l1/variables";
const quoteId = 17;
const publicId = mintPublicId("quote");
const empty: L1Settings = { v: 1, calcs: [], timers: [], samples: {} };
const screenNumber = { id: "ready:screen_number", label: "Screen number", valueType: "number", group: "Ready-made" } as const;
const purchased = { id: "ready:has_purchased", label: "Has purchased", valueType: "bool", group: "Payments" } as const;
const frequency = {
  type: "ButtonAnswerGroup", question_key: "frequency", internal_field: "walks_per_week", props: { label: "How often?" },
  choices: [{ value: 0, label: "No walks" }, { value: 2, label: "Twice a week" }],
};
const frequencyChoices = [{ value: "0", label: "No walks" }, { value: "2", label: "Twice a week" }];
const frequencyField = {
  internal_field: "walks_per_week", label: "How often?", group: "question", choices: frequencyChoices,
  stored_choices: [{ label: "No walks", stored: 0 }, { label: "Twice a week", stored: 2 }],
};

describe("L1 Variables admin routes", () => {
  let sqlite: SqliteDb;
  let bindings: ReturnType<typeof env>;
  let db: D1Database;
  let ctx: ExecutionContext;

  beforeEach(async () => {
    sqlite = createDb("0084");
    bindings = env(sqlite);
    db = bindings.DB;
    ctx = ctxCapture().ctx;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL1AdminRoutes }]);
    registerDynReadyVariable({ lane: "l1", ...screenNumber });
    registerDynReadyVariable({ lane: "l8", ...purchased });
    vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, siteId) => ({
      site_id: siteId, cache_keys_deleted: 0,
    }));
    await insertQuote(quoteId, publicId);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  function insertQuote(id: number, publicQuoteId: string) {
    return db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Walk', 'quote_funnel', '[]')")
      .bind(id, publicQuoteId).run();
  }

  async function screen(name: string, position: number, components: unknown[]) {
    const publicSectionId = mintPublicId("section");
    const row = await db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, 'quote_funnel', 'life', 'Walk', ?)`)
      .bind(publicSectionId, name, JSON.stringify({ components })).run();
    await db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, ?)")
      .bind(quoteId, row.meta.last_row_id, position).run();
    return publicSectionId;
  }

  function activate(siteId: string, owner = quoteId, enabled = 1) {
    return db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, ?, ?)")
      .bind(siteId, owner, enabled).run();
  }

  function stored() {
    return db.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, "variables").first<{ json: string; updated_at: string }>();
  }

  async function request(method: "GET" | "PUT" | "POST", body?: unknown, id: string | number = publicId) {
    const path = method === "POST" ? endpoint + "/example" : endpoint;
    const url = path + "?quote_id=" + encodeURIComponent(id);
    return admin.request(url, {
      method, headers: { "content-type": "application/json", ...await fixtureRevision(method, url, () => admin.request(url, {}, bindings, ctx)) }, body: body === undefined ? undefined : JSON.stringify(body),
    }, bindings, ctx);
  }

  it("returns the same empty settings, ordered screens, keyed answers and typed picker choices for both quote IDs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
    const second = await screen("Dates", 1, [{
      type: "DateQuestion", question_key: "start", internal_field: "start_date", props: { label: "When do you start?" },
    }]);
    const first = await screen("Activity", 0, [{ type: "Stack", children: [frequency] }]);
    for (const id of [publicId, quoteId]) {
      const response = await request("GET", undefined, id);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        settings: empty,
        answers: [
          { id: "answer:frequency", label: "How often?", group: "Answers", valueType: "number", choices: frequencyChoices,
            defaultSample: 0, example: "No walks" },
          { id: "answer:start", label: "When do you start?", group: "Answers", valueType: "date",
            defaultSample: "2026-12-07", example: "Dec 7" },
        ],
        ready: [{ ...screenNumber, defaultSample: 2, example: "2" }, { ...purchased, defaultSample: true, example: "true" }],
        calculationExamples: {},
        screens: [{ public_id: first, name: "Activity" }, { public_id: second, name: "Dates" }],
        rule_fields: [frequencyField, { internal_field: "start_date", label: "When do you start?", group: "question" }],
      });
    }
    expect(await stored()).toBeNull();
  });

  it("inserts and updates the Variables row, returning draft samples and appended calculation and timer rule fields", async () => {
    const first = await screen("Activity", 0, [frequency]);
    const initial = { ...empty, samples: { "answer:frequency": 2 } };
    const insert = await request("PUT", initial);
    expect(insert.status).toBe(200);
    expect(await insert.json()).toEqual({ settings: initial });
    expect(JSON.parse((await stored())!.json)).toEqual(initial);
    const oldTimestamp = "2000-01-01 00:00:00";
    await db.prepare("UPDATE leadgen_dyn_quote_settings SET updated_at = ? WHERE quote_id = ? AND area = ?")
      .bind(oldTimestamp, quoteId, "variables").run();
    const updated: L1Settings = {
      v: 1, calcs: [{ id: "c1", label: "Walks", tree: { var: "answer:frequency" } }],
      timers: [{ id: "t1", label: "Offer", start: first, seconds: 60 }],
      samples: { "answer:frequency": 0, [screenNumber.id]: 0, [purchased.id]: false },
    };
    const update = await request("PUT", updated, quoteId);
    expect(update.status).toBe(200);
    expect(await update.json()).toEqual({ settings: updated });
    const row = await stored();
    expect(JSON.parse(row!.json)).toEqual(updated);
    expect(row!.updated_at).not.toBe(oldTimestamp);
    const get = await request("GET");
    expect(get.status).toBe(200);
    expect(await get.json()).toMatchObject({
      settings: updated, ready: [{ ...screenNumber, sample: 0 }, { ...purchased, sample: false }],
      rule_fields: [frequencyField,
        { internal_field: "dyn:l1:calc_c1", label: "Walks (calculation)", group: "question" },
        { internal_field: "dyn:l1:timer_t1_ended", label: "Offer has ended", group: "question",
          choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
          stored_choices: [{ label: "Yes", stored: true }, { label: "No", stored: false }] },
      ],
    });
  });

  it("returns the area's issues for invalid settings and leaves the row and published sites untouched", async () => {
    await activate("published");
    const invalid = { ...empty, v: 2, timers: [{ id: "t1", label: "Offer", start: "start", seconds: 0 }] };
    const response = await request("PUT", invalid);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ issues: variablesArea.validate(invalid) });
    expect(await stored()).toBeNull();
    expect(invalidation.invalidateOnQuoteActivation).not.toHaveBeenCalled();
  });

  it("accepts exactly 256 KiB and rejects one extra UTF-8 byte without a Content-Length header", async () => {
    const json = JSON.stringify({ ...empty, samples: { "answer:name": "é" } });
    const exact = json + " ".repeat(256 * 1024 - new TextEncoder().encode(json).byteLength);
    const revision = (await request("GET")).headers.get("X-L1-Revision")!;
    const put = (body: string) => admin.request(endpoint + "?quote_id=" + publicId, {
      method: "PUT", headers: { "content-type": "application/json", "X-L1-Revision": revision }, body,
    }, bindings, ctx);
    expect((await put(exact + " ")).status).toBe(413);
    expect(await stored()).toBeNull();
    expect((await put(exact)).status).toBe(200);
    expect(JSON.parse((await stored())!.json)).toEqual(JSON.parse(json));
  });

  it("purges each enabled site for this quote exactly once on save", async () => {
    await insertQuote(18, mintPublicId("quote"));
    await activate("site-a");
    await activate("site-b");
    await activate("disabled", quoteId, 0);
    await activate("other-quote", 18);
    // INT-F10 ruling: no-op save writes nothing — the empty default on a quote with no row neither writes nor purges.
    expect((await request("PUT", empty)).status).toBe(200);
    expect(invalidation.invalidateOnQuoteActivation).not.toHaveBeenCalled();
    const response = await request("PUT", { ...empty, samples: { "answer:weight": 70 } });
    expect(response.status).toBe(200);
    expect(invalidation.invalidateOnQuoteActivation).toHaveBeenCalledTimes(2);
    for (const site of ["site-a", "site-b"]) {
      expect(invalidation.invalidateOnQuoteActivation).toHaveBeenCalledWith(bindings, site, publicId, ctx);
    }
  });

  it("previews BMI from the unsaved 80 kg and 170 cm samples without writing or purging", async () => {
    const saved = { ...empty, samples: { "answer:weight": 60, "answer:height": 160 } };
    expect((await request("PUT", saved)).status).toBe(200);
    await activate("published");
    const draft = { ...empty, samples: { "answer:weight": 80, "answer:height": 170 } };
    const metres: CalcNode = { op: "div", args: [{ var: "answer:height" }, { num: 100 }] };
    const tree: CalcNode = { op: "div", args: [{ var: "answer:weight" }, { op: "pow", args: [metres, { num: 2 }] }] };
    const response = await request("POST", { settings: draft, tree }, quoteId);
    expect(response.status).toBe(200);
    const bmi = 80 / (170 / 100) ** 2;
    expect(await response.json()).toEqual({ value: bmi, text: String(bmi) });
    expect(JSON.parse((await stored())!.json)).toEqual(saved);
    expect(invalidation.invalidateOnQuoteActivation).not.toHaveBeenCalled();
  });

  it("previews a picked condition using its first stored choice and the draft calculation rule field", async () => {
    await screen("Activity", 0, [frequency]);
    const settings: L1Settings = { ...empty, calcs: [{ id: "c1", label: "Walks", tree: { var: "answer:frequency" } }] };
    const tree: CalcNode = { op: "if", cond: { groups: [
      { field: "walks_per_week", op: "eq", value: 0 }, { field: "dyn:l1:calc_c1", op: "eq", value: 0 },
    ] }, args: [{ num: 0 }, { num: 9 }] };
    const response = await request("POST", { settings, tree });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ value: 0, text: "0" });
  });

  it("explains an unavailable sample and returns validation messages for a malformed tree", async () => {
    const missing = await request("POST", { settings: empty, tree: { var: "answer:missing" } });
    expect(missing.status).toBe(200);
    expect(await missing.json()).toEqual({ value: null, text: "No value for these samples" });
    const invalid = { op: "div", args: [{ num: 2 }] };
    const response = await request("POST", { settings: empty, tree: invalid });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ issues: validateCalc(invalid) });
  });

  it.each(["GET", "PUT", "POST"] as const)("%s returns a JSON 404 for an unknown quote", async method => {
    const body = method === "GET" ? undefined : method === "PUT" ? empty : { settings: empty, tree: { num: 1 } };
    for (const id of [99, mintPublicId("quote")]) {
      const response = await request(method, body, id);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: expect.any(String) });
    }
  });

  it("returns empty settings and the quote's screens when its database lacks the settings table", async () => {
    const id = await screen("Activity", 0, [frequency]);
    await db.prepare("DROP TABLE leadgen_dyn_quote_settings").run();
    const response = await request("GET");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ settings: empty, screens: [{ public_id: id, name: "Activity" }] });
  });
});
