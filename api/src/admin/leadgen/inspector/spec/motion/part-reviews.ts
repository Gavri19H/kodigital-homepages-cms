import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { KEYS_R6_P11 } from "../../../../../public/leadgen/dynamic/keys/r6-p11";
import { REVIEWS_DECK_COVERS, REVIEWS_DECK_ROW, REVIEWS_ROWS, REVIEWS_RULES } from "../../widgets/r6/p11-ids";
import { contentField, localColour } from "../content/fields";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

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

// R6-P11 storage (keys/r6-p11.ts), absent by default.
function p11Key(id: string, options: Pick<ScalarBinding, "valueMap" | "absentOption" | "number">): ScalarBinding {
  const key = KEYS_R6_P11.find(def => def.id === id);
  if (!key || key.record !== "part-type:Reviews") throw new Error("Missing Reviews key " + id);
  return { kind: "scalar", owner: "part", forTypes: ["Reviews"], key: key.id, path: key.path, ...options };
}

// K7a-53 (reviews/model.ts readFields): the picked fields in catalogue order. At least one stays picked: an empty pick
// has no stored mapping and writes nothing. Absent = today's Stars, Text and Name.
const FIELD_VALUES: readonly [string, string][] = [
  ["Stars", "stars"], ["Text", "text"], ["Name", "name"], ["Photo or letter", "photo_letter"], ["Date", "date"],
  ["Country", "country"], ["Verified tag", "verified_tag"],
];
const fieldPicks = Array.from({ length: (1 << FIELD_VALUES.length) - 1 }, (_, n) => {
  const picked = FIELD_VALUES.filter((_, bit) => (n + 1) & (1 << bit));
  return { option: picked.map(([label]) => label).join(" + "), stored: picked.map(([, value]) => value) };
});

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    [entry + "/style/more-style/star-colour"]: contentField("40", localColour),
    [entry + "/style/more-style/star-position"]: contentField("41", {
      absentOption: "Separate row", valueMap: [{ option: "Beside name", stored: "inline" }],
    }),
    [entry + "/style/more-style/star-style"]: contentField("42", {
      absentOption: "Boxed", valueMap: [{ option: "Unboxed", stored: "unboxed" }],
    }),
    // KEYS.md saved-reviews-library: no new stored key. The list widget saves to and picks from the section library
    // through today's GET/POST /sections (router.ts); only a pick writes this part's props.reviews.
    [savedReviews]: {
      kind: "widget", owner: "part", widget: "list", covers: [savedReviews], owns: [reviewsKey.path], config: library,
    } satisfies WidgetBinding,
    // dynamic/reviews/model.ts:133–152,164–171. The card reads these fields independently.
    [entry + "/content/order"]: reviewChoice("K7a-54", { "As listed": "as_listed", "Shuffled for each visitor": "shuffled" }),
    // A slide deck belongs to a Carousel only (r6-p11/index.ts): leaving Carousel also removes its stored deck.
    [entry + "/style/layout"]: {
      ...reviewChoice("K7a-59", { Stack: "stack", Carousel: "carousel", Grid: "grid" }, "Stack"),
      clears: { Stack: ["props.dyn.show_as"], Grid: ["props.dyn.show_as"] },
    },
    [REVIEWS_ROWS]: {
      kind: "widget", owner: "part", widget: "r6-p11-3", forTypes: ["Reviews"], covers: [REVIEWS_ROWS, REVIEWS_RULES],
      owns: [reviewsKey.path],
    } satisfies WidgetBinding,
    [entry + "/content/each-review-also-has/fields"]: {
      kind: "scalar", owner: "part", forTypes: ["Reviews"], key: "K7a-53", path: "props.fields", multi: true,
      absentOption: "Stars + Text + Name", valueMap: fieldPicks,
    },
    [entry + "/content/show-at-most"]: p11Key("KR6-P11-01", { absentOption: "", number: { min: 1, max: 50, step: 1 } }),
    [entry + "/style/more-style/long-text"]: p11Key("KR6-P11-02", {
      absentOption: "Shown in full", valueMap: [{ option: "Shortened with More", stored: "more" }],
    }),
    [entry + "/style/corners"]: p11Key("KR6-P11-03", {
      absentOption: "Funnel default",
      valueMap: [{ option: "Square", stored: "square" }, { option: "Rounded", stored: "rounded" }, { option: "Pill", stored: "pill" }],
    }),
    // l3/options.ts pull_up, extended to Reviews by r6-p11/index.ts; its serverAttrs draws the pull on the part.
    [entry + "/style/more-style/pull-up-over-the-part-above"]: {
      kind: "scalar", owner: "part", forTypes: ["Reviews"], key: "existing:props.dyn.pull_up.step", path: "props.dyn.pull_up.step",
      absentOption: "None", valueMap: [{ option: "Small", stored: "sm" }, { option: "Medium", stored: "md" }, { option: "Large", stored: "lg" }],
      // None removes the whole pull_up group (its validator refuses an empty group), as std/M05.ts does.
      clears: { None: ["props.dyn.pull_up"] },
    },
    [REVIEWS_DECK_ROW]: {
      kind: "widget", owner: "part", widget: "r6-p11", forTypes: ["Reviews"], covers: [REVIEWS_DECK_ROW, ...REVIEWS_DECK_COVERS],
      owns: ["props.dyn.show_as", "props.phone_swipe"],
    } satisfies WidgetBinding,
    [entry + "/style/card"]: reviewChoice("K7a-60", { Plain: "plain", Outline: "outline", Filled: "filled" }),
    [entry + "/style/more-style/name"]: reviewChoice("K7a-55", { "Under the text": "under_text", "Above, with photo": "above_photo" }),
    [entry + "/style/more-style/stars"]: reviewChoice("K7a-56", { Shown: true, Hidden: false }),
    [entry + "/style/more-style/columns-on-desktop"]: reviewChoice("K7a-57", { "1": 1, "2": 2, "3": 3 }),
  },
  pendingReasons: mechanismRows("part-reviews", {
  }, "INLINE"),
  typeMap: { Reviews: entry },
};
