import { isPayloadConditionGroup } from "../../../../leadgen/payload";
import { answerRefNames } from "../l1/answer-key";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { PENDING_SECRET_ATTR } from "./shared/secret-rules";
import { L2_KEYS, type HiddenTyping } from "./shared/types";

// Preserve the input's layout while its plain-text SSR markup awaits decoration.
const pendingAttrs: Record<string, string> = { [PENDING_SECRET_ATTR]: "", style: "visibility:hidden" };
const packs = ["l2-secret", "l2-secret-guard"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function dynamicOptions(node: Record<string, unknown>): Record<string, unknown> | undefined {
  const { props } = node;
  return isRecord(props) && isRecord(props.dyn) ? props.dyn : undefined;
}

function canRequireAnswer(rule: unknown): boolean {
  if (isPayloadConditionGroup(rule)) return rule.match !== "any" || rule.conditions.length > 0;
  return isRecord(rule) && "when" in rule && "op" in rule;
}

function invalid(path: string, message: string, code = "invalid_hidden_typing"): DynIssue {
  return { path, code, message };
}

function readHiddenTyping(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]): HiddenTyping & { min_length: number } {
  // Even malformed stored options must get the password decorator. The public
  // DTO drops empty objects, which would leave the ordinary answer input active.
  if (!isRecord(raw)) {
    issues.push(invalid("", "Choose the hidden-typing settings for this question."));
    return { min_length: 1 };
  }

  const options: HiddenTyping = {};
  const { show_hide, min_length, must_match } = raw;
  if (show_hide === true) options.show_hide = true;
  else if (show_hide !== undefined) issues.push(invalid("show_hide", "Turn Show/Hide on or clear the setting."));

  if (min_length !== undefined) {
    if (typeof min_length === "number" && Number.isInteger(min_length) && min_length >= 1 && min_length <= 64) {
      options.min_length = min_length;
    } else {
      issues.push(invalid("min_length", "Enter a whole number from 1 to 64."));
    }
  }
  if (must_match !== undefined) {
    if (typeof must_match === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(must_match) && must_match !== node.question_key &&
      !answerRefNames(node as { question_key?: string; question_id?: string }).includes(must_match)) {
      options.must_match = must_match;
    } else {
      issues.push(invalid("must_match", "Choose another password question to match."));
    }
  }
  for (const key of ["mismatch_text", "short_text"] as const) {
    const text = raw[key];
    if (text === undefined) continue;
    if (typeof text === "string" && [...text].length <= 120) options[key] = text;
    else issues.push(invalid(key, "Enter a message of up to 120 characters."));
  }
  return { ...options, min_length: options.min_length ?? 1 };
}

export const groups: DynOptionGroupDef[] = [
  {
    lane: "l2",
    key: L2_KEYS.hidden,
    forTypes: ["FreeTextQuestion"],
    packs,
    validate(value, node) {
      const issues: DynIssue[] = [];
      const options = readHiddenTyping(value, node, issues);
      const props = isRecord(node.props) ? node.props : undefined;
      if (node.required === true) {
        issues.push(invalid("", "Hidden typing checks its own answer. Turn off Required for this question."));
      }
      if (canRequireAnswer(props?.requiredWhen)) {
        issues.push(invalid("", "Hidden typing checks its own answer. Remove the conditional Required rule for this question."));
      }
      const maxLen = props?.maxLen;
      // The preset writes the number as text. Native maxlength reads its leading integer.
      if (typeof maxLen === "number" && Number.isFinite(maxLen) && maxLen >= 0 &&
          Number.parseInt(String(maxLen), 10) < options.min_length) {
        issues.push(invalid("min_length", `The maximum length must allow at least ${options.min_length} characters for hidden typing.`));
      }
      if (dynamicOptions(node)?.secret !== true) {
        issues.push(invalid("", "Mark this hidden-typing question as secret."));
      }
      return issues;
    },
    project: (value, node) => readHiddenTyping(value, node, []),
    serverAttrs: () => pendingAttrs,
  },
  {
    lane: "l2",
    key: "secret",
    forTypes: ["FreeTextQuestion"],
    packs,
    validate(value, node) {
      const issues: DynIssue[] = [];
      if (value !== true) issues.push(invalid("", "The secret setting must be true.", "invalid_secret"));
      if (!isRecord(dynamicOptions(node)?.[L2_KEYS.hidden])) {
        issues.push(invalid("", "Only a hidden-typing question can be secret.", "invalid_secret"));
      }
      return issues;
    },
    project: () => true,
    serverAttrs: (_value, node) => Object.hasOwn(dynamicOptions(node) ?? {}, L2_KEYS.hidden) ? {} : pendingAttrs,
  },
];
