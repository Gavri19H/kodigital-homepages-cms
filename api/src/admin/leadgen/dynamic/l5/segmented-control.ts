import { escapeHtml } from "../../../templates/layout";
import { STUDIO_COLOR, STUDIO_RADIUS, STUDIO_SPACE } from "../../studio-tokens";

// The theme manager's segmentedControl saves on click. These forms use the same
// segmented-control tokens with native radios, so their existing Save still owns the edit.
const { track, pad, selectedBg, selectedShadow } = STUDIO_SPACE.segmented;
export const segmentedStyles = `<style>
.lg-l5-field,.lg-l5-section{min-inline-size:0;border:0;padding:0;margin:0 0 14px}
.lg-l5-field legend{padding:0;margin-bottom:6px;font-size:12px;font-weight:600;color:${STUDIO_COLOR.muted}}
.lg-l5-segments{display:flex;flex-wrap:wrap;background:${track};border-radius:${STUDIO_RADIUS.control}px;padding:${pad}px}
.lg-l5-segments label{position:relative;display:flex;flex:1 1 auto;min-width:0;margin:0}
.lg-l5-segments input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.lg-l5-segments span{flex:1;text-align:center;align-content:center;padding:6px;border-radius:6px;color:${STUDIO_COLOR.mutedLabel};font-size:12px;font-weight:600;pointer-events:none}
.lg-l5-segments input:checked+span{background:${selectedBg};color:${STUDIO_COLOR.navy};font-weight:700;box-shadow:${selectedShadow}}
.lg-l5-segments input:focus-visible+span{outline:2px solid ${STUDIO_COLOR.navy};outline-offset:-2px}
@media (forced-colors:active){.lg-l5-segments input:checked+span{outline:1px solid Highlight}}
</style>`;

export function segmentedControl<T extends string>(
  name: string, legend: string, options: readonly T[], labels: Record<T, string>, current: T,
): string {
  const segments = options.map(option =>
    `<label><input type="radio" name="${escapeHtml(name)}" value="${escapeHtml(option)}"${option === current ? " checked" : ""}><span>${escapeHtml(labels[option])}</span></label>`,
  );
  return `<fieldset class="form-group lg-l5-field"><legend class="form-label">${escapeHtml(legend)}</legend><div class="lg-l5-segments">${segments.join("")}</div></fieldset>`;
}
