import { CHOICE_SEL, QUESTION_SEL, SECTION_SEL, SELECTED_CLASS } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";
import { isChoiceType } from "../shared/answer-label";
import {
  ANSWER_BUTTONS, ANSWER_GAP, ANSWER_INDEX, ANSWER_MOTION_KEY, answerRevealCss, CHOICE_LOOK_KEY,
  choiceLookAttribute, choiceLookCss, dropdownWheelCss, listOpenCss, PHONE_MAX, PICK_PLAY, pickMotionCss, type AnswerMotion, type ChoiceLook,
} from "../shared/choice-look-css";

type Component = LgComponentConfig & {
  choices?: Array<{ value: unknown; subtitle?: unknown }>;
  dyn?: { [CHOICE_LOOK_KEY]?: ChoiceLook; [ANSWER_MOTION_KEY]?: AnswerMotion; tick_box?: unknown; limit?: { reveal?: "one_by_one"; gap_s?: number } };
};

// A card layout already draws its own subtitle box.
const OWN_SUBTITLE = ".lg-tscard-subtitle,.lg-card-subtitle,.lg-card-desc,.lg-l2-sub";

let wheelEngine: LgDynEngineApi | undefined;
let wheelId = 0;
const wheelParts = new WeakSet<HTMLElement>();

