import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { isChoiceType } from "../shared/answer-label";
import {
  ANSWER_BUTTONS, ANSWER_GAP, ANSWER_INDEX, answerRevealCss, CHOICE_LOOK_KEY,
  choiceLookAttribute, choiceLookCss, type ChoiceLook,
} from "../shared/choice-look-css";

type Component = LgComponentConfig & {
  choices?: Array<{ value: unknown; subtitle?: unknown }>;
  dyn?: { [CHOICE_LOOK_KEY]?: ChoiceLook; tick_box?: unknown; limit?: { reveal?: "one_by_one"; gap_s?: number } };
};

// A card layout already draws its own subtitle box.
const OWN_SUBTITLE = ".lg-tscard-subtitle,.lg-card-subtitle,.lg-card-desc,.lg-l2-sub";

export const hooks: Partial<LgDynHooks> = {
  decorateComponent(comp: Component, el) {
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
