import { L3_CONTAINER_TYPES } from "../../../../../public/leadgen/dynamic/l3/options";
import { std } from "../../engine";
import type { EntrySpecPart } from "./shared";

const entry = "part-scratch";
const values = `${entry}/content/values-from-answers`;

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
    [`${entry}/content/under-the-cover`]: "NEEDS: L6a-26 to validate K6a-34.",
    [`${entry}/content/hidden-text`]: "NEEDS: a child text editor. The revealed copy belongs to the container's text parts.",
    [`${entry}/content/cover`]: "NEEDS: a cover picker that keeps the current theme role and offers A picture when the container has an ImageBlock.",
    [`${entry}/content/advanced/saved-looks`]: "NEEDS: Studio actions to apply and save a Scratch card look.",
    [`${entry}/style/how-it-opens`]: "NEEDS: L6a-23 to validate K6a-35.",
    [`${entry}/style/cover-pattern`]: "NEEDS: L6a-22 to validate K6a-36.",
    [`${entry}/style/size`]: "NEEDS: L6a-26 to validate K6a-37.",
    [`${entry}/style/more-placement/height`]: "NEEDS: a placement editor that reads the custom height from dragging the edge.",
    [`${entry}/style/more-placement/side-by-side-with-the-next-part`]: "NEEDS: a placement action that puts both neighbouring parts in the same row.",
    [`${entry}/style/look-for-the-whole-funnel`]: "NEEDS: a Scratch card destination in FUNNEL_DEFAULT_TARGETS.",
    [`${entry}/animation/opens-fully-when-scratched`]: "NEEDS: L6a-25 to validate K6a-38.",
    [`${entry}/animation/celebrate-on-reveal`]: "NEEDS: a stored Stars choice. The confetti field accepts only a boolean.",
    [`${entry}/animation/gift-appears`]: "NEEDS: L6a-23 to validate K6a-39.",
    [`${entry}/action/when-revealed`]: "NEEDS: L6a-24 (K6a-42) and an action picker that keeps the destination with the action and handles the existing pop-up field.",
    [`${entry}/action/price-list`]: "NEEDS: L6a-24 (K6a-42) and the selected funnel's price-list picker.",
    [`${entry}/action/pop-up`]: "NEEDS: the quote's pop-up picker from dynamic/l3/container.ts:515–553. It supplies section IDs for scratch.popup.",
    [`${entry}/action/saved-as`]: "NEEDS: L6a-25 to validate K6a-40.",
    [`${entry}/action/events-it-sends`]: "NEEDS: a link to the selected quote's Event plan in its Connectors tab.",
  },
  typeMap: {
    // Add part creates this Stack (studio/add-part.ts:102). The concrete predicate also gives conformance
    // a valid starting cover when the live copy contains no Scratch cards.
    "Stack?props.dyn.scratch.cover=brand_primary": entry,
    ...Object.fromEntries(L3_CONTAINER_TYPES.map(type => [`${type}?props.dyn.scratch`, entry])),
  },
};
