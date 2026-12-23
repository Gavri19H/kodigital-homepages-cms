import { createContext, runInContext } from "node:vm";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { classRows, drawsSaved, editorControlBinding, editorWrite, measure, valuesFor, type Target, type Values } from "./helpers/dyn-look-editor-save";
import { driveFrameToggle } from "./helpers/dyn-look-studio-drive";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const label = classRows().find(r => r.binding.path === "progress.show_label")!;
const position = classRows().find(r => r.binding.path === "progress.position")!;
const phone = classRows().find(r => r.binding.path === "mobile.progress_position")!;

it("Studio collects Show the label as a boolean in progress.show_label", () => {
  const frame = { progress: { style: "bar", show_label: true } };
  expect(driveFrameToggle(frame, label.control, false)).toEqual({ progress: { style: "bar", show_label: false } });
});

it.each([
  ["part-choice/style/look", "Pills", "place.variant", "pills", "cards"],
  ["part-choice/style/picked-answer-looks", "Tick mark", "state.picked.marker", "tick", "fill"],
  [label.control, false, "place.variant", "no_label", "label"],
] as const)("chooses and collects the editor option for %s", (control, option, key, value, other) => {
  const row = classRows().find(r => r.control === control)!;
  const binding = editorControlBinding(control);
  expect(binding).toBeDefined();
  const values = valuesFor(row, binding!, []);
  if (typeof values === "string") throw new Error(values);
  expect(values.a.control).toBe(option);
  expect(values.a.values).toEqual({ [key]: value });
  expect(values.b).toEqual({ [key]: other });
  const node = { type: "IconCardAnswerGrid", question_id: "q", internal_field: "choice", answer_type: "enum",
    choices: ["a", "b"].map(value => ({ value, label: value, analytics_id: value, icon: "★" })),
    props: { label: "Choose", dyn: { answer_style: { picked: "outline" } } } };
  const draft = editorWrite(row.binding.owner === "frame" ? { progress: { show_label: true } } : node,
    control, binding!, values.a.control);
  if (option === false) expect(draft).toEqual({ progress: { show_label: false } });
  else if (option === "Pills") expect(draft).toMatchObject({ type: "IconCardAnswerGrid", props: { dyn: { choice_look: { look: "pills" } } } });
  else {
    expect(draft).toHaveProperty("props.selected_marker", "mark");
    expect(draft).not.toHaveProperty("props.dyn.answer_style.picked");
  }
});

// Run I3's actual page evaluation on independent boxes, as in the check 7 CSS and markup tests.
// The header ends at y=40. The progress row has no CSS margin even when its visible gap changes.
function drawing(top: number, hidden = false): Page {
  const document = miniDocument(`<html><body><main class="lg-preview">
    <div class="lg-frame-header" data-y="20">Header</div>
    <div class="lg-frame-region lg-frame-progress" data-frame-region="progress" data-y="${top}">
      <span data-lg-progress-label ${hidden ? "hidden" : ""}>Step 1</span>
    </div>
    <div class="lg-frame-back" data-y="100">Back</div>
    <div class="lg-frame-slot" data-y="140">Question</div>
  </main></body></html>`);
  for (const el of document.root.all()) {
    const siblings = el.parentNode!.children, i = siblings.indexOf(el);
    const y = Number(el.getAttribute("data-y"));
    Object.assign(el, {
      matches: (s: string) => el.closest(s) === el, parentElement: el.parentNode,
      previousElementSibling: siblings[i - 1] ?? null, nextElementSibling: siblings[i + 1] ?? null,
      getClientRects: () => el.hidden ? [] : [{}],
      getBoundingClientRect: () => ({ top: y, bottom: y + 20, height: 20, width: 180, left: 0 }),
    });
  }
  const context = createContext({
    document, setTimeout() {},
    getComputedStyle(el: MiniNode) {
      const css: Record<string, string> = { display: el.hidden ? "none" : "block", "margin-top": "0px" };
      return { ...css, getPropertyValue: (p: string) => css[p] ?? "" };
    },
  });
  Object.assign(context, { window: context });
  Object.assign(document, { defaultView: context, getAnimations: () => [],
    createElement: () => ({ style: {}, remove() {} }) });
  return { mouse: { move() {} }, setContent() {}, evaluate: (code: string) => runInContext(code, context) } as unknown as Page;
}

const target: Target = { scope: "funnel", qid: "", path: [], type: "", section: { public_id: "one" } };
const read = (row: typeof position, key: string, top: number, hidden = false) => measure(drawing(top, hidden), "", target, row, [key]);

it("reports a visible label when the save should hide it", async () => {
  const key = "place.variant";
  const values: Values = { a: { control: false, label: "Hide", values: { [key]: "no_label" } }, b: { [key]: "label" } };
  const right = await read(label, key, 57, true), wrong = await read(label, key, 57);
  expect(drawsSaved("page", right, label, values, "none", 390)).toEqual([]);
  expect(drawsSaved("page", wrong, label, values, "none", 390)).toEqual([expect.stringContaining('draws "visible step label"')]);
});

it("reports the wrong visible gap even with the same margin", async () => {
  const key = "place.above";
  const values: Values = { a: { control: 17, label: "17px", values: { [key]: 17 } }, b: { [key]: 29 } };
  const right = await read(position, key, 57), wrong = await read(position, key, 69);
  expect(drawsSaved("page", right, position, values, "none", 390)).toEqual([]);
  expect(drawsSaved("page", wrong, position, values, "none", 390)).toEqual([expect.stringContaining('draws "29px"')]);
});

it("requires the phone position at 390 and reports it leaking onto the unchanged 1280 drawing", async () => {
  const key = "place.region@phone";
  const values: Values = { a: { control: "Top of page", label: "Top of page", values: { [key]: "top" } }, b: { [key]: "under_header" } };
  const before = await read(phone, key, 57), unchanged = await read(phone, key, 57), above = await read(phone, key, 0);
  expect(drawsSaved("page", above, phone, values, "none", 390)).toEqual([]);
  expect(drawsSaved("page", before, phone, values, "none", 390)).toEqual([expect.stringContaining('draws "directly below header"')]);
  expect(drawsSaved("page", unchanged, phone, values, "none", 1280, before)).toEqual([]);
  expect(drawsSaved("page", above, phone, values, "none", 1280, before)).toEqual([expect.stringContaining("above header or answer")]);
});
