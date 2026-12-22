// S2-T3 rule T-n (S0 condition 2 on CR-S2-24): a theme step name (spacing xs..xxl, corners sm..full) is turned into the
// theme's own value inside lookCss only, the one drawing function (var(--lg-space-<step>) / var(--lg-radius-<step>), by
// the key's own rule: the two scales share sm, md, lg and xl). Every other consumer (validateLook, effectiveLook, the
// panel) keeps the stored step name. Planted: a sheet that writes a step unresolved, or a step read as a number.
import { describe, expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { LOOK_SCOPE, LOOK_SHAPE, effectiveLook, lookCss, validateLook } from "../src/public/leadgen/look/index";
import { RADIUS_STEPS, SPACE_STEPS } from "../src/public/leadgen/look/shape";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";

const BP = { desktopMin: "768px" };
const stepKeys = (form: string) => Object.entries(LOOK_SHAPE.values)
  .filter(([, spec]) => typeof spec === "object" && (spec.oneOf ?? []).includes(form as never)).map(([key]) => key);
const SPACE_KEYS = stepKeys("space_step"), RADIUS_KEYS = stepKeys("radius_step");

/** The step problems of a drawn sheet: a step name written as a value, or a step read as a number. */
function sheetProblems(css: string): string[] {
  const steps = [...new Set([...SPACE_STEPS, ...RADIUS_STEPS])].join("|");
  return [
    ...[...css.matchAll(new RegExp(`:(?:${steps})(?=[;}!])`, "g"))].map(m => `unresolved step ${m[0]}`),
    ...(css.includes("NaN") ? ["a step read as a number (NaN)"] : []),
  ];
}

describe("steps resolve to px only inside lookCss", () => {
  it("the shape's step keys: spacing on padding and above/below, corners on box.corners.all", () => {
    expect(SPACE_KEYS).toEqual(["box.pad.top", "box.pad.right", "box.pad.bottom", "box.pad.left", "size.height", "place.above", "place.below", "place.gap"]);
    expect(RADIUS_KEYS).toEqual(["box.corners.all"]);
  });

  it("lookCss draws every step as the theme's own variable of its key's scale; a number still draws as px", () => {
    for (const step of SPACE_STEPS) for (const key of SPACE_KEYS) {
      const css = lookCss(LOOK_SCOPE, { answer_card: { [key]: step } }, BP);
      expect(css, `${key} ${step}`).toContain(`var(--lg-space-${step})`);
      expect(sheetProblems(css), `${key} ${step}`).toEqual([]);
    }
    for (const step of RADIUS_STEPS) {
      const css = lookCss(LOOK_SCOPE, { answer_card: { "box.corners.all": step } }, BP);
      expect(css, step).toContain(`border-radius:var(--lg-radius-${step})`);
      expect(css, step).not.toContain("--lg-space-");
      expect(sheetProblems(css), step).toEqual([]);
    }
    expect(lookCss(LOOK_SCOPE, { answer_card: { "box.pad.top": 12, "box.corners.all": 8 } }, BP))
      .toMatch(/padding-top:12px.*border-radius:8px|border-radius:8px.*padding-top:12px/);
  });

  it("no other consumer gets the resolved value: validateLook, effectiveLook and the panel keep the step name", () => {
    const looks = { answer_card: { "box.pad.top": "md", "box.corners.all": "full" } };
    expect(validateLook(looks, "theme")).toEqual([]);
    expect(effectiveLook("answer_card", { savedTheme: looks, rows: MAP_ROWS })).toMatchObject({ "box.pad.top": "md", "box.corners.all": "full" });
    const control = (key: string) => lookPanelRole("answer_card").tabs.flatMap(t => t.keys).find(k => k.key === key)!.control;
    expect(JSON.stringify(control("box.pad.top"))).not.toContain("var(");
    expect(JSON.stringify(control("box.corners.all"))).not.toContain("var(");
  });

  it("planted: a sheet with a step written unresolved, or read as a number, is reported", () => {
    expect(sheetProblems(".x{padding-top:md}")).toEqual(["unresolved step :md"]);
    expect(sheetProblems(".x{border-radius:NaNpx}")).toEqual(["a step read as a number (NaN)"]);
  });
});
