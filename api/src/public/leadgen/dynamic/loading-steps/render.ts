import { escapeHtml } from "../../../../editor/sanitize";
import type { LoadingStepsProps, StepsLook } from "./model";

const success = "var(--lg-step-success)";
const track = "var(--lg-dyn-role-border,var(--lg-border))";
const fill = "var(--lg-step-fill,0%)";

function stepTrack(look: StepsLook, ends: LoadingStepsProps["bar_ends"]): string {
  const attrs = 'data-lg-step-track aria-hidden="true"';
  if (look === "bar_under_label") {
    const radius = ends === "square" ? "0" : "999px";
    return `<span ${attrs} style="display:block;height:.375rem;margin-top:.375rem;background:${track};border-radius:${radius};overflow:hidden">` +
      `<span style="display:block;height:100%;width:${fill};border-radius:inherit;background:${success}"></span></span>`;
  }
  if (look === "checklist") {
    return `<span ${attrs} style="flex:none;box-sizing:border-box;width:1em;height:1em;border-radius:50%;border:2px solid ${track};` +
      `background:linear-gradient(to top,${success} ${fill},transparent 0)"></span>`;
  }
  return `<span ${attrs} style="flex:none;width:1.6em;height:1.6em;border-radius:50%;` +
    `background:conic-gradient(${success} ${fill},${track} 0);mask-image:radial-gradient(farthest-side,transparent 70%,currentColor 72%)"></span>`;
}

export function renderLoadingSteps(props: Partial<LoadingStepsProps>): string {
  if (!props.steps?.length) return "";
  const look = props.look ?? "bar_under_label";
  const marker = stepTrack(look, props.bar_ends);
  const bar = look === "bar_under_label";
  const hideWaiting = props.steps_not_started === "hidden_until_their_turn";
  const gap = ".875rem";
  const graphemes = new Intl.Segmenter();
  const rows = props.steps.map((raw, index) => {
    const label = raw.trim();
    const first = graphemes.segment(label).containing(0)?.segment ?? "";
    // Keep flags, keycaps, skin tones and joined emoji together. Ordinary digits are labels.
    const icon = /\p{Extended_Pictographic}|\p{Emoji_Presentation}|\u20e3/u.test(first) ? first : "";
    const text = label.slice(icon.length).trimStart();
    const waiting = hideWaiting && index > 0;
    // Growing the row also grows its gap, so the next turn starts at zero height.
    const spacing = waiting ? `;padding-block-start:${gap}` : "";
    return `<li${waiting ? " hidden" : ""}><div role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" style="opacity:${index === 0 ? 1 : 0.72}${spacing}">` +
      `<div style="display:flex;align-items:center;gap:.5em">${bar ? "" : marker}` +
      (icon ? `<span data-lg-step-icon aria-hidden="true">${escapeHtml(icon)}</span>` : "") +
      `<span data-lg-step-label style="flex:1;min-width:0;overflow-wrap:anywhere">${escapeHtml(text)}</span>` +
      '<span data-lg-step-status aria-hidden="true" style="flex:none;width:4ch;line-height:1;text-align:end;font-variant-numeric:tabular-nums">0%</span></div>' +
      `${bar ? marker : ""}</div></li>`;
  });
  return `<ol data-lg-loading-steps="${look}" role="list" aria-label="Loading steps" style="list-style:none;padding:0;margin:0;` +
    `display:grid;gap:${hideWaiting ? "0" : gap};color:var(--lg-dyn-role-text_primary,var(--lg-text));--lg-step-success:var(--lg-dyn-role-success,var(--lg-success))` +
    `">${rows.join("")}</ol>`;
}
