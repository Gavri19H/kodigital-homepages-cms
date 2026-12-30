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
  const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } }) as {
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
  // C-31 item 4: removing the last setting removes the motion group and the props.dyn it leaves empty.
  expect(JSON.stringify(cleared)).toBe(JSON.stringify(headline()));
  expect(validateSectionContent({ components: [cleared] }).errors).toEqual([]);

  // Default -> change -> back to default, in one session, gives the original bytes and Save stays off.
  const fresh = headline();
  const before = JSON.stringify(fresh);
  const fourth = open("part-headline", fresh);
  fourth.row(H + "keeps-drawing-attention").pick("Float");
  fourth.row(H + "how-it-appears").pick("Slide in");
  expect(fourth.inspector.collect(fresh).changed).toBe(true);
  fourth.row(H + "keeps-drawing-attention").pick("No");
  fourth.row(H + "how-it-appears").pick("Funnel default");
  const back = fourth.inspector.collect(fresh);
  expect(back.changed).toBe(false);
  expect(JSON.stringify(back.record)).toBe(before);
});

const choice = (dyn?: Record<string, unknown>): Node => ({
  type: "ButtonAnswerGroup", question_id: "q_x1_choice", internal_field: "goal", props: { label: "Goal", ...(dyn && { dyn }) },
  choices: [{ label: "Lose weight", value: "lose", analytics_id: "lose" }, { label: "Get fit", value: "fit", analytics_id: "fit" }],
} as unknown as Node);
const ORDER = "part-choice/content/answer-order";

it("M7 / C-31: a verified default row (Choice alignment, Centre) shows Centre when absent; Centre writes nothing; back to it removes the key", () => {
  const ALIGN = "part-choice/style/more-style/alignment";
  const node = choice();
  const before = JSON.stringify(node);
  const { inspector, row } = open("part-choice", node);
  expect(row(ALIGN).pressed()).toEqual(["Centre"]);
  row(ALIGN).pick("Centre");
  expect(inspector.collect(node).changed).toBe(false);
  row(ALIGN).pick("Left");
  const left = inspector.collect(node).record;
  expect((left as unknown as { layout: unknown }).layout).toEqual({ align: "start" });
  row(ALIGN).pick("Centre");
  const back = inspector.collect(node);
  expect(back.changed).toBe(false);
  expect(JSON.stringify(back.record)).toBe(before);

  const second = open("part-choice", left);
  expect(second.row(ALIGN).pressed()).toEqual(["Left"]);
  second.row(ALIGN).pick("Centre");
  expect(JSON.stringify(second.inspector.collect(left).record)).toBe(before);
});

it("M7 / C-31: a props.dyn default row (Name valid tick, None) prunes the group and props.dyn it empties", () => {
  const VALID = "part-name/animation/when-the-answer-is-valid";
  const node = { type: "NameFieldsGroup", question_id: "q_x1_name", internal_field: "name", props: { label: "Name" } } as unknown as Node;
  const before = JSON.stringify(node);
  const first = open("part-name", node);
  expect(first.row(VALID).pressed()).toEqual(["None"]);
  first.row(VALID).pick("Tick appears");
  const ticked = first.inspector.collect(node).record;
  expect(ticked.props.dyn).toEqual({ answer_motion: { valid: "tick_appears" } });
  const second = open("part-name", ticked);
  second.row(VALID).pick("None");
  expect(JSON.stringify(second.inspector.collect(ticked).record)).toBe(before);
});

// X9 (conductor item 2): the visitor runtime shuffles only on "shuffled" (dynamic/l2/client/only-this.ts
// `order?.order === "shuffled"`), so absent IS As listed: the default shows pressed, picking it writes nothing, and
// returning to it from Shuffled removes the key (replaces X1's "shows only a stored value" verdict for this row).
it("M7 / C-31 / X9: Answer order (the runtime shuffles only on shuffled) shows As listed when absent; As listed writes nothing; back to it removes the key", () => {
  const node = choice();
  const before = JSON.stringify(node);
  const { inspector, row } = open("part-choice", node);
  expect(row(ORDER).pressed()).toEqual(["As listed"]);
  expect(inspector.collect(node).changed).toBe(false);
  row(ORDER).pick("As listed");
  expect(JSON.stringify(inspector.collect(node).record)).toBe(before);
  const shuffled = choice({ answer_order: { order: "shuffled" } });
  const back = open("part-choice", shuffled);
  expect(back.row(ORDER).pressed()).toEqual(["Shuffled for each visitor"]);
  back.row(ORDER).pick("As listed");
  expect(JSON.stringify(back.inspector.collect(shuffled).record)).toBe(before);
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

it("C-31: a newly added part starts with its catalogue Animation defaults; every seeded motion validates", () => {
  const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: ["part-headline"] }));
  const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } }) as {
    seedNewPart(type: string): Record<string, unknown>;
  };
  const typeMap = (JSON.parse(engine.inspectorBootstrapJson().replace(/\\u003c/g, "<")) as { typeMap: Record<string, string> }).typeMap;
  const seeded: Record<string, unknown> = {};
  for (const key of Object.keys(typeMap)) {
    const type = key.split("?")[0]!;
    if (key.includes("?") || seeded[type]) continue;
    const motion = (inspector.seedNewPart(type).dyn as { motion?: unknown } | undefined)?.motion;
    if (motion === undefined) continue;
    seeded[type] = motion;
    expect(motionOptionGroup.validate(motion, { type, props: { dyn: { motion } } }), type).toEqual([]);
  }
  console.log("C-31 motion seeds", JSON.stringify(seeded));
  expect(Object.keys(seeded).length).toBeGreaterThan(0);
});
