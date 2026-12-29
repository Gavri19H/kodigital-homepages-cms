import { escapeHtml } from "../../../../editor/sanitize";
import { funnelColourCss } from "../../designs/colour";
import type { LoadingStepsProps, StepsLook } from "./types";

// Horizontal runs on a 48-column grid. The layer spans the loader and its adjacent review.
function worldMap(): string {
  const land = [
    "8-13 16-19 30-34", "4-14 16-18 25-27 29-42", "1-13 16-17 24-44",
    "4-11 13-14 23-24 26-42", "6-13 22-40 42", "7-12 23-24 26-39",
    "7-11 21-27 29-38 41", "8-10 20-28 30-37", "9-10 12 20-29 32-33 36-37",
    "10-14 21-28 32 36-39", "11-16 24-29 38 40", "11-17 24-28 37-41",
    "12-16 24-27 29 40-43", "12-15 25-27 29 38-44", "12-14 25-26 38-44",
    "12-13 42-44 47", "12 43 46", "12-13 45",
  ];
  let dots = "";
  land.forEach((line, y) => {
    for (const run of line.split(" ")) {
      const [left, right] = run.split("-").map(Number);
      for (let x = left!; x <= (right ?? left!); x++)
        dots += `<circle cx="${x * 5}" cy="${y * 5 + 6}" r="1.5"/>`;
    }
  });
  const points = [[47,32],[69,63],[122,20],[135,53],[178,37],[210,77]];
  return `<style>
    @keyframes lg-map-pulse{from{opacity:.35;transform:scale(.65)}to{opacity:1;transform:scale(1.2)}}
    [data-lg-section]:has([data-lg-world-map]){position:relative;isolation:isolate}
    [data-lg-world-map]{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:-1;fill:#ccd9ea}
    [data-lg-world-map] g{fill:#2563eb}
    @media(prefers-reduced-motion:no-preference){[data-lg-world-map] g circle{transform-origin:center;transform-box:fill-box;animation:lg-map-pulse 1.25s ease-in-out infinite alternate}}
    [data-lg-world-map]~ol [data-lg-step-status]{background:white;padding:.5em .8em;border-radius:999px;box-shadow:0 2px 10px #18396620}
  </style><svg data-lg-world-map aria-hidden="true" viewBox="0 0 240 100">${dots}<g>${points.map(([x,y],i) =>
    `<circle cx="${x}" cy="${y}" r="3" style="animation-delay:-${i * .3}s"/>`).join("")}</g></svg>`;
}

const success = "var(--lg-step-success)";
const track = "var(--lg-dyn-role-border,var(--lg-border))";
const fill = "var(--lg-step-fill,0%)";
// Beats the Chart label look, which colours the percent with !important: an important rule in a layer wins over every one outside.
// The tick keeps its own drawing; "full" = no tick, so 100% stays bold and dark too.
const boldPercent = '<style>@layer lg-step-percent{[data-lg-step-percent] [role="progressbar"]:not([aria-valuenow="100"]) [data-lg-step-status],' +
  '[data-lg-step-percent="full"] [data-lg-step-status]{color:var(--lg-dyn-role-text_primary,var(--lg-text))!important;font-weight:700!important}}</style>';

function stepTrack(look: StepsLook, ends: LoadingStepsProps["bar_ends"], thickness?: "thin" | "medium" | "thick",
  end?: LoadingStepsProps["bar_end_colour"], space = "margin-top:.375rem", px?: number): string {
  const height = px ? px + "px" : thickness === "thin" ? ".25rem" : thickness === "thick" ? ".625rem" : ".375rem";
  const stroke = thickness === "thin" ? "1px" : thickness === "thick" ? "4px" : "2px";
  const hole = thickness === "thin" ? 82 : thickness === "thick" ? 54 : 70;
  const attrs = 'data-lg-step-track aria-hidden="true"';
  if (look === "bar_under_label") {
    const paint = end ? `linear-gradient(to right, ${success}, ${funnelColourCss(end)})` : success;
    const radius = ends === "square" ? "0" : "999px";
    return `<span ${attrs} style="display:block;height:${height};${space};background:${track};border-radius:${radius};overflow:hidden">` +
      `<span style="display:block;height:100%;width:${fill};border-radius:inherit;background:${paint}"></span></span>`;
  }
  if (look === "checklist") {
    return `<span ${attrs} style="flex:none;box-sizing:border-box;width:1em;height:1em;border-radius:50%;border:${stroke} solid ${track};` +
      `background:linear-gradient(to top,${success} ${fill},transparent 0)"></span>`;
  }
  return `<span ${attrs} style="flex:none;width:1.6em;height:1.6em;border-radius:50%;` +
    `background:conic-gradient(${success} ${fill},${track} 0);mask-image:radial-gradient(farthest-side,transparent ${hole}%,currentColor ${hole + 2}%)"></span>`;
}

export function renderLoadingSteps(props: Partial<LoadingStepsProps>, colour?: string): string {
  if (!props.steps?.length) return "";
  const look = props.look ?? "bar_under_label";
  const bar = look === "bar_under_label", under = bar && props.bars?.words === "under";
  const marker = stepTrack(look, props.bar_ends, props.bars?.thickness, props.bar_end_colour, under ? "margin-bottom:.5rem" : undefined, props.bars?.height_px);
  // "100%" is wider than 4ch and stood out past the bar. Above the bar that stays as it is (S0 row 3560).
  const room = under ? "min-width:4ch" : "width:4ch";
  const hideWaiting = props.bars?.order !== "together" && props.steps_not_started === "hidden_until_their_turn";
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
    return `<li${waiting ? " hidden" : ""}><div role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" style="opacity:${index === 0 || props.bars?.order === "together" ? 1 : 0.72}${spacing}">` +
      `${under ? marker : ""}<div style="display:flex;align-items:center;gap:.5em">${bar ? "" : marker}` +
      (icon ? `<span data-lg-step-icon aria-hidden="true">${escapeHtml(icon)}</span>` : "") +
      `<span data-lg-step-label style="flex:1;min-width:0;overflow-wrap:anywhere">${escapeHtml(text)}</span>` +
      `<span data-lg-step-status aria-hidden="true" style="flex:none;${room};line-height:1;text-align:end;font-variant-numeric:tabular-nums">${props.fill?.show === "none" || props.fill?.counts === "off" ? "" : "0%"}</span></div>` +
      `${bar && !under ? marker : ""}</div></li>`;
  });
  const message = props.fill?.messages?.[0];
  const style = (props.align ? ";text-align:" + props.align : "") + (props.label_size === "small" ? ";font-size:.8125rem" : "");
  const percent = props.bars?.percent && ` data-lg-step-percent="${props.bars.tick === false ? "full" : ""}"`;
  return (props.backdrop === "world_map" ? worldMap() : "") + (percent ? boldPercent : "") + `<ol data-lg-loading-steps="${look}"${percent ?? ""} role="list" aria-label="${escapeHtml(props.title || "Loading steps")}" style="list-style:none;padding:0;margin:0;` +
    `display:grid;gap:${hideWaiting ? "0" : gap};color:var(--lg-dyn-role-text_primary,var(--lg-text));--lg-step-success:${colour ?? "var(--lg-dyn-role-success,var(--lg-success))"}${style}` +
    `">${rows.join("")}</ol>` + (message === undefined ? "" : `<p data-lg-step-message>${escapeHtml(message)}</p>`);
}
