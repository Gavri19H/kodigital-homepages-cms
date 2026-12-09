import { registerDynLibraryTile } from "../../../../admin/leadgen/dynamic/slots";
import { registerDynComponent, type DynComponentDef } from "../registry";
import { partRule } from "../shared/part-rule";
import { readValueRef, storedProps } from "./model";
import { renderHighlight } from "./render";

const bigNumber: DynComponentDef = {
  lane: "highlight",
  type: "BigNumber",
  catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
  packs: ["highlight"],
  validate(node) {
    if (readValueRef(storedProps(node).number)) return [];
    return [{
      path: "number", code: "invalid_highlight_number",
      message: "Enter a number or pick a value from the list. You can also choose a format for a picked value.",
    }];
  },
  project(node) {
    const number = readValueRef(storedProps(node).number);
    return { props: number ? { number } : {}, ...partRule(node) };
  },
  renderServer: renderHighlight,
};

export function register(): void {
  registerDynComponent(bigNumber);
  registerDynLibraryTile({
    lane: "highlight",
    dataName: "stat number big figure count up count-up counter percent fact metric highlight stat panel tiles figures age current goal metabolism",
    label: "Highlight",
    defaultType: bigNumber.type,
    svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 4 7 20m10-16-3 16M5 9h15M4 15h15"/></svg>',
    defaultProps: { number: { num: 150 } },
  });
}
