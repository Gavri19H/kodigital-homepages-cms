import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";

const entry = "part-reviews";
const savedReviews = entry + "/content/saved-reviews";
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) => binding.kind !== "scalar" ||
  !binding.forTypes || binding.forTypes.includes("Reviews")));

// K7a-58 (keys/7a.ts): the Reviews part stores its rows at props.reviews. Never retype the path.
const reviewsKey = KEYS_7A.find(def => def.id === "K7a-58");
if (!reviewsKey || reviewsKey.record !== "part-type:Reviews" || reviewsKey.path !== "props.reviews") {
  throw new Error("Expected K7a-58 at props.reviews on the Reviews part");
}
const library: ListConfig = { mode: "library", path: "props.reviews", partType: "Reviews" };

function reviewChoice(id: string, choices: Record<string, string | number | boolean>, absentOption?: string): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || key.record !== "part-type:Reviews") throw new Error("Missing Reviews key " + id);
  return { kind: "scalar", owner: "part", forTypes: ["Reviews"], key: key.id, path: key.path, absentOption,
    valueMap: Object.entries(choices).map(([option, stored]) => ({ option, stored })),
    ...(key.drawnStart !== undefined && { seed: "drawn" }) };
}

const deck = "NEEDS: L6a-27. dynamic/l3/options.ts:461 excludes Reviews from show_as.";

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    // KEYS.md saved-reviews-library: no new stored key. The list widget saves to and picks from the section library
    // through today's GET/POST /sections (router.ts); only a pick writes this part's props.reviews.
    [savedReviews]: {
      kind: "widget", owner: "part", widget: "list", covers: [savedReviews], owns: [reviewsKey.path], config: library,
    } satisfies WidgetBinding,
    // dynamic/reviews/model.ts:133–152,164–171. The card reads these fields independently.
    [entry + "/content/order"]: reviewChoice("K7a-54", { "As listed": "as_listed", "Shuffled for each visitor": "shuffled" }),
    [entry + "/style/layout"]: reviewChoice("K7a-59", { Stack: "stack", Carousel: "carousel", Grid: "grid" }, "Stack"),
    [entry + "/style/card"]: reviewChoice("K7a-60", { Plain: "plain", Outline: "outline", Filled: "filled" }),
    [entry + "/style/more-style/name"]: reviewChoice("K7a-55", { "Under the text": "under_text", "Above, with photo": "above_photo" }),
    [entry + "/style/more-style/stars"]: reviewChoice("K7a-56", { Shown: true, Hidden: false }),
    [entry + "/style/more-style/columns-on-desktop"]: reviewChoice("K7a-57", { "1": 1, "2": 2, "3": 3 }),
  },
  pendingReasons: {
    "part-reviews/content/reviews": "NEEDS: L1-G4-22. The row needs editors for its optional photo and verified flag alongside the stars, text and name (reviews/model.ts:91–113).",
    "part-reviews/content/each-review-also-has/fields": "NEEDS: a multi-pick that keeps at least one field selected (reviews/model.ts:50–65). K7a-53 declares an enum and the validator requires an array.",
    "part-reviews/content/show-at-most": "NEEDS: a Reviews display limit. reviews/model.ts:11 declares the part settings.",
    "part-reviews/content/advanced/saved-looks": "NEEDS: Studio actions for applying and saving a Reviews look.",
    "part-reviews/style/more-style/long-text": "NEEDS: a Reviews long-text setting. The clamp group accepts TextBlock.",
    "part-reviews/style/more-style/height": "NEEDS: a placement editor for the custom height measured by dragging the edge.",
    "part-reviews/style/more-style/side-by-side-with-the-next-part": "NEEDS: a Studio placement action to group the adjacent parts in the same row.",
    "part-reviews/style/more-style/pull-up-over-the-part-above": "NEEDS: a pull-up setting that the Reviews validator accepts. The existing group applies only to containers.",
    "part-reviews/style/corners": "NEEDS: a corner override applied to the review card. reviews/render.ts:7 sets its radius from the theme.",
    "part-reviews/style/look-for-the-whole-funnel": "NEEDS: a Reviews entry in FUNNEL_DEFAULT_TARGETS for the funnel look actions.",
    "part-reviews/animation/slides": deck,
    "part-reviews/animation/seconds-per-slide": deck,
    "part-reviews/animation/on-phones-visitors-can-swipe": deck,
    "part-reviews/animation/more-motion/slides-move": deck,
    "part-reviews/animation/more-motion/time-for-one-full-round-continuous-scroll": deck,
    "part-reviews/animation/more-motion/slide-change": deck,
    "part-reviews/animation/more-motion/slide-change-takes": deck,
    "part-reviews/animation/more-motion/next-card-peeks-in": deck,
    "part-reviews/animation/more-motion/wait-before-the-first-slide": deck,
    "part-reviews/animation/more-motion/move-between-cards-with": deck,
    "part-reviews/animation/more-motion/pause-while-touched": deck,
    "part-reviews/action/show-a-review-only-when": "NEEDS: K7a-23. reviews/model.ts:12,85–88 rejects conditional on a review.",
  },
  typeMap: { Reviews: entry },
};
