// Order 220 (S0, REQUESTS row 3556): with the theme's Pill or Band label, Left and Right move the label under the picture.
// That every other page stays letter for letter the same is shown in dyn-look-d7-same-page.test.ts.
import { beforeAll, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerCardCss } from "../src/public/leadgen/dynamic/l2/answer-cards";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";

beforeAll(ensureDynamicRegistered);
const part = (align?: string, own: (string | undefined)[] = [], more: any = {}): any => ({ type: "ImageCardAnswerGrid", question_id: "q_pic", internal_field: "pic", answer_type: "enum",
  choices: ["a", 'b"]{', "c"].map((value, i) => ({ label: "Word " + i, value, analytics_id: "id_" + i, image_url: "https://example.com/a.png", ...(own[i] && { style: { align: own[i] } }) })),
  props: { ...(align && { choice_text: { align } }), ...more } });
const css = (node: any, label?: string, section?: string) => answerCardCss([node], defaultFunnelDesign as never, section, (label ? { card_look: { label } } : undefined) as never);
const moved = (sheet: string) => (sheet.match(/[^{}]*\+ \.lg-card-title\{[^}]*\}/g) ?? []).map(rule => rule.slice(rule.indexOf("{")));

it("moves the Pill with free room beside it and the Band's words inside the strip", () => {
  expect(moved(css(part("left"), "pill"))).toEqual(["{margin-inline:0 auto;text-align:left}"]);
  expect(moved(css(part("right"), "pill"))).toEqual(["{margin-inline:auto 0;text-align:right}"]);
  expect(moved(css(part("left"), "band"))).toEqual(["{justify-content:flex-start;text-align:left}"]);
  expect(moved(css(part("right"), "band"))).toEqual(["{justify-content:flex-end;text-align:right}"]);
});
it("one answer's own alignment goes before the question's, also back to the middle, only for that answer", () => {
  const sheet = css(part("left", ["right", "center", "left"]), "pill", "sec_one");
  expect(moved(sheet)).toEqual(["{margin-inline:0 auto;text-align:left}", "{margin-inline:auto 0;text-align:right}", "{margin-inline:auto;text-align:center}"]);
  expect(sheet).toContain('[data-lg-choice="a"] > .lg-card-img');
  expect(sheet).not.toContain('"b"]{"');
  for (const rule of sheet.split("}").filter(r => r.includes("+ .lg-card-title{"))) expect(rule.trimStart().startsWith('[data-lg-section-id="sec_one"]')).toBe(true);
  expect(moved(css(part(undefined, [undefined, "right"]), "band"))).toEqual(["{justify-content:flex-end;text-align:right}"]);
});
it("a broken value, a Plain label and a part with an answer style of its own add nothing", () => {
  expect(moved(css(part("up"), "pill"))).toEqual([]);
  expect(moved(css(part("left"), "plain"))).toEqual([]);
  expect(moved(css(part("left")))).toEqual([]);
  expect(moved(css(part("left", [], { dyn: { answer_style: { look: "band" } } }), "band"))).toEqual([]);
});
