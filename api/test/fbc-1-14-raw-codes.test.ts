import { fixtureRevision } from "./helpers/variables-fixture";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { deletedQuestions, knownRefs, rawCodes, RULES, unknownValues } from "../src/admin/leadgen/dynamic/check/codes";
import type { CheckModel, CheckNode, CheckScreen } from "../src/admin/leadgen/dynamic/check/traps";
import { findUnknownCodes } from "../src/public/leadgen/dynamic/l1/codes";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Funnel = Id & { variants: Id[] };
type Quote = Id & { quote_name: string; funnels: Funnel[] };
let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;
let quote: Quote;
let placements: Array<{ section: Id; page: CheckScreen["page"] }>;

async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const response = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "content-type": "application/json", ...await fixtureRevision(method, path, () => admin.request("/api/admin/leadgen" + path, {}, bindings)) }, body: JSON.stringify(body),
  }, bindings);
  const data = await response.text();
  expect(response.status, method + " " + path + " " + data.slice(0, 1000)).toBe(status);
  return JSON.parse(data) as T;
}

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  sqlite = createDb();
  bindings = env(sqlite);
  placements = [];
  quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Variable checks", activity: "quote_funnel", verticals: ["life"],
  }, 201);
  await markNewerEngine(sqlite, quote.funnels[0]!.public_id); // CR-S2-8: dyn spans, values and timers are newer-engine features
});
afterEach(() => sqlite.close());

async function saveSection(name: string, nodes: unknown[], page: CheckScreen["page"] = "funnel") {
  const section = await request<Id>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life",
    status: "active", content_json: { components: nodes }, ...(page === "popup" && { display_mode: "popup" }),
  }, 201);
  placements.push({ section, page });
  if (page === "shared") {
    await request("POST", "/quotes/" + quote.public_id + "/shared-page", { sections: [{ section_id: section.id }] }, 201);
  } else if (page === "funnel") {
    await request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, {
      sections: placements.filter(p => p.page === "funnel").map((p, position) => ({ section_id: p.section.id, position })),
    });
  }
  return section.public_id;
}

// Build the rule input from the section writer's persisted content, including old or damaged rows.
function storedModel(): CheckModel {
  const funnel = quote.funnels[0]!;
  const screens: CheckScreen[] = placements.map(({ section, page }, position) => {
    const row = sqlite.prepare("SELECT section_name, content_json, continue_mode FROM leadgen_sections WHERE id = ?")
      .get(section.id) as { section_name: string; content_json: string; continue_mode: string };
    return { page, position, section: section.public_id, sectionName: row.section_name, pageId: null,
      funnel: page === "funnel" ? funnel.public_id : null, variant: page === "funnel" ? funnel.variants[0]!.public_id : null,
      displayMode: page === "popup" ? "popup" : null, continueMode: row.continue_mode, continuePlacement: null,
      dyn: null, timing: null, nodes: JSON.parse(row.content_json).components as CheckNode[] };
  });
  return { quote: { id: quote.id, public_id: quote.public_id, name: quote.quote_name }, live: false, funnels: [], screens, areas: {} };
}

async function check(model = storedModel()) {
  sqlite.prepare("PRAGMA query_only = ON").run();
  try {
    return await rawCodes(model, { db: bindings.DB });
  } finally {
    sqlite.prepare("PRAGMA query_only = OFF").run();
  }
}

const headline = (text: string, spans?: Record<string, unknown>) => ({
  type: "QuestionHeadline", question_id: "headline", props: { text, ...(spans && { dyn: { vars: { spans } } }) },
});
const answer = { type: "TwoButtonYesNo", question_id: "covered", question_key: "coverage_answer",
  internal_field: "has_coverage", answer_type: "boolean" };
const finding = (section: string, qid: string, token: string, index: number) => ({
  rule: "raw_code", level: "block", message: `“${token}” is not a known value`,
  section, qid, tab: "content", key: `raw_code.${section}.${qid}.${index}`,
});

it("blocks the walk-fit headline typo and points to the part's Content tab", async () => {
  const id = await saveSection("Renewal", [headline("Renews at {{ minv:s1}}")]);
  expect(RULES).toEqual([rawCodes, unknownValues, deletedQuestions]); // contract fn-values-picker#A5, L1-21: unknownValues is appended to RULES
  expect(await check()).toEqual([finding(id, "headline", "{{ minv:s1}}", 10)]);
});

it("blocks a well-formed token when only a different part has that span", async () => {
  const id = await saveSection("Missing pick", [headline("{{v:s1}}"), {
    type: "TextBlock", question_id: "today", props: { text: "{{v:s1}}", dyn: { vars: { spans: { s1: { var: "ready:today" } } } } },
  }]);
  expect(await check()).toEqual([finding(id, "headline", "{{v:s1}}", 0)]);
});

it("accepts a span bound to a nested question on the shared page", async () => {
  await saveSection("Coverage", [{ type: "Stack", question_id: "stack", children: [answer] }], "shared");
  await saveSection("Summary", [headline("{{v:s1}} and {{v:s1}}", { s1: { var: "answer:coverage_answer" } })]);
  expect(await check()).toEqual([]);
});