function mountWheel(comp: Component, host: HTMLElement, select: HTMLSelectElement): () => void {
  if (!document.getElementById("lg-dyn-l2-wheel")) {
    const sheet = document.createElement("style");
    sheet.setAttribute("id", "lg-dyn-l2-wheel");
    sheet.textContent = dropdownWheelCss();
    document.head.appendChild(sheet);
  }

  const wheel = document.createElement("span");
  wheel.className = "lg-l2-wheel";
  wheel.setAttribute("role", "listbox");
  wheel.setAttribute("tabindex", "0");
  wheel.setAttribute("aria-label", (typeof comp.props.label === "string" && comp.props.label.trim()) ||
    select.options[0]?.text || "Choose an option");
  if (comp.required) wheel.setAttribute("aria-required", "true");
  const hadFocus = document.activeElement === select;
  const tabIndex = select.getAttribute("tabindex");
  const ariaHidden = select.getAttribute("aria-hidden");
  // The plain preset sometimes has no field box. Use its usual box so
  // toggleHidden still finds the caption and helper, and hides the wheel too.
  const box = host === select && !select.closest(".lg-field-boxed") ? document.createElement("span") : null;
  if (box) {
    box.className = "lg-field-boxed";
    box.hidden = select.hidden;
    box.style.display = select.hidden ? "" : "block";
    select.before(box);
    box.appendChild(select);
  }
  // Inline after-answer messages are inserted immediately after the native field.
  select.before(wheel);
  const focusWheel = () => wheel.focus({ preventScroll: true });
  if (hadFocus) focusWheel();
  select.setAttribute("tabindex", "-1");
  select.setAttribute("aria-hidden", "true");
  select.addEventListener("focus", focusWheel);

  const id = "lg-wheel-" + ++wheelId + "-";
  let rows: HTMLElement[] = [];
  let alignedTop = 0;
  let scrolling = false;
  let timer: number | undefined;
  const selectedIndex = () => rows.findIndex(row => row.getAttribute("data-value") === select.value);
  const centeredTop = (row: HTMLElement) => row.offsetTop + (row.offsetHeight - wheel.clientHeight) / 2;

  function sync() {
    const selected = selectedIndex();
    rows.forEach((row, i) => row.setAttribute("aria-selected", String(i === selected)));
    const active = rows[Math.max(0, selected)];
    if (active) wheel.setAttribute("aria-activedescendant", active.id);
    else wheel.removeAttribute("aria-activedescendant");
    if (select.getAttribute("aria-invalid") === "true") wheel.setAttribute("aria-invalid", "true");
    else wheel.removeAttribute("aria-invalid");
    if (active && wheel.clientHeight) wheel.scrollTop = centeredTop(active);
    alignedTop = wheel.scrollTop;
    scrolling = false;
    window.clearTimeout(timer);
  }
  function rebuild() {
    wheel.textContent = "";
    rows = Array.from(select.options).filter(option => !option.disabled && !option.hidden).map((option, i) => {
      const row = document.createElement("span");
      row.setAttribute("id", id + i);
      row.setAttribute("role", "option");
      row.setAttribute("data-value", option.value);
      row.textContent = option.text;
      return wheel.appendChild(row);
    });
    sync();
  }
  function pick(row: Element | null | undefined) {
    const value = row?.getAttribute("data-value");
    if (value == null || select.disabled || host.closest("[hidden]")) return;
    if (value === select.value) return sync();
    select.value = value;
    // The engine listens to the native select at engine.ts:1273 and records it at engine.ts:1905.
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
  wheel.addEventListener("click", event => pick((event.target as Element).closest('[role="option"]')));
  wheel.addEventListener("keydown", event => {
    let i = selectedIndex();
    switch (event.key) {
      case "ArrowDown": i++; break;
      case "ArrowUp": i--; break;
      case "Home": i = 0; break;
      case "End": i = rows.length - 1; break;
      case "Enter": case " ": break;
      default: return;
    }
    event.preventDefault();
    pick(rows[Math.max(0, Math.min(i, rows.length - 1))]);
  });
  function settle() {
    if (!scrolling || !wheel.clientHeight || !rows.length) return;
    scrolling = false;
    const distance = (row: HTMLElement) => Math.abs(centeredTop(row) - wheel.scrollTop);
    pick(rows.reduce((nearest, row) => distance(row) < distance(nearest) ? row : nearest));
  }
  const hasScrollEnd = Reflect.has(wheel, "onscrollend");
  let touching = false;
  function settleAfterPause() {
    window.clearTimeout(timer);
    if (!touching) timer = window.setTimeout(settle, 150);
  }
  wheel.addEventListener("scroll", () => {
    // A restore, a search or a resize centres a row without picking an answer.
    if (!scrolling && Math.abs(wheel.scrollTop - alignedTop) < 1) return;
    scrolling = true;
    if (!hasScrollEnd) settleAfterPause();
  }, { passive: true });
  if (hasScrollEnd) wheel.addEventListener("scrollend", settle);
  else {
    // A pause with a finger still on the wheel can precede another swipe.
    const touch = (e: TouchEvent) => {
      touching = e.touches.length > 0;
      if (scrolling) settleAfterPause();
    };
    wheel.addEventListener("touchstart", touch, { passive: true });
    wheel.addEventListener("touchend", touch, { passive: true });
    wheel.addEventListener("touchcancel", touch, { passive: true });
  }
  select.addEventListener("change", sync);

  function restore(painted = false) {
    const saved = comp.internal_field ? wheelEngine?.answers()[comp.internal_field] : undefined;
    if (saved == null && !painted) return;
    const value = saved != null ? String(saved) : select.querySelector<HTMLOptionElement>("option[selected]")?.value ?? "";
    if (value !== select.value && Array.from(select.options).some(o => o.value === value)) select.value = value;
  }
  restore();
  rebuild();
  const observer = new MutationObserver(changes => {
    // On entry the engine paints the options (render.ts:128–134). Read its
    // current answer in case a newer native change preceded this delivery.
    if (changes.some(c => c.attributeName === "aria-checked")) restore(true);
    // lgSearch replaces the options after the placeholder (vehicle.ts:80–95).
    if (changes.some(c => c.type === "childList")) rebuild();
    else sync();
  });
  observer.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-checked", "aria-invalid"] });
  // Hidden sections have no row geometry until the visitor opens them.
  const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(sync);
  resize?.observe(wheel);
  return () => {
    const focused = document.activeElement === wheel;
    observer.disconnect();
    resize?.disconnect();
    window.clearTimeout(timer);
    select.removeEventListener("change", sync);
    select.removeEventListener("focus", focusWheel);
    wheel.remove();
    if (box) {
      while (box.firstChild) box.before(box.firstChild);
      box.remove();
    }
    if (tabIndex === null) select.removeAttribute("tabindex"); else select.setAttribute("tabindex", tabIndex);
    if (ariaHidden === null) select.removeAttribute("aria-hidden"); else select.setAttribute("aria-hidden", ariaHidden);
    if (focused) select.focus({ preventScroll: true });
  };
}

function decorateWheel(comp: Component, host: HTMLElement) {
  if ((comp.type !== "DropdownQuestion" && comp.type !== "SearchableDropdownQuestion") ||
      wheelParts.has(host) || host.hasAttribute("data-lg-vehicle")) return;
  const select = host.tagName === "SELECT" ? host as HTMLSelectElement : host.querySelector<HTMLSelectElement>("select[data-lg-input]");
  if (!select) return;
  host.setAttribute("data-l2-wheel", "");
  const phone = window.matchMedia?.(`(max-width:${PHONE_MAX})`);
  if (!phone || typeof MutationObserver === "undefined") return;
  wheelParts.add(host);
  let unmount: (() => void) | undefined;
  const update = () => {
    if (phone.matches) unmount ??= mountWheel(comp, host, select);
    else if (unmount) { unmount(); unmount = undefined; }
  };
  phone.addEventListener("change", update);
  update();
}

const motionParts = new Map<HTMLElement, string>();

function finishMotion(event: AnimationEvent): void {
  // Zoom ends on the image. A drawn tick can end on a child or a pseudo-element.
  if (event.animationName.startsWith("lg-l2-pick-") && event.target instanceof Element) {
    event.target.closest(`[${PICK_PLAY}]`)?.removeAttribute(PICK_PLAY);
  }
}

const watchedSections = new WeakSet<Element>();
const quietQuestions = new WeakSet<Element>();
const shakes = new WeakMap<HTMLElement, Animation>();

function shakeField(field: HTMLElement, preference: MediaQueryList): void {
  // The wheel precedes its input. Date and unit looks place their proxy after it.
  const wheel = field.previousElementSibling;
  const proxy = field.getAttribute("aria-hidden") === "true"
    ? (wheel?.classList.contains("lg-l2-wheel") ? wheel : field.nextElementSibling) : null;
  const target = proxy instanceof HTMLElement ? proxy : field.querySelector<HTMLElement>("[data-l2-tick]") ?? field;
  const style = getComputedStyle(target);
  // Both theme producers emit milliseconds (l5/theme-motion.ts and default-funnel/styles.ts).
  const duration = parseFloat(style.getPropertyValue("--lg-dyn-motion-ms") || style.getPropertyValue("--lg-transition-step"));
  if (!(duration > 0) || !target.animate) return;
  shakes.get(target)?.cancel();
  const animation = target.animate({ translate: ["0", "-.35rem", ".35rem", "-.2rem", ".2rem", "0"] },
    { duration, easing: "ease-in-out", composite: "add" });
  shakes.set(target, animation);
  const cancel = () => animation.cancel();
  preference.addEventListener("change", cancel, { once: true });
  animation.onfinish = animation.oncancel = () => preference.removeEventListener("change", cancel);
}

function watchWrongAnswers(el: HTMLElement): void {
  const section = el.closest(SECTION_SEL);
  if (!section || watchedSections.has(section)) return;
  const preference = window.matchMedia?.("(prefers-reduced-motion:no-preference)");
  if (!preference || typeof MutationObserver === "undefined") return;
  watchedSections.add(section);
  const observer = new MutationObserver(changes => {
    if (!preference.matches) return;
    // clearFieldErrors hides each slot; setFieldError and the must-tick report show it.
    // A batch can also contain a redundant hide, or more than one Continue.
    // The next record's old value is this record's new value.
    const hiddenAfter = new Map<Element, boolean>();
    for (let i = changes.length - 1; i >= 0; i--) {
      const change = changes[i]!;
      if (change.attributeName !== "hidden") continue;
      const slot = change.target as HTMLElement;
      const key = slot.getAttribute("data-lg-error-for");
      if (!key || slot.hidden) continue;
      const hidden = hiddenAfter.get(slot) ?? slot.hidden;
      hiddenAfter.set(slot, change.oldValue !== null);
      if (hidden || change.oldValue === null) continue;
      // A conditional ValidationError can also appear on an edit. Reporting
      // writes its message immediately before showing it (render.ts:283–284).
      const write = changes[i - 1];
      if (slot.hasAttribute("data-lg-node") && !(write?.target === slot && write.addedNodes.length)) continue;
      const id = CSS.escape(key);
      // A group-required error with no single internal field binds to the question ID.
      const field = section.querySelector<HTMLElement>(`[data-lg-field="${id}"]`) ??
        section.querySelector<HTMLElement>(`[data-lg-question="${id}"]`);
      if (!field?.closest('[data-l2-wrong="shake"]') || field.closest("[hidden]")) continue;
      const question = field.closest(QUESTION_SEL);
      if (question && quietQuestions.has(question)) continue;
      shakeField(field, preference);
    }
  });
  observer.observe(section, { subtree: true, attributes: true, attributeFilter: ["hidden"], attributeOldValue: true });
  section.querySelectorAll("[data-lg-error-for][data-lg-node]").forEach(slot => observer.observe(slot, { childList: true }));
}

function decorateMotion(comp: Component, el: HTMLElement, motion: AnswerMotion): void {
  if (motion.wrong === "shake") {
    el.setAttribute("data-l2-wrong", motion.wrong);
    watchWrongAnswers(el);
  } else if (motion.wrong === "none") {
    // An explicit None on a question overrides Shake on its enclosing question grid.
    quietQuestions.add(el);
  }
  if (motion.list_opens) {
    el.setAttribute("data-l2-list-opens", motion.list_opens);
    if (motion.list_opens !== "none" && !document.getElementById("lg-dyn-l2-list-open")) {
      const sheet = document.createElement("style");
      sheet.setAttribute("id", "lg-dyn-l2-list-open");
      sheet.textContent = listOpenCss();
      document.head.appendChild(sheet);
    }
  }
  if (motion.picked) el.setAttribute("data-l2-picked", motion.picked);
  if (motion.ticked) el.setAttribute("data-l2-ticked", motion.ticked);
  const effect = motion.picked ?? motion.ticked;
  const key = comp.question_key || comp.internal_field;
  if (!effect || effect === "none" || !key || motionParts.has(el)) return;
  motionParts.set(el, key);
  el.addEventListener("animationend", finishMotion);
  el.addEventListener("animationcancel", finishMotion);
  if (!document.getElementById("lg-dyn-l2-pick")) {
    const sheet = document.createElement("style");
    sheet.setAttribute("id", "lg-dyn-l2-pick");
    sheet.textContent = pickMotionCss();
    document.head.appendChild(sheet);
  }
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) { wheelEngine = api; },
  answer(key, value) {
    if (!motionParts.size) return;
    for (const [el, partKey] of motionParts) {
      if (partKey !== key || el.closest("[hidden]") || !el.closest("[data-lg-ready]")) continue;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) continue;
      // engine.ts calls answer before applySelectionClasses. The tick box records
      // through the same Yes/No buttons. Comparing the old state also handles
      // multi-select and clicks replayed immediately after hydration.
      const picked = (Array.isArray(value) ? value : [value]).map(String);
      const box = el.hasAttribute("data-l2-ticked");
      const buttons = box ? 'button[data-lg-choice="true"]' : "button" + CHOICE_SEL;
      el.querySelectorAll<HTMLElement>(buttons).forEach(button => {
        const target = box ? el.querySelector("[data-l2-tick]") : button;
        if (!picked.includes(button.getAttribute("data-lg-choice")!)) target?.removeAttribute(PICK_PLAY);
        else if (!button.classList.contains(SELECTED_CLASS)) target?.setAttribute(PICK_PLAY, "");
      });
    }
  },
  screenLeave(index) {
    // A screen can advance before the browser starts the animation.
    for (const el of motionParts.keys()) {
      if (el.closest("[data-lg-index]")?.getAttribute("data-lg-index") === String(index)) {
        el.querySelectorAll(`[${PICK_PLAY}]`).forEach(target => target.removeAttribute(PICK_PLAY));
      }
    }
  },
  decorateComponent(comp: Component, el) {
    const motion = comp.dyn?.[ANSWER_MOTION_KEY];
    if (motion) decorateMotion(comp, el, motion);
    const limit = comp.dyn?.limit;
    if (limit?.reveal === "one_by_one" && isChoiceType(comp.type)) {
      // Keep the base sheet shared with the script-free preview. As in media.ts,
      // extend the pack's sheet once, when a part actually uses the setting.
      const sheet = document.getElementById("lg-dyn-l2-choice");
      if (sheet?.textContent === css) sheet.textContent = css + answerRevealCss;
      el.querySelectorAll<HTMLElement>(ANSWER_BUTTONS).forEach((button, index) => {
        button.style.setProperty(ANSWER_INDEX, String(index));
      });
      el.style.setProperty(ANSWER_GAP, `${limit.gap_s ?? 0.4}s`);
      el.setAttribute("data-l2-motion", limit.reveal);
    }
    const look = comp.dyn?.[CHOICE_LOOK_KEY];
    if (!look) return;
    if (look.label) el.setAttribute("data-l2-label", look.label);
    if (look.phone_cols) el.setAttribute("data-l2-phone-cols", String(look.phone_cols));
    const layout = choiceLookAttribute(look);
    if (layout) el.setAttribute("data-l2-look", layout);
    if (look.dropdown_look === "scroll_wheel") decorateWheel(comp, el);
    if (look.order === "no_first" && comp.type === "TwoButtonYesNo" && comp.dyn?.tick_box === undefined) {
      el.setAttribute("data-l2-order", look.order);
      const first = el.querySelector("button[data-lg-choice]");
      const no = el.querySelector('button[data-lg-choice="false"]');
      if (first && no && first !== no) el.insertBefore(no, first);
    }
    if (!look.subtitles) return;
    el.setAttribute("data-l2-subtitles", "");
    const subtitles = new Map<string, string>();
    for (const choice of comp.choices ?? []) {
      if (typeof choice.subtitle === "string" && choice.subtitle.trim()) subtitles.set(String(choice.value), choice.subtitle);
    }
    el.querySelectorAll<HTMLElement>("[data-lg-choice]").forEach(button => {
      const text = subtitles.get(button.getAttribute("data-lg-choice")!);
      if (text === undefined || button.querySelector(OWN_SUBTITLE)) return;
      const line = document.createElement("span");
      line.className = "lg-l2-sub";
      line.textContent = text;
      button.appendChild(line);
    });
  },
};

export const css = choiceLookCss();
