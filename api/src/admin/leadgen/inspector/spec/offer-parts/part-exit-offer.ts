import type { Binding, ControlId } from "../../types";
import { FUNNEL_TOKEN_ROLE_LABELS } from "../../../../../public/leadgen/designs/theme";
import { popupPanels } from "../../../../../public/leadgen/dynamic/l7/popups-model";
import { allControlsOf } from "../../engine";
import { exitOffer, exitAction, onScreens, opensWhen, onlyWhen } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = exitOffer;

const exitContent = exitOffer + "/content/";
const exitStyle = exitOffer + "/style/";
const popupOwner = "quote-area:popups";

// openPopupRule resolves the rule id AND section id, then passes its row to the binder.
export const bindings: Record<string, Binding> = {
  [opensWhen]: {
    kind: "widget", widget: "rules", owner: popupOwner, covers: [opensWhen, onlyWhen],
    owns: ["rules.$row.trigger", "rules.$row.show_when"], config: { use: "popup-rule" },
  },
  [onScreens]: {
    kind: "widget", widget: "list", owner: popupOwner, covers: [onScreens], owns: ["rules.$row.where"],
    config: { mode: "values", path: "rules.$row.where" },
  },
  [exitAction + "never-right-after-another-pop-up-was-declined"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.exit.never_right_after", key: "K9a-28",
  },
  [exitStyle + "shape"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.shape", key: "existing:rules[].shape",
    absentOption: "Theme pop-up frame", valueMap: [
      { option: "Card over dimmed page", stored: "card" }, { option: "Sheet from bottom", stored: "sheet" },
      { option: "Full screen", stored: "full" }, { option: "Sheet on phones, card on desktop", stored: "sheet_card" },
      { option: "Small toast", stored: "toast" },
    ],
  },
  [exitStyle + "panel-colour"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.panel", key: "existing:rules[].panel",
    colour: "theme-role", absentOption: "Theme: Cards and pop-ups",
    valueMap: popupPanels.map(role => ({ option: FUNNEL_TOKEN_ROLE_LABELS[role], stored: role })),
  },
  [exitAction + "how-often"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.once", key: "existing:rules[].once",
    absentOption: "Once per visitor", valueMap: [
      { option: "Once per visitor", stored: true }, { option: "Once per screen visit", stored: "screen_visit" },
      { option: "Every time", stored: false },
    ],
  },
};

const reasons: Record<ControlId, string> = {};
const exitChild = "NEEDS: the selected pop-up section’s component in the Exit offer view. Studio opens the quote-area:popups rule row.";
Object.assign(reasons, {
  [exitContent + "small-line-on-top"]: exitChild + " The top text part holds this line.",
  [exitContent + "headline"]: exitChild + " The headline part holds its copy.",
  [exitContent + "when-an-answer-is-empty-show"]: exitChild + " K5b-38 is on the headline’s variable span.",
  [exitContent + "show-the-old-and-new-price-of-the-picked-plan"]: exitChild + " K9a-26 belongs to the Checkout node.",
  [exitContent + "claim-button"]: exitChild + " The claim button holds its label.",
  [exitContent + "decline-text"]: exitChild + " The decline button holds its label.",
  [exitContent + "price-list-claim-applies"]: exitChild + " The claim button holds the price_list action.",
  [exitContent + "offers-in-the-split-without-this-price-list"]: "NEEDS: the claim button’s list and the Checkout source to select the matching L10-20 price list gaps.",
  [exitStyle + "decline-as"]: exitChild + " K9a-27 belongs to the decline button’s button_look group.",
  [exitOffer + "/animation/how-it-appears"]: "NEEDS: a per-rule entrance setting for the pop-up. The section’s child motion belongs to each child.",
  [exitOffer + "/animation/new-price"]: exitChild + " K9a-24 belongs to the Checkout node.",
  [exitOffer + "/animation/how-it-leaves"]: "NEEDS: a per-rule exit animation setting accepted by the pop-ups validator.",
  [exitAction + "claim-does"]: exitChild + " The claim button owns its button_action.",
  [exitAction + "decline-does"]: exitChild + " The decline button owns its button_action.",
  [exitAction + "show-when"]: exitChild + " The component owns its conditional. Only when edits the rule’s show_when.",
  [exitAction + "name-in-reports"]: "NEEDS: an editable reporting name for the pop-up. Its rule ID identifies the saved rule.",
});
for (const id of allControlsOf([exitOffer])) {
  if (id.startsWith(exitContent + "advanced/") || id.startsWith(exitStyle + "more-placement/") || id === exitStyle + "look-for-the-whole-funnel") {
    reasons[id] = exitChild + " This part control needs the component whose identity, data or look it edits.";
  }
}

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, reasons, "INLINE");
