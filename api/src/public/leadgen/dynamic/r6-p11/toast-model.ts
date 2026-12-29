// Kept free of the registry import: the visitor pack (client/pack.ts) bundles this file.
import { funnelColourCss, isFunnelColour, ownColourInk, type FunnelColour } from "../../designs/colour";

type DynIssue = { path: string; code: string; message: string };

// R6-P11: the answer toast's own settings (keys/r6-p11.ts KR6-P11-05..20). The toast is not a part: it is the message a
// question shows after an answer (props.dyn.after_answer). Its look, placement, motion and actions are stored next to
// that message, on the same question, at props.dyn.answer_toast. Every field is optional; absent = the funnel default
// (the saved theme's Short messages, dynamic/l5/looks.ts) or today's drawing.
export const TOAST_LOOKS = ["soft", "solid", "outline"] as const;
export const TOAST_CORNERS = ["rounded", "pill", "square"] as const;
export const TOAST_POSITIONS = ["inline", "top", "bottom"] as const;
export const TOAST_WIDTHS = ["s", "m", "l", "full"] as const;
export const TOAST_HEIGHTS = ["s", "m", "l", "custom"] as const;
export const TOAST_PULL_UPS = ["sm", "md", "lg"] as const;
export const TOAST_SPACES = ["none", "xs", "s", "m", "l", "xl"] as const;
export const TOAST_APPEARS = ["none", "fade_up", "rise_bottom", "pop"] as const;
export const TOAST_LEAVES = ["fade_out", "drop_down", "stays"] as const;
export const TOAST_NUDGE_MAX = 48;
export const TOAST_HEIGHT_PX = { min: 24, max: 240 } as const;
export const TOAST_TEXT_PX = { min: 8, max: 96 } as const;
export const TOAST_STAYS = { min: 0.5, max: 10 } as const;
export const TOAST_EVENTS_MAX = 5;

export interface ToastEvent { name: string; label?: string }
export interface AnswerToast {
  look?: (typeof TOAST_LOOKS)[number];
  bar_colour?: FunnelColour;
  icon_colour?: FunnelColour;
  text_size_px?: number;
  corners?: (typeof TOAST_CORNERS)[number];
  position?: (typeof TOAST_POSITIONS)[number];
  width?: (typeof TOAST_WIDTHS)[number];
  height?: (typeof TOAST_HEIGHTS)[number];
  height_px?: number;
  beside_next?: true;
  nudge?: { x: number; y: number };
  pull_up?: (typeof TOAST_PULL_UPS)[number];
  space?: (typeof TOAST_SPACES)[number];
  appear?: (typeof TOAST_APPEARS)[number];
  stays_s?: number;
  leave?: (typeof TOAST_LEAVES)[number];
  events?: ToastEvent[];
  show_when?: Record<string, unknown>;
  name?: string;
}

// Drawing tables shared by the visitor pack and the Studio preview (the same values as dynamic/l5/looks.ts).
const brand = "var(--lg-dyn-role-brand_primary, #1b3a5c)";
const ink = "var(--lg-dyn-role-text_primary, #1f2937)";
const shadow = `0 6px 18px color-mix(in srgb,${ink} 10%,transparent)`;
export const TOAST_LOOK_VARS = {
  soft: { bg: "var(--lg-dyn-role-surface_wash, #eef1f5)", fg: ink, border: "0", shadow },
  solid: { bg: brand, fg: "var(--lg-dyn-role-button_primary_text, #fff)", border: "0", shadow },
  outline: { bg: "transparent", fg: ink, border: `1.5px solid ${brand}`, shadow: "none" },
} as const;
export const TOAST_RADIUS = { rounded: "14px", pill: "999px", square: "4px" } as const;
export const TOAST_WIDTH_CSS = { s: "40%", m: "60%", l: "80%", full: "100%" } as const;
export const TOAST_HEIGHT_CSS = { s: "40px", m: "56px", l: "72px" } as const;
type ToastRowPart = { style: { display: string; verticalAlign: string; maxWidth: string; marginInline?: string } };

