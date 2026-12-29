import { funnelColourCss, isFunnelTokenRole, ownColourInk, type FunnelColour } from "../../../designs/colour";
import { conditionMet, evaluateComponents, isAnswered } from "../../../runtime/dependencies";
import { clearFieldErrors, setFieldError } from "../../../runtime/render";
import type { LgConditional, LgSectionConfig } from "../../../runtime/state";
import { groupSubfields, validateSection } from "../../../runtime/validation";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime, LgDynSectionHost } from "../../client/hooks";
import { isPopupShape, POPUP_ENDED_EVENT, POPUP_PANEL_TEXT, type PopupsSettings, type PopupShape, type PopupSheet } from "../popups-model";
import { isSheetDuration } from "../sheet-settings";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
const gateField = "dyn:l7:gate";
const gate = { when: gateField, op: "eq", value: true } as const;

export interface PopupSection extends LgSectionConfig {
  display_mode?: string;
  dyn?: { popup_sheet?: PopupSheet };
  lgPopupConditions?: Map<string, LgConditional | undefined>;
  lgPopupOpened?: boolean;
}

let engine: LgDynEngineApi | undefined;
const missingRules = new Set<string>();
// T5: [main host, host of a pop-up stacked over the main one].
const hosts: HTMLElement[] = [];

interface Popup {
  index: number;
  screen: number;
  section: PopupSection;
  rule?: string;
  source: string;
  el: LgDynSectionHost;
  screenRelay?: LgDynSectionHost["lgShow"];
  placeholder: Comment;
  host: HTMLElement;
  closeTarget: HTMLElement;
  exit?: { durationMs?: number; delayMs: number; backdropMs: number };
  closeButton?: HTMLButtonElement;
  tapOutsideCloses: boolean;
  focus: Element | null;
  overflow: string;
  radius: string;
  shadow: string;
  // The panel's own background and text colours, kept while a picked Panel colour shows.
  panel?: [string, string];
  visibility: [HTMLElement, boolean][];
  converted: boolean;
  choiceClick?: { event: MouseEvent; choice: Element; value: string };
  held: boolean;
  reason?: string;
  leaveRelayed?: boolean;
  timer?: number;
}
let active: Popup | undefined;
// T5: the pop-up kept open (dimmed) under the active one; it closes with it.
let under: Popup | undefined;

function boot(api: LgDynEngineApi): void {
  const sameSections = engine?.config.sections === api.config.sections;
  engine = api;
  if (sameSections) return;
  missingRules.clear();
  close("screen");
  api.config.sections.forEach((section: PopupSection, index) => {
    if (section.display_mode !== "popup") return;
    if (!section.components.length) {
      section.components.push({ type: "lg-dyn-l7-gate", question_id: "lg-dyn-l7-gate", props: {} });
    }
    const conditions = new Map<string, LgConditional | undefined>();
    section.lgPopupConditions = conditions;
    for (const component of section.components) {
      const original = component.conditional;
      conditions.set(component.question_id, original);
      component.conditional = {
        match: "all", conditions: original ? [gate, original] : [gate],
      } as unknown as LgConditional;
    }
    const el = api.sectionEl(index);
    if (el?.getAttribute("data-lg-section-id") === section.section_public_id) el.hidden = true;
  });
}

const closeMs = 200;
const reducedMotion = "(prefers-reduced-motion: reduce)";

