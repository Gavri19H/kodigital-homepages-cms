import { registerL2Admin } from "../../../../admin/leadgen/dynamic/l2";
import { registerDynOptionGroup, registerDynReadyVariable } from "../registry";
import { groups as media } from "./media";
import { groups as onlyThis } from "./only-this";
import { groups as afterAnswer } from "./after-answer";
import { groups as units } from "./units";
import { groups as hiddenTyping } from "./hidden-typing";
import { groups as tickBox } from "./tick-box";
import { groups as choiceLook } from "./choice-look";
import { ANSWER_LABEL_READY, groups as answerSets } from "./answer-sets";

export function register(): void {
  for (const group of [...media, ...onlyThis, ...afterAnswer, ...units, ...hiddenTyping, ...tickBox, ...choiceLook, ...answerSets]) {
    registerDynOptionGroup(group);
  }
  registerDynReadyVariable(ANSWER_LABEL_READY);
  registerL2Admin();
}
