// X1 (review of 8c97cc83): B2 — the part Animation rows (How it appears, Starts, Extra wait before it starts, Keeps
// drawing attention) drew an empty slot and their chips did nothing; M7 — a catalogue-default chip showed no press when
// its key was absent and clicking it wrote the default; M2 — Picture drew Height twice.
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { motionOptionGroup } from "../src/public/leadgen/dynamic/l5/motion-option";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

type Node = LeadgenComponentNode & { props: Record<string, unknown> };
function open(entry: string, node: Node) {
  const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: [entry] }));
  const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: {} }) as {
    select(node: Node): void; collect(node: Node): { changed: boolean; record: Node };
  };
  inspector.select(node);
  const row = (id: string) => {
    const field = document.querySelector(`[data-insp-control="${id}"]`)!;
    return {
      field,
      pressed: () => field.querySelectorAll('[aria-pressed="true"]').map(b => b.getAttribute("data-insp-option")),
      pick: (option: string) => field.querySelectorAll("[data-insp-option]").find(b => b.getAttribute("data-insp-option") === option)!.click(),
      input: () => field.querySelector("[data-insp-input]")!,
    };
  };
  return { document, inspector, row };
}

const headline = (motion?: Record<string, unknown>): Node => ({
  type: "QuestionHeadline", question_id: "q_x1_head", props: { text: "Pick your plan", ...(motion && { dyn: { motion } }) },
} as unknown as Node);
const H = "part-headline/animation/";

it("B2: the Animation rows draw their chips, show the absent options pressed, and an untouched default writes nothing", () => {
  const node = headline();
  const { inspector, row } = open("part-headline", node);
  expect(row(H + "how-it-appears").pressed()).toEqual(["Funnel default"]);
  expect(row(H + "starts").pressed()).toEqual(["With the section timing"]);
  expect(row(H + "extra-wait-before-it-starts").input().value).toBe("0");
  expect(row(H + "keeps-drawing-attention").pressed()).toEqual(["No"]);
  row(H + "keeps-drawing-attention").pick("No");
  row(H + "how-it-appears").pick("Funnel default");
  row(H + "starts").pick("With the section timing");
  expect(inspector.collect(node).changed).toBe(false);
});

it("B2: Pulse, Pop, scroll and a wait write validated part motion; going back to the defaults removes it", () => {
  const node = headline();
  const { inspector, row, document } = open("part-headline", node);
  row(H + "keeps-drawing-attention").pick("Pulse");
  let saved = inspector.collect(node);
  expect(saved.changed).toBe(true);
  expect(saved.record.props.dyn).toEqual({ motion: { loop: "pulse" } });
  row(H + "how-it-appears").pick("Pop");
  row(H + "starts").pick("When scrolled into view");
  saved = inspector.collect(node);
  expect(saved.record.props.dyn).toEqual({ motion: { loop: "pulse", enter: "pop", start: "scroll" } });
  expect(motionOptionGroup.validate((saved.record.props.dyn as { motion: unknown }).motion, saved.record)).toEqual([]);
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
  expect(document.querySelectorAll("[data-insp-option]").length).toBeGreaterThan(0);

  // Section timing with a wait is start "delay"; a zero wait with section timing removes both.
  const waited = headline();
  const second = open("part-headline", waited);
  const wait = second.row(H + "extra-wait-before-it-starts").input();
  wait.value = "1.5";
  wait.fire("input");
  const delayed = second.inspector.collect(waited);
  expect(delayed.record.props.dyn).toEqual({ motion: { start: "delay", delay_s: 1.5 } });
  expect(motionOptionGroup.validate((delayed.record.props.dyn as { motion: unknown }).motion, delayed.record)).toEqual([]);

  const stored = headline({ loop: "shine", start: "after_prev", delay_s: 2 });
  const third = open("part-headline", stored);
  expect(third.row(H + "keeps-drawing-attention").pressed()).toEqual(["Shine"]);
  expect(third.row(H + "starts").pressed()).toEqual(["When the part above finishes"]);
  expect(third.row(H + "extra-wait-before-it-starts").input().value).toBe("2");
  third.row(H + "keeps-drawing-attention").pick("No");
  third.row(H + "starts").pick("With the section timing");
  const wait3 = third.row(H + "extra-wait-before-it-starts").input();
  wait3.value = "0";
  wait3.fire("input");
  const cleared = third.inspector.collect(stored).record;
  // The motion group goes; the timeline widget owns props.dyn.motion only, so the emptied dyn object stays.
  expect(cleared.props).toEqual({ text: "Pick your plan", dyn: {} });
  expect(validateSectionContent({ components: [cleared] }).errors).toEqual([]);
});

const choice = (dyn?: Record<string, unknown>): Node => ({
  type: "ButtonAnswerGroup", question_id: "q_x1_choice", internal_field: "goal", props: { label: "Goal", ...(dyn && { dyn }) },
  choices: [{ label: "Lose weight", value: "lose", analytics_id: "lose" }, { label: "Get fit", value: "fit", analytics_id: "fit" }],
} as unknown as Node);
const ORDER = "part-choice/content/answer-order";

it("M7: Answer order shows As listed when absent; As listed writes nothing; returning to it removes the key", () => {
  const node = choice();
  const { inspector, row } = open("part-choice", node);
  expect(row(ORDER).pressed()).toEqual(["As listed"]);
  row(ORDER).pick("As listed");
  expect(inspector.collect(node).changed).toBe(false);
  row(ORDER).pick("Shuffled for each visitor");
  const shuffled = inspector.collect(node).record;
  expect(shuffled.props.dyn).toEqual({ answer_order: { order: "shuffled" } });
  row(ORDER).pick("As listed");
  expect(inspector.collect(node).changed).toBe(false);

  // A stored shuffle, returned to As listed: the key goes and so does the group and the dyn it leaves empty.
  const second = open("part-choice", shuffled);
  expect(second.row(ORDER).pressed()).toEqual(["Shuffled for each visitor"]);
  second.row(ORDER).pick("As listed");
  const back = second.inspector.collect(shuffled);
  expect(back.changed).toBe(true);
  expect(back.record.props).toEqual({ label: "Goal" });
  expect(validateSectionContent({ components: [back.record] }).errors).toEqual([]);
});

it("M2: Picture draws one Height control (Style › Height); More placement › Height is not drawn again", () => {
  const node = { type: "ImageBlock", question_id: "q_x1_pic", props: {} } as unknown as Node;
  const { row } = open("part-picture", node);
  const style = row("part-picture/style/height");
  const placement = row("part-picture/style/more-placement/height");
  expect(style.field.hasAttribute("hidden")).toBe(false);
  expect(style.pressed()).toEqual(["Auto"]);
  expect(placement.field.hasAttribute("hidden")).toBe(true);
});
