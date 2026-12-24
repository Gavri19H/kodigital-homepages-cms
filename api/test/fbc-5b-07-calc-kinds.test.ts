import { webcrypto } from "node:crypto";
import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import admin from "./helpers/variables-tab-admin";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynQuoteAreas, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { calcIsValid, validateCalc, type CalcNode } from "../src/public/leadgen/dynamic/shared/variables";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { ctxCapture, makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const pick = (ref: string) => ({ var: ref });
const words = {
  op: "answer_words" as const, args: [pick("answer:goal")],
  lookup: { words: { Vacation: "your vacation", Wedding: "your wedding", Race: "your race" }, when_empty: "your goal" },
};
const points = {
  op: "points_total" as const, args: [pick("answer:goal"), pick("answer:priority")],
  lookup: { points: { "answer:goal": { Vacation: 2, Wedding: 3.5 }, "answer:priority": { Vacation: 10, Wedding: -1 } } },
};
const conditional = {
  op: "if" as const, cond: { groups: [{ field: "answer:priority", op: "eq", value: "Vacation" }] },
  args: [words, { text: "later" }],
};
function settings(...trees: CalcNode[]) {
  return {
    v: 1, calcs: trees.map((tree, i) => ({ id: "c" + (i + 1), label: ["Goal words", "Score", "Conditional goal"][i]!, tree })),
    timers: [], samples: { "answer:goal": "Vacation" },
  };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, l1, l2]);
  assets = await buildDynamicRuntime(); // Current sources, compiled in memory.
});
afterAll(__resetDynamicRegistryForTests);
const area = () => dynQuoteAreas().find(def => def.area === "variables")!;

// Insert the saved calculation by its label in the real picker. Its token and
// span map then become the text part that the visitor section renders.
async function insertGoal(bindings: ReturnType<typeof env>): Promise<LeadgenComponentNode> {
  const document = miniDocument(`<body><textarea id="copy"></textarea>${renderVarPickerButton("copy", "1")}</body>`);
  const field = document.getElementById("copy")!;
  Object.assign(field, {
    selectionStart: null, selectionEnd: null,
    dispatchEvent: (event: Event) => field.fire(event.type),
    insertAdjacentElement: (_position: string, row: MiniNode) => field.parentNode!.appendChild(row),
  });
  runInNewContext(VAR_PICKER_SCRIPT, { document, Event, fetch: (url: string) => admin.request(url, {}, bindings) });
  const dialog = document.querySelector("dialog")!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
  document.querySelector("[data-dyn-var-target]")!.click();
  const option = await vi.waitFor(() => {
    const item = dialog.querySelectorAll("[data-dyn-var-list] button").find(el => el.textContent.startsWith("Goal words"));
    expect(item?.textContent).toContain("your vacation"); // Admin example from the saved sample answer.
    return item!;
  });
  option.click();
  const spans = JSON.parse(field.getAttribute("data-dyn-spans")!);
  expect(spans).toEqual({ s1: { var: "calc:c1" } });
  return { type: "TextBlock", question_id: "phrase", props: { role: "body", text: field.value, dyn: { vars: { spans } } } };
}

function textPart(id: string, ref: string, format?: string): LeadgenComponentNode {
  return { type: "TextBlock", question_id: id, props: { role: "body", text: "{{v:s1}}", dyn: { vars: { spans: { s1: { var: ref, format } } } } } };
}

function render(components: LeadgenComponentNode[], variables?: unknown) {
  expect(validateSectionContent({ components }).errors).toEqual([]);
  const resolved = makeResolved([{ public_id: "lgs_goals", content_version: 1 }]);
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  Object.assign(resolved.sections[0]!.section, { content_json: JSON.stringify({ components }), continue_mode: "button" });
  if (variables !== undefined) resolved.dyn = { quote: { variables } };
  const design = getFunnelDesign();
  return { html: renderVariantSectionsHtml(resolved.sections, design, null), config: buildPublicConfig(resolved, design) };
}

