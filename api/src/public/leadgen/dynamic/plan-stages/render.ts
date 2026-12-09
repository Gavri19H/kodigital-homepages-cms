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

function stageContent(stage: PlanStage, index: number): string {
  const src = mediaUrl(stage.picture);
  const image = src ? `<img src="${escapeHtml(src)}" alt=""${index ? ' loading="lazy"' : ""}>` : "";
  return `<div data-lg-plan-stage>${image}<h3>${escapeHtml(stage.title)}</h3><p>${escapeHtml(stage.text)}</p></div>`;
}

export function renderPlanStages({ stages }: PlanStagesProps): string {
  if (!stages?.length) return "";
  const tabs = stages.map((stage, i) => `<button type="button" role="tab" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${escapeHtml(stage.tab)}</button>`);
  const [first, ...others] = stages.map(stageContent);
  // Hidden stage nodes stay in L1's text walk and keep their filled variables when selected.
  return styles + `<div class="lg-plan-tabs" role="tablist" aria-label="Plan stages">${tabs.join("")}</div>` +
    `<div class="lg-plan-panel" role="tabpanel" aria-label="${escapeHtml(stages[0]!.tab)}" aria-live="polite" tabindex="0">${first}</div>` +
    `<div data-lg-plan-inactive hidden>${others.join("")}</div>`;
}
