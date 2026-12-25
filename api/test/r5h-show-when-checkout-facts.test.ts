// R5-H: the new editor's Show when picker on a section opened straight from the Sections list (no quote link).
// The Walk 38 paywall nodes are copied verbatim from the production snapshot F/prod-snapshot-3 leadgen_sections.json
// (section 82 "Walk 38 paywall", quote 16): the two banner cards whose stored rules read the checkout facts
// dyn:l9:exit_claimed / dyn:l9:coupon_applied, and the paywall Checkout that makes the quote a checkout funnel.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynRuleFieldProvider, registerDynServerRuleEvaluator,
} from "../src/public/leadgen/dynamic/registry";
import { L1_READY_VARIABLES, registerL1Ready } from "../src/public/leadgen/dynamic/l1/ready";
import { L12_READY_VARIABLES, registerL12Ready } from "../src/public/leadgen/dynamic/l12/ready";
import { checkoutRuleEvaluator, checkoutRuleFields } from "../src/public/leadgen/dynamic/l9/rules";
import { STUDIO_LIBRARY_SCRIPT } from "../src/admin/leadgen/inspector/studio-library";
import { miniDocument } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const walk38 = String.raw`{"components": [{"type": "CardPanel", "question_id": "q_mxeg38zy_angi", "children": [{"type": "TextBlock", "question_id": "q_mxeg39mw_bkxo", "props": {"role": "body", "text": "🔒 Your 69% discount is reserved"}, "design_overrides": {"featureColor": "text_primary"}}, {"type": "TextBlock", "question_id": "q_mxeg3bhs_igab", "props": {"role": "body", "text": "{{v:s1}}: {{v:s2}} {{v:s3}}", "dyn": {"vars": {"spans": {"s1": {"var": "ready:chosen_plan"}, "s2": {"var": "ready:price"}, "s3": {"var": "ready:regular_price"}}}, "highlight": {"struck": ["{{v:s3}}"]}}}, "design_overrides": {"featureColor": "text_primary"}}, {"type": "TextBlock", "question_id": "q_mxeg3hzs_3kh0", "props": {"role": "helper", "text": "Expires when the timer hits 0"}, "design_overrides": {"featureColor": "text_muted"}}], "conditional": {"when": "dyn:l9:exit_claimed", "op": "eq", "value": "yes"}}, {"type": "CardPanel", "question_id": "q_mxeg3mc3_5dbz", "children": [{"type": "TextBlock", "question_id": "q_mxeg3mzg_2yv8", "props": {"role": "body", "text": "🏷️ {{v:s1}} — {{v:s2}}% off applied", "dyn": {"vars": {"spans": {"s1": {"var": "ready:link_code"}, "s2": {"var": "ready:discount_pct"}}}}}, "design_overrides": {"featureColor": "text_primary"}}, {"type": "TextBlock", "question_id": "q_mxeg3req_66pk", "props": {"role": "helper", "text": "Discount applied automatically at checkout"}, "design_overrides": {"featureColor": "text_muted"}}], "conditional": {"when": "dyn:l9:coupon_applied", "op": "eq", "value": "yes"}}, {"type": "Checkout", "question_id": "q_mxdxc7fw_ckdf", "props": {"mode": "buy", "show": {"plans": true, "summary": false, "payment": false, "guarantee": false}, "plans_look": "theme", "price_shown": "per_day", "source": {"auction": "lga_01M99E4Z152QH9MCMA25KBGB7C"}, "show_save_line": false, "picked_first": "4_week", "most_popular": "12_week", "items": {"4_week": {"note_when": {"versions": ["B"], "other_than": "12_week"}, "note_hide": ["exit", "code"], "note": "Balanced commitment"}}, "picked_first_by_variant": [{"label": "B", "product": "12_week"}]}}]}`;
type Node = { type: string; question_id: string; conditional?: unknown };
const nodes = (): Node[] => JSON.parse(walk38).components;
let db: SqliteDb;
let section = "";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  registerDynRuleFieldProvider(checkoutRuleFields);
  registerDynServerRuleEvaluator(checkoutRuleEvaluator);
  registerDynRuleFieldProvider({ lane: "l11", fields: async () => [{
    internal_field: "dyn:l11:already_customer", label: "Email is already a customer", group: "visitor",
    choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
  }] });
  db = createDb("0084");
  for (const [id, name] of [[16, "Walk challenge"], [17, "Walk fit"]] as const) {
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, 'Walk challenge', '[]')")
      .run(id, mintPublicId("quote"), name);
    db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (?, ?, ?, 'Funnel A', 'active')")
      .run(id, mintPublicId("funnel"), id);
    db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (?, ?, ?, 'A')")
      .run(id, mintPublicId("funnel_variant"), id);
  }
  section = mintPublicId("section");
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (82, ?, 'Walk 38 paywall', 'Walk challenge', 'Walking', 'paywall', ?)`).run(section, walk38);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (16, 82, 0)").run();
});
afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
});

async function editor(query: string) {
  const res = await admin.request("https://cms.example/admin/leadgen/sections/" + section + "/edit" + query, {}, env(db));
  expect(res.status).toBe(200);
  const html = await res.text();
  const document = miniDocument(html);
  const meta = JSON.parse(document.getElementById("lg-studio-meta")!.textContent) as { dyn_rule_fields?: { internal_field: string; label: string }[] };
  return { html, document, fields: (meta.dyn_rule_fields ?? []).map(field => [field.internal_field, field.label]),
    quote: document.getElementById("lg-section-editor")!.getAttribute("data-lg-quote-id") };
}

const checkoutFacts = [
  ["dyn:l9:has_purchased", "Has purchased"], ["dyn:l9:offer_available", "Offer available"],
  ["dyn:l9:back_from_payment", "Came back from payment without paying"],
  ["dyn:l9:exit_claimed", "Exit discount claimed"], ["dyn:l9:coupon_applied", "Coupon applied"],
];

it("the new editor opened from the Sections list offers the funnel's checkout facts beside Email is already a customer", async () => {
  const page = await editor("?inspector=2");
  expect(page.fields).toEqual([...checkoutFacts, ["dyn:l11:already_customer", "Email is already a customer"]]);
  expect(page.quote).toBe("16");
});

it("keeps the classic editor and an explicit quote link exactly as before", async () => {
  const classic = await editor("?inspector=1");
  expect(classic.fields).toEqual([["dyn:l11:already_customer", "Email is already a customer"]]);
  expect(classic.quote).toBeNull();
  // An explicit quote_id wins, even when it names no quote.
  expect((await editor("?inspector=2&quote_id=0")).quote).toBeNull();
  const linked = await editor("?inspector=2&quote_id=17");
  expect(linked.quote).toBe("17");
});

it("a section two quotes share names neither quote", async () => {
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (17, 82, 0)").run();
  const page = await editor("?inspector=2");
  expect(page.fields).toEqual([["dyn:l11:already_customer", "Email is already a customer"]]);
  expect(page.quote).toBeNull();
});

it("a quote's own shared page names its quote", async () => {
  db.prepare("DELETE FROM leadgen_funnel_variant_sections").run();
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (16, 82, 0)").run();
  expect((await editor("?inspector=2")).quote).toBe("16");
});

// Run the served island's own condition editor (same bootstrap as dyn-f-rule-fields-studio.test.ts).
function picker(html: string, chunk: string) {
  const document = miniDocument(html);
  const served = document.querySelectorAll("script").map(script => script.textContent)
    .find(text => text.includes("(function () {\n  var dataEl = document.getElementById('lg-section-data')"))!;
  const island = served.slice(served.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')"));
  // FULL-FO: the inspector page appends the Section library script to the same tag; the island's own IIFE ends
  // before it, and the harness reads that IIFE's return value (the program's last statement), so the cut stops there.
  const library = island.indexOf(STUDIO_LIBRARY_SCRIPT);
  const script = library > 0 ? island.slice(0, library) : island;
  const marker = "  var ROLE_VALUES =";
  expect(script).toContain(marker);
  // FULL-FK (ruling C-25): the page's widget chunk file runs first, as in the browser.
  const controls = runInNewContext(chunk + "\n" + script.replace(marker, `
    afterModelChange = function () {};
    return {
      select: function (node) { selectedQuestionId = node.question_id; populateConditional(node); renderConditionSentences(node); },
      nodes: state.content.components, collect: collectConditional
    };
    ` + marker), { document, window: { addEventListener() {} } }) as { select(node: Node): void; nodes: Node[]; collect(): void };
  return { ...controls, document };
}

it.each([["q_mxeg38zy_angi", "dyn:l9:exit_claimed", "Exit discount claimed"], ["q_mxeg3mc3_5dbz", "dyn:l9:coupon_applied", "Coupon applied"]])(
  "Walk 38 card %s shows its stored rule by name and opening it rewrites nothing", async (id, field, label) => {
    const opened = await editor("?inspector=2");
    const ui = picker(opened.html, await servedWidgetChunk(opened.document, env(db)));
    const node = ui.nodes.find(part => part.question_id === id)!;
    const stored = JSON.stringify(nodes().find(part => part.question_id === id)!.conditional);
    expect(JSON.stringify(node.conditional)).toBe(stored);
    ui.select(node);
    const when = ui.document.querySelector('[data-inspector-cond="when"]')!;
    expect(when.value).toBe(field);
    expect(when.querySelectorAll("option").find(option => option.value === field)!.textContent).toBe(label);
    expect(ui.document.querySelector('[data-inspector-cond="value-enum"]')!.value).toBe("yes");
    expect(ui.document.querySelector("[data-cond-sentence]")!.textContent).toContain(label);
    ui.collect();
    expect(JSON.stringify(node.conditional)).toBe(stored);
  });

it("B013: Show when offers every ready-made value and the answers of the screens before this one, not of those after", async () => {
  registerL1Ready();
  registerL12Ready();
  const question = (field: string, label: string) => JSON.stringify({ components: [{ type: "ButtonAnswerGroup", question_id: "q_" + field,
    question_key: field, internal_field: field, answer_type: "enum", props: { label },
    choices: [{ label: "Sleep", value: "sleep", analytics_id: "sleep" }, { label: "Energy", value: "energy", analytics_id: "energy" }] }] });
  db.prepare("UPDATE leadgen_funnel_variant_sections SET position = 1 WHERE section_id = 82").run();
  for (const [id, field, label, position] of [[90, "goal", "Your goal", 0], [91, "later", "Asked later", 2]] as const) {
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'Walk challenge', 'Walking', '', ?)`).run(id, mintPublicId("section"), label, question(field, label));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (16, ?, ?)").run(id, position);
  }
  const { fields } = await editor("?inspector=2");
  expect(fields).toEqual(expect.arrayContaining(L1_READY_VARIABLES.map(({ id, label }) => [id.replace("ready:", "dyn:l1:ready_"), label])));
  // The link's words, with the Variables tab's names, before any Flow setting is saved.
  expect(fields).toEqual(expect.arrayContaining(L12_READY_VARIABLES.filter(({ id }) => /^ready:(ad|click)_/.test(id))
    .map(({ id, label }) => [id.replace("ready:", "dyn:l1:ready_"), label])));
  expect(fields.some(([id]) => id === "dyn:l1:ready_link_discount_code")).toBe(false);
  expect(fields.filter(([id]) => id!.startsWith("dyn:l1:answer_"))).toEqual([["dyn:l1:answer_goal", "Your goal (earlier answer)"]]);
});