const styles = `
.lg-dyn-popup-host {
  position:fixed; inset:0; z-index:100; display:flex; align-items:center; justify-content:center; pointer-events:none;
  /* The panel has its own motion. Stop the page's custom properties from reaching it by inheritance. */
  --lg-look-motion-in-type:initial; --lg-look-motion-in-distance:initial; --lg-look-motion-in-curve:initial;
  --lg-look-motion-in-duration_ms:initial; --lg-look-motion-in-delay_ms:initial;
  --lg-look-motion-out-type:initial; --lg-look-motion-out-distance:initial; --lg-look-motion-out-curve:initial;
  --lg-look-motion-out-duration_ms:initial; --lg-look-motion-out-delay_ms:initial;
}
.lg-dyn-popup-host[hidden] { display:none; }
.lg-dyn-popup-backdrop { position:absolute; inset:0; pointer-events:auto; }
.lg-dyn-popup-host > [data-lg-section] {
  position:relative; box-sizing:border-box; width:calc(100% - 48px); max-width:420px; max-height:calc(100% - 48px);
  margin:0; overflow:auto; overscroll-behavior:contain; pointer-events:auto; background:var(--lg-card);
  animation:lg-dyn-l7-card-in var(--lg-dyn-motion-ms, 200ms) ease-out;
}
.lg-dyn-popup-host > [data-lg-section] > .lg-question-card {
  margin:0; border:0; border-radius:inherit; box-shadow:none; background:transparent;
}
.lg-dyn-popup-host > [data-lg-dyn-panel] :is(.lg-headline,.lg-subheadline) { color:inherit; }
.lg-dyn-popup--sheet, .lg-dyn-popup--toast { align-items:flex-end; }
.lg-dyn-popup--sheet > [data-lg-section] {
  width:100%; max-width:560px; max-height:100%; animation:lg-dyn-l7-sheet-in var(--lg-dyn-motion-ms, 350ms) cubic-bezier(.22,1,.36,1);
}
.lg-dyn-popup--side_drawer { justify-content:flex-end; overflow:clip; }
.lg-dyn-popup--side_drawer:dir(rtl) { --lg-dyn-drawer-from:-100%; --lg-dyn-drawer-sign:-1; }
.lg-dyn-popup--side_drawer > [data-lg-section] {
  height:100%; max-height:none; animation:lg-dyn-l7-drawer-in var(--lg-dyn-motion-ms, 350ms) cubic-bezier(.22,1,.36,1);
}
.lg-dyn-popup--toast > [data-lg-section] { width:fit-content; max-width:min(360px,calc(100% - 48px)); margin-bottom:24px; }
.lg-dyn-popup-host:not(.lg-dyn-popup--toast) > [data-lg-section] {
  padding-inline-start:2.75rem; padding-inline-end:2.75rem; min-block-size:2.75rem;
}
.lg-dyn-popup-host:not(.lg-dyn-popup--toast) > [data-lg-section]:has(> .lg-question-card) {
  padding:max(44px, 2.75rem) var(--lg-space-md, 1rem) var(--lg-space-md, 1rem);
}
.lg-dyn-popup-host:not(.lg-dyn-popup--toast) > [data-lg-section] > .lg-question-card { padding:0; }
.lg-dyn-popup-host .lg-headline { text-align:center; }
.lg-dyn-popup-host [data-lg-section] [data-lg-continue] { box-sizing:border-box; width:100%; max-width:none; }
.lg-dyn-popup-host [data-lg-dyn-popup-x] {
  position:absolute; inset-block-start:0; inset-inline-end:0; width:2.75rem; height:2.75rem;
  min-width:44px; min-height:44px;
  border:0; border-radius:inherit; background:transparent; color:inherit; font:inherit; cursor:pointer;
}
.lg-dyn-popup-closing { animation:lg-dyn-l7-out var(--lg-dyn-motion-ms, ${closeMs}ms) ease-in both; pointer-events:auto; }
.lg-dyn-popup-closing > [data-lg-section], .lg-dyn-popup-closing > .lg-dyn-popup-backdrop { pointer-events:none; }
@keyframes lg-dyn-l7-sheet-out { to { transform:translateY(var(--lg-dyn-sheet-from, 100%)); } }
@keyframes lg-dyn-l7-shade-in { from { opacity:0; } }
@keyframes lg-dyn-l7-sheet-in { from { transform:translateY(var(--lg-dyn-sheet-from, 100%)); } }
@keyframes lg-dyn-l7-drawer-in { from { transform:translateX(var(--lg-dyn-drawer-from, 100%)); } }
@keyframes lg-dyn-l7-drawer-out { to { transform:translateX(var(--lg-dyn-drawer-from, 100%)); } }
@keyframes lg-dyn-l7-card-in { from { opacity:0; transform:scale(.96); } }
@keyframes lg-dyn-l7-card-out { to { opacity:0; transform:scale(.96); } }
@keyframes lg-dyn-l7-out { to { opacity:0; } }
@media ${reducedMotion} {
  .lg-dyn-popup-host, .lg-dyn-popup-host > [data-lg-section] { animation:none; }
}
`;

