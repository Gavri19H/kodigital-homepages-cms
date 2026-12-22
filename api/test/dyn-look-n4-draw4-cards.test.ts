import { beforeAll, expect, it } from "vitest";
import { register } from "../src/public/leadgen/dynamic/looks-css";
import { lookCss, type RoleDef } from "../src/public/leadgen/look";
import { lookAfterOrder, lookSideCss } from "../src/public/leadgen/look/css";

beforeAll(() => register());

const bp = { desktopMin: "760px" };
const partScope = '[data-lg-look="0123456789ab"]';
const grid = ".lg-card-grid";
const card = ".lg-card[data-lg-choice]";
const items = [
  { part: "part-choice", list: grid, selector: `${grid} > ${card}` },
  { part: "part-choice", list: ".lg-answer-group", selector: ".lg-answer-group > .lg-btn[data-lg-choice]" },
];
const own = ":where([data-tile] > :is(:has(> img),:has(> video)))";
const flow = `:not(${own})`;
const split = items.flatMap(el => [
  { ...el, selector: el.selector + flow },
  { ...el, selector: el.selector + own, ownLayout: true },
]);
const answers: RoleDef = { id: "answer_card", label: "Answers", owner: "S2", elements: split };
const heading: RoleDef = { id: "headline", label: "Heading", owner: "S2", elements: [{ part: "part-headline", selector: "h1" }] };
const roles = [answers, heading];

it("targets the declared grid once in each scoped form and keeps the layout split on the items", () => {
  const values = { answer_card: { "place.layout": "row", "box.pad.right": 0 } };
  const css = lookCss(".root", values, bp, { roles, partScope });
  const placement = ":is([data-l2-place=left]):not([data-l2-tile],[data-r6-answer-look])";
  for (const root of [`.root ${grid}${partScope}`, `.root ${partScope} ${grid}`]) {
    expect(css).toContain(`${root}${placement} > ${card}:not([data-p02-media-hidden]):has(> `);
  }
  expect(css.match(/ > \.lg-card-title/g)).toHaveLength(2);
  const layout = lookCss(".root", { answer_card: { "place.layout": "row" } }, bp, { roles });
  for (const item of items) {
    expect(layout).toContain(item.selector + flow + "{flex-direction:row!important}");
    expect(layout).not.toContain(item.selector + own + "{");
  }
  expect(lookCss(".root", { answer_card: {} }, bp, { roles })).toBe("");
});

it("resets centered titles on the whole card and ignores a matching item in a different list", () => {
  const centered = { answer_card: { "text.align": "center" } };
  expect(lookCss(".root", centered, bp, { roles })).toContain(`.root ${grid} > ${card}{--lg-l2-title-grow:0!important}`);
  const other = { part: "part-choice", list: ".other", selector: `.other > ${card}` };
  expect(lookCss(".root", centered, bp, { roles: [{ ...answers, elements: [other] }] })).not.toContain("--lg-l2-title-grow");
});

it("keeps list gaps and wrapper relations on the same items without nesting :has()", () => {
  const values = { answer_card: { "place.above": 9, "place.below": 5, "place.above_after.headline": 14,
    "place.above_after.answer_card": 7 }, headline: { "place.above_after.answer_card": 10 } };
  const plain = [{ ...answers, elements: items }, heading];
  const sides = lookSideCss(".root", values, bp, { roles, partScope });
  expect(sides).toBe(lookSideCss(".root", values, bp, { roles: plain, partScope }));
  expect(lookAfterOrder(roles).box).toBe(lookAfterOrder(plain).box);
  const css = lookCss(".root", values, bp, { roles }) + sides;
  expect(css).toContain(`${grid}:has(> ${card})`);
  expect(css).toContain(".lg-answer-group:has(> .lg-btn[data-lg-choice])");
  const stack: string[] = [];
  for (const [token] of css.matchAll(/:has\(|[()]/g)) {
    if (token === ")") stack.pop();
    else {
      if (token === ":has(") expect(stack).not.toContain(token);
      stack.push(token);
    }
  }
  expect(stack).toHaveLength(0);
});
