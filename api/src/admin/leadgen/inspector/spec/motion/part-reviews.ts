import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { std } from "../../engine";
import type { WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";

const entry = "part-reviews";
const savedReviews = entry + "/content/saved-reviews";
// Conformance check 4 validates every existing: scalar on a registered component type. Until Reviews is registered
// (L7a-22) the shared scalars (width in its row, name in reports) stay pending; the other std forms bind now.
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) => binding.kind !== "scalar" ||
  (!binding.key.startsWith("existing:") && (!binding.forTypes || binding.forTypes.includes("Reviews")))));
const unregistered = "NEEDS: L7a-22 (Reviews type) so conformance can validate this shared field on a Reviews node.";

// K7a-58 (keys/7a.ts): the Reviews part stores its rows at props.reviews. Never retype the path.
const reviewsKey = KEYS_7A.find(def => def.id === "K7a-58");
if (!reviewsKey || reviewsKey.record !== "part-type:Reviews" || reviewsKey.path !== "props.reviews") {
  throw new Error("Expected K7a-58 at props.reviews on the Reviews part");
}
const library: ListConfig = { mode: "library", path: "props.reviews", partType: "Reviews" };

// L7a-22 (the Reviews DynComponentDef and its validator) is not merged in lane 4 or builder/integration:
// P/dynamic/reviews/index.ts is the wave-0 stub. Keys whose validator does not exist yet stay pending.
const reviews = "NEEDS: L7a-22 (Reviews type and validator)";

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    // KEYS.md saved-reviews-library: no new stored key. The list widget saves to and picks from the section library
    // through today's GET/POST /sections (router.ts); only a pick writes this part's props.reviews.
    [savedReviews]: {
      kind: "widget", owner: "part", widget: "list", covers: [savedReviews], owns: [reviewsKey.path], config: library,
    } satisfies WidgetBinding,
  },
  pendingReasons: {
    "part-reviews/style/more-style/width-in-its-row": unregistered,
    "part-reviews/action/name-in-reports": unregistered,
    "part-reviews/content/reviews": reviews + " to validate K7a-58 props.reviews rows; the list widget already has the Reviews row shape.",
    "part-reviews/content/each-review-also-has/fields": reviews + " to validate K7a-53 props.fields.",
    "part-reviews/content/show-at-most": reviews + " with a stored review count limit.",
    "part-reviews/content/order": reviews + " and L7a-23a to validate K7a-54 props.order.",
    "part-reviews/content/advanced/saved-looks": "NEEDS: Studio actions for applying and saving a Reviews look.",
    "part-reviews/style/layout": reviews + " and L7a-21 to validate K7a-59 props.layout.",
    "part-reviews/style/card": reviews + " and L7a-19 to validate K7a-60 props.card.",
    "part-reviews/style/more-style/name": reviews + " and L7a-21 to validate K7a-55 props.name_place.",
    "part-reviews/style/more-style/stars": reviews + " and L7a-23a to validate K7a-56 props.stars_shown.",
    "part-reviews/style/more-style/columns-on-desktop": reviews + " and L7a-19 to validate K7a-57 props.columns_desktop.",
    "part-reviews/style/more-style/long-text": reviews + " with a stored long-text setting (today's clamp group accepts TextBlock only).",
    "part-reviews/style/more-style/height": "NEEDS: a placement editor for the custom height measured by dragging the edge.",
    "part-reviews/style/more-style/side-by-side-with-the-next-part": "NEEDS: a Studio placement action to group the adjacent parts in the same row.",
    "part-reviews/style/more-style/pull-up-over-the-part-above": "NEEDS: a pull-up setting that the Reviews validator accepts. The existing group applies only to containers.",
    "part-reviews/style/corners": reviews + " accepting design_overrides.corners.",
    "part-reviews/style/look-for-the-whole-funnel": "NEEDS: a Reviews entry in FUNNEL_DEFAULT_TARGETS for the funnel look actions.",
    // dynamic/l3/options.ts L3_CONTAINER_TYPES: the show_as (slides) group accepts containers only.
    "part-reviews/animation/slides": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/seconds-per-slide": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/on-phones-visitors-can-swipe": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/more-motion/slides-move": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/more-motion/time-for-one-full-round-continuous-scroll": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/more-motion/slide-change": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/more-motion/slide-change-takes": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/more-motion/next-card-peeks-in": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/more-motion/wait-before-the-first-slide": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/more-motion/move-between-cards-with": reviews + " and a show_as group that accepts Reviews nodes (L6a-27).",
    "part-reviews/animation/more-motion/pause-while-touched": reviews + " and L6a-27 to validate K6a-24 props.dyn.show_as.pause_while_touched on Reviews.",
    "part-reviews/action/show-a-review-only-when": reviews + " to validate K7a-23 props.reviews[].conditional, and a Reviews row picker that calls populate with { row }.",
  },
  typeMap: { Reviews: entry },
};
