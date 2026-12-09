import { escapeHtml } from "../../../../editor/sanitize";
import { group as buttonAction } from "../l4/button-action";
import { L4_EXTRA_ICONS } from "../l4/icons";
import { pickLink } from "../l4/shared/device";
import { L4_KEYS, type ButtonAction } from "../l4/shared/types";
import type { DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";

type GetAppProps = { app_store_rating?: string; google_play_rating?: string };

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
    if (key !== "app_store_rating" && key !== "google_play_rating") {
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

// The Studio canvas supplies the base theme tokens when frame roles are absent.
const role = (name: string, canvas: string) => `var(--lg-role-${name},var(--lg-dyn-role-${name},${canvas}))`;
const css = `
.lg-get-app{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--lg-space-sm);min-width:0}
.lg-get-app-badge{box-sizing:border-box;min-width:0;min-height:44px;display:flex;align-items:center;justify-content:center;
  gap:var(--lg-space-sm);padding:var(--lg-space-sm);border-radius:var(--lg-radius-md);text-decoration:none;
  background:${role("text_primary", "var(--lg-primary)")};color:${role("card_background", "var(--lg-card)")};line-height:1.25}
.lg-get-app-icon{display:inline-flex;flex:none}
.lg-get-app-copy{min-width:0;overflow-wrap:anywhere;text-align:start}
.lg-get-app-name{font-size:.8125rem}
.lg-get-app-rating{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem}
.lg-get-app-stars{display:inline-flex;max-width:100%;color:${role("accent", "var(--lg-accent)")}}
.lg-get-app-stars svg{min-width:0}
.studio-canvas-render .lg-get-app-hint[hidden]{display:block;grid-column:1/-1;color:${role("text_muted", "inherit")}}
`;

// Walk origin/main (6620ff0), controller.ts:1786–1789: the authored rating precedes five stars.
const star = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>';

function storeBadge(store: "ios" | "android", rating: string | undefined, action?: ButtonAction): string {
  const ios = store === "ios";
  const icon = L4_EXTRA_ICONS[ios ? "apple" : "google-play"];
  const name = ios ? "App Store" : "Google Play";
  const score = rating?.trim()
    ? `<span class="lg-get-app-rating"><strong>${escapeHtml(rating)}</strong><span class="lg-get-app-stars" aria-hidden="true">${star.repeat(5)}</span></span>`
    : "";
  const content = `<span class="lg-get-app-icon" aria-hidden="true">${icon}</span>` +
    `<span class="lg-get-app-copy"><span class="lg-get-app-name">${name}</span>${score}</span>`;
  const attrs = `class="lg-get-app-badge" data-lg-get-app-store="${store}"`;
  if (!action?.links) return `<span ${attrs}>${content}</span>`;
  const href = escapeHtml(pickLink(action.links, store));
  const target = action.new_tab ? ' target="_blank" rel="noopener noreferrer"' : "";
  return `<a ${attrs} href="${href}"${target}>${content}</a>`;
}

export function renderGetApp(node: Record<string, unknown>): string {
  const props = readProps(node.props);
  const dyn = isRecord(node.props) ? node.props.dyn : undefined;
  // SSR receives stored props. Use the Button's projection (button-action.ts:183)
  // so even an invalid stored link cannot become a navigable href before the pack loads.
  const action = isRecord(dyn) ? buttonAction.project(dyn[L4_KEYS.action], node) as ButtonAction | undefined : undefined;
  const hint = action?.links ? "" : '<span class="lg-get-app-hint" hidden>Add a link</span>';
  return `<style>${css}</style><div class="lg-get-app">` +
    storeBadge("ios", props.app_store_rating, action) + storeBadge("android", props.google_play_rating, action) +
    hint + "</div>";
}
