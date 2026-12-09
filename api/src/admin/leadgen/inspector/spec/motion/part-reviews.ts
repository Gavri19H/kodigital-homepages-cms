import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import type { WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";

const entry = "part-reviews";
const savedReviews = entry + "/content/saved-reviews";

// K7a-58 (keys/7a.ts): the Reviews part stores its rows at props.reviews. Never retype the path.
const reviewsKey = KEYS_7A.find(def => def.id === "K7a-58");
if (!reviewsKey || reviewsKey.record !== "part-type:Reviews" || reviewsKey.path !== "props.reviews") {
  throw new Error("Expected K7a-58 at props.reviews on the Reviews part");
}
const library: ListConfig = { mode: "library", path: "props.reviews", partType: "Reviews" };

export const part: EntrySpecPart = {
  entry,
  bindings: {
    // KEYS.md saved-reviews-library: no new stored key. The list widget saves to and picks from the section library
    // through today's GET/POST /sections (router.ts); only a pick writes this part's props.reviews.
    [savedReviews]: {
      kind: "widget", owner: "part", widget: "list", covers: [savedReviews], owns: [reviewsKey.path], config: library,
    } satisfies WidgetBinding,
  },
  pendingReasons: {},
  typeMap: { Reviews: entry },
};