function dialog(level: number): HTMLElement {
  if (hosts[level]) return hosts[level]!;
  if (!hosts.length) {
    const style = document.createElement("style");
    style.setAttribute("id", "lg-dyn-l7");
    style.textContent = styles;
    document.head.appendChild(style);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && isOpen()) close("escape");
    });
    document.addEventListener("click", afterChoice);
  }
  const host = hosts[level] = document.createElement("div");
  host.className = "lg-dyn-popup-host";
  host.setAttribute("role", "dialog");
  host.setAttribute("aria-modal", "true");
  host.setAttribute("tabindex", "-1");
  host.addEventListener("click", onClick, true);
  host.addEventListener("change", event => {
    // The choice group's Other list records on the engine's root change capture.
    const select = event.target instanceof Element && event.target.closest<HTMLSelectElement>("select[data-lg-other-panel]");
    if (select && active?.host === host && isOpen()) submit(active, select, select.value);
  });
  host.addEventListener("animationend", event => {
    if (!active?.exit && event.target === active?.closeTarget && event.animationName === "lg-dyn-l7-out") finishClose();
  });
  return host;
}

const corners = new Map([
  ["none", "0"], ["small", "var(--lg-radius-sm)"], ["medium", "var(--lg-radius-md)"],
]);

function theme() {
  const style = getComputedStyle(document.documentElement);
  const read = (key: string) => style.getPropertyValue("--lg-dyn-popups-" + key).trim();
  const number = (key: string, fallback: number) => {
    const value = read(key);
    return value && Number.isFinite(Number(value)) ? Number(value) : fallback;
  };
  const duration = (key: string) => {
    const ms = number(key, NaN);
    return isSheetDuration(ms) ? ms : undefined;
  };
  const shape = read("shape");
  const shadow = read("shadow");
  return {
    shape: isPopupShape(shape) ? shape : "card",
    corner: corners.get(read("corner")) ?? "var(--lg-radius-xl)",
    shadow: shadow === "none" ? "none" : shadow === "strong" ? "var(--lg-shadow-xl)" : "var(--lg-shadow-md)",
    backdrop: Math.min(90, Math.max(0, number("backdrop", 60))),
    toastSeconds: number("toast-seconds", 4),
    takes: read("takes"),
    blur: read("page-behind") === "dims_blurs",
    closeButton: read("close-button"),
    tapOutsideCloses: read("tap-outside-closes") !== "false",
    widthDesktop: read("width-desktop"),
    sheet: { enter_ms: duration("enter-ms"), exit_ms: duration("exit-ms"), backdrop_ms: duration("backdrop-ms") },
  };
}

// The rule's Shape and Panel colour win over the theme. A button-opened pop-up uses its "Only from a button" rule.
function desktopQuery(el: HTMLElement): string {
  const desktop = getComputedStyle(el).getPropertyValue("--lg-bp-desktop-min").trim() || "640px";
  return `(min-width: ${desktop})`;
}

// Keep these rules with the open dialog. Closing removes them without changing the
// section's own styles. Each selector also works when another dialog is stacked above it.
function panelStyle(popup: Popup, declarations: string, media?: string): void {
  const style = document.createElement("style");
  if (media) style.setAttribute("media", media);
  const section = CSS.escape(popup.section.section_public_id);
  style.textContent = `.lg-dyn-popup-host[role=dialog] > [data-lg-section][data-lg-section-id="${section}"]{${declarations}}`;
  popup.host.appendChild(style);
}

// CR-S5-6: the look selector matches the panel only after it moves into the dialog.
// Keep distances and curves in CSS. The close timer also needs the two times in ms.
function lookMotion(style: CSSStyleDeclaration, phase: "in" | "out", drawer: boolean) {
  const prefix = `--lg-look-motion-${phase}-`;
  const read = (key: string) => style.getPropertyValue(prefix + key).trim();
  const type = read("type"), distance = read("distance"), curve = read("curve");
  const duration = read("duration_ms"), delay = read("delay_ms");
  if (!type && !distance && !curve && !duration && !delay) return;
  if (type === "none") return { name: "none", durationMs: 0, delayMs: 0, css: "" };
  let name: string | undefined;
  let css = "";
  if (type === "fade") name = phase === "in" ? "lg-dyn-l7-shade-in" : "lg-dyn-l7-out";
  else if (type === "scale") name = `lg-dyn-l7-card-${phase}`;
  else if (type === "slide" || distance) {
    name = `lg-dyn-l7-${drawer ? "drawer" : "sheet"}-${phase}`;
    if (distance) css += drawer
      ? `--lg-dyn-drawer-from:calc(var(--lg-dyn-drawer-sign,1) * var(${prefix}distance));`
      : `--lg-dyn-sheet-from:var(${prefix}distance);`;
  }
  const delayMs = delay ? parseFloat(delay) : 0;
  if (curve) css += `animation-timing-function:var(${prefix}curve)!important;`;
  if (delay) css += `animation-delay:${delayMs}ms!important;animation-fill-mode:both!important;`;
  return { name, durationMs: duration ? parseFloat(duration) : undefined, delayMs, css };
}

