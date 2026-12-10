// Same shape as registry.ts DynIssue. Kept local: the visitor pack imports this module and the browser runtime
// project (tsconfig.runtime.json) must not reach the worker-only registry types.
type DynIssue = { path: string; code: string; message: string };
const has = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);

// Settings of a pop-up SECTION (display_mode popup) that the pop-up has no other field for. Stored in the section's
// dyn_json under "popup_part" (keys KR6-P09-03…17). Every field is optional and absent by default.
export const POPUP_PART_KEY = "popup_part";

export const POPUP_BUTTONS = ["stacked", "row"] as const;
export const POPUP_BUTTON_LOOKS = ["outline", "soft", "text_link"] as const;
export const POPUP_CLOSE = ["none", "top_right"] as const;
export const POPUP_WIDTHS = ["s", "m", "l", "full"] as const;
export const POPUP_HEIGHTS = ["s", "m", "l"] as const;
export const POPUP_PULL_UP = ["sm", "md", "lg"] as const;
export const POPUP_SPACES = ["none", "xs", "s", "m", "l", "xl"] as const;
export const POPUP_APPEAR = ["none", "fade_up", "rise", "pop"] as const;
export const POPUP_LEAVE = ["drop"] as const;
export const HEIGHT_PX = { min: 120, max: 900 } as const;
export const NUDGE = { step: 4, max: 48 } as const;

export interface PopupPart {
  buttons?: typeof POPUP_BUTTONS[number];
  button_look?: typeof POPUP_BUTTON_LOOKS[number];
  close?: typeof POPUP_CLOSE[number];
  width?: typeof POPUP_WIDTHS[number];
  height?: typeof POPUP_HEIGHTS[number] | number;
  side_by_side?: true;
  nudge?: { x?: number; y?: number };
  pull_up?: typeof POPUP_PULL_UP[number];
  space?: typeof POPUP_SPACES[number];
  funnel_look?: true;
  appear?: typeof POPUP_APPEAR[number];
  leave?: typeof POPUP_LEAVE[number];
  go_to?: string;
  name?: string;
  look_name?: string;
}

// The look fields: what "Save this look", "Apply a saved look", "Use this look for every part of this kind" and
// "Back to the funnel default" copy or clear. Content, behaviour and names are never part of a look.
export const POPUP_LOOK_FIELDS = [
  "buttons", "button_look", "close", "width", "height", "side_by_side", "nudge", "pull_up", "space", "appear", "leave",
] as const satisfies readonly (keyof PopupPart)[];

const FIELDS: readonly (keyof PopupPart)[] = [...POPUP_LOOK_FIELDS, "funnel_look", "go_to", "name", "look_name"];
const sectionId = /^[A-Za-z0-9_-]{6,64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function oneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}
function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[<>]/.test(value);
}
function nudgeAxis(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= NUDGE.max &&
    value % NUDGE.step === 0);
}

