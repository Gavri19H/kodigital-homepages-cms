// Dynamic lane "r6-p11" of full-editor slice P11 (Reviews + answer toast).
import { escapeHtml } from "../../../../editor/sanitize";
import { groups as afterAnswerGroups } from "../l2/after-answer";
import { L2_KEYS, type AfterAnswer } from "../l2/shared/types";
import { extendDynOptionGroupTypes, registerDynOptionGroup, type DynIssue, type DynOptionGroupDef, type DynPreviewContext } from "../registry";
import { isFullToastBar, readAnswerToast, TOAST_TICK_STYLE, toastPartSpace, toastStyle, validateAnswerToast } from "./toast-model";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// The questions that can show a message after an answer (dynamic/l2/after-answer.ts).
const afterAnswer = afterAnswerGroups.find(group => group.key === L2_KEYS.afterAnswer)!;

// Script-free previews show the first answer message without waiting for a tap.
function previewToast(value: unknown, node: Record<string, unknown>, html: string, previewContext?: DynPreviewContext): string {
  const toast = readAnswerToast(value);
  const props = isRecord(node.props) ? node.props : {};
  const action = isRecord(props.dyn) ? props.dyn[L2_KEYS.afterAnswer] as AfterAnswer | undefined : undefined;
  const first = action?.messages ? Object.values(action.messages).find(message => message?.text?.trim()) : action?.message_valid;
  // Play runs the same answer pack as a visitor. Only the script-free canvas needs a sample.
  if (!toast || !first || previewContext?.runtime) return html;
  const text = first.text.replace(/\{\{v:[^}]+\}\}/g, "…");
  // Its own place, else the theme's, else the bottom of the screen, as l2/client/after-answer.ts and client/pack.ts place it for a visitor.
  const inherited = previewContext?.theme?.toast?.place;
  const position = toast.position ?? (inherited === "inline" || inherited === "top" ? inherited : inherited || previewContext?.studio ? "bottom" : "inline");
  const placed = { ...toast, position } as const;
  const pinnedBar = isFullToastBar(placed);
  const inline = position === "inline";
  const fill = "var(--lg-dyn-toast-bg,var(--lg-dyn-role-surface_wash,#eef1f5))";
  // A pinned toast lies over the page, so its fill lies on the card's and the page's colour (l2/client/after-answer.ts css).
  const layer = (colour: string) => `linear-gradient(${colour},${colour})`;
  const pin = previewContext?.studio && !inline
    ? `background-color:Canvas;background-image:${[fill, "var(--lg-dyn-role-card_background,var(--lg-card,Canvas))", "var(--lg-dyn-role-page_background,Canvas)"].map(layer).join(",")};` +
      `position:fixed;z-index:101;pointer-events:none;inset-inline:1rem;margin-block:0;${position}:max(1rem,env(safe-area-inset-${position}));`
    : "";
  const showTick = (action?.icon ?? "tick") === "tick";
  const tick = showTick ? `<span aria-hidden="true" style="${TOAST_TICK_STYLE}">✓</span>` : "";
  const defaultIcon = showTick && !toast.icon_colour && !previewContext?.theme?.toast?.icon_colour ? "--lg-dyn-toast-icon:var(--lg-dyn-role-brand_primary,#1b3a5c);" : "";
  const base = "display:flex;align-items:center;gap:.625rem;width:fit-content;max-width:100%;padding:.75rem 1rem;margin-inline:auto;margin-bottom:0;" +
    "box-sizing:border-box;overflow-wrap:anywhere;" +
    `background:${fill};color:var(--lg-dyn-toast-fg,var(--lg-dyn-role-text_primary,#1f2937));` +
    "border:var(--lg-dyn-toast-border,1px solid var(--lg-dyn-role-border,var(--lg-border)));border-radius:var(--lg-dyn-toast-radius,var(--lg-radius-md));box-shadow:var(--lg-dyn-toast-shadow,var(--lg-shadow-sm))";
  // Let the canvas resolve the facing margins with its ordinary L3 spacing pass.
  const length = toastPartSpace(placed);
  const space = length ? ` data-lg-part-space="${length}"` : "";
  const row = inline && toast.beside_next && previewContext?.studio
    ? ` data-r6-toast-beside="${escapeHtml(String(node.question_id))}"` : "";
  const preview = `<div${space}${row} data-r6-toast-preview="${escapeHtml(position)}" role="note" ` +
    `style="${escapeHtml(base + ";" + pin + defaultIcon + toastStyle(placed))}">${tick}${escapeHtml(text)}</div>`;
  // The canvas already pads its column. Give a full pinned bar the same viewport-wide parent it has
  // on the visitor page, while keeping the preview in flow so it won't cover another editable part.
  if (!pin && pinnedBar) {
    return html + `<div style="width:100vw;margin-inline:calc(50% - 50vw);pointer-events:none">${preview}</div>`;
  }
  return html + preview;
}

export const answerToastGroup: DynOptionGroupDef = {
  lane: "r6-p11",
  key: "answer_toast",
  forTypes: afterAnswer.forTypes,
  // The visitor pack (client/pack.ts) loads only on a page where a question stores these settings.
  packs: ["r6-p11"],
  valuePacks(value) {
    const toast = readAnswerToast(value);
    // An inherited position can resolve to inline at answer time.
    return toast && toastPartSpace({ position: "inline", ...toast }) ? ["l3-place"] : [];
  },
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