// The host is reused, but its children (including these rules) are removed on
// close. Scope them to the specific panel so stacked dialogs stay independent.
function popupMotion(popup: Popup, shape: PopupShape, sheet: PopupSheet): void {
  const computed = window.getComputedStyle?.(popup.el);
  const enter = computed && lookMotion(computed, "in", shape === "side_drawer");
  const leave = computed && lookMotion(computed, "out", shape === "side_drawer");
  const { backdrop_ms, enter_ms, exit_ms } = sheet;
  if (!enter && !leave && backdrop_ms === undefined && enter_ms === undefined && exit_ms === undefined) return;
  const section = `[data-lg-section-id="${CSS.escape(popup.section.section_public_id)}"]`;
  const host = `.lg-dyn-popup-host.lg-dyn-popup--${shape}:has(> ${section})`;
  const opened = host + "[data-lg-dyn-popup-open]";
  const closing = host + ".lg-dyn-popup-closing";
  let css = "";
  if (enter) {
    // When only the host fades out, keep the panel's name stable so its entrance cannot replay.
    const target = !leave && exit_ms === undefined && popup.closeTarget === popup.host ? host : opened;
    const ms = enter.durationMs ?? enter_ms;
    css += `${target} > ${section}{${enter.css}` +
      (enter.name ? `animation-name:${enter.name}!important;` : "") +
      (ms !== undefined ? `animation-duration:${ms}ms!important;` : "") + "}";
  } else if (enter_ms !== undefined) css += `${opened} > ${section}{animation-duration:${enter_ms}ms}`;
  if (backdrop_ms !== undefined) css += `${opened} > .lg-dyn-popup-backdrop{animation:lg-dyn-l7-shade-in ${backdrop_ms}ms ease-out}`;
  if (leave || exit_ms !== undefined) {
    const durationMs = leave?.durationMs ?? exit_ms;
    const delayMs = leave?.delayMs ?? 0;
    const time = durationMs === undefined ? `var(--lg-dyn-popups-takes,var(--lg-dyn-motion-ms,${closeMs}ms))` : `${durationMs}ms`;
    const name = leave?.name ?? (exit_ms === undefined ? "lg-dyn-l7-out" : "lg-dyn-l7-sheet-out");
    const fade = backdrop_ms !== undefined ? `${backdrop_ms}ms` : delayMs ? `${time} ${delayMs}ms` : time;
    const animation = `${name} ${time} ease-in both` + (leave ? `!important;${leave.css}` : "");
    css += `${closing}{animation:none}${closing} > ${section}{animation:${animation}}` +
      `${closing} > .lg-dyn-popup-backdrop{animation:lg-dyn-l7-out ${fade} ease-in both}`;
    popup.closeTarget = popup.el;
    popup.exit = { durationMs, delayMs, backdropMs: backdrop_ms ?? 0 };
  }
  const style = document.createElement("style");
  style.textContent = "@media (prefers-reduced-motion:no-preference){" + css + "}";
  popup.host.appendChild(style);
}

function revealComponents(popup: Popup, answers: Record<string, unknown>): void {
  const hiddenIds = new Set<string>();
  popup.section.lgPopupConditions?.forEach((condition, questionId) => {
    if (condition && !conditionMet(condition, answers)) hiddenIds.add(questionId);
  });
  popup.el.querySelectorAll<HTMLElement>("[data-lg-question],[data-lg-node],[data-lg-continue]").forEach(node => {
    const id = node.getAttribute("data-lg-question") ?? node.getAttribute("data-lg-node") ?? node.getAttribute("data-question-id");
    popup.visibility.push([node, node.hidden]);
    node.hidden = id !== null && hiddenIds.has(id);
  });
}

