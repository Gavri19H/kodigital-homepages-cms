// dynfunnel gap-fix T7 — a PART (not an answer question) that a show-when rule
// withholds at rest must stay reachable from the canvas panel's "Not on the
// page at the start" list, exactly like a withheld answer question.
//
// Found by the hand build of live screen 29 (gaps-found "GAP 29/step1
// compare-pictures (O-5)"): four Compare pictures, each with one age-group
// rule, are not painted on the canvas and the list only offered answer
// questions, so no click could select them.
//
// Both sides are REAL: the canvas markup is studioCanvasDocument (the exported
// SSR first paint of the iframe) and the list is the REAL island function
// updateCanvasHiddenList sliced out of the served studio script (the same
// slicing leadgen-p8-m6-canvas-parity.test.ts uses), run in a vm.
//
// FAIL-BEFORE (released updateCanvasHiddenList, `typeMeta(n.type).produces`
// filter): the Compare picture is not listed. PASS-AFTER: listed, a click
// selects it. Raw counts in the T7 report.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";

import { studioCanvasDocument, studioTypeMeta } from "../src/admin/leadgen/ui-section-studio";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const STUDIO_SRC = readFileSync(join(TEST_DIR, "../src/admin/leadgen/ui-section-studio.ts"), "utf8");
const DESIGN = getFunnelDesign(null);

