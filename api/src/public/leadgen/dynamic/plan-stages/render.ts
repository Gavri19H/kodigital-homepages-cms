import { escapeHtml } from "../../../../editor/sanitize";
import { mediaUrl } from "../../../view-models/media-url";
import type { PlanStage, PlanStagesProps } from "./model";
import { stagePreview } from "./preview";
import type { StageOptions } from "./options";

const styles = `<style>
[data-lg-dyn="PlanStages"]{box-sizing:border-box;min-width:0;max-width:100%;width:100%;contain:inline-size}
.lg-plan-tabs{display:flex;flex-wrap:nowrap;box-sizing:border-box;min-width:0;max-width:100%;overflow-x:auto;gap:var(--lg-space-xs,.25rem);padding:.25em;background:var(--lg-dyn-role-surface_wash,var(--lg-primary-wash));border-radius:var(--lg-radius-full,999px)}
.lg-plan-tabs [role="tab"]{flex:1 0 auto;box-sizing:border-box;min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:.5em .85em;font:inherit;border:0;border-radius:inherit;background:var(--lg-dyn-role-surface_wash,var(--lg-primary-wash));color:var(--lg-dyn-role-text_primary,var(--lg-text));cursor:pointer}
.lg-plan-tabs [aria-selected="true"]{background:var(--lg-dyn-role-button_primary_bg,var(--lg-primary));color:var(--lg-dyn-ink-on-button_primary_bg,var(--lg-dyn-role-button_primary_text,var(--lg-card)));font-weight:700}
.lg-plan-panel{max-width:100%;overflow:hidden;overflow-wrap:anywhere;margin-block-start:var(--lg-space-sm,.75rem);background:var(--lg-dyn-role-card_background,var(--lg-card));color:var(--lg-dyn-role-text_primary,var(--lg-text));border-radius:var(--lg-radius-md)}
.lg-plan-panel img{display:block;max-width:100%;height:auto;margin-inline:auto}
.lg-plan-panel{position:relative}
@media(prefers-reduced-motion:no-preference){@keyframes lg-plan-enter{from{transform:translateX(100%)}to{transform:none}}
[data-lg-dyn="PlanStages"]:not([data-lg-show-as="plan-stages"]) .lg-plan-panel>[data-lg-plan-stage]{animation:lg-plan-enter .4s var(--lg-dyn-motion-ease,ease-out) both}}
.lg-plan-panel img{width:100%;aspect-ratio:16/9;object-fit:cover}
.lg-plan-panel[data-lg-plan-picture="square"] img{aspect-ratio:1}
.lg-plan-panel[data-lg-plan-card="plain"]{background:transparent;border-radius:0}
.lg-plan-panel[data-lg-plan-card="outline"]{background:transparent;border:1px solid var(--lg-dyn-role-border,var(--lg-border))}
.lg-plan-panel[data-lg-plan-peek]{display:flex;gap:var(--lg-space-sm,.75rem)}
.lg-plan-panel[data-lg-plan-peek]>[data-lg-plan-stage]{box-sizing:border-box;min-width:0;flex:0 0 86%}
.lg-plan-panel[data-lg-plan-moving]>[data-lg-plan-outgoing]{position:absolute;inset:0;width:100%;pointer-events:none}
.lg-plan-panel h3,.lg-plan-panel p{white-space:pre-wrap;margin:var(--lg-space-sm,.75rem)}
</style>`;

const barStyles = `<style>
.lg-plan-bar{height:.25rem;margin-block-start:var(--lg-space-xs,.25rem);overflow:hidden;border-radius:var(--lg-radius-full,999px);background:var(--lg-dyn-role-surface_wash,var(--lg-primary-wash))}
.lg-plan-bar [role="progressbar"]{height:100%;background:var(--lg-dyn-role-brand_primary,var(--lg-primary));border-radius:inherit;transition:width .2s ease-out}
@media (prefers-reduced-motion:reduce){.lg-plan-bar [role="progressbar"]{transition:none}}
</style>`;

const tabLookBase = `.lg-plan-tabs[data-lg-plan-tabs-look]{background:transparent;border-radius:0}
.lg-plan-tabs[data-lg-plan-tabs-look]:not([data-lg-plan-tabs-look="pills"]) [role="tab"]{background:transparent;color:var(--lg-dyn-role-text_primary,var(--lg-text))}`;

