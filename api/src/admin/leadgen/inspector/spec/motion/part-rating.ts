import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { RATING_DEFAULTS } from "../../../../../public/leadgen/dynamic/l6/rating";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";

const entry = "part-rating";
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Rating")));
const avatarValue = `${entry}/content/value`;
const values = `${entry}/content/values-from-answers`;
const badges = `${entry}/content/store-badges`;
// K7a-44, l6/rating.ts:14–18,51–72: one or two rows { store: app_store | google_play, score: 1–8 characters }, each
// store once. Rows keep their order; the drawn add caption is "+ Add badge".
const badgesKey = KEYS_7A.find(key => key.id === "K7a-44");
if (!badgesKey || badgesKey.record !== "part-type:Rating") throw new Error("Missing Rating store badges key K7a-44");
const badgesConfig = {
  mode: "values", path: "props.store_badges", min: 1, max: 2,
  row: { fields: [
    { key: "store", label: "Store", kind: "choice", options: [
      { label: "App Store", stored: "app_store" }, { label: "Google Play", stored: "google_play" },
    ] },
    { key: "score", label: "Score", kind: "text" },
  ] },
} as const satisfies ListConfig;
if (badgesKey.path !== badgesConfig.path) throw new Error("K7a-44 moved from " + badgesConfig.path);
const countUp = KEYS_7A.find(key => key.id === "K7a-19");
if (!countUp || countUp.record !== "part") throw new Error("Missing Rating count-up key K7a-19");

function ratingKey(id: string): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || key.record !== "part-type:Rating") throw new Error("Missing Rating key " + id);
  return { kind: "scalar", owner: "part", forTypes: ["Rating"], key: key.id, path: key.path,
    ...(key.drawnStart !== undefined && { seed: "drawn" }) };
}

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
    [badges]: {
      kind: "widget", owner: "part", widget: "list", covers: [badges], owns: [badgesConfig.path], config: badgesConfig,
    } satisfies WidgetBinding,
    // dynamic/l6/rating.ts:133–135,141–143,169–171.
    [entry + "/content/score"]: { ...ratingKey("K7a-42"), absentOption: "" },
    [entry + "/content/line-under-the-stars"]: { ...ratingKey("K7a-43"), absentOption: "" },
    [entry + "/style/laurel-badge-text"]: { ...ratingKey("K7a-45"), absentOption: "" },
    // R5-H, K7a-46, l6/rating.ts:11,23,35,124–128: props.show takes the six looks; absent draws "stars". The two
    // avatar looks also need props.avatar (l6/rating.ts:153–157) and this editor has no avatar source picker yet
    // (L1-G4-21), so they read back by name but cannot be picked here.
    [entry + "/style/look"]: {
      ...ratingKey("K7a-46"), absentOption: "Stars", valueMap: [
        { option: "Stars", stored: "stars" }, { option: "Avatar and stars", stored: "stars_avatar" },
        { option: "Avatar only", stored: "avatar" }, { option: "Big score", stored: "big_score" },
        { option: "Laurel badge", stored: "laurel" }, { option: "Store badges", stored: "store_badges" },
      ],
      unavailable: ["Avatar and stars", "Avatar only"],
    },
    // R5-H, l6/rating.ts:10,22,35,119–122: props.colour takes the theme's success or accent role; absent draws success.
    // "Pick a theme colour" has no storage (the validator accepts only these two roles).
    [entry + "/style/star-colour"]: {
      kind: "scalar", owner: "part", forTypes: ["Rating"], key: "existing:props.colour", path: "props.colour",
      absentOption: "Theme success", valueMap: [
        { option: "Theme success", stored: "success" }, { option: "Theme accent", stored: "accent" },
      ],
      unavailable: ["Pick a theme colour"],
    },
    // dynamic/l6/rating.ts:145–151.
    [entry + "/style/size"]: {
      ...ratingKey("K7a-47"), absentOption: "Medium", valueMap: [
        { option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
      ],
    },
    [entry + "/style/alignment"]: {
      ...ratingKey("K7a-48"), absentOption: "Left", valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "centre" }],
    },
    // dynamic/l6/rating.ts:159–167.
    [entry + "/animation/stars-fill"]: {
      ...ratingKey("K7a-49"), valueMap: [{ option: "One by one", stored: "one_by_one" }, { option: "At once", stored: "at_once" }],
    },
    [entry + "/animation/takes"]: { ...ratingKey("K7a-50"), number: { min: 0.2, max: 60, step: 0.1 } },
    // l3/options.ts:161–174 accepts {} to enable count-up and preserves authored timing options.
    [`${entry}/animation/score-counts-up`]: {
      kind: "scalar", owner: countUp.record, forTypes: ["Rating"], key: countUp.id, path: countUp.path,
      presence: { on: {} }, seed: "drawn",
    },
  },
  pendingReasons: {
    [`${entry}/content/avatar-shows`]: "NEEDS: L1-G4-21. K7a-51 requires a picked picture, letter or variable when switching the avatar source.",
    [`${entry}/content/advanced/saved-looks`]: "NEEDS: Studio actions to apply and save a Rating look.",
    [`${entry}/style/card-around-it`]: "NEEDS: a Studio action to put the Rating inside a CardPanel and take it out.",
    [`${entry}/style/more-placement/height`]: "NEEDS: a placement editor for the custom height measured by dragging the edge.",
    [`${entry}/style/more-placement/side-by-side-with-the-next-part`]: "NEEDS: a placement action to put this part and its neighbour in the same row.",
    // l3/options.ts:12,567 restricts pull_up to containers.
    [`${entry}/style/more-placement/pull-up-over-the-part-above`]: "NEEDS: a pull-up setting that the Rating validator accepts. The existing group applies only to containers.",
    [`${entry}/style/look-for-the-whole-funnel`]: "NEEDS: a Rating destination in FUNNEL_DEFAULT_TARGETS for this funnel’s look.",
    // l4/button-action.ts:45–52,116–123 validates the destination; l4/button-inspector.ts:489 targets ContinueButton.
    [`${entry}/action/on-tap`]: "NEEDS: a Rating button_action editor for Nothing, Open a pop-up and Open a link with its destination.",
  },
  typeMap: { Rating: entry },
};
