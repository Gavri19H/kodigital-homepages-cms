import type { PublicSectionComponent } from "../../config-dto";
import { defaultFunnelDesign } from "../../designs/default-funnel/tokens";
import type { DynIssue, DynThemeGroupDef } from "../registry";

export const MOTION_THEME_OPTIONS = {
  speed: ["calm", "normal", "quick"],
  enter: ["fade_up", "slide", "pop", "none"],
  screen: ["fade", "slide", "none"],
  selected: ["filled", "outline", "tick"],
  reduce: [true, false],
} as const;

type MotionField = keyof typeof MOTION_THEME_OPTIONS;
type MotionOption<K extends MotionField> = (typeof MOTION_THEME_OPTIONS)[K][number];

export const MOTION_THEME_DEFAULTS = {
  speed: "normal", enter: "fade_up", screen: "fade", reduce: true,
} as const;

export const MOTION_SPEED_MS = { calm: 600, normal: 400, quick: 250 } satisfies Record<MotionOption<"speed">, number>;
export const MOTION_ENTER_FROM = {
  fade_up: "translateY(16px)", slide: "translateX(24px)", pop: "scale(.92)", none: "none",
} satisfies Record<MotionOption<"enter">, string>;
/** What a look of the page may hold besides (look/shape.v2.json motion.in.type). */
const LOOK_ENTER_FROM: Record<string, string> = {
  ...MOTION_ENTER_FROM, fade: "none", fade_down: "translateY(-16px)", scale: MOTION_ENTER_FROM.pop, grow: "scale(.5)",
};
export const MOTION_SCREEN_FROM = {
  fade: "none", slide: "translateX(32px)", none: "none",
} satisfies Record<MotionOption<"screen">, string>;

const optionErrors: Record<MotionField, string> = {
  speed: "Speed must be Calm, Normal or Quick.",
  enter: "Enter must be Fade up, Slide, Pop or None.",
  screen: "Screen changes must be Fade, Slide or None.",
  selected: "Selected answer must be Filled, Outline or Tick.",
  reduce: "Reduce motion must be true or false.",
};

export function validateMotionTheme(value: unknown): DynIssue[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return [{ path: "", code: "invalid_motion", message: "Enter motion settings as a group." }];
  }
  const issues: DynIssue[] = [];
  for (const [path, setting] of Object.entries(value)) {
    if (!Object.hasOwn(MOTION_THEME_OPTIONS, path)) {
      issues.push({ path, code: "unknown_motion_setting", message: "Choose Speed, Enter, Screen, Selected answer or Reduce motion." });
      continue;
    }
    const field = path as MotionField;
    if (!MOTION_THEME_OPTIONS[field].some(option => option === setting)) {
      issues.push({ path, code: "invalid_motion_setting", message: optionErrors[field] });
    }
  }
  return issues;
}

export function motionThemeCssVars(value: Record<string, unknown>): Record<string, string> {
  const speed = MOTION_THEME_OPTIONS.speed.find(option => option === value.speed) ?? MOTION_THEME_DEFAULTS.speed;
  const enter = typeof value.enter === "string" && Object.hasOwn(LOOK_ENTER_FROM, value.enter) ? value.enter : MOTION_THEME_DEFAULTS.enter;
  const screen = MOTION_THEME_OPTIONS.screen.find(option => option === value.screen) ?? MOTION_THEME_DEFAULTS.screen;
  const ms = `${typeof value.look_ms === "number" ? value.look_ms : MOTION_SPEED_MS[speed]}ms`;
  const curve = value.look_curve;
  const ease = Array.isArray(curve) && curve.length === 4 && curve.every(Number.isFinite)
    ? "cubic-bezier(" + curve.join(",") + ")"
    : typeof curve === "string" && /^(linear|ease(-in|-out|-in-out)?)$/.test(curve) ? curve : "cubic-bezier(.22,1,.36,1)";
  return {
    "--lg-dyn-motion-ms": ms,
    "--lg-dyn-motion-ease": ease,
    "--lg-dyn-motion-from": LOOK_ENTER_FROM[enter]!,
    "--lg-dyn-motion-from-opacity": enter === "none" ? "1" : "0",
    "--lg-dyn-motion-screen-from": MOTION_SCREEN_FROM[screen],
    "--lg-dyn-motion-screen-opacity": screen === "none" ? "1" : "0",
    "--lg-dyn-motion-screen-ms": screen === "none" ? "0ms" : ms,
    "--lg-dyn-motion-reduce": value.reduce === false ? "0" : "1",
  };
}

const pendingCss = `[data-lg-motion="pending"]{opacity:0}
[data-lg-motion="pending"]:not([data-lg-motion-armed]){animation:lg-dyn-failsafe 0s 10s forwards}`;

function pendingMedia(theme?: Record<string, unknown>): string {
  return "(scripting: enabled)" + (theme?.reduce === false ? "" : " and (prefers-reduced-motion: no-preference)");
}

