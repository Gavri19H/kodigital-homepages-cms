// Order 220 (S0, REQUESTS row 3556): with the Pill or Band label a stored Left is drawn in the middle, so the editor does
// not offer Left there and says why in one sentence. What is stored stays, and Plain offers Left again.
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeAll(ensureDynamicRegistered);
afterAll(() => { vi.unstubAllGlobals(); });

const P = "part-picture-answers/style/";
function open(label: string | undefined, align?: string, type = "ImageCardAnswerGrid") {
  const record: any = { type, question_id: "q_pic", internal_field: "pic", answer_type: "enum",
    choices: [{ label: "One", value: "one", analytics_id: "one", image_url: "https://example.com/a.png" }], props: align ? { choice_text: { align } } : {} };
  const document = miniDocument(renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: ["part-picture-answers"] }));
  const inspector: any = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: {} });
  inspector.records("theme", { read: () => ({ dyn: { card_look: label ? { label } : {} } }) });
  inspector.populate("part-picture-answers", record);
  const row = (name: string) => document.querySelector(`[data-insp-control="${P}${name}"]`)!;
  const option = (name: string, value: string) => row(name).querySelector(`[data-insp-option="${value}"]`)!;
  return {
    inspector, record, option,
    off: () => ["Left", "Centre", "Right"].filter(value => option("answer-text", value).hasAttribute("disabled")),
    why: () => row("answer-text").querySelectorAll("[data-insp-left-reason]").map(note => note.textContent),
  };
}
const WHY = ["With a Pill or Band label the text stays in the middle, so Left would change nothing."];

it.each([["pill"], ["band"]])("greys out only Left with the %s label, with one sentence", stored => {
  const ui = open(stored);
  expect(ui.off()).toEqual(["Left"]);
  expect(ui.why()).toEqual(WHY);
});

it.each([["plain"], [undefined]])("offers Left with the label %s", stored => {
  const ui = open(stored);
  expect(ui.off()).toEqual([]);
  expect(ui.why()).toEqual([]);
});

it("follows the Label style row at once, there and back, twice", () => {
  const ui = open("plain");
  for (let round = 0; round < 2; round++) {
    ui.option("label-style", "Band").click();
    expect([ui.off(), ui.why()]).toEqual([["Left"], WHY]);
    ui.option("label-style", "Pill").click();
    expect([ui.off(), ui.why()]).toEqual([["Left"], WHY]);
    ui.option("label-style", "Plain").click();
    expect([ui.off(), ui.why()]).toEqual([[], []]);
  }
});

it("a stored Left stays pressed and stored; Right can still be picked", () => {
  const ui = open("pill", "left");
  expect(ui.option("answer-text", "Left").getAttribute("aria-pressed")).toBe("true");
  expect(ui.inspector.collect(ui.record)).toEqual({ changed: false, record: ui.record });
  ui.option("answer-text", "Right").click();
  expect(ui.inspector.collect(ui.record).record.props.choice_text).toEqual({ align: "right" });
  expect(ui.off()).toEqual(["Left"]);
});