// Moving focus must not scroll a pop-up taller than the screen past its top (walk P1: the headline was
// scrolled out of view on open because the first control sits below the fold).
const keepScroll = { preventScroll: true };
function focusFirst(popup: Popup): void {
  const controls = popup.el.querySelectorAll<HTMLElement>("button,a[href],input,select,textarea,[tabindex]");
  for (const control of Array.from(controls)) {
    if (control.tabIndex < 0 || control.closest('[hidden],[disabled],[inert],[type="hidden"]')) continue;
    control.focus(keepScroll);
    if (document.activeElement === control) return;
  }
  popup.host.focus(keepScroll);
}

// stack: keep the open pop-up (dimmed) under this one; both close together.
export function open(sectionPublicId: string | undefined, source: string, rule?: string, stack?: boolean): boolean {
  if (!engine || typeof sectionPublicId !== "string" || !sectionPublicId) return false;
  const index = engine.config.sections.findIndex(section => section.section_public_id === sectionPublicId);
  const section: PopupSection | undefined = engine.config.sections[index];
  if (section && !section.lgPopupConditions) return false;
  if (active?.section === section && isOpen()) return false;
  const el = section ? engine.sectionEl(index) as LgDynSectionHost | null : null;
  if (!section || !el?.parentNode || el.getAttribute("data-lg-section-id") !== sectionPublicId) {
    // A matching condition can poll repeatedly. Report each missing rule once per page.
    if (rule === undefined || !missingRules.has(rule)) {
      if (rule !== undefined) missingRules.add(rule);
      console.warn(`Pop-up section "${sectionPublicId}" was not delivered.`);
    }
    return false;
  }
  if (stack && isOpen() && !under) {
    under = active;
    active = undefined;
  } else close("replaced");
  const parent = el.parentNode;
  if (active || !parent) return false;

  const settings = theme();
  const config: typeof engine.config & { dyn?: { quote?: {
    popups?: PopupsSettings;
    flow?: { screens?: { section: string; background?: string; background_role?: FunnelColour }[] };
  } } } = engine.config;
  const quote = config.dyn?.quote;
  const chosen = quote?.popups?.rules.find(row => rule === undefined
    ? row.trigger.kind === "manual" && row.popup === sectionPublicId : row.id === rule);
  const frame = isPopupShape(chosen?.shape) ? chosen.shape : settings.shape;
  const desktop = frame === "sheet_card" || (frame !== "full" && settings.widthDesktop) ? desktopQuery(el) : "";
  const shape = frame === "sheet_card" ? (window.matchMedia?.(desktop).matches ? "card" : "sheet") : frame;
  const host = dialog(under ? 1 : 0);
  const popup: Popup = {
    index, screen: engine.current(), section, rule, source, el, screenRelay: el.lgShow, host,
    closeTarget: settings.takes || settings.blur ? el : host,
    tapOutsideCloses: settings.tapOutsideCloses,
    placeholder: document.createComment("lg-dyn-l7"),
    focus: document.activeElement, overflow: document.body.style.overflow,
    radius: el.style.borderRadius, shadow: el.style.boxShadow, visibility: [], converted: false, held: false,
  };
  active = popup;
  parent.replaceChild(popup.placeholder, el);
  (document.getElementById("lg-funnel-root") ?? parent).appendChild(host);
  host.className = "lg-dyn-popup-host lg-dyn-popup--" + shape;
  host.setAttribute("data-lg-dyn-popup-open", "");
  host.setAttribute("aria-label", section.headline || "Pop-up");
  host.hidden = false;
  if (shape !== "toast") {
    const backdrop = document.createElement("div");
    backdrop.className = "lg-dyn-popup-backdrop";
    backdrop.style.backgroundColor = `color-mix(in srgb, var(--lg-dyn-ink-backdrop,var(--lg-dyn-role-text_primary, #000)) ${settings.backdrop}%, transparent)`;
    if (settings.blur) Object.assign(backdrop.style, { webkitBackdropFilter: "blur(4px)", backdropFilter: "blur(4px)" });
    host.appendChild(backdrop);
  }
  const showClose = settings.closeButton === "top_right" || (shape !== "toast" && settings.closeButton !== "none");
  if (showClose) {
    const x = document.createElement("button");
    x.type = "button";
    x.setAttribute("data-lg-dyn-popup-x", "");
    x.setAttribute("aria-label", "Close");
    x.textContent = "\u2715";
    if (shape === "full" || settings.closeButton === "top_right") {
      x.style.insetInlineEnd = "auto";
      x.style.right = shape === "full" ? "env(safe-area-inset-right, 0px)" : "0";
      if (shape === "full") x.style.top = "env(safe-area-inset-top, 0px)";
    }
    popup.closeButton = el.appendChild(x);
  }
  host.appendChild(el);
  popupMotion(popup, shape, shape === "sheet" ? { ...settings.sheet, ...section.dyn?.popup_sheet } : {});
  const space = "var(--lg-space-md, 1rem)";
  if (shape === "full") {
    const top = showClose ? "max(44px, 2.75rem)" : space;
    panelStyle(popup, `width:100%; max-width:none; height:100%; max-height:none;
      padding:calc(env(safe-area-inset-top, 0px) + ${top}) calc(env(safe-area-inset-right, 0px) + ${space})
        calc(env(safe-area-inset-bottom, 0px) + ${space}) calc(env(safe-area-inset-left, 0px) + ${space})`);
  } else {
    if (shape !== "toast" && !showClose) panelStyle(popup, `padding:${space}; min-block-size:0`);
    if (shape === "toast" && showClose) panelStyle(popup, "padding-inline:2.75rem; min-block-size:max(44px, 2.75rem)");
    if (settings.widthDesktop) panelStyle(popup, "width:var(--lg-dyn-popups-width-desktop); max-width:100%", desktop);
  }
  el.style.borderRadius = shape === "sheet" ? `${settings.corner} ${settings.corner} 0 0` : settings.corner;
  if (shape === "full") el.style.borderRadius = "0";
  el.style.boxShadow = settings.shadow;
  // A rule's Panel colour overrides the screen background. A screen
  // background alone keeps the text styles the screen already has.
  const screen = quote?.flow?.screens?.find(row => row.section === sectionPublicId);
  const panel = chosen?.panel;
  const background = panel ?? (screen?.background === "role" && screen.background_role);
  if (background) {
    popup.panel = [el.style.backgroundColor, el.style.color];
    el.style.backgroundColor = funnelColourCss(background, "var(--lg-card)");
    if (panel) {
      el.setAttribute("data-lg-dyn-panel", panel);
      el.style.color = isFunnelTokenRole(panel) ? funnelColourCss(POPUP_PANEL_TEXT[panel]) : ownColourInk(panel) ?? el.style.color;
    }
  }
  el.hidden = false;
  section.lgPopupOpened = true;
  revealComponents(popup, engine.answers());
  document.body.style.overflow = "hidden";
  // The engine hides off-page sections even when repainting the same screen.
  // Keep the overlay visible after that synchronous pass. L7 relays its real leave on close.
  el.lgShow = () => {
    void Promise.resolve().then(() => {
      if (active === popup && isOpen()) el.hidden = false;
    });
  };
  runtime.c("screenEnter", index, section, el);
  runtime.emit("popup_shown", momentProps(popup));
  if (active === popup && isOpen()) {
    if (shape === "toast") popup.timer = window.setTimeout(() => close("timeout"), settings.toastSeconds * 1000);
    focusFirst(popup);
  }
  return true;
}

