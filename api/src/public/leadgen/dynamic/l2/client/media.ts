import { CHOICE_SEL } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { mediaCss, mediaHtml, type PublicAnswerMedia } from "../shared/media-markup";
import { L2_KEYS } from "../shared/types";

type MediaComponent = LgComponentConfig & { dyn?: { [L2_KEYS.media]?: PublicAnswerMedia } };

export const hooks: Partial<LgDynHooks> = {
  decorateComponent(comp: MediaComponent, el) {
    const media = comp.dyn?.[L2_KEYS.media];
    if (!media) return;

    const buttons = el.querySelectorAll<HTMLElement>(CHOICE_SEL);
    const first = buttons[0];
    if (first && !el.style.getPropertyValue("--lg-l2-pad")) {
      const padding = getComputedStyle(first);
      el.style.setProperty("--lg-l2-pad", padding.paddingTop);
      el.style.setProperty("--lg-l2-side-pad", media.place === "right" ? padding.paddingRight : padding.paddingLeft);
    }
    el.setAttribute("data-l2-place", media.place);
    el.setAttribute("data-l2-size", media.size);
    el.toggleAttribute("data-l2-bleed", media.bleed === true);

    const { items } = media;
    if (!items) return;
    buttons.forEach(button => {
      const key = button.getAttribute("data-lg-choice")!;
      const item = Object.prototype.hasOwnProperty.call(items, key) && items[key];
      if (item && !button.querySelector(".lg-l2-media")) {
        button.insertAdjacentHTML(media.place === "right" ? "beforeend" : "afterbegin", mediaHtml(item, media.size));
      }
    });
  },
};

export const css = mediaCss();
