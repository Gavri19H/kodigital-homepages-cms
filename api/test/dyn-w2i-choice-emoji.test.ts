// W2-I 1 (walk-fit build, 2026-12-10):
// 1. Walk-fit 20: a new Choice part gets "Option 1/Option 2" (option_1/option_2); the operator renames the
//    answers to Yes/No (yes/no) in the Answers table and then picks the ✅/❌ emoji under Style > Pictures and
//    icons. The new editor never repopulated the media rows, so they kept option_1/option_2, every emoji row
//    was dropped at collect and Save was refused: "Choose media for at least one answer." (B4-wf gaps.md WF 20).
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Node = { type: string; choices: { value: string; label: string; analytics_id?: string }[]; props?: Record<string, any> };
interface Inspector { populate(node: Node, root: MiniNode): void; collect(node: Node, root: MiniNode): void }

describe("W2-I 1: Choice answer emoji after the answers were renamed (walk-fit 20)", () => {
  beforeEach(() => { __resetDynamicRegistryForTests(); registerDynamicLanes([l2]); });
  afterEach(__resetDynamicRegistryForTests);

  function editor() {
    const group = dynInspectorGroups().find(g => g.key === "answer_media")!;
    const root = miniDocument(group.html()).root;
    const register = vi.fn<(key: string, impl: Inspector) => void>();
    // X5: the full editor (?inspector=2) draws this group with its v2 script; the flag-off Studio keeps its bytes.
    runInNewContext(group.v2Script ?? group.script, {
      CHOICE_EMOJI_PALETTE: ["✅", "❌"], openMediaPicker: vi.fn(), Event,
      window: { __LG_STUDIO_DYN__: { group: register } },
    });
    return { root, inspector: register.mock.calls[0]![1] };
  }
  const field = (el: MiniNode, name: string) => el.querySelector(`[data-l2="media-${name}"]`)!;
  const select = (input: MiniNode, value: string) => { input.value = value; input.fire("change"); };

  // The stored walk-fit 20 part (lg-config-0839.json, section WF 20 smartwatch) as first added: default answers.
  function fresh(): Node {
    return { type: "ButtonAnswerGroup", choices: [
      { label: "Option 1", value: "option_1", analytics_id: "option_1" },
      { label: "Option 2", value: "option_2", analytics_id: "option_2" },
    ], props: { dyn: { answer_order: { order: "as_listed" }, answer_motion: { picked: "pop", wrong: "shake" },
      choice_look: { look: "list_circles" } } } };
  }

  it("saves the tick and cross on Yes and No and the visitor validator accepts them", () => {
    const { root, inspector } = editor();
    const node = fresh();
    inspector.populate(node, root);
    // Answers table edit (labels, saved values, analytics ids) — this group is not repopulated.
    node.choices = [
      { label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" },
    ];
    root.querySelector('[data-l2="media-place"][value="right"]')!.checked = true;
    const rows = root.querySelectorAll('[data-l2="media-row"]');
    select(field(rows[0]!, "kind"), "emoji");
    field(rows[0]!, "emoji").value = "✅";
    select(field(rows[1]!, "kind"), "emoji");
    field(rows[1]!, "emoji").value = "❌";
    inspector.collect(node, root);
    const media = node.props!.dyn.answer_media;
    expect(media).toEqual({ place: "right", size: "m", items: {
      yes: { kind: "emoji", emoji: "✅" }, no: { kind: "emoji", emoji: "❌" },
    } });
    const group = dynOptionGroups().find(g => g.key === "answer_media")!;
    expect(group.validate(media, node)).toEqual([]);
    // The rows now read as the answers the operator sees.
    expect(root.querySelectorAll('[data-l2="media-row"]').map(row =>
      [row.getAttribute("data-value"), field(row, "label").textContent])).toEqual([["yes", "Yes"], ["no", "No"]]);
  });

  it("writes nothing when the operator renamed answers but never touched the media", () => {
    const { root, inspector } = editor();
    const node = fresh();
    const before = structuredClone(node.props);
    inspector.populate(node, root);
    node.choices = [{ label: "Yes", value: "yes" }, { label: "No", value: "no" }];
    inspector.collect(node, root);
    expect(node.props).toEqual(before);
  });
});