async function visit(components: LeadgenComponentNode[], variables: unknown) {
  const { html, config } = render(components, variables);
  const document = miniDocument(`<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">${html}</main>
    <script type="application/json" id="lg-config">${JSON.stringify(config)}</script></body></html>`);
  document.readyState = "loading";
  // Native element methods used by the unit switch, input listener and span renderer.
  function element(el: MiniNode) {
    return Object.defineProperties(Object.assign(el, {
      dataset: {}, ownerDocument: document,
      contains: (child: MiniNode) => el === child || el.all().includes(child),
      append(...items: (MiniNode | string)[]) {
        for (const item of items) el.appendChild(typeof item === "string" ? document.createTextNode(item) : item);
      },
      after(node: MiniNode) {
        const parent = el.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, node);
        node.parentNode = parent;
      },
      replaceChild(node: MiniNode, old: MiniNode) {
        el.childNodes.splice(el.childNodes.indexOf(old), 1, node);
        old.parentNode = null;
        node.parentNode = el;
      },
      dispatchEvent: (event: Event) => el.fire(event.type),
    }), {
      id: { get: () => el.getAttribute("id") ?? "", set: (v: string) => el.setAttribute("id", v) },
      type: { get: () => el.getAttribute("type") ?? "", set: (v: string) => el.setAttribute("type", v) },
      parentElement: { get: () => el.parentNode },
    });
  }
  document.root.all().forEach(element);
  document.createElement = tag => element(new MiniNode(tag));
  const window = new EventTarget();
  const warn = vi.fn();
  const { first, later } = packsFor(config);
  const packs = [...first, ...later];
  const runtime: { vars(ref: string): unknown } = runInNewContext(
    [assets.engine.js, ...packs.map(name => assets.packs[name]!.js), "window.__LG_DYN__"].join("\n"),
    {
      window, document, location: new URL("https://example.test/"), navigator: { language: "en", userAgent: "" },
      addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
      Event, CustomEvent, URL, TextEncoder, crypto: webcrypto, queueMicrotask, setTimeout: () => 1, clearTimeout() {},
      getComputedStyle: () => ({ getPropertyValue: () => "" }), CSS: { escape: String }, console: { warn },
      Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    },
  );
  document.root.fire("DOMContentLoaded");
  await nextTurn();
  expect(warn.mock.calls).toEqual([]);
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  const part = (id: string) => document.querySelector(`[data-question-id="${id}"]`)!;
  return { document, part, runtime, packs, warn };
}

it("saves, inserts and updates words, per-question points and a nested calculation on the rendered screen", async () => {
  const draft = settings(words, points, conditional);
  const db = createDb("0084");
  try {
    const bindings = env(db);
    await bindings.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Goals', 'quote_funnel', '[]')")
      .bind(mintPublicId("quote")).run();
    const response = await admin.request("/api/admin/leadgen/dyn/l1/variables?quote_id=1", {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(draft),
    }, bindings, ctxCapture().ctx);
    expect(await response.json()).toEqual({ settings: draft });
    expect(response.status).toBe(200);
    const row = await bindings.DB.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'variables'").first<{ json: string }>();
    const saved = JSON.parse(row!.json);
    expect(saved).toEqual(draft);
    const variables = area().project(saved);
    expect(variables).toEqual({ calcs: draft.calcs.map(({ id, tree }) => ({ id, tree })) });
    const choices = ["Vacation", "Wedding", "Race", "Other"].map(value => ({ value, label: value, analytics_id: value.toLowerCase() }));
    const page = await visit([
      { type: "MultiChoiceCardGroup", question_id: "goals", question_key: "goal", internal_field: "goals_picked", answer_type: "array", choices, props: { label: "Your goals" } },
      { type: "ButtonAnswerGroup", question_id: "priority", question_key: "priority", internal_field: "first_goal", answer_type: "enum", choices, props: { label: "First goal" } },
      await insertGoal(bindings), textPart("score", "calc:c2"), textPart("conditional", "calc:c3"),
    ], variables);
    expect(page.packs).toEqual(expect.arrayContaining(["l1", "l1-calc"]));
    const choose = (id: string, value: string) => page.part(id).querySelector(`[data-lg-choice="${value}"]`)!.click();
    const shows = (phrase: string, score: number, branch = "later") => {
      expect(page.part("phrase").textContent).toBe(phrase);
      expect(page.part("score").textContent).toBe(String(score));
      expect(page.part("conditional").textContent).toBe(branch);
    };
    shows("your goal", 0);
    choose("goals", "Vacation");
    shows("your vacation", 2); // The other picked question is still unanswered.
    choose("priority", "Vacation");
    shows("your vacation", 12, "your vacation");
    choose("goals", "Other");
    choose("goals", "Wedding");
    choose("goals", "Race");
    shows("your vacation, your wedding and your race", 15.5, "your vacation, your wedding and your race");
    choose("priority", "Wedding");
    shows("your vacation, your wedding and your race", 4.5);
    for (const value of ["Vacation", "Race", "Wedding"]) choose("goals", value);
    shows("your goal", -1); // Only the unmapped choice remains.
    choose("goals", "Other");
    shows("your goal", -1);
    expect(page.warn.mock.calls).toEqual([]);
  } finally {
    db.close();
  }
});

