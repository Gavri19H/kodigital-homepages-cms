import { beforeAll, expect, it } from "vitest";
import { dynamicPartCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { register } from "../src/public/leadgen/dynamic/looks-css";
import { LOOK_SCOPE, lookCss, themeLookSheet, type LookValues, type RoleDef } from "../src/public/leadgen/look";

beforeAll(() => register());

const bp = { desktopMin: "760px", mobileMax: "490px" };
const button = { part: "part-button", selector: ".lg-continue[data-lg-stick]" };
const bottom = ':is([data-lg-pin="bottom"],[data-lg-pin][data-lg-stick-fixed="bottom"])';
const shown = '[data-lg-pin-fade]:not([hidden],[data-lg-stick-hidden],[data-l4-wait-hidden],[data-l4-answer-hidden],[data-lg-motion="pending"])';
const host = `:is([data-lg-section],.lg-preview:not(#lg-funnel-root)):has(${bottom}${shown})`;
const layer = { part: "page", selector: host, pseudo: "::before" as const,
  only: ["box.overlay.height", "box.overlay.stop", "box.overlay.colour"] };
const roles: RoleDef[] = [{ id: "pinned_bar", label: "Bar", owner: "S5", elements: [button, layer] }];
const target = `:is(${LOOK_SCOPE},${LOOK_SCOPE} *):is(${host})::before`;
const draw = (pinned_bar: LookValues) => themeLookSheet(LOOK_SCOPE, { saved: { pinned_bar } }, bp, { roles });

it("paints the section or preview fade without resizing the button or forcing the old colour stop", () => {
  expect(dynamicPartCss(["l3-stick"])).toContain(host + "::before{");
  const css = draw({ "box.overlay.height": 120, "box.overlay.stop": 48, "box.overlay.colour": "#112233" });
  expect(css).toContain(target + "{height:120px!important;background-image:linear-gradient(transparent,#112233 48px)!important}");
  expect(css.match(/background-image:/g)).toHaveLength(1);
  expect(css.match(/[{;]height:120px/g)).toHaveLength(1);
});

it("keeps the built-in geometry for a stop or colour alone and accepts zero", () => {
  expect(draw({ "box.overlay.height": 0 })).toContain(target + "{height:0px!important}");
  expect(draw({ "box.overlay.height": 0 })).not.toContain("background-image:");
  expect(draw({ "box.overlay.stop": 0 })).toContain(target + "{background-image:linear-gradient(transparent,#fff 0px)!important}");
  const pinned_bar = { "box.overlay.colour": "accent" };
  const image = "{background-image:linear-gradient(transparent,var(--lg-dyn-role-accent) 32px)!important}";
  expect(draw(pinned_bar)).toContain(`:has(.lg-continue${bottom}${shown})::before` + image);
  expect(draw(pinned_bar).match(/data-lg-pin-fade/g)).toHaveLength(1);
  const standalone = lookCss(LOOK_SCOPE, { pinned_bar }, bp, { roles: [{ ...roles[0]!, elements: [layer] }] });
  expect(standalone).toContain(target + image);
});

it("reuses the effective colour, direction and stop across responsive changes", () => {
  const css = draw({ "box.overlay.colour": { colour: "accent", strength: 25 }, "box.overlay.stop": 40,
    "box.overlay.direction": "left", "box.overlay.direction@desktop": "top", "box.overlay.stop@phone": 12 });
  const tint = "color-mix(in srgb,var(--lg-dyn-role-accent) 25%,transparent)";
  expect(css).toContain(target + `{background-image:linear-gradient(to left,transparent,${tint} 40px)!important}`);
  expect(css.split("(min-width: 760px)")[1]).toContain(target + `{background-image:linear-gradient(to top,transparent,${tint} 40px)!important}`);
  expect(css.split("(max-width: 490px)")[1]).toContain(target + `{background-image:linear-gradient(to left,transparent,${tint} 12px)!important}`);
  expect(draw({ "box.overlay.stop": 10, "box.overlay.direction": "none" })).toContain(target + "{background-image:none!important}");
});

it("leaves bytes alone without a stored overlay and preserves the part colour override", () => {
  expect(draw({})).toBe("");
  expect(draw({ "box.overlay.height": -1, "box.overlay.stop": 2001 })).toBe("");
  const pinned_bar = { "box.fill.colour": "#123456", "size.height": "44px" };
  expect(draw(pinned_bar)).toBe(lookCss(LOOK_SCOPE, { pinned_bar }, bp, { roles: [{ ...roles[0]!, elements: [button] }] }));
  const part = lookCss(LOOK_SCOPE, { pinned_bar: { "box.overlay.colour": "#654321" } }, bp, { roles, partScope: "[data-lg-look]" });
  expect(part).toContain("::before{background-image:linear-gradient(transparent,#654321 32px)!important}");
  expect(part).not.toContain(target);
});
