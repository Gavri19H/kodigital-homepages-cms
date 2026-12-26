import type { StageOptions } from "./options";

// The canvas has no visitor script. Use the same real stage rows in the same tab panel, and
// disable its preview timeline as soon as Play attaches the interactive controller.
export function stagePreview(count: number, options: StageOptions) {
  const effect = options.transition ?? "across";
  const duration = options.duration_s ?? 0.4;
  const dwell = options.autoplay_s ?? 0;
  const key = [count, effect, duration, dwell, Number(options.peek)].join("-").replace(/\./g, "_");
  const root = '[data-lg-dyn="PlanStages"]:not([data-lg-plan-ready]):has([data-lg-plan-preview="' + key + '"])';
  const panel = root + ' [data-lg-plan-preview="' + key + '"]';
  const row = panel + ">[data-lg-plan-stage]";
  const coming = effect === "theme" ? "var(--lg-dyn-motion-from,none)" :
    effect === "across" ? "translateX(100%)" : effect === "up" ? "translateY(2rem)" : "none";
  const leaving = effect === "across" ? "translateX(-100%)" : effect === "up" ? "translateY(-2rem)" : "none";
  const opacity = effect === "theme" ? "var(--lg-dyn-motion-from-opacity,0)" : effect === "fade" ? "0" : "1";
  const shown = "opacity:1;visibility:visible;transform:none";
  const after = "opacity:" + opacity + ";visibility:hidden;transform:" + leaving;
  const before = "opacity:" + opacity + ";visibility:hidden;transform:" + coming;
  const peek = "opacity:1;visibility:visible;transform:translateX(calc(100% + var(--lg-space-sm,.75rem)))";
  if (!dwell) {
    const name = "lg-plan-preview-in-" + key;
    return { key, allRows: false, css: '<style>@media(prefers-reduced-motion:no-preference){@keyframes ' + name +
      '{from{opacity:' + opacity + ';transform:' + coming + '}to{' + shown + '}}' + row + ':first-child{animation:' + name + ' ' + duration +
      's var(--lg-dyn-motion-ease,ease-out) both}}</style>' };
  }

  const total = count * dwell;
  const pct = (seconds: number) => (seconds * 100 / total).toFixed(5) + "%";
  let css = panel + "{display:grid;grid-template-columns:minmax(0,1fr)}" + row +
    "{grid-area:1/1;min-width:0;width:" + (options.peek ? "86%" : "100%") + "}";
  for (let i = 0; i < count; i++) {
    const start = i * dwell, end = start + dwell, move = Math.min(duration, dwell / 2);
    const name = "lg-plan-preview-" + key + "-" + i;
    const lead = options.peek && i ? (i > 1 ? "0%{" + before + "}" : "") +
      pct(start - dwell) + "," + pct(start) + "{" + peek + "}" : i ? "0%," + pct(start) + "{" + before + "}" : "";
    const stay = pct(start + (i ? move : 0)) + "," + pct(i === count - 1 ? total : end - move) + "{" + shown + "}";
    const exit = i === count - 1 ? "" : pct(end) + ",100%{" + after + "}";
    css += "@keyframes " + name + "{" + lead + stay + exit + "}" + row + ":nth-child(" + (i + 1) +
      "){animation:" + name + " " + total + "s linear both}";
    const tab = root + ' [role="tab"]:nth-child(' + (i + 1) + ')';
    const active = "background:var(--lg-dyn-role-button_primary_bg,var(--lg-primary));color:var(--lg-dyn-role-button_primary_text,var(--lg-card))";
    const rest = "background:transparent;color:var(--lg-dyn-role-text_primary,var(--lg-text))";
    const colour = name + "-tab";
    css += "@keyframes " + colour + "{" + (i ? "0%{" + rest + "}" : "") + pct(start) + "{" + active + "}" +
      (i + 1 < count ? pct(end) + ",100%{" + rest + "}" : "") + "}" + tab + "{animation:" + colour + " " + total + "s step-end both}";
  }
  const bar = "lg-plan-preview-bar-" + key;
  const tabs = Array.from({ length: count }, (_, i) => pct(i * dwell) + "{width:" + (i + 1) * 100 / count + "%}");
  css += "@keyframes " + bar + "{" + tabs.join("") + "100%{width:100%}}" + root +
    ' [role="progressbar"]{animation:' + bar + " " + total + "s step-end both}";
  css += "@media(prefers-reduced-motion:reduce){" + row + "{animation-timing-function:step-end}}";
  return { key, allRows: true, css: "<style>" + css + "</style>" };
}