export function isOpen(): boolean {
  return active !== undefined && active.reason === undefined;
}

function momentProps({ section, rule, source }: Popup) {
  return { popup: section.section_public_id, ...(rule !== undefined && { rule }), source };
}

function converted(popup: Popup): void {
  if (popup.converted) return;
  popup.converted = true;
  runtime.emit("popup_converted", momentProps(popup));
}

function submission(popup: Popup, control: Element, picked?: string): "convert" | "skip" | "invalid" {
  const nodes = Array.from(popup.el.querySelectorAll("[data-lg-question],[data-lg-field]"))
    .filter(node => {
      const hidden = node.closest("[hidden]");
      return node.closest("[data-lg-question]") && (!hidden || hidden === popup.el);
    });
  const ids = new Set(nodes.map(node => node.getAttribute("data-lg-question")));
  // The dialog has already revealed these questions. Its synthetic off-page gate is
  // for navigation only. Keep the questions' normal required/format/count rules.
  const questions = popup.section.components.filter(part => ids.has(part.question_id))
    .map(part => ({ ...part, conditional: undefined }));
  if (!questions.length) return picked === undefined ? "convert" : "invalid";
  if (control.closest("[data-lg-section]") !== popup.el) return "invalid";
  const answers = engine!.answers();
  if (picked !== undefined) {
    const question = questions[0]!;
    const id = control.closest("[data-lg-question]")?.getAttribute("data-lg-question");
    const multiple = question.answer_type === "array" || question.props?.multiple === true;
    if (questions.length !== 1 || question.question_id !== id || multiple) return "invalid";
    const field = question.internal_field ?? control.closest("[data-lg-field]")?.getAttribute("data-lg-field");
    const saved = field ? answers[field] : undefined;
    // Multi-select taps edit an array. The visitor submits it with Continue.
    if (!isAnswered(saved) || Array.isArray(saved) || String(saved) !== picked) return "invalid";
  }
  const failures = validateSection(questions, answers, evaluateComponents(questions, answers).components);
  clearFieldErrors(popup.el);
  const marked = new Set<string>();
  for (const failure of failures) {
    if (marked.has(failure.internal_field)) continue;
    marked.add(failure.internal_field);
    const question = questions.find(part => part.question_id === failure.question_id)!;
    const message = runtime.c("formatText", failure.message, question) ?? failure.message;
    setFieldError(popup.el, failure.internal_field, message);
  }
  if (failures.length) return "invalid";
  if (picked !== undefined) return "convert";
  // An optional question can be skipped. Only a stored answer counts as a conversion.
  const fields = nodes.map(node => node.getAttribute("data-lg-field"));
  for (const question of questions) {
    if (question.internal_field) fields.push(question.internal_field);
    if (question.type === "NameFieldsGroup") fields.push(...(groupSubfields(question) ?? []));
  }
  return fields.some(field => field !== null && isAnswered(answers[field])) ? "convert" : "skip";
}