// Also embedded in the script-free canvas's layout pass.
export function layoutToastRow(node: ToastRowPart, next: ToastRowPart): void {
  next.style.display = "inline-block";
  next.style.verticalAlign = "middle";
  next.style.maxWidth = "calc(50% - .75rem)";
  node.style.maxWidth = "calc(50% - .5rem)";
  node.style.display = "inline-flex";
  node.style.verticalAlign = "middle";
  node.style.marginInline = "0 .75rem";
}

// Inline toasts with a lift or a partner keep the edges set by their own layout.
export function toastPartSpace(toast: AnswerToast): string | undefined {
  return toast.position === "inline" && toast.space && (!toast.pull_up || toast.space === "none") && !toast.beside_next
    ? toast.pull_up ? `calc(-1 * ${TOAST_PULL_CSS[toast.pull_up]})` : TOAST_SPACE_CSS[toast.space] : undefined;
}

export const TOAST_PULL_CSS = { sm: "var(--lg-space-sm)", md: "var(--lg-space-md)", lg: "var(--lg-space-lg)" } as const;
export const TOAST_SPACE_CSS = {
  none: "0px", xs: "var(--lg-space-xs)", s: "var(--lg-space-sm)", m: "var(--lg-space-md)", l: "var(--lg-space-lg)",
  xl: "var(--lg-space-xl)",
} as const;
export const TOAST_APPEAR_FRAMES = {
  fade_up: "from{opacity:0;transform:translateY(.5rem)}to{opacity:1;transform:none}",
  rise_bottom: "from{transform:translateY(100%)}to{transform:none}",
  pop: "from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}",
} as const;
export const TOAST_LEAVE_FRAMES = {
  fade_out: "from{opacity:1}to{opacity:0}",
  drop_down: "from{transform:none}to{transform:translateY(100%)}",
} as const;

type Issue = (path: string, message: string) => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function pick<T extends string>(fields: Record<string, unknown>, key: string, list: readonly T[], message: string,
  issue: Issue): T | undefined {
  if (!Object.hasOwn(fields, key)) return undefined;
  const value = list.find(item => item === fields[key]);
  if (value === undefined) issue(key, message);
  return value;
}

// The same rule shapes as a part's Show when (shared/part-rule.ts, l6/visual-model.ts isItemConditional).
export function isToastRule(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  if (Array.isArray(value.conditions)) {
    if (value.match !== undefined && value.match !== "all" && value.match !== "any") return false;
    return value.conditions.length > 0 && value.conditions.every(isToastRule);
  }
  if (typeof value.when !== "string" || !value.when.trim()) return false;
  switch (value.op) {
    case "eq": case "neq": case "gt": case "lt": case "gte": case "lte": return Object.hasOwn(value, "value");
    case "range": return typeof value.from === "number" && typeof value.to === "number";
    case "in": case "not_in": return Array.isArray(value.values);
    default: return false;
  }
}

const KEYS = ["look", "bar_colour", "icon_colour", "text_size_px", "corners", "position", "width", "height", "height_px",
  "beside_next", "nudge", "pull_up", "space", "appear",
  "stays_s", "leave", "events", "show_when", "name"];

