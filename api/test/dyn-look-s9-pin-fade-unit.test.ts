import { beforeAll, describe, expect, it, vi } from "vitest";
import { dynamicPartCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { register } from "../src/public/leadgen/dynamic/looks-css";
import { pinFadeExtra } from "../src/public/leadgen/dynamic/looks-css/pin-fade";
import { LOOK_SCOPE, lookCss, themeLookSheet } from "../src/public/leadgen/look/css";
import { __parkLookExtrasForTests, lookRoleExtras, type LookRoleExtra } from "../src/public/leadgen/look/extras";
import type { LookValues } from "../src/public/leadgen/look/shape";

const bp = { desktopMin: "640px" };
const selectors = [`${LOOK_SCOPE} [data-lg-pin="bottom"]`];
const overlay = { "box.overlay.colour": "#112233" };
const unset: LookValues[] = [{}, { "box.fill.colour": "#445566" }, { "text.size": 18 },
  { "box.overlay.direction": "top" }, { "box.overlay.colour@desktop": "#112233" }];
const unsetEmits = (extra: LookRoleExtra) => unset.filter(values => extra.css(values, selectors) !== "");
const bottom = ':is([data-lg-pin="bottom"],[data-lg-pin][data-lg-stick-fixed="bottom"])';
const visible = '[data-lg-pin-fade]:not([hidden],[data-lg-stick-hidden],[data-l4-wait-hidden],[data-l4-answer-hidden],[data-lg-motion="pending"])';

beforeAll(() => register());

describe("S9 B2 pinned-button fade", () => {
  it("keeps unset sheets byte-identical and detects a planted default colour", () => {
    expect(pinFadeExtra.role).toBe("pinned_bar");
    expect(unsetEmits(pinFadeExtra)).toEqual([]);
    const planted: LookRoleExtra = { role: "pinned_bar", css: (values, sels) =>
      pinFadeExtra.css({ "box.overlay.colour": "#ffffff", ...values }, sels) };
    expect(unsetEmits(planted)).toEqual(unset);
    const sheets = () => unset.map(pinned_bar => lookCss(LOOK_SCOPE, { pinned_bar }, bp));
    const registered = sheets();
    const restore = __parkLookExtrasForTests();
    try { expect(registered).toEqual(sheets()); } finally { restore(); }
    expect(dynamicPartCss(["l3-stick"])).toContain("linear-gradient(transparent,#fff 32px)");
  });

  it("changes only the fade image for a stored hex or theme colour and keeps both bottom modes and hidden masks", () => {
    expect(dynamicPartCss(["l3-stick"])).toContain(`:has(${bottom}${visible})::before`);
    expect(pinFadeExtra.css(overlay, selectors)).toContain(
      `:has(${bottom}${visible})::before{background-image:linear-gradient(transparent,#112233 32px)!important}`);
    const sheet = themeLookSheet(LOOK_SCOPE, {
      saved: { pinned_bar: overlay }, funnel: { pinned_bar: { "box.overlay.colour": "brand_primary" } },
    }, bp);
    expect(sheet).toContain("::before{background-image:linear-gradient(transparent,var(--lg-dyn-role-brand_primary) 32px)!important}");
    expect(sheet).not.toContain("#112233");
    expect(lookCss(LOOK_SCOPE, { pinned_bar: { "box.overlay.colour": "invalid" } }, bp)).toBe("");
  });

  it("scopes page sections and the preview root, retaining the extra specificity of both part forms", () => {
    const partScope = '[data-lg-look="0123456789ab"]';
    for (const scope of [LOOK_SCOPE, ".editor #lg-funnel-root", ".editor .lg-preview"]) {
      const host = `:is(${scope} [data-lg-section],${scope}.lg-preview:not(#lg-funnel-root))`;
      const theme = lookCss(scope, { pinned_bar: overlay }, bp);
      const part = lookCss(scope, { pinned_bar: { "box.overlay.colour": "#445566" } }, bp, { partScope });
      const pin = `.lg-continue${bottom}`;
      expect(theme).toContain(`${host}:has(${pin}${visible})::before{background-image:linear-gradient(transparent,#112233 32px)`);
      expect(part).toContain(`${host}:has(${pin}${partScope}${visible})::before`);
      expect(part).toContain(`${host}:has(${partScope} ${pin}${visible})::before`);
      expect(part).toContain("::before{background-image:linear-gradient(transparent,#445566 32px)");
      expect(part.match(/data-lg-pin-fade/g)).toHaveLength(2);
    }
  });

  it("registers once even when a second copy loads in the same realm", async () => {
    register();
    vi.resetModules();
    (await import("../src/public/leadgen/dynamic/looks-css")).register();
    expect(lookRoleExtras("pinned_bar")).toEqual([pinFadeExtra]);
    expect(lookCss(LOOK_SCOPE, { pinned_bar: overlay }, bp).match(/data-lg-pin-fade/g)).toHaveLength(1);
  });
});

// S0-0375: the picked side of the unit switch shows the tick that is stored for it.
it("a tick stored for the picked unit is drawn on the pressed button", async () => {
  const { lookCss, LOOK_SCOPE } = await import("../src/public/leadgen/look/css");
  const { getFunnelDesign } = await import("../src/public/leadgen/designs/registry");
  const css = lookCss(LOOK_SCOPE, { unit_switch: { "state.picked.tick": "show" } }, getFunnelDesign().breakpoints);
  expect(css).toMatch(/\[data-l2-units\] > button[^{}]*\[aria-pressed="true"\][^{}]*::after[^{}]*\{[^}]*content: ?" \\2713"/);
});