function submit(popup: Popup, control: Element, picked?: string): void {
  const result = submission(popup, control, picked);
  if (result === "invalid") return;
  if (result === "convert" && !control.closest("[data-lg-dyn-close]")) converted(popup);
  if (active === popup) close(picked === undefined ? "continue" : "answer");
}

// Bubble at the document, after the engine's root click delegate has stored the
// choice and broadcast the answer to the still-held visual (engine.ts:1505–1507).
function afterChoice(event: MouseEvent): void {
  const popup = active;
  const tap = popup?.choiceClick;
  if (!popup || !tap || tap.event !== event || !isOpen()) return;
  popup.choiceClick = undefined;
  submit(popup, tap.choice, tap.value);
}

function onClick(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const proceed = target.closest("[data-lg-continue],[data-lg-vgo]");
  if (proceed) {
    // The root also delegates Continue. This click belongs to the dialog, even during its exit animation.
    event.preventDefault();
    event.stopPropagation();
  }
  const popup = active;
  if (!popup || !isOpen()) return;
  if (target.closest("[data-lg-dyn-popup-x]")) return close("x");
  if (target.classList.contains("lg-dyn-popup-backdrop")) {
    if (popup.tapOutsideCloses) close("backdrop");
    return;
  }
  if (proceed) return submit(popup, target);
  if (target.closest("[data-lg-question]")) {
    const choice = target.closest("[data-lg-choice]");
    if (choice && choice.localName !== "option" && choice.closest("[data-lg-section]") === popup.el) {
      popup.choiceClick = { event, choice, value: choice.getAttribute("data-lg-choice")! };
    }
    return;
  }
  if (target.closest("button,a[href]") && !target.closest("[data-lg-dyn-close]")) converted(popup);
}

