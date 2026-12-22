import { describe, expect, it } from "vitest";
import { declareElements, lookCss, roleById } from "../src/public/leadgen/look/index";

const breakpoints = { desktopMin: "960px" };

describe("answer list", () => {
  it("declares each answer card container for its part and paints only the containers", () => {
    const cards = roleById("answer_card")!.elements;
    expect(cards).toHaveLength(9);
    expect(roleById("answer_list")!.elements).toHaveLength(cards.length);
    for (const part of new Set(cards.map(card => card.part))) {
      const lists = declareElements(part).filter(el => el.role === "answer_list");
      expect(lists, part).toEqual(cards.filter(card => card.part === part)
        .map(card => ({ role: "answer_list", selector: card.list })));
    }

    const css = lookCss(".scope", { answer_list: { "box.fill.colour": "#123456" } }, breakpoints);
    const rules = new Set(css.split("}").filter(Boolean));
    expect(rules).toEqual(new Set([
      ".scope .lg-card-grid{background-color:#123456!important",
      ".scope .lg-answer-group{background-color:#123456!important",
      ".scope .l9-plans{background-color:#123456!important",
    ]));
  });

  it("adds no CSS for an empty look", () => {
    expect(lookCss(".scope", { answer_list: {} }, breakpoints)).toBe("");
  });
});
