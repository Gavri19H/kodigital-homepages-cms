// Dynamic lane "r6-p11" of full-editor slice P11 (Reviews + answer toast).
import { escapeHtml } from "../../../../editor/sanitize";
import { groups as afterAnswerGroups } from "../l2/after-answer";
import { L2_KEYS, type AfterAnswer } from "../l2/shared/types";
import { extendDynOptionGroupTypes, registerDynOptionGroup, type DynIssue, type DynOptionGroupDef } from "../registry";
import { readAnswerToast, toastStyle, validateAnswerToast } from "./toast-model";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// The questions that can show a message after an answer (dynamic/l2/after-answer.ts).
const afterAnswer = afterAnswerGroups.find(group => group.key === L2_KEYS.afterAnswer)!;

// Script-free previews (Studio canvas) draw the toast under the answers with its first message, so its look shows.
function previewToast(value: unknown, node: Record<string, unknown>, html: string): string {
  const toast = readAnswerToast(value);
  const props = isRecord(node.props) ? node.props : {};
  const action = isRecord(props.dyn) ? props.dyn[L2_KEYS.afterAnswer] as AfterAnswer | undefined : undefined;
  const first = action?.messages ? Object.values(action.messages).find(message => message?.text?.trim()) : action?.message_valid;
  if (!toast || !first) return html;
  const text = first.text.replace(/\{\{v:[^}]+\}\}/g, "…");
  const inline = (toast.position ?? "inline") === "inline";
  const base = "display:flex;align-items:center;gap:.625rem;width:fit-content;max-width:100%;padding:.75rem 1rem;margin:.5rem auto 0;" +
    "box-sizing:border-box;overflow-wrap:anywhere;" +
    "background:var(--lg-dyn-toast-bg,var(--lg-dyn-role-surface_wash,#eef1f5));color:var(--lg-dyn-toast-fg,var(--lg-dyn-role-text_primary,#1f2937));" +
    "border:var(--lg-dyn-toast-border,0);border-radius:var(--lg-dyn-toast-radius,14px);box-shadow:var(--lg-dyn-toast-shadow,none)";
  return html + `<div data-r6-toast-preview="${escapeHtml(toast.position ?? "inline")}" role="note" ` +
    `style="${escapeHtml(base + ";" + toastStyle(toast, inline))}">${escapeHtml(text)}</div>`;
}

export const answerToastGroup: DynOptionGroupDef = {
  lane: "r6-p11",
  key: "answer_toast",
  forTypes: afterAnswer.forTypes,
  // The visitor pack (client/pack.ts) loads only on a page where a question stores these settings.
  packs: ["r6-p11"],
  validate(value, node) {
    const issues = validateAnswerToast(value);
    const props = isRecord(node.props) ? node.props : {};
    const dyn = isRecord(props.dyn) ? props.dyn : {};
    if (!issues.length && !Object.hasOwn(dyn, L2_KEYS.afterAnswer)) {
      issues.push({ path: "", code: "invalid_answer_toast", message: "Add a message after an answer before styling its toast." });
    }
    return issues;
  },
  project(value) {
    return readAnswerToast(value);
  },
  previewMarkup: previewToast,
};

// K6a-24 / L6a-27: Reviews takes the shared Slides settings, only as a carousel deck (reviews/render.ts, l3 slides).
function reviewsDeck(value: unknown, node: Record<string, unknown>): DynIssue[] {
  const props = isRecord(node.props) ? node.props : {};
  const issues: DynIssue[] = [];
  if (!isRecord(value) || value.mode !== "slides") {
    issues.push({ path: "mode", code: "invalid_l3_option", message: "Reviews move as slides only." });
  }
  if (props.layout !== "carousel") {
    issues.push({ path: "", code: "invalid_l3_option", message: "Slide settings apply to Reviews shown as a Carousel." });
  }
  return issues;
}

export function register(): void {
  registerDynOptionGroup(answerToastGroup);
  extendDynOptionGroupTypes("r6-p11", "show_as", ["Reviews"], reviewsDeck);
  // pull_up's own serverAttrs pulls the Reviews part over the part above (l3/options.ts pullUpOption).
  extendDynOptionGroupTypes("r6-p11", "pull_up", ["Reviews"]);
}
