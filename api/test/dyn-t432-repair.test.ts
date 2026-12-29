import { expect, it } from "vitest";
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { lookCss, partLookSheet } from "../src/public/leadgen/look/css";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { themeShapeLengths } from "../src/public/leadgen/designs/theme";
import { widthConflict } from "../src/public/leadgen/look/width";
import { lookPanelStyles } from "../src/admin/leadgen/look-panel/style";
const bp = { desktopMin: "768px" };

it("20 compares each draft press with the saved widths at that breakpoint", () => {
  const width = {"size.width":"300px"}, max = {"size.max_width":200}, pair = {...width,...max};
  for (const [first, second] of [[width,max],[max,width]] as const) {
    expect(widthConflict({}, first, second)).toBe("Choose either Width or Maximum width, not both.");
    expect(widthConflict(first, first, second)).toBe("");
    expect(widthConflict(pair, pair, second)).toBe("");
  }
  expect(widthConflict({}, {}, pair)).toBeTruthy();
  expect(widthConflict({}, width, {"size.max_width@desktop":200})).toBe("");
  expect(widthConflict({}, pair, {"size.width":null})).toBe("");
});
it("20 keeps Save and a wrapping error in one sticky footer", () => {
  expect(lookPanelStyles).toMatch(/\[data-look-footer\][^{]*\{[^}]*position: sticky/);
});
it("25 centres a fixed Date inside the clear wrapper by default", () => {
  for (const width of ["300px","384px","480px"]) {
    const node = {type:"DateQuestion",props:{dyn:{input_look:{clear_button_box:true}},},look:{input:{"size.width":width}}};
    expect(partLookSheet(".page", node, bp)).toMatch(/l1-date-box[^{]+\{margin-inline:auto/);
  }
});

const id = "part-defaults/shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px";
it("21-22 draws the generated exact shape radius unless button defaults take precedence", () => {
  const row = generate(true).rows.find(r => r.control === id)!;
  expect(row.with).toHaveLength(1);
  for (const radius_px of [0,13,48]) {
    const shape = {radius_px};
    const old = themeShapeLengths(shape,getFunnelDesign()).radius;
    for (const own of [{},{dyn:{button_defaults:{radius:"lg"}}},{button_defaults:{radius_px:22}}]) {
      const theme = {...own,dyn:{...own.dyn,shape}};
      for (const role of ["button","input","answer_card","info_card","picture"]) {
        const look = effectiveLook(role,{old:{funnel:{theme}},rows:[row]});
        if(role === "button" && Object.keys(own).length) expect(look["box.corners.all"]).toBeUndefined();
        else expect(lookCss(".page",{[role]:look},bp),role).toContain("border-radius:"+old);
      }
    }
  }
  expect(MAP_ROWS.find(r => r.control === id)).toEqual(row);
});