export function readAnswerToast(value: unknown, issue: Issue = () => {}): AnswerToast | undefined {
  if (!isRecord(value) || Object.keys(value).length === 0) {
    issue("", "Choose at least one setting for the answer toast.");
    return undefined;
  }
  for (const key of Object.keys(value)) if (!KEYS.includes(key)) issue(key, `The answer toast has no setting named '${key}'.`);
  const toast: AnswerToast = {};
  const look = pick(value, "look", TOAST_LOOKS, "Choose Soft, Solid or Outline for the look.", issue);
  if (look) toast.look = look;
  for (const key of ["bar_colour", "icon_colour"] as const) {
    if (!Object.hasOwn(value, key)) continue;
    const colour = value[key];
    if (isFunnelColour(colour)) toast[key] = colour;
    else issue(key, "Choose a theme colour or a colour of your own.");
  }
  if (Object.hasOwn(value, "text_size_px")) {
    const px = value.text_size_px;
    if (typeof px === "number" && Number.isInteger(px) && px >= TOAST_TEXT_PX.min && px <= TOAST_TEXT_PX.max) {
      toast.text_size_px = px;
    } else issue("text_size_px", `Enter a whole text size from ${TOAST_TEXT_PX.min} to ${TOAST_TEXT_PX.max} px.`);
  }
  const corners = pick(value, "corners", TOAST_CORNERS, "Choose Funnel default, Rounded, Pill or Square for the corners.", issue);
  if (corners) toast.corners = corners;
  const position = pick(value, "position", TOAST_POSITIONS,
    "Choose Under the answers, Top of the screen or Bottom of the screen.", issue);
  if (position) toast.position = position;
  const width = pick(value, "width", TOAST_WIDTHS, "Choose Auto, Small, Medium, Large or Full for the width.", issue);
  if (width) toast.width = width;
  const height = pick(value, "height", TOAST_HEIGHTS, "Choose Auto, Small, Medium, Large or a dragged height.", issue);
  if (height) toast.height = height;
  if (Object.hasOwn(value, "height_px")) {
    const px = value.height_px;
    if (height !== "custom") issue("height_px", "A dragged height needs Height set to Custom.");
    else if (typeof px === "number" && Number.isInteger(px) && px >= TOAST_HEIGHT_PX.min && px <= TOAST_HEIGHT_PX.max) {
      toast.height_px = px;
    } else issue("height_px", `Drag the height between ${TOAST_HEIGHT_PX.min} and ${TOAST_HEIGHT_PX.max} px.`);
  }
  if (height === "custom" && toast.height_px === undefined && !Object.hasOwn(value, "height_px")) {
    issue("height_px", "Drag the edge to set a custom height.");
    delete toast.height;
  }
  if (Object.hasOwn(value, "beside_next")) {
    if (value.beside_next === true) toast.beside_next = true;
    else issue("beside_next", "Choose No or Yes for side by side with the next part.");
  }
  if (Object.hasOwn(value, "nudge")) {
    const nudge = value.nudge;
    const ok = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n % 4 === 0 && Math.abs(n) <= TOAST_NUDGE_MAX;
    if (isRecord(nudge) && Object.keys(nudge).every(key => key === "x" || key === "y") && ok(nudge.x) && ok(nudge.y) &&
      (nudge.x !== 0 || nudge.y !== 0)) toast.nudge = { x: nudge.x as number, y: nudge.y as number };
    else issue("nudge", `Fine-tune the position in 4 px steps, up to ${TOAST_NUDGE_MAX} px each way.`);
  }
  const pullUp = pick(value, "pull_up", TOAST_PULL_UPS, "Choose None, Small, Medium or Large to pull it up.", issue);
  if (pullUp) toast.pull_up = pullUp;
  const space = pick(value, "space", TOAST_SPACES,
    "Choose Section gap, None, Extra small, Small, Medium, Large or Extra large for the space.", issue);
  if (space) toast.space = space;
  const appear = pick(value, "appear", TOAST_APPEARS, 'For "How it appears", choose None, Fade up, Rise from the bottom or Pop.', issue);
  if (appear) toast.appear = appear;
  if (Object.hasOwn(value, "stays_s")) {
    const s = value.stays_s;
    if (typeof s === "number" && s >= TOAST_STAYS.min && s <= TOAST_STAYS.max && Math.round(s * 10) === s * 10) toast.stays_s = s;
    else issue("stays_s", `Stays for must be between ${TOAST_STAYS.min} and ${TOAST_STAYS.max} seconds, in tenths.`);
  }
  const leave = pick(value, "leave", TOAST_LEAVES,
    'For "How it leaves", choose Fade out, Drop down or Stays until the screen changes.', issue);
  if (leave) toast.leave = leave;
  if (Object.hasOwn(value, "events")) {
    const events = value.events;
    const valid = Array.isArray(events) && events.length >= 1 && events.length <= TOAST_EVENTS_MAX && events.every(event =>
      isRecord(event) && Object.keys(event).every(key => key === "name" || key === "label") &&
      typeof event.name === "string" && event.name.trim() !== "" && event.name.length <= 40 &&
      (event.label === undefined || (typeof event.label === "string" && event.label.length <= 80)));
    if (valid) toast.events = (events as ToastEvent[]).map(({ name, label }) => (label ? { name, label } : { name }));
    else issue("events", `Each event needs a name of up to 40 characters (1 to ${TOAST_EVENTS_MAX} events).`);
  }
  if (Object.hasOwn(value, "show_when")) {
    if (isToastRule(value.show_when)) toast.show_when = value.show_when;
    else issue("show_when", "Choose a question, a comparison and its value for Show when.");
  }
  if (Object.hasOwn(value, "name")) {
    const name = value.name;
    if (typeof name === "string" && name.trim() !== "" && name.length <= 80) toast.name = name;
    else issue("name", "Enter a name in reports of 1 to 80 characters.");
  }
  return Object.keys(toast).length ? toast : undefined;
}