// The server marks every scheduled part pending. Only the projected config
// distinguishes a loop with no entrance from a part that should start hidden.
export function firstScreenMotionCss(parts: readonly PublicSectionComponent[], theme?: Record<string, unknown>): string {
  const selectors: string[] = [];
  function visit(part: PublicSectionComponent): void {
    part.children?.forEach(visit);
    const motion = part.dyn?.motion;
    if (!motion || typeof motion !== "object") return;
    // A turn-on effect alone has no pending marker (motion-option.ts).
    if ("turns" in motion && Object.keys(motion).length === 1) return;
    // Projection omits the default "Follow theme" choice.
    const enter = "enter" in motion ? motion.enter : theme?.enter;
    const id = part.dyn_id ?? part.question_id;
    if (enter !== "none" || typeof id !== "string" || !id) return;
    const attr = part.dyn_id ? "data-lg-dyn-id" : "data-question-id";
    const cssId = id.replace(/[^a-zA-Z0-9_-]/gu, char => `\\${char.codePointAt(0)!.toString(16)} `);
    selectors.push(`[data-lg-index="0"] [${attr}="${cssId}"][data-lg-motion="pending"]`);
  }
  parts.forEach(visit);
  return selectors.length ? `@media ${pendingMedia(theme)}{${selectors.join(",")}{opacity:1;animation:none}}` : "";
}

const animationCss = `@keyframes lg-dyn-enter{from{opacity:var(--lg-dyn-motion-from-opacity);transform:var(--lg-dyn-motion-from)}to{opacity:1;transform:none}}
@keyframes lg-dyn-screen{from{opacity:var(--lg-dyn-motion-screen-opacity);transform:var(--lg-dyn-motion-screen-from)}to{opacity:1;transform:none}}
@keyframes lg-dyn-pulse{50%{transform:scale(1.04)}}
@keyframes lg-dyn-float{50%{transform:translateY(-6px)}}
@keyframes lg-dyn-shine{from{background-position:200% 0}to{background-position:-100% 0}}
@keyframes lg-dyn-failsafe{to{opacity:1;transform:none}}
[data-lg-motion="in"]{animation:lg-dyn-enter var(--lg-dyn-motion-ms) var(--lg-dyn-motion-ease) both}
[data-lg-loop="pulse"]{animation:lg-dyn-pulse 1.6s ease-in-out infinite}
[data-lg-loop="float"]{animation:lg-dyn-float 3s ease-in-out infinite}
[data-lg-loop="shine"]{position:relative}
[data-lg-loop="shine"]::after{
  content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;
  background:linear-gradient(110deg,transparent 40%,color-mix(in srgb,var(--lg-dyn-role-button_primary_text, #fff) 50%,transparent) 50%,transparent 60%) 200% 0 / 200% 100% no-repeat;
  animation:lg-dyn-shine 2.4s ease-in-out infinite
}
[data-lg-screen-in]{animation:lg-dyn-screen var(--lg-dyn-motion-screen-ms) var(--lg-dyn-motion-ease) both}`;

// The dynamic sheet precedes the chrome. The button type breaks the specificity
// tie with its scoped selected wash and soft shadow. Both families keep per-choice paint.
const selectedChoice = 'button[data-lg-choice]:is(.lg-selected,[aria-checked="true"],[data-selected="true"])';
const outlineRing = "box-shadow:inset 0 0 0 2px var(--lg-dyn-role-brand_primary, #1b3a5c)";
const outlineCss = `
.lg-answer-group:not([data-card-select="mark"]) > ${selectedChoice}{background:var(--lg-answer-bg, var(--lg-dyn-role-card_background, ${defaultFunnelDesign.color.card}));${outlineRing}}
.lg-card-grid:not([data-card-select="mark"]) > ${selectedChoice}{background:var(--lg-answer-bg, ${defaultFunnelDesign.iconCard.background});${outlineRing}}`;

const reducedMotionCss = `
@media (prefers-reduced-motion: reduce){:root{--lg-dyn-motion-ms:1ms;--lg-dyn-motion-screen-ms:1ms;--lg-dyn-motion-from:none;--lg-dyn-motion-screen-from:none}[data-lg-motion="in"],[data-lg-screen-in],[data-lg-loop],[data-lg-loop]::after{animation:none!important}}`;

export function motionThemeCss(value: Record<string, unknown>): string {
  const respectReduce = value.reduce !== false;
  return `@media ${pendingMedia(value)}{${pendingCss}}` + animationCss
    + (value.selected === "outline" ? outlineCss : "") + (respectReduce ? reducedMotionCss : "");
}

export const motionThemeGroup: DynThemeGroupDef = {
  lane: "l5",
  key: "motion",
  packs: ["l5"],
  defaults: MOTION_THEME_DEFAULTS,
  validate: validateMotionTheme,
  cssVars: motionThemeCssVars,
  css: motionThemeCss,
};
