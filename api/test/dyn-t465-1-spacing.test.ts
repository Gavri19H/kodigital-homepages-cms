import { describe, it } from "vitest";
import { checkOf, measureArgs } from "../scripts/dyn-look/check7";
import { ROLES, lookKeyOffered } from "../src/public/leadgen/look/index";

describe("piece 1", () => {
  it("T465.1-20 P10:OM2-06 check 7 measures each offered space edge to edge or explains the exception", () => {
    const missing: string[] = [];
    for (const role of ROLES) {
      for (const side of ["above", "below"]) {
        const key = "place." + side;
        if (!lookKeyOffered(role.id, key)) continue;
        const args = measureArgs(role, [...checkOf(key)!.props]);
        const edge = "--x29-" + side;
        const targets = args.elements.filter(e => !e.pseudo && (!e.props || e.props.includes(edge)));
        if (args.props.includes(edge) && targets.length && targets.every(e => args.gaps || e.fixedEdge)) continue;
        // Check 7 X34. Track and label margins collapse outside the classic
        // row. The fixed-height track clips the fill's lower space.
        if (["progress_track", "progress_label", "progress_fill"].includes(role.id)) continue;
        missing.push(role.id + "." + key);
      }
    }
    if (missing.length) throw new Error("Requested check 7 spacing, got property only or no target for " +
      missing.join(", ") + ". Expected visible gaps or a reason for each role.");
  });
});
