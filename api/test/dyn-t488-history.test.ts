import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { buildSectionStudioScript } from "../src/admin/leadgen/ui-section-studio";

it("routes Undo after Tab within a setting through Studio and keeps the rename for Redo", () => {
  const script = buildSectionStudioScript(true, undefined, false, false, false,
    { live: false, sectionPublicId: "section", quoteId: null });
  const slice = (start: string, end: string) => {
    const i = script.indexOf(start), j = script.indexOf(end, i);
    if (i < 0 || j < 0) throw Error(start);
    return script.slice(i, j);
  };
  const first = { tagName: "INPUT", closest: () => setting };
  const setting = { contains: (field: unknown) => field === first };
  const last = { tagName: "INPUT", closest: () => setting };
  const state = { content: { components: [{ type: "NameFieldsGroup", props: { fields: ["first", "last"] } }] } };
  let shortcut: (event: object) => void;
  const document = {
    activeElement: first, querySelector: () => null,
    addEventListener: (_: string, listener: typeof shortcut) => { shortcut = listener; },
  };
  runInNewContext([
    "var undoStack = [], redoStack = [], UNDO_LIMIT = 50, selectedQuestionId = null;",
    "function selectedNode() { return state.content.components[0]; }",
    "function refreshAfterHistory() {}",
    slice("  function updateHistoryButtons()", "  function refreshAfterHistory()"),
    "var lastSnapshot = historyState(); state.content.components[0].props.fields[0] = 'given'; historyPush();",
    slice("  // §6.1.3 keyboard:", "  // §5.3 mode 5: frame-picker"),
  ].join("\n"), { document, state, inspectorApi: {} });
  function press(target: object, shiftKey = false) {
    let handled = false;
    shortcut({ key: "z", ctrlKey: true, shiftKey, target, preventDefault() { handled = true; } });
    return handled;
  }
  expect(press(first)).toBe(false);
  expect(press({ tagName: "INPUT", closest: () => null })).toBe(false);
  document.activeElement = last;
  expect(press(last)).toBe(true);
  expect(state.content.components[0]!.props.fields).toEqual(["first", "last"]);
  expect(press({ tagName: "BUTTON" }, true)).toBe(true);
  expect(state.content.components[0]!.props.fields).toEqual(["given", "last"]);
});
