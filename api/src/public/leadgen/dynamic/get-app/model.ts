import { escapeHtml } from "../../../../editor/sanitize";
import { group as buttonAction } from "../l4/button-action";
import { L4_EXTRA_ICONS } from "../l4/icons";
import { pickLink } from "../l4/shared/device";
import { L4_KEYS, type ButtonAction } from "../l4/shared/types";
import type { DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";

type BadgeLook = "store_badge" | "rating" | "button_look";
type GetAppProps = {
  app_store_rating?: string;
  google_play_rating?: string;
  badge_look?: BadgeLook;
  icon_position?: "left" | "right";
  buttons_shown?: "both" | "visitor_store";
  // KR6-P09-01 / -02 (full-editor P09). Absent = no open-the-app link / store buttons side by side, as before.
  open_link_text?: string;
  arrange?: "stacked";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readProps(raw: unknown, issues?: DynIssue[]): GetAppProps {
  const props: GetAppProps = {};
  if (raw === undefined) return props;
  if (!isRecord(raw)) {
    issues?.push({ path: "props", code: "invalid_get_app", message: "Use an object for the Get the app settings." });
    return props;
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === "dyn") continue; // The section validator checks each registered option group.
    if (key === "icon_position") {
      if (value === "left" || value === "right") props.icon_position = value;
      else issues?.push({ path: "props.icon_position", code: "invalid_get_app", message: "Choose Left or Right." });
    } else if (key === "badge_look") {
      if (value === "store_badge" || value === "rating" || value === "button_look") props.badge_look = value;
      else issues?.push({ path: "props.badge_look", code: "invalid_get_app", message: "Choose Store badge, With rating or Button look." });
    } else if (key === "buttons_shown") {
      if (value === "both" || value === "visitor_store") props.buttons_shown = value;
      else issues?.push({ path: "props.buttons_shown", code: "invalid_get_app", message: "Choose Both or Only the visitor’s store." });
    } else if (key === "open_link_text") {
      if (typeof value === "string" && value.trim() && value.length <= 60) props.open_link_text = value;
      else issues?.push({ path: "props.open_link_text", code: "invalid_get_app", message: "Enter an open-the-app link text of 1 to 60 characters." });
    } else if (key === "arrange") {
      if (value === "stacked") props.arrange = value;
      else issues?.push({ path: "props.arrange", code: "invalid_get_app", message: "Choose Side by side or One under another." });
    } else if (key !== "app_store_rating" && key !== "google_play_rating") {
      issues?.push({ path: `props.${key}`, code: "invalid_get_app", message: "This setting is unavailable for Get the app." });
    } else if (typeof value !== "string") {
      issues?.push({ path: `props.${key}`, code: "invalid_get_app", message: "Enter the store rating as text." });
    } else {
      props[key] = value;
    }
  }
  return props;
}

export function validateGetApp(node: Record<string, unknown>): DynIssue[] {
  const issues: DynIssue[] = [];
  readProps(node.props, issues);
  return issues;
}

export function projectGetApp(node: Record<string, unknown>) {
  return { props: readProps(node.props), ...partRule(node) };
}

const role = (name: string) => `var(--lg-role-${name},var(--lg-dyn-role-${name}))`;
// Preserve the original Studio canvas fallbacks for parts saved before Badge look.
const canvasRole = (name: string, canvas: string) => `var(--lg-role-${name},var(--lg-dyn-role-${name},${canvas}))`;
function badgeCss(scope: string, colour: typeof canvasRole): string {
  return `
.lg-get-app{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--lg-space-sm);min-width:0}
${scope}.lg-get-app-badge{box-sizing:border-box;min-width:0;min-height:44px;display:flex;align-items:center;justify-content:center;
  gap:var(--lg-space-sm);padding:var(--lg-space-sm);border-radius:var(--lg-radius-md);text-decoration:none;
  background:${colour("text_primary", "var(--lg-primary)")};color:${colour("card_background", "var(--lg-card)")};line-height:1.25}
.lg-get-app-icon{display:inline-flex;flex:none}
.lg-get-app-copy{min-width:0;overflow-wrap:anywhere;text-align:start}
.lg-get-app-name{font-size:.8125rem}
.lg-get-app-rating{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem}
${scope}.lg-get-app-stars{display:inline-flex;max-width:100%;color:${colour("accent", "var(--lg-accent)")}}
.lg-get-app-stars svg{min-width:0}
.studio-canvas-render ${scope}.lg-get-app-hint[hidden]{display:block;grid-column:1/-1;color:${colour("text_muted", "inherit")}}
`;
}

const legacyCss = badgeCss("", canvasRole);
// KR6-P09-02: One under another. KR6-P09-01: the open-the-app text link under the store buttons.
const arrangeCss = `
.lg-get-app[data-lg-get-app-arrange="stacked"]{grid-template-columns:minmax(0,1fr)}
`;
const openLinkCss = `
.lg-get-app-open{grid-column:1/-1;justify-self:center;min-height:44px;display:inline-flex;align-items:center;text-decoration:underline;color:inherit}
`;
const storeFilterCss = `
[data-lg-get-app-platform] > .lg-get-app{grid-template-columns:minmax(0,1fr)}
[data-lg-get-app-platform="ios"] > .lg-get-app > [data-lg-get-app-store="android"],[data-lg-get-app-platform="android"] > .lg-get-app > [data-lg-get-app-store="ios"]{display:none}
`;
// Unframed Studio previews publish the design's base palette. Framed previews
// supply --lg-role-* and the visitor shell supplies --lg-dyn-role-*.
const lookCss = badgeCss("[data-lg-get-app-look] ", role) + `
.lg-preview [data-lg-get-app-look]{--lg-dyn-role-text_primary:var(--lg-primary);--lg-dyn-role-card_background:var(--lg-card);
  --lg-dyn-role-brand_primary:var(--lg-primary);--lg-dyn-role-accent:var(--lg-accent);--lg-dyn-role-success:var(--lg-success);--lg-dyn-role-error:var(--lg-error)}
[data-lg-get-app-look="store_badge"] .lg-get-app-name{font-size:1rem;font-weight:600}
[data-lg-get-app-look="rating"] .lg-get-app-copy{display:flex;flex-direction:column;line-height:1.2}
[data-lg-get-app-look="rating"] .lg-get-app-name{font-size:.6875rem}
[data-lg-get-app-look="rating"] .lg-get-app-rating{font-size:1rem}
[data-lg-get-app-look="rating"] .lg-get-app-stars{gap:1px}
[data-lg-get-app-look="rating"] [data-lg-get-app-store="ios"] .lg-get-app-icon svg{width:24px;height:24px}
.lg-get-app .lg-get-app-button{min-width:0;margin-top:0;text-decoration:none;--lg-btn-bg:${role("button_primary_bg")}}
.lg-get-app-button > span{color:${role("button_primary_text")}}
`;

// Walk origin/main (6620ff0), controller.ts:1786–1789: the authored rating precedes five stars.
const star = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>';

// Walk controller.ts:1789 draws each facet of the rating badge's Play mark separately.
const ratingPlayIcon = '<svg width="22" height="24" viewBox="0 0 24 24">' +
  `<path fill="${role("brand_primary")}" d="M3.61 1.81L13.42 12 3.61 22.19C3.23 21.83 3 21.3 3 20.69V3.31C3 2.7 3.23 2.17 3.61 1.81Z"/>` +
  `<path fill="${role("accent")}" d="M17.07 8.35L13.42 12L17.07 15.65L21.39 13.19C22.2 12.72 22.2 11.28 21.39 10.81L17.07 8.35Z"/>` +
  `<path fill="${role("success")}" d="M3.61 1.81L13.42 12L17.07 8.35L5.4 1.2C4.81 0.85 4.15 0.92 3.61 1.81Z"/>` +
  `<path fill="${role("error")}" d="M13.42 12L3.61 22.19C4.15 23.08 4.81 23.15 5.4 22.8L17.07 15.65L13.42 12Z"/></svg>`;

function storeBadge(store: "ios" | "android", rating: string | undefined, look: BadgeLook | undefined, action?: ButtonAction, outline = false): string {
  const ios = store === "ios";
  const icon = !ios && look === "rating" ? ratingPlayIcon : L4_EXTRA_ICONS[ios ? "apple" : "google-play"];
  const name = ios ? "App Store" : "Google Play";
  const score = (!look || look === "rating") && rating?.trim()
    ? `<span class="lg-get-app-rating"><strong>${escapeHtml(rating)}</strong><span class="lg-get-app-stars" aria-hidden="true">${star.repeat(5)}</span></span>`
    : "";
  const button = look === "button_look";
  const label = button ? `<span class="lg-btn-label lg-get-app-copy">${name}</span>` :
    `<span class="lg-get-app-copy"><span class="lg-get-app-name">${name}</span>${score}</span>`;
  const content = `<span class="lg-get-app-icon" aria-hidden="true">${icon}</span>${label}`;
  const classes = button ? "lg-btn lg-continue lg-get-app-button" : "lg-get-app-badge";
  const attrs = `class="${classes}" data-lg-get-app-store="${store}"` + (outline && button ? ' data-btn-fill="outline"' : "");
  if (!action?.links) return `<span ${attrs}>${content}</span>`;
  const href = escapeHtml(pickLink(action.links, store));
  const target = action.new_tab ? ' target="_blank" rel="noopener noreferrer"' : "";
  const downloadLabel = look === "store_badge" ? ` aria-label="${ios ? "Download on the App Store" : "Get it on Google Play"}"` : "";
  return `<a ${attrs} href="${href}"${target}${downloadLabel}>${content}</a>`;
}

function openLink(label: string, action?: ButtonAction): string {
  const text = escapeHtml(label);
  if (!action?.links) return `<span class="lg-get-app-open" data-lg-get-app-open>${text}</span>`;
  const target = action.new_tab ? ' target="_blank" rel="noopener noreferrer"' : "";
  return `<a class="lg-get-app-open" data-lg-get-app-open href="${escapeHtml(pickLink(action.links, "other"))}"${target}>${text}</a>`;
}

// Only newly positioned badges opt into the download sequence.
const downloadCss = `
[data-store-icon=right] .lg-get-app-icon{order:1}
[data-store-icon] > .lg-get-app-button{display:flex;align-items:center;justify-content:center;gap:.4rem;padding:.65rem;min-width:0}
[data-store-icon] > .lg-get-app-button > span{color:inherit}
[data-store-icon] > .lg-get-app-button[data-btn-fill=outline]{background:transparent;color:${role("brand_primary")};border:2px solid currentColor}
.lg-store-steps,.lg-store-email{grid-column:1/-1}
.lg-store-email{background:#d5f7e8;color:#164f40;padding:.75rem;text-align:center;border-radius:8px}
.lg-store-steps{display:flex;gap:6px}
.lg-store-steps i{flex:1;border-radius:4px;height:5px;background:#d5f7e8;animation:lg-store-fill .2s forwards}
@keyframes lg-store-fill{to{background:#16835f}}
@media(prefers-reduced-motion:reduce){.lg-store-steps i{animation:none;background:#16835f}}
`;
const steps = '<div class="lg-store-steps" aria-hidden="true">' +
  [140, 400, 700].map(ms => `<i style="animation-delay:${ms}ms"></i>`).join("") + '</div>';

export function renderGetApp(node: Record<string, unknown>): string {
  const props = readProps(node.props);
  const dyn = isRecord(node.props) ? node.props.dyn : undefined;
  // SSR receives stored props. Use the Button's projection (button-action.ts:183)
  // so even an invalid stored link cannot become a navigable href before the pack loads.
  const action = isRecord(dyn) ? buttonAction.project(dyn[L4_KEYS.action], node) as ButtonAction | undefined : undefined;
  const hint = action?.links ? "" : '<span class="lg-get-app-hint" hidden>Add a link</span>';
  const look = props.badge_look;
  const lookAttr = look ? ` data-lg-get-app-look="${look}"` : "";
  const filterCss = props.buttons_shown === "visitor_store" ? storeFilterCss : "";
  // New settings add bytes only when stored: an untouched part renders exactly as before.
  const extraCss = (props.arrange ? arrangeCss : "") + (props.open_link_text ? openLinkCss : "");
  const arrangeAttr = props.arrange ? ` data-lg-get-app-arrange="${props.arrange}"` : "";
  const position = props.icon_position;
  const sequence = position && look === "button_look";
  const iconAttr = position ? ` data-store-icon="${position}"` : "";
  return `<style>${look ? lookCss : legacyCss}${filterCss}${extraCss}${position ? downloadCss : ""}</style><div class="lg-get-app"${lookAttr}${arrangeAttr}${iconAttr}>` +
    (sequence ? steps : "") +
    storeBadge("ios", props.app_store_rating, look, action, !!sequence) + storeBadge("android", props.google_play_rating, look, action, !!sequence) +
    (sequence ? '<div class="lg-store-email">Use your email to sign in.</div>' : "") +
    (props.open_link_text ? openLink(props.open_link_text, action) : "") + hint + "</div>";
}
