import { afterAll, afterEach, expect, it, vi } from "vitest";
import * as binder from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, type ConformanceInput } from "../src/admin/leadgen/inspector/conformance";
import type { ScalarBinding, SpecFile } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { vi.unstubAllGlobals(); });

const overlap = "fn-popups/where-and-how-often/if-another-pop-up-is-open";
const overlapBinding: ScalarBinding = {
  kind: "scalar", owner: "quote-area:popups", key: "K7b-25", path: "rules.$row.if_another_open",
  valueMap: [
    { option: "Wait, then open", stored: "wait_then_open" },
    { option: "Skip this time", stored: "skip_time" },
  ],
};

// Each test supplies just the bindings it exercises against the full catalogue and key registry.
function bindingProblems(entry: string, lane: SpecFile["lane"], bindings: SpecFile["bindings"],
  samples: Partial<Pick<ConformanceInput, "liveSections" | "liveQuoteAreas">> = {}) {
  const problems = checkConformance({
    catalogue: CATALOGUE, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [], ...samples,
    specs: [{ lane, entries: [entry], bindings, pending: [] }],
  });
  return problems.filter(problem => problem.control !== null && Object.hasOwn(bindings, problem.control));
}

it("accepts the selected pop-up rule's overlap setting for K7b-25", () => {
  expect(bindingProblems("fn-popups", "10", { [overlap]: overlapBinding })).toEqual([]);
});

it("keeps the check 4 diagnostic for a different leaf on the same row", () => {
  const path = "rules.$row.if_other_open";
  expect(bindingProblems("fn-popups", "10", { [overlap]: { ...overlapBinding, path } })).toEqual([{
    check: 4, lane: "10", entry: "fn-popups", control: overlap,
    message: 'Key "K7b-25" does not match quote-area:popups at rules.$row.if_other_open.',
  }]);
});

it("matches both list levels of the event plan's K9b-02 cell filter", () => {
  const control = "scr-event-plan/cell/only-for-these-pop-ups";
  expect(bindingProblems("scr-event-plan", "9b", {
    [control]: {
      kind: "scalar", owner: "quote-area:connectors", key: "K9b-02", path: "plan.$row.cells.$row.rules.popups",
      absentOption: "Any pop-up", valueMap: [
        { option: "Loader question 1", stored: ["loader_question"] },
        { option: "Exit offer", stored: ["exit_offer"] },
      ],
    },
  })).toEqual([]);
});

it("validates a child of the registered pop-up trigger on the selected row", () => {
  const control = "fn-popups/when/opens-when";
  const trigger: ScalarBinding = {
    kind: "scalar", owner: "quote-area:popups", key: "K7b-10", path: "rules.$row.trigger.kind",
  };
  const samples = { liveQuoteAreas: [{ area: "popups", json: {
    rules: [{ id: "exit", popup: "exit_offer", trigger: { kind: "leave" } }],
  } }] };
  expect(bindingProblems("fn-popups", "10", { [control]: trigger }, samples)).toEqual([]);
});

it("attributes an unexpected row path from collect to the widget that owns it", () => {
  const picture = "part-picture-answers/content/pictures";
  const answers = "part-picture-answers/content/answers";
  const collect = binder.collect;
  vi.spyOn(binder, "collect").mockImplementationOnce((...args) => ({
    ...collect(...args), paths: ["choices[].imageMediaId"],
  }));
  const section = { content_json: JSON.stringify({ components: [{ type: "ImageCardAnswerGrid" }] }) };
  expect(bindingProblems("part-picture-answers", "3", {
    [picture]: { kind: "widget", widget: "ai-pictures", covers: [picture], owns: ["choices.$row.imageMediaId"] },
    [answers]: { kind: "readonly", source: "computed", describe: "Answers" },
  }, { liveSections: [section] })).toEqual([expect.objectContaining({ check: 7, control: picture })]);
});