export function validateAnswerToast(value: unknown): DynIssue[] {
  const issues: DynIssue[] = [];
  readAnswerToast(value, (path, message) => issues.push({ path, code: "invalid_answer_toast", message }));
  return issues;
}

// The L2 tick is a pseudo-element. Studio's script-free preview uses the same rules on a decorative span.
export const TOAST_TICK_STYLE = "display:grid;place-items:center;flex:none;width:max(20px,1.5em);height:max(20px,1.5em);" +
  "border-radius:50%;line-height:1;font-weight:700;background:var(--lg-dyn-toast-icon);color:var(--lg-dyn-role-button_primary_text,#fff)";

export function isFullToastBar(toast: AnswerToast): boolean {
  return toast.width === "full" && (toast.position === "bottom" || toast.position === "top");
}

// Inline style of a drawn toast (visitor pack and Studio preview). Placement extras apply only under the answers.
export function toastStyle(toast: AnswerToast, inline = toast.position === "inline"): string {
  const css: string[] = [];
  if (toast.look) {
    const look = TOAST_LOOK_VARS[toast.look];
    if (!toast.bar_colour) css.push(`--lg-dyn-toast-bg:${look.bg}`, `--lg-dyn-toast-fg:${look.fg}`);
    css.push(`--lg-dyn-toast-border:${look.border}`, `--lg-dyn-toast-shadow:${look.shadow}`);
  }
  if (toast.bar_colour) {
    const fallback = TOAST_LOOK_VARS[toast.look ?? "soft"];
    const fg = ownColourInk(toast.bar_colour) ?? `var(--lg-dyn-ink-on-${toast.bar_colour},${fallback.fg})`;
    css.push(`--lg-dyn-toast-bg:${funnelColourCss(toast.bar_colour, fallback.bg)}`, `--lg-dyn-toast-fg:${fg}`);
  }
  if (toast.icon_colour) css.push(`--lg-dyn-toast-icon:${funnelColourCss(toast.icon_colour, brand)}`, "gap:.75rem");
  if (toast.text_size_px) css.push(`font-size:${toast.text_size_px}px`);
  if (toast.corners) css.push(`--lg-dyn-toast-radius:${TOAST_RADIUS[toast.corners]}`);
  if (toast.width) {
    // A pinned bar's containing block is the viewport. Keep both gutters even with the default colours.
    const pinnedBar = !inline && isFullToastBar(toast);
    css.push(`width:${TOAST_WIDTH_CSS[toast.width]}`, pinnedBar ? "max-width:min(28rem,calc(100% - 40px))" : "max-width:100%",
      "box-sizing:border-box");
  }
  if (toast.height === "custom" && toast.height_px) css.push(`min-height:${toast.height_px}px`);
  else if (toast.height && toast.height !== "custom") css.push(`min-height:${TOAST_HEIGHT_CSS[toast.height]}`);
  if (toast.nudge) css.push(`translate:${toast.nudge.x}px ${toast.nudge.y}px`);
  if (inline && toast.space) css.push(`margin-block:${TOAST_SPACE_CSS[toast.space]}`);
  if (inline && toast.pull_up) css.push(`margin-block-start:calc(-1 * ${TOAST_PULL_CSS[toast.pull_up]})`, "position:relative", "z-index:1");
  return css.join(";");
}
