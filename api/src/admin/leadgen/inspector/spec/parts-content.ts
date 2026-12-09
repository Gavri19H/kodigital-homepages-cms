import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";

const entries = [
  "part-headline",
  "part-subheadline",
  "part-text",
  "part-highlight",
  "part-picture",
  "part-beforeafter",
  "part-table",
  "part-iconlist",
  "part-trust",
  "part-legal",
  "part-older",
] as const;

const bindings: Record<ControlId, Binding> = {
  "part-older/content/older-types-and-what-each-holds": {
    kind: "readonly", source: "computed", describe: "older-summary",
  },
  "part-older/content/btns-4": { kind: "action", action: "older-add-matching" },
};
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons: {
    "part-highlight/content/several-stats":
      "Chips emit data-insp-option (render.ts:233). X04 dispatches actions from data-insp-action buttons (engine.ts:1329). " +
      "Studio insert applies defaultProps only to the Stack (ui-section-studio.ts:7046–7054). " +
      "BigNumber children need a number seed (highlight/model.ts:170, conductor register row).",
  },
};

export const typeMap: Readonly<Record<string, string>> = {};

export function severalStatsInsertArgs(selected: { type: string; question_id?: string } | null, option: string) {
  if (selected?.type !== "BigNumber" || !selected.question_id) return null;
  if (option !== "Two side by side" && option !== "Three side by side") return null;
  const count = option === "Two side by side" ? 2 : 3;
  return [
    "Stack", { where: "after", ref: selected.question_id },
    Array<string>(count).fill(selected.type), { direction: "horizontal" },
  ] as const;
}