it("uses the exact pounds edit on each pack read, including edits with the same saved kilogram answer", async () => {
  const draft = settings({ op: "mul", args: [pick("answer:weight"), { num: 2 }] });
  expect(area().validate(draft)).toEqual([]);
  const page = await visit([
    { type: "NumberInputQuestion", question_id: "weight", question_key: "weight", internal_field: "weight_kg",
      props: { label: "Weight", min: 0, step: 1, dyn: { units: { pair: "kg_lbs", start: "b" } } } },
    textPart("twice", "calc:c1", "dec2"),
  ], area().project(draft));
  expect(page.packs).toContain("l2-units");
  const input = page.document.querySelector('[data-l2-proxy="value"]')!;
  for (const pounds of [220, 220.4]) {
    input.value = String(pounds);
    input.fire("input");
    expect(page.runtime.vars("answer:weight")).toBe("100");
    expect(page.runtime.vars("calc:c1")).toBeCloseTo(2 * (pounds / 2.205), 12);
    expect(page.part("twice").textContent).toBe((2 * (pounds / 2.205)).toFixed(2));
  }
  expect(page.warn.mock.calls).toEqual([]);
});

it("matches stored choice keys exactly, including link words, zero, false and numeric-looking strings", () => {
  const tree = { ...words, args: [pick("ready:link_referral_code")],
    lookup: { words: { "01": "first", "1": "one", "0": "zero", false: "no" }, when_empty: "your goal" } };
  expect(area().validate(settings(tree))).toEqual([]);
  for (const [value, expected] of [["01", "first"], [1, "one"], [0, "zero"], [false, "no"],
    ["toString", "your goal"], ["", "your goal"], [undefined, "your goal"]] as const) {
    expect(evaluateTree(tree, ref => ref === "ready:link_referral_code" ? value : undefined, { now: 0 })).toBe(expected);
  }
  const score = { ...points, args: [pick("answer:code")], lookup: { points: { "answer:code": { "01": 2, "1": 7 } } } };
  expect(evaluateTree(score, () => "01", { now: 0 })).toBe(2);
});

