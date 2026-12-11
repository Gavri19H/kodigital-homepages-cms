import { ok } from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { PLAN_PLACEMENT_SCRIPT } from "../src/admin/leadgen/dynamic/l9/inspector-plans";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

// Z5: "Move on at once" on a screen that cannot move on by itself used to fall back to "Nothing more" without a word
// (Save stayed off). In the full editor the option is unavailable there and a note offers the working action.

type Node = { type: string; choices?: { value: string; label: string }[]; props?: { dyn?: { after_answer?: unknown } } };
type Inspector = { populate(node: Node, root: MiniNode): void; collect(node: Node, root: MiniNode): void };

// The mini DOM has no insertBefore / nextSibling / dispatchEvent; the real browser does.
const proto = MiniNode.prototype as unknown as Record<string, unknown>;
const added = ["insertBefore", "nextSibling", "dispatchEvent"].filter(name => !(name in proto));
beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l2]);
  Object.defineProperty(MiniNode.prototype, "nextSibling", { configurable: true, get(this: MiniNode) {
    const list = this.parentNode ? this.parentNode.childNodes : [];
    return list[list.indexOf(this) + 1] ?? null;
  } });
  Object.assign(MiniNode.prototype, {
    insertBefore(this: MiniNode, child: MiniNode, ref: MiniNode | null) {
      this.appendChild(child);
      if (ref) { this.childNodes.splice(this.childNodes.indexOf(child), 1); this.childNodes.splice(this.childNodes.indexOf(ref), 0, child); }
      return child;
    },
    dispatchEvent(this: MiniNode, event: { type: string }) { this.fire(event.type); return true; },
  });
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  for (const name of added) delete proto[name];
});

function editor(v2: boolean, eligibility: { eligible: boolean; reason: string; producers: unknown[] }) {
  const group = dynInspectorGroups().find(item => item.key === "after_answer");
  ok(group && group.v2Script);
  const document = miniDocument(`<body><div id="block" data-insp-widget-slot="dyn-group">${group.html()}</div></body>`);
  const root = document.getElementById("block")!;
  const state = { continue_mode: "button" };
  const setContinueMode = vi.fn((mode: string) => { if (mode !== "auto_advance" || eligibility.eligible) state.continue_mode = mode; });
  const register = vi.fn<(key: string, inspector: Inspector) => void>();
  runInNewContext(v2 ? group.v2Script : group.script, {
    window: { __LG_STUDIO_DYN__: { group: register }, location: { search: "" } }, document, state, setContinueMode,
    URLSearchParams, Event: class { constructor(public type: string) {} }, fetch: vi.fn(),
    sectionAutoAdvanceEligibility: () => eligibility,
  });
  const inspector = register.mock.calls[0]![1];
  const node: Node = { type: "ButtonAnswerGroup", choices: [{ value: "a", label: "A" }, { value: "b", label: "B" }] };
  inspector.populate(node, root);
  root.addEventListener("change", () => inspector.collect(node, root));
  const then = root.querySelector('[data-l2="after-then"]')!;
  const atOnce = then.querySelectorAll("option").find(option => option.value === "at_once")!;
  return { root, node, then, atOnce, note: () => root.querySelector('[data-l2="after-at-once-note"]') };
}

const two = { eligible: false, reason: "multiple_producers", producers: [{}, {}] };

it("full editor: on a two-question screen Move on at once is unavailable and the note's button saves a 0.1 s move", () => {
  const ui = editor(true, two);
  expect(ui.atOnce.disabled).toBe(true);
  const note = ui.note();
  ok(note);
  expect(note.hidden).toBe(false);
  expect(note.textContent).toContain("only question on the screen (this screen has 2)");
  const use = note.querySelector('[data-l2="after-at-once-use"]')!;
  expect(use.textContent).toBe("Move on 0.1 s after the answer");
  use.click();
  expect(ui.then.value).toBe("move_after");
  expect(ui.node.props?.dyn?.after_answer).toEqual({ then: "move_after", delay_ms: 100 });
  expect(note.hidden).toBe(true);
});

it("full editor: where the screen can move on by itself, Move on at once stays available with no note", () => {
  const ui = editor(true, { eligible: true, reason: "", producers: [{}] });
  expect(ui.atOnce.disabled).toBe(false);
  expect(ui.note()!.hidden).toBe(true);
});

it("full editor: a list answer gets its own reason", () => {
  const ui = editor(true, { eligible: false, reason: "not_click_to_answer", producers: [{}] });
  expect(ui.note()!.textContent).toContain("a list answer is picked, not tapped");
});

it("classic Studio script is unchanged: no note, the option stays as before", () => {
  const ui = editor(false, two);
  expect(ui.note()).toBeNull();
  expect(ui.atOnce.disabled).toBe(false);
});

it("Plan cards side by side: a Quote-Builder next part comes with a button that moves the next Studio part up beside it", () => {
  expect(PLAN_PLACEMENT_SCRIPT).toContain("data-plan-row-fix");
  expect(PLAN_PLACEMENT_SCRIPT).toContain("joinRowBeside(candidate.question_id, node.question_id, 'right')");
  expect(PLAN_PLACEMENT_SCRIPT).toContain("up beside this part");
});