export function validatePopupPart(value: unknown): DynIssue[] {
  const issues: DynIssue[] = [];
  const report = (path: string, message: string) => issues.push({ path, code: "invalid_popup_part", message });
  if (!isRecord(value)) {
    report("", "Pop-up settings must be an object.");
    return issues;
  }
  for (const [key, field] of Object.entries(value)) {
    switch (key) {
      case "buttons": if (!oneOf(POPUP_BUTTONS, field)) report(key, "For Buttons in the pop-up, choose Stacked or Side by side."); break;
      case "button_look": if (!oneOf(POPUP_BUTTON_LOOKS, field)) report(key, "For Button look, choose Filled, Outline, Soft or Text link."); break;
      case "close": if (!oneOf(POPUP_CLOSE, field)) report(key, "For Close button, choose Hidden or × top right."); break;
      case "width": if (!oneOf(POPUP_WIDTHS, field)) report(key, "For Width in its row, choose Auto, Small, Medium, Large or Full."); break;
      case "height":
        if (!oneOf(POPUP_HEIGHTS, field) && !(typeof field === "number" && Number.isInteger(field) &&
          field >= HEIGHT_PX.min && field <= HEIGHT_PX.max)) {
          report(key, `For Height, choose Auto, Small, Medium, Large or a dragged height of ${HEIGHT_PX.min} to ${HEIGHT_PX.max} px.`);
        }
        break;
      case "side_by_side": if (field !== true) report(key, "For Side by side with the next part, choose No or Yes."); break;
      case "nudge":
        if (!isRecord(field) || Object.keys(field).some(axis => axis !== "x" && axis !== "y") || !nudgeAxis(field.x) ||
          !nudgeAxis(field.y)) report(key, "Fine-tune the position in 4 px steps, up to 48 px each way.");
        break;
      case "pull_up": if (!oneOf(POPUP_PULL_UP, field)) report(key, "For Pull up over the part above, choose None, Small, Medium or Large."); break;
      case "space": if (!oneOf(POPUP_SPACES, field)) report(key, "For Space above and below, choose Section gap, None, Extra small, Small, Medium, Large or Extra large."); break;
      case "funnel_look": if (field !== true) report(key, "Use this look for every pop-up, or go back to the funnel default."); break;
      case "appear": if (!oneOf(POPUP_APPEAR, field)) report(key, "For How it appears, choose Funnel default, None, Fade up, Rise from the bottom or Pop."); break;
      case "leave": if (!oneOf(POPUP_LEAVE, field)) report(key, "For How it leaves, choose Fade out or Drop down."); break;
      case "go_to": if (typeof field !== "string" || !sectionId.test(field)) report(key, "Choose the screen to go to after an answer."); break;
      case "name": if (!text(field, 80)) report(key, "Enter a name in reports of 1 to 80 characters, without < or >."); break;
      case "look_name": if (!text(field, 40)) report(key, "Enter a look name of 1 to 40 characters, without < or >."); break;
      default: report(key, `Unknown pop-up setting "${key}".`);
    }
  }
  return issues;
}

// Publishes only valid stored fields, in a fixed order. An invalid or empty object publishes nothing.
export function projectPopupPart(value: unknown): PopupPart | undefined {
  if (!isRecord(value) || validatePopupPart(value).length) return undefined;
  const out: Record<string, unknown> = {};
  for (const key of FIELDS) if (has(value, key)) out[key] = value[key];
  return Object.keys(out).length ? out as PopupPart : undefined;
}

export function popupLook(part: PopupPart | undefined): PopupPart {
  const look: Record<string, unknown> = {};
  for (const key of POPUP_LOOK_FIELDS) if (part && has(part, key)) look[key] = part[key];
  return look as PopupPart;
}

const widths = { s: "320px", m: "420px", l: "560px", full: "none" } as const;
const heights = { s: "240px", m: "360px", l: "520px" } as const;
const pulls = { sm: 8, md: 16, lg: 32 } as const;
const spaces = {
  none: "0px", xs: "var(--lg-space-xs, .25rem)", s: "var(--lg-space-sm, .5rem)", m: "var(--lg-space-md, 1rem)",
  l: "var(--lg-space-lg, 1.5rem)", xl: "var(--lg-space-xl, 2rem)",
} as const;
const appearFrames = {
  fade_up: "from{opacity:0;transform:translateY(16px)}",
  rise: "from{transform:translateY(100vh)}",
  pop: "0%{opacity:0;transform:scale(.8)}70%{opacity:1;transform:scale(1.04)}100%{transform:scale(1)}",
} as const;