it("requires picked sources and checks the operation-specific tables before projection", () => {
  const limit = { ...words, lookup: { ...words.lookup, words: { Vacation: "x".repeat(60) } } };
  expect(validateCalc(limit)).toEqual([]);
  for (const invalid of [
    { ...words, args: [] }, { ...words, args: [...words.args, ...words.args] },
    { ...words, args: [{ text: "answer:goal" }] }, { ...words, args: [pick("calc:c1")] },
    { ...words, args: [pick("timer:t1")] }, { ...words, args: [{ var: "answer:goal", num: 1 }] },
    { ...words, lookup: { words: { Vacation: "x".repeat(61) }, when_empty: "" } },
    { ...words, lookup: { words: [], when_empty: "" } }, { ...words, lookup: { words: {}, when_empty: 2 } },
    { ...words, lookup: points.lookup }, { ...points, lookup: words.lookup },
    { ...points, args: [] }, { ...points, args: [pick("ready:goal")] },
    { ...points, args: [pick("answer:goal"), pick("answer:goal")], lookup: { points: { "answer:goal": { Vacation: 2 } } } },
    { ...points, args: [{ op: "round", args: [{ num: 1 }] }] },
    { ...points, lookup: { points: { ...points.lookup.points, "answer:goal": { Vacation: Infinity } } } },
    { ...points, lookup: { points: { ...points.lookup.points, "answer:goal": { Vacation: "2" } } } },
    { ...points, lookup: { points: { "answer:priority": {} } } }, { ...points, lookup: undefined },
    { ...points, lookup: { points: { ...points.lookup.points, "answer:unpicked": { Vacation: 99 } } } },
  ]) {
    const draft = { ...settings(), calcs: [{ id: "c1", label: "Invalid", tree: invalid }] };
    expect(area().validate(draft), JSON.stringify(invalid)).toContainEqual(expect.objectContaining({ path: "calcs[0].tree", code: "invalid_tree" }));
    expect(area().project(draft)).toBeUndefined();
    expect(calcIsValid(invalid)).toBe(false);
  }
});

it("counts the picked question leaves toward both the 20-question limit and the 64-node tree limit", () => {
  function total(count: number) {
    const args = Array.from({ length: count }, (_, index) => pick("answer:q" + index));
    return { ...points, args, lookup: { points: Object.fromEntries(args.map(arg => [arg.var, { yes: 1 }])) } };
  }
  const sum = (left: CalcNode, right: CalcNode): CalcNode => ({ op: "add", args: [left, right] });
  expect(validateCalc(total(1))).toEqual([]);
  expect(validateCalc(total(20))).toEqual([]);
  expect(validateCalc(total(21)).join(" ")).toContain("20");
  const tree = (count: number) => sum(total(20), sum(total(20), total(count)));
  expect(area().validate(settings(tree(19)))).toEqual([]);
  expect(evaluateTree(tree(19), () => "yes", { now: 0 })).toBe(59);
  expect(validateCalc(tree(20))).toEqual(["A calculation can contain at most 64 nodes."]);
  expect(evaluateTree(tree(20), () => "yes", { now: 0 })).toBeUndefined();
});

it("preserves existing issue text, arithmetic output and the classic page when the settings are absent", async () => {
  const add = { op: "add" as const, args: [{ num: 1 }, { num: 2 }] };
  expect(validateCalc({ ...add, lookup: words.lookup })).toEqual(["calc contains an unexpected operation field."]);
  expect(validateCalc({ ...add, args: [] })).toEqual(["calc.args must contain 2 arguments for add."]);
  const page = await visit([textPart("sum", "calc:c1")], area().project(settings(add)));
  expect(page.part("sum").innerHTML).toBe('<span data-lg-var="calc:c1">3</span>');
  const empty = area().project({ v: 1, calcs: [], timers: [], samples: {} });
  expect(empty).toBeUndefined();
  const plain: LeadgenComponentNode[] = [{ type: "TextBlock", question_id: "literal", props: { role: "body", text: "Your {{v:s1}}" } }];
  const classic = render(plain, empty);
  expect(miniDocument(classic.html).querySelector('[data-question-id="literal"]')!.innerHTML).toBe("Your {{v:s1}}");
  expect(classic.config).not.toHaveProperty("dyn");
  expect(usesDynamic(classic.config)).toBe(false);
  expect(packsFor(classic.config)).toEqual({ first: [], later: [] });
});
