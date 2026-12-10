import type { ControlId } from "../../types";
import { questions } from "./reasons";

// M06 — After-answer destinations. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  "part-choice/action/wait-before-moving-on":
    "NEEDS: after_answer row support in the dynamic group adapter. After an answer already exposes this setting.",
  "part-choice/action/pop-up-to-open":
    "NEEDS: after_answer row support in the dynamic group adapter. After an answer already exposes this setting.",
  "part-choice/action/only-after-these-answers":
    "NEEDS: after_answer row support in the dynamic group adapter. After an answer already exposes this setting.",
  "part-choice/action/next-screen-per-answer":
    "NEEDS: K5a-11 destination picker for each saved answer value. After an answer already offers Go to a screen.",
  "part-picture-answers/action/wait-before-moving-on":
    "NEEDS: L1-G3-11 to connect this catalogue row to the after_answer editor and its answer or screen choices.",
  "part-picture-answers/action/pop-up-to-open":
    "NEEDS: L1-G3-11 to connect this catalogue row to the after_answer editor and its answer or screen choices.",
  "part-picture-answers/action/only-after-these-answers":
    "NEEDS: L1-G3-11 to connect this catalogue row to the after_answer editor and its answer or screen choices.",
  "part-picture-answers/action/next-screen-per-answer":
    "NEEDS: L1-G3-11 destination picker for K5a-11. The group already accepts saved answer-to-screen mappings.",
  "part-multi-select/action/pop-up-to-open":
    "NEEDS: L1-G3-11 to connect this catalogue row to the corresponding record-based field in the After an answer editor.",
  "part-multi-select/action/only-after-these-answers":
    "NEEDS: L1-G3-11 to connect this catalogue row to the corresponding record-based field in the After an answer editor.",
  "part-multi-select/action/then-go-to":
    "NEEDS: K5a-11 picker for a screen from this funnel. Multi-select stores one destination for Any answer under go_to.*.",
  "part-yes-no/action/wait-before-moving-on":
    "NEEDS: L1-G3-11. The after_answer editor collects this setting with its mode. Its separate catalogue row needs to forward edits to that editor.",
  "part-yes-no/action/pop-up-to-open":
    "NEEDS: L1-G3-11. The after_answer editor collects this setting with its mode. Its separate catalogue row needs to forward edits to that editor.",
  "part-yes-no/action/only-after-these-answers":
    "NEEDS: L1-G3-11. The after_answer editor collects this setting with its mode. Its separate catalogue row needs to forward edits to that editor.",
  "part-yes-no/action/next-screen-per-answer":
    "NEEDS: L1-G3-11 destination picker for K5a-11. It must map true and false to screen public IDs.",
  "part-dropdown/action/wait-before-moving-on":
    "NEEDS: after_answer widget support for forwarding this catalogue row to its editor inside After an answer.",
  "part-dropdown/action/pop-up-to-open":
    "NEEDS: after_answer widget support for forwarding this catalogue row to its editor inside After an answer.",
  "part-dropdown/action/only-after-these-answers":
    "NEEDS: after_answer widget support for forwarding this catalogue row to its editor inside After an answer.",
  "part-dropdown/action/next-screen-per-answer":
    "NEEDS: a K5a-11 destination picker for the question’s saved answer values and the funnel’s screens.",
  "part-number/action/then-go-to":
    "NEEDS: L1-G3-11 screen picker for the wildcard destination in K5a-11.",
  "part-slider/action/then-go-to":
    "NEEDS: a K5a-11 screen picker that stores the screen public ID at the wildcard in after_answer.go_to.",
  "part-date/action/then-go-to":
    "NEEDS: L1-G3-11 destination picker for K5a-11. The typed answer stores a screen public ID under the wildcard in after_answer.go_to.",
  "part-email/action/then-go-to":
    "NEEDS: L1-G3-11 screen picker for K5a-11. A typed answer stores the selected screen public ID under \"*\".",
  "part-phone/action/then-go-to":
    "NEEDS: L1-G3-11 destination picker",
  "part-name/action/then-go-to":
    "NEEDS: a funnel screen picker for K5a-11 that writes the chosen screen under go_to['*']. The after_answer editor only supplies the mode for a typed answer.",
  "part-address/action/then-go-to":
    "NEEDS: K5a-11 screen picker for the current funnel. The typed answer destination is after_answer.go_to[\"*\"].",
  "part-zip/action/then-go-to":
    "NEEDS: K5a-11 screen picker for the current funnel. A typed answer saves the selected screen ID under after_answer.go_to['*'].",
  "part-free-text/action/then-go-to":
    "NEEDS: a screen picker for the current funnel that writes the selected public ID to K5a-11 under the any-answer key (*).",
  "part-amount/action/then-go-to":
    "NEEDS: a screen picker for K5a-11 that lists the funnel's screens and edits the typed answer's wildcard destination.",
  "part-car/action/wait-before-moving-on":
    "NEEDS: L1-G3-11 to connect this row to the delay picker in After an answer.",
  "part-car/action/pop-up-to-open":
    "NEEDS: L1-G3-11 to connect this row to the saved pop-up picker in After an answer.",
  "part-car/action/only-after-these-answers":
    "NEEDS: vehicle answer IDs for the popup_for picker and validator. They currently read typed choices.",
  "part-car/action/next-screen-per-answer":
    "NEEDS: K5a-11 screen picker for vehicle answer IDs. Only the Any answer fallback validates without typed choices.",
  "part-tick-box/action/then-go-to":
    "NEEDS: K5a-11 screen picker for the current funnel's after_answer.go_to destination.",
  "part-question-group/action/then-go-to":
    "NEEDS: a funnel screen picker for K5a-11 that saves the screen public ID under after_answer.go_to['*'].",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-choice/action/wait-before-moving-on": questions,
  "part-choice/action/pop-up-to-open": questions,
  "part-choice/action/only-after-these-answers": questions,
  "part-choice/action/next-screen-per-answer": questions,
  "part-picture-answers/action/wait-before-moving-on": questions,
  "part-picture-answers/action/pop-up-to-open": questions,
  "part-picture-answers/action/only-after-these-answers": questions,
  "part-picture-answers/action/next-screen-per-answer": questions,
  "part-multi-select/action/pop-up-to-open": questions,
  "part-multi-select/action/only-after-these-answers": questions,
  "part-multi-select/action/then-go-to": questions,
  "part-yes-no/action/wait-before-moving-on": questions,
  "part-yes-no/action/pop-up-to-open": questions,
  "part-yes-no/action/only-after-these-answers": questions,
  "part-yes-no/action/next-screen-per-answer": questions,
  "part-dropdown/action/wait-before-moving-on": questions,
  "part-dropdown/action/pop-up-to-open": questions,
  "part-dropdown/action/only-after-these-answers": questions,
  "part-dropdown/action/next-screen-per-answer": questions,
  "part-number/action/then-go-to": questions,
  "part-slider/action/then-go-to": questions,
  "part-date/action/then-go-to": questions,
  "part-email/action/then-go-to": questions,
  "part-phone/action/then-go-to": questions,
  "part-name/action/then-go-to": questions,
  "part-address/action/then-go-to": questions,
  "part-zip/action/then-go-to": questions,
  "part-free-text/action/then-go-to": questions,
  "part-amount/action/then-go-to": questions,
  "part-car/action/wait-before-moving-on": questions,
  "part-car/action/pop-up-to-open": questions,
  "part-car/action/only-after-these-answers": questions,
  "part-car/action/next-screen-per-answer": questions,
  "part-tick-box/action/then-go-to": questions,
  "part-question-group/action/then-go-to": questions,
};
