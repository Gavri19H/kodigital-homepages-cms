import { expect, it } from "vitest";
import { lookCss, type RoleDef } from "../src/public/leadgen/look";
import { lookAfterOrder, lookSideCss } from "../src/public/leadgen/look/css";

const bp = { desktopMin: "760px", mobileMax: "490px" };
const label = { part: "part-loading-steps", selector: "span[data-lg-step-label]", sizedItem: "share" as const };
const status = { part: "part-loading-steps", selector: "span[data-lg-step-status]" };
const words = { part: "part-line-chart", selector: "div.lg-dyn-visual--line svg > text", only: ["text.size", "text.weight"] };
const chart: RoleDef = { id: "chart_label", label: "Label", owner: "S3", elements: [label, status, words] };

it("lets the sharing label use the saved width or bleed while the status keeps its own flex sizing", () => {
  const css = lookCss(".root", { chart_label: { "size.width": "96px", "place.bleed@phone": true } }, bp, { roles: [chart] });
  expect(css).toContain(label.selector + "{width:96px!important;flex:none!important}");
  expect(css).toContain(status.selector + "{width:96px!important}");
  const phone = css.split("(max-width: 490px)")[1]!;
  expect(phone).toContain(label.selector + "{width:100cqi!important");
  expect(phone.match(/flex:none!important/g)).toHaveLength(1);
  expect(lookCss(".root", { chart_label: {} }, bp, { roles: [chart] })).toBe("");
});

it("keeps a gap on layout elements while coordinate labels draw only the declared typography", () => {
  const chart_label = { "place.gap": 13, "text.size": 16, "place.gap@desktop": 19 };
  const css = lookCss(".root", { chart_label }, bp, { roles: [chart] });
  expect(css).toContain(words.selector + "{font-size:16px!important}");
  expect(css.split("(min-width: 760px)")[1]).not.toContain(words.selector);
  expect(css).toContain(status.selector + "{font-size:16px!important;gap:13px!important}");
  expect(css).toContain(status.selector + "{gap:19px!important}");
});

it("protects the full bleed width from fixed siblings and restores shrinking when bleed is turned off", () => {
  const css = lookCss(".root", { answer_text: { "place.bleed": true, "place.bleed@desktop": false } }, bp);
  const [base, desktop] = css.split("(min-width: 760px)");
  expect(base).toMatch(/\.lg-card-title\{width:100cqi!important;[^}]*flex-shrink:0!important/);
  expect(desktop).toMatch(/\.lg-card-title\{width:100%!important;[^}]*flex-shrink:1!important/);
  expect(lookCss(".root", { answer_text: { "text.size": 16 } }, bp)).not.toContain("flex-shrink");
  expect(lookCss(".root", { answer_picture: { "place.bleed": true } }, bp)).not.toContain("flex-shrink");
});

const mark = { part: "part-choice", selector: ".mark" };
const photo = { part: "part-choice", selector: ".photo", outOfFlowBefore: ".mark,.badge" };
const roles: RoleDef[] = [
  { id: "answer_picture", label: "Media", owner: "S2", elements: [photo, { part: "part-choice", selector: ".other" }] },
  { id: "answer_tick", label: "Mark", owner: "S4", elements: [mark] },
];
const { shown } = lookAfterOrder(roles);
const first = `:is(.photo:nth-child(1 of ${shown}:not(.mark,.badge)))`;

it("ignores only declared decorations for the first child's padding reset at theme and part scope", () => {
  const saved = { answer_picture: { "place.above": 17 } };
  const css = lookSideCss(".root", saved, bp, { roles });
  expect(css).toContain(`:has(> ${first})`);
  expect(css.split(`:has(> ${first})`)[1]?.split("}")[0]).toContain("{padding-top:0!important");
  expect(css).not.toContain(".other:nth-child");
  const part = lookSideCss(".root", saved, bp, { roles, partScope: "[data-lg-look]" });
  expect(part).toContain(".photo[data-lg-look]:nth-child");
  expect(part).toContain("[data-lg-look] .photo:nth-child");
  expect(lookSideCss(".root", { answer_picture: { "place.below": 5 } }, bp, { roles })).not.toContain(".badge");
});

it("keeps the mark as a conditional predecessor and limits the padding reset to that pair", () => {
  const saved = { answer_picture: { "place.above_after.answer_tick": 21 } };
  const css = lookCss(".root", saved, bp, { roles });
  expect(css).toContain(".photo:is(:scope,:scope *)");
  expect(css).toContain("margin-top:21px!important");
  const sides = lookSideCss(".root", saved, bp, { roles });
  const pair = `:has(> :is(.mark)${shown} + ${first},`;
  const scoped = sides.split("@scope (:root){")[1]?.split("@scope")[0];
  expect(scoped?.split(pair)[1]?.split("}")[0]).toContain("{padding-top:0!important");
  expect(sides).not.toContain(`:has(> ${first})`);
  const part = lookSideCss(".root", saved, bp, { roles, partScope: "[data-lg-look]" });
  expect(part).toContain(`+ :is(.photo[data-lg-look]:nth-child(1 of ${shown}:not(.mark,.badge)),[data-lg-look] .photo:nth-child`);
  expect(lookSideCss(".root", { answer_picture: {} }, bp, { roles })).toBe("");
});