function finishClose(): void {
  const popup = active;
  if (!popup || popup.reason === undefined) return;
  window.clearTimeout(popup.timer);
  const { el, host, placeholder, section } = popup;
  if (!popup.leaveRelayed) {
    el.hidden = true;
    el.lgShow = popup.screenRelay;
    placeholder.parentNode?.replaceChild(el, placeholder);
    popup.leaveRelayed = true;
    runtime.c("screenLeave", popup.index, section);
    // A leave handler can open the next dialog and finish this cleanup synchronously.
    if (active !== popup) return;
  }
  active = undefined;
  popup.closeButton?.remove();
  for (const [node, hidden] of popup.visibility) node.hidden = hidden;
  el.style.borderRadius = popup.radius;
  el.style.boxShadow = popup.shadow;
  if (popup.panel) {
    el.removeAttribute("data-lg-dyn-panel");
    [el.style.backgroundColor, el.style.color] = popup.panel;
  }
  host.hidden = true;
  host.textContent = "";
  host.className = "lg-dyn-popup-host";
  document.body.style.overflow = popup.overflow;
  if (popup.focus instanceof HTMLElement) popup.focus.focus();
  // "Pop-up closed" is the visitor leaving without converting. A converted
  // pop-up still tells the page it has gone, outside the moment list.
  if (popup.converted) (runtime.emit as (name: string, props: object) => void)(POPUP_ENDED_EVENT, { ...momentProps(popup), reason: popup.reason });
  else runtime.emit("popup_closed", { ...momentProps(popup), reason: popup.reason });
  const below = under;
  under = undefined;
  if (below && !active) {
    active = below;
    close(popup.reason!);
  }
  if (popup.held || (popup.reason === "continue" && !below)) engine?.next();
}

export function close(reason: string): void {
  const popup = active;
  if (!popup) return;
  if (reason === "answer" || reason === "continue" || reason === "screen") popup.held = false;
  const starting = popup.reason === undefined;
  if (starting) {
    popup.reason = reason;
    window.clearTimeout(popup.timer);
    popup.host.removeAttribute("data-lg-dyn-popup-open");
    popup.host.classList.add("lg-dyn-popup-closing");
  }
  // On navigation the engine is about to toggle every section, including ours.
  // Restore it hidden now so its lgShow relay cannot deliver a second leave.
  if (reason === "screen" || reason === "replaced" || window.matchMedia?.(reducedMotion).matches) {
    finishClose();
  } else if (starting) {
    // CSSOM serializes the resolved animation duration in seconds.
    const duration = popup.exit?.durationMs ?? parseFloat(getComputedStyle(popup.closeTarget).animationDuration) * 1000;
    const panelMs = (Number.isFinite(duration) ? duration : closeMs) + (popup.exit?.delayMs ?? 0);
    const ms = Math.max(panelMs, popup.exit?.backdropMs ?? 0);
    if (popup.exit && !ms) finishClose();
    else popup.timer = window.setTimeout(finishClose, ms);
  }
}

export function closeFromAction(section?: string, countConversion?: boolean): void {
  const popup = active;
  if (!popup || !isOpen() || (section != null && section !== popup.section.section_public_id)) return;
  if (countConversion) converted(popup);
  if (active === popup) close("action");
}

export const popupHooks: Partial<LgDynHooks> = {
  boot,
  answer(key) {
    const popup = active;
    if (!popup || !isOpen()) return;
    // The engine broadcasts question_key first, then the actual field for unkeyed
    // questions (engine.ts:1507,1857). A range or address can own several rendered fields.
    const field = popup.el.querySelector(`[data-lg-question] [data-lg-field="${CSS.escape(key)}"]`);
    const fieldOwner = field?.closest("[data-lg-question]")?.getAttribute("data-lg-question");
    const matches = popup.section.components.some(part => {
      if ((part.question_key || part.internal_field) === key) {
        // Validation messages can reference a field. Only its question records answers.
        return popup.el.querySelector(`[data-lg-question="${CSS.escape(part.question_id)}"]`) !== null;
      }
      if (part.question_key) return false;
      return (fieldOwner != null && part.question_id === fieldOwner) ||
        (part.type === "NameFieldsGroup" && groupSubfields(part)?.includes(key));
    });
    if (matches) runtime.emit("popup_answered", momentProps(popup));
  },
  // Opening a dialog never inserts its section into the ordinary step walk.
  ruleValue: field => field === gateField ? false : undefined,
  beforeNext() {
    if (active && isOpen()) {
      active.held = true;
      return false;
    }
  },
  back() {
    if (isOpen()) {
      close("back");
      return true;
    }
  },
  screenLeave(index, section: PopupSection) {
    if (active?.screen === index && section.display_mode !== "popup") close("screen");
  },
};
