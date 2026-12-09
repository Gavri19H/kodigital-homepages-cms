import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { RATING_DEFAULTS } from "../../../../../public/leadgen/dynamic/l6/rating";
import { std } from "../../engine";
import type { EntrySpecPart } from "./shared";

const entry = "part-rating";
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Rating")));
const avatarValue = `${entry}/content/value`;
const values = `${entry}/content/values-from-answers`;
const countUp = KEYS_7A.find(key => key.id === "K7a-19");
if (!countUp || countUp.record !== "part") throw new Error("Missing Rating count-up key K7a-19");

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    // l6/rating.ts:57–60 validates numeric half stars; l6/rating-inspector.ts supplies the select choices.
    [`${entry}/content/stars`]: {
      kind: "scalar", owner: "part", forTypes: ["Rating"], key: "existing:props.stars", path: "props.stars",
      absentOption: String(RATING_DEFAULTS.stars), number: { min: 1, max: 5, step: 0.5 },
    },
    // l6/rating.ts:30–42 accepts exactly one avatar arm. The picker replaces that whole arm on an edit.
    [avatarValue]: {
      kind: "widget", widget: "dyn-group", covers: [avatarValue], owns: ["props.avatar"],
      config: { groupKey: "l6_rating" },
    },
    [values]: { kind: "widget", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
    // l3/options.ts:161–174 accepts {} to enable count-up and preserves authored timing options.
    [`${entry}/animation/score-counts-up`]: {
      kind: "scalar", owner: countUp.record, forTypes: ["Rating"], key: countUp.id, path: countUp.path,
      presence: { on: {} }, seed: "drawn",
    },
  },
  pendingReasons: {
    [`${entry}/content/score`]: "NEEDS: L7a-17 (K7a-42 score).",
    [`${entry}/content/line-under-the-stars`]: "NEEDS: L7a-17 (K7a-43 line under the stars).",
    [`${entry}/content/avatar-shows`]: "NEEDS: L7a-15 (K7a-51 picture) and an editor to switch between letter, variable and picture with the operator’s chosen value.",
    [`${entry}/content/store-badges`]: "NEEDS: L7a-18 (K7a-44) and L4-03b for store/score rows.",
    [`${entry}/content/advanced/saved-looks`]: "NEEDS: Studio actions to apply and save a Rating look.",
    [`${entry}/style/look`]: "NEEDS: L7a-16 and L7a-17 (K7a-46). Rating currently accepts Stars, Avatar and stars, and Avatar only.",
    [`${entry}/style/laurel-badge-text`]: "NEEDS: L7a-16 (K7a-45).",
    [`${entry}/style/star-colour`]: "NEEDS: a Rating theme-role option for “Pick a theme colour”. The stored colour accepts success and accent.",
    [`${entry}/style/size`]: "NEEDS: L7a-17 (K7a-47).",
    [`${entry}/style/alignment`]: "NEEDS: L7a-15 (K7a-48).",
    [`${entry}/style/card-around-it`]: "NEEDS: a Studio action to put the Rating inside a CardPanel and take it out.",
    [`${entry}/style/more-placement/height`]: "NEEDS: a placement editor for the custom height measured by dragging the edge.",
    [`${entry}/style/more-placement/side-by-side-with-the-next-part`]: "NEEDS: a placement action to put this part and its neighbour in the same row.",
    // l3/options.ts:12,567 restricts pull_up to containers.
    [`${entry}/style/more-placement/pull-up-over-the-part-above`]: "NEEDS: a pull-up setting that the Rating validator accepts. The existing group applies only to containers.",
    [`${entry}/style/look-for-the-whole-funnel`]: "NEEDS: a Rating destination in FUNNEL_DEFAULT_TARGETS for this funnel’s look.",
    [`${entry}/animation/stars-fill`]: "NEEDS: L7a-16 (K7a-49).",
    [`${entry}/animation/takes`]: "NEEDS: L7a-16 (K7a-50).",
    // l4/button-action.ts:45–52,116–123 validates the destination; l4/button-inspector.ts:489 targets ContinueButton.
    [`${entry}/action/on-tap`]: "NEEDS: a Rating button_action editor for Nothing, Open a pop-up and Open a link with its destination.",
  },
  typeMap: { Rating: entry },
};
