import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as box from "../src/public/leadgen/look/css-v2/box";
import * as motion from "../src/public/leadgen/look/css-v2/motion";
import * as placement from "../src/public/leadgen/look/css-v2/placement";
import * as states from "../src/public/leadgen/look/css-v2/states";
import { lookCss, partLookSheet, type LookValues, type RoleDef } from "../src/public/leadgen/look/index";

const BP = { desktopMin: "760px", mobileMax: "490px" };
const roles: RoleDef[] = [{
  id: "progress_row", label: "Progress row", owner: "S2",
  elements: [{ part: "frame", selector: ".row" }], states: { stuck: "&.pinned" },
}];
const draw = (values: LookValues) => lookCss(".root", { progress_row: values }, BP, { roles });
const container = "body:has(.root){container:lg-page / inline-size!important}";
const desktop = "@container lg-page (min-width: 760px)";
const phone = "@container lg-page (max-width: 490px)";

afterEach(() => vi.restoreAllMocks());

describe("lookCss responsive declarations", () => {
  for (const [key, property, samples] of [
    ["size.max_width", "max-width", [["content", defaultFunnelDesign.content.maxWidth], ["none", "none"], [375, "375px"]]],
    ["place.left", "margin-left", [["auto", "auto"], [-12, "-12px"]]],
    ["place.right", "margin-right", [["auto", "auto"], [0, "0px"]]],
  ] as const) {
    it(`draws the named and numeric forms of ${key}`, () => {
      for (const [value, css] of samples) {
        expect(draw({ [key]: value })).toBe(`.root .row{${property}:${css}!important}`);
      }
    });
  }

  it("keeps base, desktop and phone values separate, including a phone-only part", () => {
    expect(draw({
      "size.max_width": 350, "place.right": "auto",
      "size.max_width@desktop": "content", "place.left@desktop": "auto",
      "size.max_width@phone": "none", "place.right@phone": 7,
    })).toBe(".root .row{max-width:350px!important;margin-right:auto!important}" + container +
      `${desktop}{.root .row{max-width:${defaultFunnelDesign.content.maxWidth}!important;margin-left:auto!important}}` +
      `${phone}{.root .row{max-width:none!important;margin-right:7px!important}}`);

    const part = partLookSheet(".root", { look: { headline: { "place.left@phone": "auto" } } }, BP);
    expect(part).toContain(container + phone);
    expect(part).toContain("[data-lg-look=");
    expect(part).toContain("{margin-left:auto!important}");
  });

  it("routes additions through the same rules and lets visibility override layout on non-hidden elements", () => {
    // Stand in for each parallel writer so this checks the shared path independently of its declarations.
    vi.spyOn(box, "write").mockImplementation(c => c.has("box.visible") && c.get("box.visible") === false ? [["display", "none"]] : []);
    vi.spyOn(placement, "write").mockImplementation(c => c.has("place.order") ? [["--order", String(c.get("place.order"))]] : []);
    vi.spyOn(states, "write").mockImplementation((c, state) => c.has(`state.${state}.above`) ? [["--state", state]] : []);
    vi.spyOn(motion, "write").mockImplementation((c, phase) => c.has(`motion.${phase}.effect`) ? [["--phase", phase]] : []);
    expect(draw({
      "place.layout": "grid", "box.visible": false,
      "place.order@desktop": "before", "state.stuck.above@desktop": 8, "motion.loop.effect@phone": "pulse",
    })).toBe(".root .row:not([hidden]){display:none}" + container +
      `${desktop}{.root .row{--order:before!important}.root .row.pinned{--state:stuck!important}}` +
      `${phone}{.root .row{--phase:loop!important}}`);
    expect(states.write).toHaveBeenCalledTimes(3);
  });

  it("emits no extra rules or containers for absent or invalid additions", () => {
    expect(lookCss(".root", {}, BP)).toBe("");
    expect(draw({})).toBe("");
    expect(draw({ "size.max_width": "auto", "place.left@desktop": "none", "place.right@phone": "content" })).toBe("");
    expect(draw({ "place.layout": "grid" })).toBe(".root .row:not([hidden]){display:grid}");
  });
});
