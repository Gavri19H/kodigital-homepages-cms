import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";
import { picture, beforeAfter, table, divider, iconList, trust, legal } from "./content/shared";
import * as partHeadline from "./content/part-headline";
import * as partSubheadline from "./content/part-subheadline";
import * as partText from "./content/part-text";
import * as partHighlight from "./content/part-highlight";
import * as partPicture from "./content/part-picture";
import * as partBeforeafter from "./content/part-beforeafter";
import * as partTable from "./content/part-table";
import * as partDivider from "./content/part-divider";
import * as partIconlist from "./content/part-iconlist";
import * as partTrust from "./content/part-trust";
import * as partLegal from "./content/part-legal";
import * as partOlder from "./content/part-older";

interface EntrySpecPart {
  entry: string;
  bindings: Readonly<Record<ControlId, Binding>>;
  pendingReasons: Readonly<Record<ControlId, string>>;
}

const entries = [
  "part-headline",
  "part-subheadline",
  "part-text",
  "part-highlight",
  "part-picture",
  "part-beforeafter",
  "part-table",
  "part-divider",
  "part-iconlist",
  "part-trust",
  "part-legal",
  "part-older",
] as const;

// content-schema.ts:114–122 maps these stored types to the two canonical section binds.
export const typeMap: Readonly<Record<string, string>> = {
  QuestionHeadline: "part-headline",
  Subheadline: "part-subheadline",
  TextBlock: "part-text",
  "TextBlock?props.dyn.icon_list": iconList,
  "TextBlock?props.role=reassurance": trust,
  "TextBlock?props.role=secure_badge": trust,
  "TextBlock?props.role=legal": legal,
  TrustBar: trust,
  LogoStrip: trust,
  LegalNote: legal,
  BigNumber: "part-highlight",
  ImageBlock: picture,
  "ImageBlock?props.dyn.compare": beforeAfter,
  Table: table,
  Spacer: divider,
};

export function severalStatsInsertArgs(selected: { type: string; question_id?: string } | null, option: string) {
  if (selected?.type !== "BigNumber" || !selected.question_id) return null;
  if (option !== "Two side by side" && option !== "Three side by side") return null;
  const count = option === "Two side by side" ? 2 : 3;
  return [
    "Stack", { where: "after", ref: selected.question_id },
    Array<string>(count).fill(selected.type), { direction: "horizontal" },
  ] as const;
}

// S0: one file per entry (spec/content/<entry>.ts), assembled in entry order.
const parts: readonly EntrySpecPart[] = [partHeadline, partSubheadline, partText, partHighlight, partPicture, partBeforeafter, partTable, partDivider, partIconlist, partTrust, partLegal, partOlder];
const bindings: Record<ControlId, Binding> = {};
const pendingReasons: Record<ControlId, string> = {};
for (const [index, part] of parts.entries()) {
  if (part.entry !== entries[index]) throw new Error(`Expected parts-content entry "${entries[index]}" at index ${index}, got "${part.entry}"`);
  for (const id of [...Object.keys(part.bindings), ...Object.keys(part.pendingReasons)]) {
    if (!id.startsWith(part.entry + "/")) throw new Error(`parts-content control "${id}" belongs outside "${part.entry}"`);
  }
  Object.assign(bindings, part.bindings);
  Object.assign(pendingReasons, part.pendingReasons);
}

const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons,
};
