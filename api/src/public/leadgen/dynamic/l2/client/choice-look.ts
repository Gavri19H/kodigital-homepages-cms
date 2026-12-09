import { CHOICE_SEL, SELECTED_CLASS } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { isChoiceType } from "../shared/answer-label";
import {
  ANSWER_BUTTONS, ANSWER_GAP, ANSWER_INDEX, ANSWER_MOTION_KEY, answerRevealCss, CHOICE_LOOK_KEY,
  choiceLookAttribute, choiceLookCss, PICK_PLAY, pickMotionCss, type AnswerMotion, type ChoiceLook,
} from "../shared/choice-look-css";

type Component = LgComponentConfig & {
  choices?: Array<{ value: unknown; subtitle?: unknown }>;
  dyn?: { [CHOICE_LOOK_KEY]?: ChoiceLook; [ANSWER_MOTION_KEY]?: AnswerMotion; tick_box?: unknown; limit?: { reveal?: "one_by_one"; gap_s?: number } };
};

// A card layout already draws its own subtitle box.
const OWN_SUBTITLE = ".lg-tscard-subtitle,.lg-card-subtitle,.lg-card-desc,.lg-l2-sub";

const motionParts = new Map<HTMLElement, string>();

function finishMotion(event: AnimationEvent): void {
  // Zoom ends on the image. A drawn tick can end on a child or a pseudo-element.
  if (event.animationName.startsWith("lg-l2-pick-") && event.target instanceof Element) {
    event.target.closest(`[${PICK_PLAY}]`)?.removeAttribute(PICK_PLAY);
  }
}

function decorateMotion(comp: Component, el: HTMLElement, motion: AnswerMotion): void {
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
