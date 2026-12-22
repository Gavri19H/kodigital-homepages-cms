import { expect, it } from "vitest";
import { lookAttrs, lookCss, themeLookSheet, type LookValues, type RoleDef } from "../src/public/leadgen/look";

const bp = { desktopMin: "760px", mobileMax: "490px" };
const part = "part-subheadline";
const main = { part, selector: ".main" };
const row = { part, selector: ".row", only: ["place.gap"] };
const shade = { part, selector: ".shade", only: ["box.backdrop_blur"] };
const role: RoleDef = { id: "sub_line", label: "Message", owner: "S2", elements: [main, row, shade], states: { hover: "&:hover" } };
const draw = (values: LookValues, elements = role.elements, id = role.id) =>
  lookCss(".root", { [id]: values }, bp, { roles: [{ ...role, id, elements }] });

it("restricts a second element to its gap in all passes and gives a separate backdrop the blur", () => {
  const css = draw({ "box.pad.top": 5, "place.gap": "sm", "place.gap@desktop": 12, "place.gap@phone": 0,
    "box.backdrop_blur": 7, "box.backdrop_blur@phone": 0 }, role.elements, "popup");
  expect(css).toContain(".main{padding-top:5px!important;gap:var(--lg-space-sm)!important}");
  expect(css).toContain(".row{gap:var(--lg-space-sm)!important}");
  expect(css).toContain(".row{gap:12px!important}");
  expect(css).toContain(".row{gap:0px!important}");
  for (const blur of [7, 0]) {
    expect(css).toContain(`.shade{-webkit-backdrop-filter:blur(${blur}px)!important;backdrop-filter:blur(${blur}px)!important}`);
  }
  expect(draw({ "box.backdrop_blur": 7 }, [main], "popup")).toContain(".main{-webkit-backdrop-filter:blur(7px)");
});

it("keeps the original bytes for other keys, side resets, states, motion and absent looks", () => {
  const picture: RoleDef = { ...role, id: "picture" };
  const saved = { picture: { "place.above": 12, "place.offset_x": 3, "text.scale": 1.2, "state.hover.opacity": 0.5,
    "motion.in.duration_ms": 200, "box.fit": "cover", "size.width@desktop": "120px" } };
  const css = themeLookSheet(".root", { saved }, bp, { roles: [picture] });
  expect(css).toContain("object-fit:cover!important");
  expect(css).toContain(".main:hover{opacity:0.5!important}");
  expect(css).toBe(themeLookSheet(".root", { saved }, bp, { roles: [{ ...picture, elements: [main] }] }));
  expect(lookAttrs({ look: saved }, { roles: [{ ...picture, elements: [row, shade] }] })).toEqual({});
  expect(draw({})).toBe("");
});

it("allows individual keys from different groups on a part, including a responsive state", () => {
  const item = { part, selector: ".item", only: ["size.height", "state.hover.opacity"] };
  const css = lookCss(".root", { sub_line: { "size.height": "30px", "size.width": "90px",
    "state.hover.opacity@phone": 0.5, "state.hover.fill@phone": "#abcdef" } }, bp,
    { roles: [{ ...role, elements: [item] }], partScope: "[data-lg-look]" });
  expect(css).toContain(".root .item[data-lg-look],.root [data-lg-look] .item{height:30px!important}");
  expect(css).toContain(".root .item[data-lg-look]:hover,.root [data-lg-look] .item:hover{opacity:0.5!important}");
  expect(css).not.toMatch(/width:90px|background-color/);
});

it("keeps auxiliary elements out of container and predecessor selectors", () => {
  const title: RoleDef = { id: "headline", label: "Title", owner: "S2",
    elements: [{ part, selector: ".title", within: "sub_line" }] };
  const saved = { headline: { "text.size": 18, "place.above_after.sub_line": 8 } };
  const css = themeLookSheet(".root", { saved }, bp, { roles: [role, title] });
  expect(css).toContain(":where(.main) .title{font-size:18px!important}");
  expect(css).toContain("margin-top:8px!important");
  expect(css).toBe(themeLookSheet(".root", { saved }, bp, { roles: [{ ...role, elements: [main] }, title] }));
});

const shrinking = { part, selector: ".stroke", sizedItem: "shrink" as const };
const sharing = { part, selector: ".cell", sizedItem: "share" as const };
const items = [main, shrinking, sharing];

it("protects only sized flex items and restores shrink on a fluid width", () => {
  const css = draw({ "size.width": "96px", "size.width@desktop": "50%" }, items);
  expect(css).toContain(".main{width:96px!important}");
  expect(css).toContain(".stroke{width:96px!important;flex-shrink:0!important}");
  expect(css).toContain(".cell{width:96px!important;flex:none!important}");
  expect(css).toContain(".stroke{width:50%!important;flex-shrink:1!important}");
  expect(css).toContain(".cell{width:50%!important;flex:none!important}");
  expect(draw({}, items)).toBe("");
  expect(draw({ "box.pad.top": 5 }, items)).toBe(draw({ "box.pad.top": 5 }, items.map(({ selector }) => ({ part, selector }))));
});

it("releases the default row share for bleed and preserves an explicit basis, including zero", () => {
  expect(draw({ "place.bleed": true }, items)).toContain(".cell{width:100cqi!important");
  expect(draw({ "place.bleed": true }, items).match(/flex:none/g)).toHaveLength(1);
  expect(draw({ "place.bleed": false }, items)).not.toContain("flex:");
  expect(draw({ "size.basis": 0, "size.width@phone": "96px", "place.bleed@desktop": true }, items)).not.toContain("flex:none");
});