const tabLookStyles = {
  pills: `.lg-plan-tabs[data-lg-plan-tabs-look="pills"] [role="tab"]{border-radius:var(--lg-radius-full,999px)}`,
  underline: `.lg-plan-tabs[data-lg-plan-tabs-look="underline"] [role="tab"]{border-block-end:2px solid transparent}
.lg-plan-tabs[data-lg-plan-tabs-look="underline"] [aria-selected="true"]{border-block-end-color:var(--lg-dyn-role-button_primary_bg,var(--lg-primary))}`,
  numbers: `.lg-plan-number{display:inline-grid;place-items:center;vertical-align:middle;box-sizing:border-box;width:1.65em;height:1.65em;margin-inline-end:.4em;border:1px solid currentColor;border-radius:50%;line-height:1}
.lg-plan-tabs [aria-selected="true"] .lg-plan-number{background:var(--lg-dyn-role-button_primary_bg,var(--lg-primary));border-color:transparent;color:var(--lg-dyn-ink-on-button_primary_bg,var(--lg-dyn-role-button_primary_text,var(--lg-card)))}`,
  dots: `.lg-plan-tabs[data-lg-plan-tabs-look="dots"] [role="tab"]{position:relative;flex:0 0 2.75rem;height:2.75rem;padding:0}
.lg-plan-tabs[data-lg-plan-tabs-look="dots"] [role="tab"]::before{content:"";display:inline-block;vertical-align:middle;box-sizing:border-box;width:.625rem;height:.625rem;border:1px solid currentColor;border-radius:50%}
.lg-plan-tabs[data-lg-plan-tabs-look="dots"] [aria-selected="true"]::before{background:var(--lg-dyn-role-button_primary_bg,var(--lg-primary))}
.lg-plan-dot-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}`,
};

function stageContent(stage: PlanStage, index: number, options: StageOptions): string {
  const src = options.picture_shape === "none" ? undefined : mediaUrl(stage.picture);
  const image = src ? `<img src="${escapeHtml(src)}" alt=""${index ? ' loading="lazy"' : ""}>` : "";
  const preview = options.peek && index === 1 ? ' data-lg-plan-peeking inert aria-hidden="true"' : "";
  return `<div data-lg-plan-stage${preview}>${image}<h3>${escapeHtml(stage.title)}</h3><p>${escapeHtml(stage.text)}</p></div>`;
}

export function renderPlanStages({ stages, tabs_look, small_bar_fills, next_label }: PlanStagesProps, options: StageOptions = {}, preview = false): string {
  if (!stages?.length) return "";
  const disabled = options.tap_tabs === false ? ' disabled aria-disabled="true"' : "";
  const tabs = stages.map((stage, i) => {
    let label = escapeHtml(stage.tab);
    if (tabs_look === "numbers") label = `<span class="lg-plan-number" aria-hidden="true">${i + 1}</span>${label}`;
    if (tabs_look === "dots") label = `<span class="lg-plan-dot-label">${label}</span>`;
    return `<button type="button" role="tab"${disabled} aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${label}</button>`;
  });
  const lookAttr = tabs_look ? ` data-lg-plan-tabs-look="${tabs_look}"` : "";
  const lookStyles = tabs_look ? `<style>${tabLookBase}\n${tabLookStyles[tabs_look]}</style>` : "";
  const contents = stages.map((stage, i) => stageContent(stage, i, options));
  const canvas = preview && Object.keys(options).length ? stagePreview(stages.length, options) : undefined;
  const shown = canvas?.allRows ? stages.length : options.peek ? 2 : 1;
  const panelAttrs = (canvas ? ` data-lg-plan-preview="${canvas.key}"` : "")
    + (options.picture_shape ? ` data-lg-plan-picture="${options.picture_shape}"` : "")
    + (options.card ? ` data-lg-plan-card="${options.card}"` : "")
    + (options.peek ? " data-lg-plan-peek" : "")
    + (options.transition ? ` data-lg-plan-transition="${options.transition}"` : "")
    + (options.duration_s !== undefined ? ` data-lg-plan-duration="${options.duration_s}"` : "");
  const bar = small_bar_fills ? `<div class="lg-plan-bar"><div role="progressbar" aria-label="Plan progress" aria-valuemin="0" aria-valuemax="${stages.length}" aria-valuenow="1" style="width:${100 / stages.length}%"></div></div>` : "";
  // L1 fills both the inactive stages and the button copy using this part's own picked values.
  const label = next_label ? `<span data-lg-plan-next hidden>${escapeHtml(next_label)}</span>` : "";
  const last = options.last_label ? `<span data-lg-plan-last hidden>${escapeHtml(options.last_label)}</span>` : "";
  return styles + (canvas?.css ?? "") + lookStyles + (small_bar_fills ? barStyles : "") +
    `<div class="lg-plan-tabs"${lookAttr} role="tablist" aria-label="Plan stages">${tabs.join("")}</div>` + bar +
    `<div class="lg-plan-panel"${panelAttrs} role="tabpanel" aria-label="${escapeHtml(stages[0]!.tab)}" aria-live="polite" tabindex="0">${contents.slice(0, shown).join("")}</div>` +
    `<div data-lg-plan-inactive hidden>${contents.slice(shown).join("")}</div>` + label + last;
}