it("leaves ordinary text and single braces alone", async () => {
  await saveSection("Plain copy", [headline("The {monthly} plan renews in 30 days.")]);
  expect(await check()).toEqual([]);
});

it("uses the same answer, ready, calculation and timer IDs as the quote's variable picker", async () => {
  await saveSection("Coverage", [answer]);
  await saveSection("Pop-up", [{ ...answer, question_key: "popup_only" }], "popup");
  await request("PUT", "/dyn/l1/variables?quote_id=" + quote.public_id, {
    v: 1, calcs: [{ id: "c1", label: "Price", tree: { num: 12 } }],
    timers: [{ id: "t1", label: "Offer timer", start: "offer", seconds: 60 }], samples: {},
  });
  const id = await saveSection("Offer", [headline("{{v:date}} {{v:price}} {{v:clock}} {{v:gone}}", {
    date: { var: "ready:today" }, price: { var: "calc:c1" }, clock: { var: "timer:t1" }, gone: { var: "answer:deleted" },
  })]);
  const picker = await request<{ groups: Array<{ items: Array<{ id: string }> }> }>("GET", "/dyn/variables?quote_id=" + quote.public_id);
  const refs = await knownRefs(storedModel(), { db: bindings.DB });
  expect(refs).toEqual(new Set(picker.groups.flatMap(group => group.items.map(item => item.id))));
  expect([...refs]).toEqual(expect.arrayContaining(["answer:coverage_answer", "ready:today", "calc:c1", "timer:t1"]));
  expect(refs.has("answer:popup_only")).toBe(false);
  expect(await check()).toEqual([finding(id, "headline", "{{v:gone}}", 35)]);
});

it("returns each overlapping or unclosed token in nested pop-up text and string array items", async () => {
  const messages = ["Read {{one{{two}}", "Renews {{v:missing", "Then {{three}"];
  const id = await saveSection("Exit offer", [{ type: "CardPanel", question_id: "panel", children: [{
    type: "TrustBar", question_id: "terms", props: { items: [messages[0], { text: messages[1] }, messages[2]] },
  }] }], "popup");
  const expected = messages.flatMap(text => findUnknownCodes(text, () => false).map(({ token, index }) => finding(id, "terms", token, index)));
  expect(expected).toHaveLength(4);
  expect(await check()).toEqual(expected);
});

it("checks a saved after-answer message", async () => {
  const id = await saveSection("Coverage", [{ ...answer, props: { dyn: { after_answer: {
    then: "message_stay", messages: { true: { text: "Renews {{bad}}" } },
  } } } }]);
  expect(await check()).toEqual([finding(id, "covered", "{{bad}}", 7)]);
});

it("checks span text in copy buttons, comparison captions, chips and rows", async () => {
  const id = await saveSection("Compare plans", [
    { type: "ContinueButton", question_id: "copy", props: { dyn: { button_action: {
      do: "copy", copy: { text: "Code {{offer}}" },
    } } } },
    { type: "ImageBlock", question_id: "compare", props: { source: "media", logoMediaId: "2026/12/07/start.webp", dyn: {
      compare: { right: "2026/12/07/goal.webp", left_caption: "{{before}}", right_chips: ["By {{when}}"],
        rows_under_pictures: [{ label: "Price", left: "Was {{old}}", right: "Now free", shown_as: "text" }] },
    } } },
  ]);
  expect(await check()).toEqual([finding(id, "copy", "{{offer}}", 5), finding(id, "compare", "{{before}}", 0),
    finding(id, "compare", "{{when}}", 3), finding(id, "compare", "{{old}}", 4)]);
});

it("accepts a span with an own prototype-named key and ignores inherited span entries", async () => {
  const id = await saveSection("Named picks", [headline("{{v:constructor}} {{v:s1}}", { constructor: { var: "ready:today" } })]);
  const model = storedModel();
  const dyn = model.screens[0]!.nodes[0]!.props!.dyn as { vars: { spans: Record<string, unknown> } };
  Object.setPrototypeOf(dyn.vars.spans, { s1: { var: "ready:today" } });
  expect(await check(model)).toEqual([finding(id, "headline", "{{v:s1}}", 18)]);
});

it("checks readable copy beside damaged props, span records and fallback text", async () => {
  const id = await saveSection("Legacy", [headline("Old text")]);
  const components = [null, { type: "TextBlock", props: null }, { type: "TextBlock", props: [] },
    headline("{{v:s1}} and {{v:s2}}", {
      s1: null, s2: { var: [] }, unused: { var: "{{private_ref}}", format: "{{private_format}}", fallback: "Try {{typo}}" },
    }), { type: "TextBlock", question_id: "body", props: { text: "{{body}}", dyn: {
      private: ["{{private}}", { text: "{{metadata}}" }], vars: { spans: [] },
    } } }];
  sqlite.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components }), id);
  expect(await check()).toEqual([
    finding(id, "headline", "{{v:s1}}", 0), finding(id, "headline", "{{v:s2}}", 13),
    finding(id, "headline", "{{typo}}", 4), finding(id, "body", "{{body}}", 0),
  ]);
});
