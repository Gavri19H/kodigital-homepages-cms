import { runInNewContext, Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec as layout } from "../src/admin/leadgen/inspector/spec/parts-layout";
import { spec as questions } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const entry = "part-loading-steps", sectionPublicId = "lgs_00000000000000000000000001";
const inspector = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
const html = '<html><head></head><body><aside id="lg-studio-inspector"></aside>' +
  renderInspectorV2({ live: true, sectionPublicId, quoteId: 16 }, { entries: [entry] }) + "</body></html>";
const thick = { thickness: "thick" }, eight = { height_px: 8 };
const initial = { type: "LoadingSteps", question_id: "q_load", id: "q_load",
  props: { steps: ["Reading the answers"], look: "bar_under_label", bars: thick } };

function open(part = initial) {
  const document = miniDocument(html);
  const state = { public_id: sectionPublicId, content: { components: [structuredClone(part)] } };
  const selected = () => state.content.components[0]!;
  // Studio keeps one Undo snapshot per typing session. The engine supplies the draft in place.
  let typing = false;
  const scope = { document, window: { addEventListener() {} }, selectedNode: selected, Event, URL, URLSearchParams, setTimeout, clearTimeout,
    findRef: () => ({ node: selected(), list: state.content.components, index: 0, parent: null, depth: 1 }),
    lastSnapshot: JSON.stringify(state.content), undoStack: [] as string[], redoStack: [] as string[],
    historyPush() {
      const next = JSON.stringify(state.content);
      if (next === scope.lastSnapshot) return;
      if (!typing) scope.undoStack.push(scope.lastSnapshot);
      typing = true;
      scope.lastSnapshot = next;
    } };
  const client = inspector.runInNewContext(scope);
  client.lookFunnels = async () => [];
  client.studio = { selected, state: () => state, on() {}, afterModelChange() {}, select: () => client.select(selected()),
    undo() {
      scope.redoStack.push(scope.lastSnapshot);
      state.content = JSON.parse(scope.lastSnapshot = scope.undoStack.pop()!);
      client.select(selected());
    } };
  client.select(selected());
  runInNewContext(document.querySelector("script[data-insp-display]")!.textContent, scope);
  document.querySelector('[data-insp-tab-btn="Style"]')!.click();
  const row = (key: string) => document.querySelector(`[data-insp-control="${entry}/style/${key}"]`)!;
  const marked = (key: string) => row(key).querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option") ?? null;
  expect(marked("look")).toBe("Bar under label");
  const box = () => row("exact-bar-height").querySelector("input")!;
  return (step: string) => {
    const input = box();
    if (["8", "empty", "focus"].includes(step) && !input.focused) {
      input.focus();
      input.fire("focusin");
    }
    if (step === "8" || step === "empty") {
      input.value = step === "8" ? "8" : "";
      input.fire("input");
    }
    if (step === "blur" || step === "leave") {
      if (step === "blur") input.fire("change");
      input.blur();
      typing = false;
    }
    if (step === "undo") client.studio.undo();
    const { changed, record } = client.collect(selected());
    // Apply collectSection's replacement on a copy so inspecting Save never commits a draft.
    return structuredClone(changed ? record : selected());
  };
}

it.each([
  ["8 empty", thick], ["focus leave", thick], ["8 blur empty", thick],
  ["8 empty undo", thick], ["8 undo", thick], ["8", eight],
  ["8 save reopen empty", {}], ["untouched", thick],
] as const)("Loading steps bar height — %s", (steps, expected) => {
  let act = open(), result;
  for (const step of steps.split(" ")) {
    if (step === "reopen") act = open(result);
    result = act(step);
    if (step === "save") expect(result.props.bars).toEqual(eight);
  }
  expect(result.props.bars).toEqual(expected);
});

it.each([
  ["Group spacing", layout, "part-group/style/space-between-parts", "Large",
    { gap_px: 12 }, { gap: "l" }],
  ["Choice answer words", questions, "part-choice/style/more-style/answer-text-colour", "brand_primary",
    { choice_text: { text_color_hex: "#123456" } }, { choice_text: { text_color_role: "brand_primary" } }],
  ["Yes/No Yes colour", questions, "part-yes-no/style/yes-button/colour", "brand_primary",
    { yesStyle: { color_hex: "#123456" } }, { yesStyle: { color_role: "brand_primary" } }],
] as const)("%s clears the previous override", (_, spec, id, value, props, expected) => {
  const state = load({ props }, { live: true });
  touch(state, id);
  expect(collect(state, spec.bindings, () => value, () => {}).record).toEqual({ props: expected });
});

it("Create account clears a stronger confirmation minimum when Shortest password is lowered", () => {
  const password = { type: "FreeTextQuestion", question_id: "password",
    props: { dyn: { secret: true, hidden_typing: { min_length: 8 } } } };
  const confirm = { type: "FreeTextQuestion", question_id: "confirm",
    props: { dyn: { secret: true, hidden_typing: { min_length: 8, must_match: "q_password" } } } };
  const state = { public_id: sectionPublicId, content: { components: [password, confirm] }, dyn: {} };
  const account = "part-create-account";
  const document = miniDocument(renderInspectorV2({ live: false, sectionPublicId, quoteId: null }, { entries: [account] }));
  const client = inspector.runInNewContext({ document, window: { addEventListener() {} }, Event, URL, URLSearchParams, setTimeout, clearTimeout,
    fetch: async () => Response.json({}) });
  client.studio = { state: () => state, selected: () => null, on() {}, afterModelChange() {} };
  client.records("section", { label: "Section", read: () => state, write() {} });
  client.openView(account, password, {});
  const input = document.querySelector('[data-insp-control="part-create-account/content/shortest-password"] [data-account-input]')!;
  expect(input.value).toBe("8");
  input.value = "6";
  input.fire("change");
  expect(password.props.dyn.hidden_typing).toEqual({ min_length: 6 });
  expect(confirm.props.dyn.hidden_typing).toEqual({ must_match: "q_password" });
});