function cssString(value: string): string {
  return '"' + value.replace(/["\\]/g, "\\$&") + '"';
}

// One pop-up's drawn settings as CSS. `scope` selects the pop-up panel (the visitor dialog's section element, or the
// Studio canvas section). Shared by the visitor pack, Play (the same pack) and the Studio canvas preview.
export function popupLookCss(scope: string, part: PopupPart, closing?: string): string {
  const rules: string[] = [];
  const panel: string[] = [];
  // Answer buttons: Continue buttons and action buttons (a pop-up's NO / YES close it: data-lg-dyn-close) share .lg-btn.
  const buttons = `${scope} .lg-btn,${scope} [data-lg-continue],${scope} [data-lg-choice]:not(option)`;
  const row = `${scope} :has(> .lg-btn + .lg-btn),${scope} :has(> [data-lg-choice] + [data-lg-choice])`;
  const rowItems = `${scope} :has(> .lg-btn + .lg-btn) > *,${scope} :has(> [data-lg-choice] + [data-lg-choice]) > *`;
  const width = part.width && widths[part.width];
  if (width) panel.push(part.width === "full" ? "width:100%!important;max-width:none!important" : `max-width:min(${width},calc(100% - 24px))!important`);
  if (typeof part.height === "number") panel.push(`height:${part.height}px;min-height:0`);
  else if (part.height) panel.push(`height:${heights[part.height]};min-height:0`);
  const x = part.nudge?.x ?? 0;
  const y = (part.nudge?.y ?? 0) - (part.pull_up ? pulls[part.pull_up] : 0);
  if (x || y) panel.push(`translate:${x}px ${y}px`);
  if (part.space) panel.push(`padding-block:${spaces[part.space]}!important`);
  if (part.appear === "none") panel.push("animation:none!important");
  else if (part.appear) panel.push(`animation:lg-r6p09-${part.appear} var(--lg-dyn-motion-ms,350ms) cubic-bezier(.22,1,.36,1)!important`);
  if (panel.length) rules.push(`${scope}{${panel.join(";")}}`);
  if (part.appear && part.appear !== "none") rules.push(`@keyframes lg-r6p09-${part.appear}{${appearFrames[part.appear]}}`);
  if (part.leave === "drop" && closing) {
    rules.push(`${closing}{animation:lg-r6p09-drop var(--lg-dyn-motion-ms,200ms) ease-in both!important}`,
      "@keyframes lg-r6p09-drop{to{opacity:0;transform:translateY(48px)}}");
  }
  if (part.side_by_side) {
    rules.push(`${scope} > .lg-question-card,${scope}[data-r6p09-canvas]{display:flex!important;flex-wrap:wrap;gap:var(--lg-space-sm,.5rem);align-items:flex-start}`,
      `${scope} > .lg-question-card > *,${scope}[data-r6p09-canvas] > *{flex:1 1 calc(33.333% - var(--lg-space-sm,.5rem));min-width:0}`);
  }
  if (part.buttons === "row") {
    rules.push(`${row}{display:flex!important;flex-direction:row!important;flex-wrap:nowrap!important;gap:var(--lg-space-sm,.5rem)}`,
      `${rowItems}{flex:1 1 0;min-width:0}`);
  } else if (part.buttons === "stacked") {
    rules.push(`${row}{display:flex!important;flex-direction:column!important;gap:var(--lg-space-sm,.5rem)}`,
      `${rowItems}{width:100%;max-width:none}`);
  }
  if (part.button_look === "outline") {
    rules.push(`${buttons}{background:transparent!important;color:var(--lg-btn-bg,var(--lg-primary,currentColor))!important;border:2px solid var(--lg-btn-bg,var(--lg-primary,currentColor))!important;box-shadow:none!important}`,
      `${scope} .lg-btn *,${scope} [data-lg-continue] *{color:inherit!important}`);
  } else if (part.button_look === "soft") {
    rules.push(`${buttons}{background:color-mix(in srgb,var(--lg-btn-bg,var(--lg-primary,#000)) 14%,transparent)!important;color:var(--lg-btn-bg,var(--lg-primary,currentColor))!important;border-color:transparent!important;box-shadow:none!important}`,
      `${scope} .lg-btn *,${scope} [data-lg-continue] *{color:inherit!important}`);
  } else if (part.button_look === "text_link") {
    rules.push(`${buttons}{background:none!important;border:0!important;box-shadow:none!important;color:var(--lg-btn-bg,var(--lg-primary,currentColor))!important;text-decoration:underline;min-height:44px}`,
      `${scope} .lg-btn *,${scope} [data-lg-continue] *{color:inherit!important}`);
  }
  if (part.close === "none") rules.push(`${scope} [data-lg-dyn-popup-x]{display:none!important}`);
  return rules.join("\n");
}

export function popupLookSelector(sectionPublicId: string): { scope: string; closing: string } {
  const id = cssString(sectionPublicId);
  return {
    scope: `.lg-dyn-popup-host > [data-lg-section][data-lg-section-id=${id}]`,
    closing: `.lg-dyn-popup-closing > [data-lg-section][data-lg-section-id=${id}]`,
  };
}
