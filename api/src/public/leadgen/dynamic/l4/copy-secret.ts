import type { DynIssue, DynOptionGroupDef } from "../registry";
import { parseVarRef } from "../shared/variables";
import { L4_KEYS } from "./shared/types";

function issue(message: string): DynIssue {
  return { path: "", code: "invalid_copy_secret", message };
}

// "Copy a value" can copy a hidden answer. The visitor sees it as dots with an
// eye; the value stays in page memory (L2) and is never saved. Its own pack
// loads only on buttons that use it.
function validate(value: unknown, node: Record<string, unknown>): DynIssue[] {
  const issues: DynIssue[] = [];
  if (parseVarRef(value)?.kind !== "answer") issues.push(issue("Choose a hidden answer to copy."));
  const props = node.props as { dyn?: Record<string, { do?: unknown } | undefined> } | undefined;
  if (props?.dyn?.[L4_KEYS.action]?.do !== "copy") issues.push(issue("Use a hidden answer only with Copy a value."));
  return issues;
}

export const secretGroup: DynOptionGroupDef = {
  lane: "l4",
  key: L4_KEYS.secret,
  forTypes: ["ContinueButton"],
  packs: ["l4-secret"],
  validate,
  project: (value, node) => validate(value, node).length ? undefined : value,
};
