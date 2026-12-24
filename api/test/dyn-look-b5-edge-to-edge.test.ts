// Card 009 (4), S0's yes in REQUESTS "Bleed becomes Edge to edge": the value place.bleed is called "Edge to edge" and stands in Size,
// right under the exact width, for every kind that has it, for a part, a theme and a funnel. What is stored stays as it is.
import { describe, expect, it } from "vitest";
import { lookPanelKinds, lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { lookCss } from "../src/public/leadgen/look/css";
import { lookKeyOffered } from "../src/public/leadgen/look/index";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const kinds = lookPanelKinds().map(kind => kind.role);
// Yes changes nothing useful on the first three (measured at 390 and 1280); the other four never stand alone in a row, where it
// draws nothing. So none of them offers it.
const CANNOT = ["highlight", "big_number", "progress_fill", "answer_tick", "unit_switch", "slider_fill", "slider_handle"];
const has = kinds.filter(role => lookKeyOffered(role, "place.bleed") && !CANNOT.includes(role));

describe.each(["part", "theme", "funnel"] as const)("Edge to edge, for a %s", scope => {
  it("stands once, in Size, right under the exact width, on every kind that has it", () => {
    expect(has.length).toBeGreaterThan(30);
    for (const role of kinds) {
      const tabs = lookPanelRole(role, undefined, scope).tabs;
      const at = tabs.flatMap(tab => tab.keys.flatMap((key, i) => key.key === "place.bleed" ? [[tab.group, tab.keys[i - 1]?.key]] : []));
      expect(at, role).toEqual(has.includes(role) ? [["size", "size.width"]] : []);
      // The chips of one value and its exact field stand in one tab.
      for (const tab of tabs) for (const chips of tab.presets) {
        const keys = new Set(chips.options.flatMap(option => Object.keys(option.values)));
        if (keys.size === 1 && keys.has("place.bleed")) expect(tab.group, `${role} ${chips.control}`).toBe("size");
      }
      const names = tabs.flatMap(tab => tab.keys.map(key => key.label).concat(tab.presets.map(chips => chips.label)));
      expect(names, role).not.toContain("Bleed");
      if (has.includes(role) && role !== "answer_picture") expect(names, role).toContain("Edge to edge");
    }
  });
});

/** What counts on the element: the last width written in the block of that screen size. */
const drawn = (look: object, desktop = false) => {
  const css = lookCss(".r", { info_card: look } as never, getFunnelDesign().breakpoints as never);
  const [phone = "", wide = ""] = css.split(/@container[^{]*\{/);
  return [...(desktop ? wide : phone).matchAll(/[{;]width:([^;}!]+)/g)].at(-1)?.[1];
};

describe("Edge to edge beside an exact width: the panel says which one counts, as the page draws it", () => {
  const note = (values: Record<string, unknown>, desktop = false, key = "size.width") => {
    const document = miniDocument("<div></div>"), host = document.createElement("div");
    lookTabs(host as never, { role: "info_card", model: lookPanelRole("info_card"), values: { ...values }, grey: {}, onChange() {} } as never);
    const row = host.querySelector(`[data-look-key="${key}"]`) as MiniNode;
    if (desktop) row.querySelector("[data-look-desktop]")!.click();
    return row.querySelectorAll("[data-look-note]").map(node => node.textContent);
  };
  it.each([
    ["Yes", { "size.width": "200px", "place.bleed": true }, false, "100cqi", ["Not used: Edge to edge is Yes."]],
    ["No", { "size.width": "200px", "place.bleed": false }, false, "100%", ["Not used: Edge to edge is No. Clear it to use this width."]],
    ["not set", { "size.width": "200px" }, false, "200px", []],
    ["Yes without a width", { "place.bleed": true }, false, "100cqi", []],
    ["Yes for desktop", { "size.width@desktop": "200px", "place.bleed@desktop": true }, true, "100cqi", ["Not used: Edge to edge is Yes."]],
    ["Yes for all, an exact width for desktop", { "size.width@desktop": "200px", "place.bleed": true }, true, "200px", []],
  ] as const)("%s", (_name, look, desktop, width, said) => {
    expect(drawn(look, desktop), "the page").toBe(width);
    expect(note(look, desktop), "the panel").toEqual(said);
  });
  it("under Edge to edge: it is for a part alone in its row, and a desktop width wins on desktop", () => {
    const alone = "Works for a part that stands alone in its row.", wide = "On desktop the exact width counts.";
    const edge = (values: Record<string, unknown>) => note(values, false, "place.bleed");
    expect(edge({ "place.bleed": true })).toEqual([alone]);
    expect(edge({ "place.bleed": true, "size.width@desktop": "200px" })).toEqual([alone, wide]);
    expect(edge({ "place.bleed": false, "size.width@desktop": "200px" })).toEqual([wide]);
    expect(drawn({ "place.bleed": false, "size.width@desktop": "200px" }, true)).toBe("200px");
    expect(edge({ "place.bleed": true, "place.bleed@desktop": true, "size.width@desktop": "200px" })).toEqual([alone]);
    expect(drawn({ "place.bleed": true, "place.bleed@desktop": true, "size.width@desktop": "200px" }, true)).toBe("100cqi");
    expect(edge({ "size.width@desktop": "200px" })).toEqual([]);
  });
});
