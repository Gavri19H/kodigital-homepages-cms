import { describe, expect, it } from "vitest";
import { renderNumberRangeQuestion } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { declareElements, lookAttrs, lookCss } from "../src/public/leadgen/look/index";

describe("slider elements", () => {
  it("declares the track, fill and every handle drawn by the linear slider variants", () => {
    const elements = declareElements("part-slider").filter(el => el.role.startsWith("slider"));
    expect(elements).toEqual([
      { role: "slider", selector: ".lg-range-track" },
      { role: "slider_fill", selector: ".lg-range-fill" },
      { role: "slider_handle", selector: ".lg-range-handle" },
    ]);

    for (const [slider_type, handles] of Object.entries({ single: 1, stepper: 1, from_to: 2, dual_range: 2 })) {
      const html = renderNumberRangeQuestion({
        type: "NumberRangeQuestion", question_id: "range", props: { slider_type, step: 1 },
      }, getFunnelDesign());
      const classes = Array.from(html.matchAll(/class="([^"]+)"/g), match => match[1]!.split(/\s+/)).flat();
      for (const { role, selector } of elements) {
        expect(classes.filter(name => `.${name}` === selector), `${slider_type} ${role}`)
          .toHaveLength(role === "slider_handle" ? handles : 1);
      }
    }
  });

  it("targets each surface independently and emits no CSS or part attribute for an empty look", () => {
    const breakpoints = { desktopMin: "960px" };
    expect(lookCss(".scope", {
      slider: { "box.fill.colour": "#112233" },
      slider_fill: { "box.fill.colour": "#445566" },
      slider_handle: { "box.fill.colour": "#778899" },
    }, breakpoints)).toBe(
      ".scope .lg-range-track{background-color:#112233!important}" +
      ".scope .lg-range-fill{background-color:#445566!important}" +
      ".scope .lg-range-handle{background-color:#778899!important}",
    );

    const look = { slider: {}, slider_fill: {}, slider_handle: {} };
    expect(lookCss(".scope", look, breakpoints)).toBe("");
    expect(lookAttrs({ look })).toEqual({});
  });
});
