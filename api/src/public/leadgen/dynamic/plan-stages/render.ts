import { escapeHtml } from "../../../../editor/sanitize";
import { mediaUrl } from "../../../view-models/media-url";
import type { PlanStage, PlanStagesProps } from "./model";

const styles = `<style>
[data-lg-dyn="PlanStages"]{box-sizing:border-box;min-width:0;max-width:100%;width:100%;contain:inline-size}
.lg-plan-tabs{display:flex;flex-wrap:nowrap;box-sizing:border-box;min-width:0;max-width:100%;overflow-x:auto;gap:var(--lg-space-xs,.25rem);padding:.25em;background:var(--lg-dyn-role-surface_wash,var(--lg-primary-wash));border-radius:var(--lg-radius-full,999px)}
.lg-plan-tabs [role="tab"]{flex:1 0 auto;box-sizing:border-box;min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:.5em .85em;font:inherit;border:0;border-radius:inherit;background:var(--lg-dyn-role-surface_wash,var(--lg-primary-wash));color:var(--lg-dyn-role-text_primary,var(--lg-text));cursor:pointer}
.lg-plan-tabs [aria-selected="true"]{background:var(--lg-dyn-role-button_primary_bg,var(--lg-primary));color:var(--lg-dyn-ink-on-button_primary_bg,var(--lg-dyn-role-button_primary_text,var(--lg-card)));font-weight:700}
.lg-plan-panel{max-width:100%;overflow:hidden;overflow-wrap:anywhere;margin-block-start:var(--lg-space-sm,.75rem);background:var(--lg-dyn-role-card_background,var(--lg-card));color:var(--lg-dyn-role-text_primary,var(--lg-text));border-radius:var(--lg-radius-md)}
.lg-plan-panel img{display:block;max-width:100%;height:auto;margin-inline:auto}
.lg-plan-panel h3,.lg-plan-panel p{white-space:pre-wrap;margin:var(--lg-space-sm,.75rem)}
</style>`;

const barStyles = `<style>
.lg-plan-bar{height:.25rem;margin-block-start:var(--lg-space-xs,.25rem);overflow:hidden;border-radius:var(--lg-radius-full,999px);background:var(--lg-dyn-role-surface_wash,var(--lg-primary-wash))}
.lg-plan-bar [role="progressbar"]{height:100%;background:var(--lg-dyn-role-brand_primary,var(--lg-primary));border-radius:inherit;transition:width .2s ease-out}
@media (prefers-reduced-motion:reduce){.lg-plan-bar [role="progressbar"]{transition:none}}
</style>`;

function stageContent(stage: PlanStage, index: number): string {
  const src = mediaUrl(stage.picture);
  const image = src ? `<img src="${escapeHtml(src)}" alt=""${index ? ' loading="lazy"' : ""}>` : "";
  return `<div data-lg-plan-stage>${image}<h3>${escapeHtml(stage.title)}</h3><p>${escapeHtml(stage.text)}</p></div>`;
}

export function renderPlanStages({ stages, small_bar_fills, next_label }: PlanStagesProps): string {
  if (!stages?.length) return "";
  const tabs = stages.map((stage, i) => `<button type="button" role="tab" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${escapeHtml(stage.tab)}</button>`);
  const [first, ...others] = stages.map(stageContent);
  const bar = small_bar_fills ? `<div class="lg-plan-bar"><div role="progressbar" aria-label="Plan progress" aria-valuemin="0" aria-valuemax="${stages.length}" aria-valuenow="1" style="width:${100 / stages.length}%"></div></div>` : "";
  // L1 fills both the inactive stages and the button copy using this part's own picked values.
  const label = next_label ? `<span data-lg-plan-next hidden>${escapeHtml(next_label)}</span>` : "";
  return styles + (small_bar_fills ? barStyles : "") +
    `<div class="lg-plan-tabs" role="tablist" aria-label="Plan stages">${tabs.join("")}</div>` + bar +
    `<div class="lg-plan-panel" role="tabpanel" aria-label="${escapeHtml(stages[0]!.tab)}" aria-live="polite" tabindex="0">${first}</div>` +
    `<div data-lg-plan-inactive hidden>${others.join("")}</div>` + label;
}
