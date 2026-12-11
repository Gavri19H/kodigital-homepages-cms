import { rememberAnswerOrder, sourceAnswers } from "./answer-order";
import type { LgDynRuntime } from "../../client/hooks";
import type { LgComponentConfig } from "../../../runtime/state";
import { answerArt, hiddenMediaCss, mediaRowAt, type AnswerMediaRow } from "./answers-css";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type AnswerComponent = LgComponentConfig & { dyn?: { hidden_answer_media?: { rows: AnswerMediaRow[] } } };
const style = document.createElement("style");
style.textContent = hiddenMediaCss;
document.head.appendChild(style);
rememberAnswerOrder("[data-p02-row-media]");
let variant = "";
window.__LG_DYN__.register("r6-p02-answers", {
  boot(engine) { variant = engine.config.funnel_variant_id; },
  decorateComponent(comp: AnswerComponent, el) {
    const settings = comp.dyn?.hidden_answer_media;
    if (!settings) return;
    const counts = new Map<string, number>();
    sourceAnswers(el, comp, variant).forEach(answer => {
      const row = mediaRowAt(settings.rows, answer.getAttribute("data-lg-choice")!, answer.getAttribute("data-analytics-id") ?? "", counts);
      answer.toggleAttribute("data-p02-media-hidden", !!row);
      const art = answer.querySelector("[data-p02-answer-art]");
      if (row?.media && !art) answer.insertAdjacentHTML("afterbegin", answerArt(row));
      if (!row?.media && art) art.remove();
    });
  },
});
