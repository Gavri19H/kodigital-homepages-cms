import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { module as outline, plainTypeLabels } from "../src/admin/leadgen/studio/outline";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

// Design: approved prototype #v-studio and the paywall (tools/p10/checklists/D-02-layers.json); studio-native-plan F2, F3, F5.
const text = (question_id: string, words: string, more: object = {}) => ({ type: "TextBlock", question_id, props: { text: words }, ...more });
const when = { question_id: "q", op: "eq", value: "x" };

function rows(components: unknown[]) {
  const document = miniDocument('<div data-studio-module="outline">' + outline.html({ sectionPublicId: "lgs_rows", quoteId: null, live: false }) + "</div>");
  const root = document.querySelector('[data-studio-module="outline"]')!;
  const studio = { state: () => ({ public_id: "lgs_rows", content: { components } }), issues: () => [], select: vi.fn(), selected: () => null, on() {} };
  const module = (_key: string, impl: { mount(el: MiniNode, api: unknown): void }) => impl.mount(root, studio);
  runInNewContext(outline.script, { document, window: { addEventListener() {}, __LG_INSPECTOR__: { module, studio } }, setTimeout: () => 0, clearTimeout() {},
    fetch: async () => Response.json({ groups: [], ok: true, issues: [] }) });
  return root.querySelectorAll("[data-outline-path]").map(item => ({
    at: item.getAttribute("data-outline-path"), id: item.children[0]!.getAttribute("data-outline-qid"),
    text: item.querySelector("[data-outline-row]")!.textContent, badge: item.children[0]!.querySelector("[data-outline-badge]")?.textContent ?? "",
  }));
}

it("folds a group that only hides or moves its one part into that part, and keeps every other group", () => {
  const moved = { dyn: { motion: { enter: "fade" } } };
  expect(rows([
    { type: "Stack", question_id: "w1", conditional: when, children: [text("t1", "Hello")] },
    { type: "Stack", question_id: "w2", props: moved, children: [text("t2", "Moves")] },
    { type: "Stack", question_id: "g1", children: [text("t3", "Plain")] },
    { type: "Stack", question_id: "g2", conditional: when, props: { gap: "s" }, children: [text("t4", "Gap")] },
    { type: "Stack", question_id: "g3", conditional: when, children: [text("t5", "Both", { conditional: when })] },
    { type: "CardPanel", question_id: "c1", conditional: when, children: [text("t6", "Card words")] },
  ]).filter(row => !row.at!.includes("children"))).toEqual([
    { at: "components[0]", id: "t1", text: "Text Hello", badge: "when" },
    { at: "components[1]", id: "t2", text: "Text Moves", badge: "" },
    { at: "components[2]", id: "g1", text: "Group Plain", badge: "" },
    { at: "components[3]", id: "g2", text: "Group Gap", badge: "when" },
    { at: "components[4]", id: "g3", text: "Group Both", badge: "when" },
    { at: "components[5]", id: "c1", text: "Card Card words", badge: "when" },
  ]);
});

it("names parts by purpose and picks a container's short line", () => {
  expect(rows([
    text("a", "Note", { props: { text: "Note", role: "helper" } }),
    { type: "Rating", question_id: "b", props: { stars: 5 } },
    { type: "Visual", question_id: "c", props: { kind: "bars", fill: { mode: "time", seconds: 9 } } },
    { type: "Stack", question_id: "d", props: { dyn: { show_as: { mode: "slides", autoplay_s: 3 } } }, children: [
      { type: "CardPanel", question_id: "e", children: [text("f", "A long first sentence that does not fit on one line."), text("g", "Ada B.")] },
      text("h", "Two"),
    ] },
    { type: "Stack", question_id: "i", props: { dyn: { stick: { to: "top" } } }, children: [text("j", "Bar"), text("k", "More")] },
  ]).filter(row => !/children.*children/.test(row.at!)).map(row => row.text)).toEqual([
    "Small text Note", "Stars 5", "Progress bar 9 s", "Slides 2 · every 3 s", "Card Ada B.", "Text Two", "Sticky bar top", "Text Bar", "Text More",
  ]);
  expect(plainTypeLabels()).toMatchObject({ QuestionHeadline: "Title", Stack: "Group", Rating: "Stars" });
});

// R7-220: two parts of one kind without words read the same. The second has a number, also inside a group and when it is hidden.
it("tells parts apart that have the same name and words", () => {
  const bars = (question_id: string, more: object = {}) => ({ type: "Visual", question_id, props: { kind: "bars" }, ...more });
  const drawn = rows([
    bars("v1"), bars("v2", { conditional: when }), text("t1", "One"), text("t2", "Two"),
    { type: "Rating", question_id: "r1", props: { stars: 5 } }, { type: "Rating", question_id: "r2", props: { stars: 4 } },
    { type: "CardPanel", question_id: "c", children: [text("t3", "Inside"), bars("v3")] }, { type: "Rating", question_id: "r3", props: { stars: 5 } },
  ]);
  const said = Object.fromEntries(drawn.map(row => [row.id, row.text]));
  expect([said.v2, said.v3]).toEqual([said.v1 + " · no. 2", said.v1 + " · no. 3"]);
  expect([said.t1, said.t2, said.r1, said.r2, said.r3]).toEqual(["Text One", "Text Two", "Stars 5", "Stars 4", "Stars 5 · no. 2"]);
  expect(new Set(Object.values(said)).size).toBe(drawn.length);
});
