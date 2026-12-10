import { KEYS_6A } from "../../../../../public/leadgen/dynamic/keys/6a";
import { L3_CONTAINER_TYPES } from "../../../../../public/leadgen/dynamic/l3/options";
import { std } from "../../engine";
import type { ScalarBinding } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-scratch";
const values = `${entry}/content/values-from-answers`;

function scratchKey(id: string): ScalarBinding {
  const key = KEYS_6A.find(def => def.id === id);
  if (!key || key.record !== "part") throw new Error("Missing Scratch key " + id);
  return {
    kind: "scalar", owner: key.record, key: key.id, path: key.path, forTypes: L3_CONTAINER_TYPES,
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}
const savedAs = scratchKey("K6a-40");

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...std(entry),
    // dynamic/l3/container.ts:640–641 collects the writing on the cover. The revealed text belongs to its children.
    [`${entry}/content/text-on-the-cover`]: {
      kind: "scalar", owner: "part", path: "props.dyn.scratch.text", key: "existing:props.dyn.scratch.text",
      forTypes: L3_CONTAINER_TYPES, absentOption: "",
    },
    [values]: { kind: "widget", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
    // K6a-34 (dynamic/l3/options.ts L6a-26): absent = no check, the same as Parts I add. No seed: a new card has
    // no text or picture child yet, so Text or Picture would fail the check until one is added.
    [`${entry}/content/under-the-cover`]: {
      kind: "scalar", owner: "part", key: "K6a-34", path: "props.dyn.scratch.under_cover", forTypes: L3_CONTAINER_TYPES,
      absentOption: "Parts I add", valueMap: [
        { option: "Text", stored: "text" }, { option: "Picture", stored: "picture" }, { option: "Parts I add", stored: "parts_i_add" },
      ],
    },
    // The revealed copy is the card's first text part; the cover is a theme role or the first picture (widgets/scratch-content.ts).
    [`${entry}/content/hidden-text`]: {
      kind: "widget", widget: "scratch-content", owns: ["props.dyn.scratch.cover", "children"],
      covers: [`${entry}/content/hidden-text`, `${entry}/content/cover`], config: { cover: `${entry}/content/cover` },
    },
    // dynamic/l3/options.ts:1089–1092,1106–1117,1144–1148.
    [entry + "/style/cover-pattern"]: {
      ...scratchKey("K6a-36"), absentOption: "Plain", valueMap: [
        { option: "Stripes", stored: "stripes" }, { option: "Plain", stored: "plain" }, { option: "Sparkles", stored: "sparkles" },
      ],
    },
    [entry + "/style/how-it-opens"]: {
      ...scratchKey("K6a-35"), absentOption: "Scratch", valueMap: [
        { option: "Scratch", stored: "scratch" }, { option: "Tap to flip", stored: "tap_flip" }, { option: "Tap to open", stored: "tap_open" },
      ],
    },
    [entry + "/style/size"]: {
      ...scratchKey("K6a-37"), absentOption: "Full width", valueMap: [
        { option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Full width", stored: "full_width" },
      ],
    },
    [entry + "/animation/gift-appears"]: {
      ...scratchKey("K6a-39"), valueMap: [{ option: "Pops", stored: "pops" }, { option: "Fades in", stored: "fades" }],
    },
    // dynamic/l3/options.ts:1122–1131. The scratch_revealed answer name is locked on live sections.
    [entry + "/animation/opens-fully-when-scratched"]: {
      ...scratchKey("K6a-38"), number: { min: 10, max: 90, step: 1 },
    },
    [entry + "/action/saved-as"]: { ...savedAs, absentOption: "", lock: { fields: [savedAs.path], when: "live" } },
    // dynamic/l3/options.ts:873–879 accepts a theme role or the first child picture as the required cover.
    [`${entry}/style/cover-colour`]: {
      kind: "scalar", owner: "part", path: "props.dyn.scratch.cover", key: "existing:props.dyn.scratch.cover",
      forTypes: L3_CONTAINER_TYPES, colour: "theme-role",
    },
    // dynamic/l3/options.ts:891 accepts booleans. container.ts:564 shows the hint only for true, including on old records.
    [`${entry}/animation/show-a-hand-hint-until-the-first-touch`]: {
      kind: "scalar", owner: "part", path: "props.dyn.scratch.hint", key: "existing:props.dyn.scratch.hint",
      forTypes: L3_CONTAINER_TYPES,
    },
  },
  pendingReasons: {
    [`${entry}/content/advanced/saved-looks`]: "NEEDS: Studio actions to apply and save a Scratch card look.",
    [`${entry}/style/more-placement/height`]: "NEEDS: a placement editor that reads the custom height from dragging the edge.",
    [`${entry}/style/more-placement/side-by-side-with-the-next-part`]: "NEEDS: a placement action that puts both neighbouring parts in the same row.",
    [`${entry}/style/look-for-the-whole-funnel`]: "NEEDS: a Scratch card destination in FUNNEL_DEFAULT_TARGETS.",
    [`${entry}/animation/celebrate-on-reveal`]: "NEEDS: a stored Stars choice. The confetti field accepts only a boolean.",
    [`${entry}/action/when-revealed`]: "NEEDS: a multi-pick action editor. K6a-42 stores Continue, price list and go-to-screen in props.dyn.scratch.on_reveal (l3/options.ts:110,1166) while Open a pop-up stays props.dyn.scratch.popup, and the screen and price-list destinations need their pickers.",
    [`${entry}/action/price-list`]: "NEEDS: L6a-24 (K6a-42) and the selected funnel's price-list picker.",
    [`${entry}/action/pop-up`]: "NEEDS: the quote's pop-up picker from dynamic/l3/container.ts:515–553. It supplies section IDs for scratch.popup.",
    [`${entry}/action/events-it-sends`]: "NEEDS: a link to the selected quote's Event plan in its Connectors tab.",
  },
  typeMap: {
    // Add part creates this Stack (studio/add-part.ts:102). The concrete predicate also gives conformance
    // a valid starting cover when the live copy contains no Scratch cards.
    "Stack?props.dyn.scratch.cover=brand_primary": entry,
    ...Object.fromEntries(L3_CONTAINER_TYPES.map(type => [`${type}?props.dyn.scratch`, entry])),
  },
};
