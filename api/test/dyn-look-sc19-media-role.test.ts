import { expect, it } from "vitest";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import { declareElements, roleById } from "../src/public/leadgen/look/roles";

const pictures = {
  "part-choice": [".lg-card-icon", ".lg-l2-media"],
  "part-multi-select": [".lg-l2-media"],
  "part-yes-no": [".lg-l2-media"],
  "part-tick-box": [".lg-l2-media"],
  "part-picture-answers": [".lg-card-img", ".lg-card-img-placeholder", ".lg-card-icon"],
};

it("declares each approved media wrapper once and retains the native answer pictures", () => {
  const role = roleById("answer_picture");
  expect(role).toMatchObject({ id: "answer_picture", label: "Answer picture", owner: "S2" });
  for (const [part, selectors] of Object.entries(pictures)) {
    const declared = declareElements(part).filter(el => el.role === "answer_picture");
    expect(declared, part).toEqual(selectors.map(selector => ({ role: "answer_picture", selector })));
  }
  expect(role?.elements).toHaveLength(Object.values(pictures).flat().length);
});

it("draws order, size and text on the media wrappers and native selectors in part scope", () => {
  const look = { answer_picture: {
    "place.order": "after", "size.width": "48px", "size.height": "32px", "text.size": 18,
  } };
  for (const [part, selectors] of Object.entries(pictures)) {
    const partScope = `[data-lg-look="${part}"]`;
    const css = lookCss(LOOK_SCOPE, look, { desktopMin: "900px" }, { partScope });
    for (const selector of selectors) {
      const target = `${LOOK_SCOPE} ${partScope} ${selector}`;
      const rule = css.split("}").find(block => block.includes(`${target}{`));
      expect(rule?.split("{")[1]?.split(";"), target).toEqual(expect.arrayContaining([
        "order:1!important", "width:48px!important", "height:32px!important", "font-size:18px!important",
      ]));
    }
  }
});