function sliceIslandFunction(name: string): string {
  const marker = `function ${name}(`;
  const start = STUDIO_SRC.indexOf(marker);
  expect(start, `island function ${name} present`).toBeGreaterThan(-1);
  const open = STUDIO_SRC.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < STUDIO_SRC.length; i += 1) {
    if (STUDIO_SRC[i] === "{") depth += 1;
    else if (STUDIO_SRC[i] === "}") {
      depth -= 1;
      if (depth === 0) return STUDIO_SRC.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced braces slicing ${name}`);
}

// The island is a TS template literal: `\\u2014` in the .ts source is
// `—` in the served script. Undo the doubling the way the page gets it.
function served(src: string): string {
  return src.replace(/\\\\/g, "\\");
}

const AGE = "age_group";
const ageQuestion = {
  type: "ButtonAnswerGroup",
  question_id: "q_age",
  internal_field: AGE,
  answer_type: "string",
  choices: [
    { label: "30-39", value: "30-39", analytics_id: "age_30" },
    { label: "40-49", value: "40-49", analytics_id: "age_40" },
  ],
};
function comparePicture(qid: string, age: string, label?: string): Record<string, unknown> {
  return {
    type: "ImageBlock",
    question_id: qid,
    props: {
      source: "media",
      logoMediaId: `2026/12/07/now-${age}.webp`,
      alt: "Now",
      ...(label ? { label } : {}),
      dyn: { compare: { right: `2026/12/07/goal-${age}.webp`, left_caption: "NOW", right_caption: "GOAL" } },
    },
    conditional: { when: AGE, op: "eq", value: age },
  };
}

// Screen-29 shape: the age question, a Stack holding the Compare pictures
// (each with its own age-group rule) and an always-shown chip text.
const SCREEN_29: LeadgenSectionContent = {
  components: [
    ageQuestion,
    {
      type: "Stack",
      question_id: "stack_pics",
      props: {},
      children: [
        comparePicture("cmp_30", "30-39"),
        comparePicture("cmp_40", "40-49"),
        { type: "TextBlock", question_id: "chip_txt", props: { text: "Your goal" } },
      ],
    },
  ] as unknown as LeadgenComponentNode[],
};

interface HiddenRun {
  host: MiniNode;
  picked: string[];
  painted: string[];
  pickIds(): string[];
}

/** Run the REAL updateCanvasHiddenList over `regionHtml`; selectComponent re-runs it like the island's applyCanvasDecoration does. */
function runHiddenList(model: LeadgenSectionContent, regionHtml: string): HiddenRun {
  const doc = miniDocument("<div data-canvas-hidden hidden></div>");
  const host = doc.querySelector("[data-canvas-hidden]") as MiniNode;
  const region = miniDocument(regionHtml).root;
  const picked: string[] = [];
  const sandbox: Record<string, unknown> = {
    state: { content: JSON.parse(JSON.stringify(model)) as unknown },
    studioMeta: { max_depth: 4, types: studioTypeMeta() },
    selectedQuestionId: null,
    picked,
    region,
    String,
    document: {
      querySelector: (sel: string) => (sel === "[data-canvas-hidden]" ? host : null),
      createElement: (t: string) => doc.createElement(t),
      createTextNode: (t: string) => doc.createTextNode(t),
    },
  };
  runInNewContext(
    [
      "function canvasRegion() { return region; }",
      "function selectComponent(qid) { selectedQuestionId = qid; picked.push(qid); updateCanvasHiddenList(); }",
      sliceIslandFunction("trimStr"),
      sliceIslandFunction("clearChildren"),
      sliceIslandFunction("typeMeta"),
      sliceIslandFunction("typeLabel"),
      sliceIslandFunction("isContainerType"),
      sliceIslandFunction("walkTree"),
      served(sliceIslandFunction("hiddenPickHandler")),
      served(sliceIslandFunction("updateCanvasHiddenList")),
      "updateCanvasHiddenList();",
    ].join("\n"),
    sandbox,
  );
  return {
    host,
    picked,
    painted: region.querySelectorAll("[data-question-id]").map((n) => n.getAttribute("data-question-id") as string),
    pickIds: () => host.querySelectorAll("[data-canvas-hidden-pick]").map((b) => b.getAttribute("data-canvas-hidden-pick") as string),
  };
}

function canvas(content: LeadgenSectionContent): string {
  return studioCanvasDocument(content, DESIGN, { headline_text: "Your results", subheadline_text: null });
}

const goalQuestion = {
  type: "ButtonAnswerGroup",
  question_id: "q_goal",
  internal_field: "goal",
  answer_type: "string",
  choices: [{ label: "Lose", value: "lose", analytics_id: "g_lose" }],
  conditional: { when: AGE, op: "eq", value: "30-39" },
};

describe("T7 — a withheld part (not an answer question) is reachable from the canvas panel list", () => {
  it("the real canvas withholds the rule-hidden Compare pictures and paints the rest", () => {
    const run = runHiddenList(SCREEN_29, canvas(SCREEN_29));
    expect(run.painted).toContain("q_age");
    expect(run.painted).toContain("stack_pics");
    expect(run.painted).toContain("chip_txt");
    expect(run.painted).not.toContain("cmp_30");
    expect(run.painted).not.toContain("cmp_40");
  });

  it("lists every withheld Compare picture, labelled by its type, and a click selects it", () => {
    const run = runHiddenList(SCREEN_29, canvas(SCREEN_29));
    expect(run.host.hidden).toBe(false);
    expect(run.pickIds()).toEqual(["cmp_30", "cmp_40"]);
    const picks = run.host.querySelectorAll("[data-canvas-hidden-pick]");
    expect(picks.map((b) => b.textContent)).toEqual(["Image / Logo", "Image / Logo"]);
    expect(picks.map((b) => b.className)).toEqual(["btn btn-sm btn-outline", "btn btn-sm btn-outline"]);
    expect(run.host.textContent).toContain("Not on the page at the start — a rule shows these parts once it matches:");
    picks[1]!.click();
    expect(run.picked).toEqual(["cmp_40"]);
    // the list survives the re-run the selection triggers
    expect(run.pickIds()).toEqual(["cmp_30", "cmp_40"]);
  });

  it("one withheld part reads in the singular and uses the part's own label when it has one", () => {
    const one: LeadgenSectionContent = {
      components: [ageQuestion, comparePicture("cmp_40", "40-49", "Goal picture 40s")] as unknown as LeadgenComponentNode[],
    };
    const run = runHiddenList(one, canvas(one));
    expect(run.pickIds()).toEqual(["cmp_40"]);
    expect(run.host.querySelectorAll("[data-canvas-hidden-pick]")[0]!.textContent).toBe("Goal picture 40s");
    expect(run.host.textContent).toContain("Not on the page at the start — a rule shows this part once it matches:");
  });

  it("answer questions and parts withheld together use the parts wording and list both", () => {
    const mixed: LeadgenSectionContent = {
      components: [...(SCREEN_29.components as unknown[]), goalQuestion] as unknown as LeadgenComponentNode[],
    };
    const run = runHiddenList(mixed, canvas(mixed));
    expect(run.pickIds()).toEqual(["cmp_30", "cmp_40", "q_goal"]);
    expect(run.host.textContent).toContain("a rule shows these parts once it matches:");
  });

  it("only answer questions withheld: the released wording and markup, unchanged", () => {
    const answers: LeadgenSectionContent = {
      components: [ageQuestion, goalQuestion] as unknown as LeadgenComponentNode[],
    };
    const run = runHiddenList(answers, canvas(answers));
    expect(run.pickIds()).toEqual(["q_goal"]);
    expect(run.host.childNodes.map((c) => c.tagName)).toEqual(["SPAN", "BUTTON"]);
    expect(run.host.textContent).toBe(
      "Not on the page at the start — a rule shows this question once the visitor answers:Simple answer buttons",
    );
  });

  it("a withheld container lists only itself; selecting it lists its withheld children, and a child click selects the child", () => {
    // The canvas paints a container wrapper even when its own rule is unmet
    // (renderVisibleNodes keeps every container wrapper), so a container the
    // canvas withholds is produced here by the real renderer drawing the
    // section WITHOUT that container: the model holds it, the region does not.
    const regionWithoutStack = canvas({ components: [ageQuestion] as unknown as LeadgenComponentNode[] });
    const run = runHiddenList(SCREEN_29, regionWithoutStack);
    expect(run.painted).not.toContain("stack_pics");
    expect(run.pickIds()).toEqual(["stack_pics"]);
    expect(run.host.querySelectorAll("[data-canvas-hidden-pick]")[0]!.textContent).toBe("Stack");
    run.host.querySelectorAll("[data-canvas-hidden-pick]")[0]!.click();
    expect(run.picked).toEqual(["stack_pics"]);
    expect(run.pickIds()).toEqual(["stack_pics", "cmp_30", "cmp_40", "chip_txt"]);
    run.host.querySelectorAll('[data-canvas-hidden-pick="chip_txt"]')[0]!.click();
    expect(run.picked).toEqual(["stack_pics", "chip_txt"]);
    // with a child selected the branch stays open, so its siblings stay reachable
    expect(run.pickIds()).toEqual(["stack_pics", "cmp_30", "cmp_40", "chip_txt"]);
  });

  it("nothing withheld: the list stays hidden and empty", () => {
    const plain: LeadgenSectionContent = {
      components: [ageQuestion, { type: "TextBlock", question_id: "t1", props: { text: "Hi" } }] as unknown as LeadgenComponentNode[],
    };
    const run = runHiddenList(plain, canvas(plain));
    expect(run.pickIds()).toEqual([]);
    expect(run.host.hidden).toBe(true);
  });
});

it("opens the selected hidden part's visibility rules after the selection resets Content", () => {
  for (const full of [true, false]) {
    const calls: string[] = [];
    runInNewContext(served(sliceIslandFunction("hiddenPickHandler")) + ';hiddenPickHandler("q")()', {
      selectComponent: (id: string) => calls.push(id),
      inspectorApi: full ? { studio: { openTab: (tab: string) => calls.push(tab) } } : undefined,
      setInspectorTab: (tab: string) => calls.push(tab),
      selectedNode: () => ({}), availableTabsFor: () => ["content", "rules"],
    });
    expect(calls).toEqual(["q", full ? "Show when" : "rules"]);
  }
});

it("offers Rules for a hidden classic TextBlock with a stored age condition", () => {
  const tabs = STUDIO_SRC.slice(STUDIO_SRC.indexOf("var RULES_EXCLUDED_TEXT_TYPES"), STUDIO_SRC.indexOf("var advancedOpen = false", STUDIO_SRC.indexOf("var RULES_EXCLUDED_TEXT_TYPES")));
  const code = runInNewContext("`"+tabs+"`", {dyn:false});
  const node = {type:"TextBlock", question_id:"tip", props:{role:"body",text:"Your options"}, conditional:{when:AGE,op:"eq",value:"30-39"}};
  const calls:string[] = [];
  runInNewContext(code + sliceIslandFunction("hiddenPickHandler") + ';hiddenPickHandler("tip")()', {
    selectComponent: (id:string) => calls.push(id), selectedNode: () => node, typeMeta:(type:string) => studioTypeMeta()[type],
    FRAME_SCOPE_STUDIO_TYPES:{}, setInspectorTab: (tab:string) => calls.push(tab),
  });
  expect(calls).toEqual(["tip","rules"]);
});
