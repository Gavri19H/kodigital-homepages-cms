// These controls have no inspector-owned field. Some edit Studio's selected
// part in place, others submit a whole tab using an independent PUT.
import type { WidgetBinding } from "../../src/admin/leadgen/inspector/types";
import { set } from "./catalogue-forms";
import type { Data } from "./catalogue-edits";

const screen = "lgs_01M99E5Y84CB1G8T114X6MBKRE";
const condition = { when: "motivation", op: "eq", value: "community" };
const popup: Record<string, [string, unknown]> = {
  "opens-when": ["trigger", { kind: "back_press" }],
  "seconds-on-the-screen": ["trigger", { kind: "time_on_screen", seconds: 8 }],
  "question-for-after-an-answer": ["trigger", { kind: "after_answer", question: "motivation" }],
  "answer-value": ["trigger", { kind: "after_answer", question: "motivation", value: "community" }],
  "condition-for-a-condition-is-true": ["trigger", { kind: "condition", condition }],
  "only-when": ["show_when", condition],
  "on-screens": ["where", [screen]],
  "how-often": ["once", true],
};
const exit: Record<string, [string, unknown]> = {
  "claim-button": ["0.props.label", "Claim"],
  "decline-text": ["1.props.label", "Skip"],
  "price-list-claim-applies": ["0.props.dyn.button_action.list", "sale"],
  "decline-as": ["1.props.dyn.button_look.look", "text_link"],
  "claim-does": ["0.props.dyn.button_action.then_screen", screen],
  "decline-does": ["1.props.dyn.button_action", { do: "go_to", screen }],
};
const lookup = { op: "answer_words", args: [{ var: "answer:motivation" }], lookup: { words: { community: "Friends" }, when_empty: "Other" } };
const branch = { op: "if", cond: { groups: [{ field: "motivation", op: "eq", value: "community" }] }, args: [{ num: 1 }, { num: 0 }] };
const values: Record<string, [string, unknown]> = {
  "calculation/name": ["calcs.0.label", "Total"],
  kind: ["calcs.0.tree", { op: "round", args: [{ num: 4.75 }], digits: 1 }],
  from: ["calcs.0.tree", lookup],
  "answer-words-shown": ["calcs.0.tree", { ...lookup, lookup: { ...lookup.lookup, words: { community: "Together" } } }],
  "when-empty": ["calcs.0.tree", { ...lookup, lookup: { ...lookup.lookup, when_empty: "Empty" } }],
  if: ["calcs.0.tree", branch],
  then: ["calcs.0.tree", { ...branch, args: [{ num: 7 }, { num: 0 }] }],
  else: ["calcs.0.tree", { ...branch, args: [{ num: 1 }, { num: 8 }] }],
  "round-to": ["calcs.0.tree", { op: "round", args: [{ num: 3.142 }], digits: 2 }],
  "unit-follows-the-question": ["calcs.0.unit_from", "answer:motivation"],
  "timer/name": ["timers.0.label", "Expiry"],
  "timer-starts": ["timers.0.start", screen],
  minutes: ["timers.0.seconds", 185], seconds: ["timers.0.seconds", 74],
  "at-zero-also": ["timers.0.at_zero", "hide_parts"],
  "sample-answers": ["samples.answer:motivation", "community"],
};

export function independentPanel(id: string, b: WidgetBinding) {
  const leaf = id.split("/").at(-1)!;
  const change = (node: Data, destination: string, expected: unknown) => {
    const record = structuredClone(node);
    set(record, destination, expected);
    return { record, destination, expected };
  };
  if (b.widget === "r6-p04-3" && b.config?.use === "search") return (node: Data) =>
    change(node, "type", node.type === "DropdownQuestion" ? "SearchableDropdownQuestion" : "DropdownQuestion");
  if (b.widget === "r6-p04-3" && b.config?.use === "kind") return (node: Data) => {
    node.internal_field ??= "field_conformance";
    return change(node, "type", "FreeTextQuestion");
  };
  if (b.widget === "list" && b.config?.mode === "children") return (node: Data) => {
    const index = leaf === "right-column" ? 1 : 0;
    const children = structuredClone(node.children);
    if (id.startsWith("part-contact/")) children.reverse();
    else children[index].props.text = "Updated child";
    return change(node, "children", children);
  };
  if (b.widget === "r6-p10" && leaf === "card-around-it") return (node: Data) => {
    const record = { type: "CardPanel", question_id: "parent", children: [structuredClone(node)] };
    return { record, destination: "children", expected: record.children };
  };
  const field = id.startsWith("fn-values/") ? values[leaf === "name" ? id.slice("fn-values/".length) : leaf] : undefined;
  if (field) return (node: Data) => change(node, ...field);
  const rule = id.startsWith("fn-popups/") ? popup[leaf] : undefined;
  if (rule) return (node: Data) => change(node, "rules.0." + rule[0], rule[1]);
  const button = id.startsWith("part-exit-offer/") ? exit[leaf] : undefined;
  if (button) return (node: Data) => {
    node.display_mode = "popup";
    node.content_json = { components: [
      { type: "ContinueButton", question_id: "claim", props: { label: "Buy", dyn: { button_action: { do: "price_list", list: "intro" } } } },
      { type: "ContinueButton", question_id: "decline", props: { label: "Back", dyn: { button_action: { do: "popup_close" } } } },
    ] };
    return change(node, "content_json.components." + button[0], button[1]);
  };
}
