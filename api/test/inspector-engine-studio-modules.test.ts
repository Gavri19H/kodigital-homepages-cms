import { describe, expect, it } from "vitest";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { module as addPart } from "../src/admin/leadgen/studio/add-part";
import { module as libraryBox } from "../src/admin/leadgen/studio/library-box";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import { module as play } from "../src/admin/leadgen/studio/play";
import { miniDocument } from "./helpers/mini-dom";

const cases = [
  { mod: outline, key: "outline", region: "left", root: /^<section\b[^>]*\sclass="studio-outline"/ },
  { mod: addPart, key: "add-part", region: "left", root: /^<section\b[^>]*\sclass="studio-parts"/ },
  { mod: preview, key: "preview", region: "top" },
  // contract fn-preview#A2, L2-13
  { mod: play, key: "play", region: "canvas", root: /^<button\b[^>]*\sdata-play-screen\b/ },
];

describe("Studio modules", () => {
  it.each(cases.filter(({ mod }) => mod !== preview))("$key renders its expected output for the $region region", ({ mod, key, region, root }) => {
    expect(mod.key).toBe(key);
    expect(mod.region).toBe(region);
    const html = mod.html({ sectionPublicId: null, quoteId: null, live: false });
    if (root) {
      // contract Outline and Add Part module output, L1-39
      expect(html.trimStart()).toMatch(root);
      expect(mod.css.trim()).not.toBe("");
      expect(mod.script.trim()).not.toBe("");
    } else {
      expect(html).toBe("");
      expect(mod.css).toBe("");
      expect(mod.script).toBe("");
    }
  });

  // contract A12, L2-05
  it("mounts the funnel preview from the top region", () => {
    expect(preview.key).toBe("preview");
    expect(preview.region).toBe("top");
    // Design: approved prototype #v-studio, top bar (tools/p10/checklists/D-01-topbar.json): "Preview in" is gone from the bar; ▶ Preview opens the
    // overlay, which has the Theme list (PLAN-P07 WI-01 + WI-14a). The Funnel picker stays, in ⋯.
    const controls = miniDocument("<body>" + preview.html({} as never) + "</body>");
    expect(controls.querySelectorAll("label, button").filter(node => node.textContent.includes("Preview in"))).toEqual([]);
    expect(controls.querySelector("[data-preview-in]")).toBeTruthy();
    expect(preview.css).toContain(".studio-preview-canvas");
    expect(preview.script).toContain("window.__LG_INSPECTOR__.module('preview'");
  });

  // contract L2-01/L2-02, standing ruling 1 (L2-INT2-1)
  it.each([
    { panel: outline, key: "outline" },
    { panel: addPart, key: "add-part" },
  ])("$key renders in the left region", ({ panel, key }) => {
    const ctx = { sectionPublicId: null, quoteId: null, live: false };
    expect(panel.key).toBe(key);
    expect(panel.region).toBe("left");
    expect(panel.html(ctx).trim()).not.toBe("");
  });

  // contract fn-add-part "From the library", L2-06 (standing ruling 1)
  it("renders the library section search in the left region", () => {
    expect(libraryBox.key).toBe("library-box");
    expect(libraryBox.region).toBe("left");
    expect(libraryBox.html({} as never)).toContain('placeholder="Name, activity or vertical"');
  });

  it("exports five distinct module keys", () => {
    const keys = [...cases.map(({ mod }) => mod.key), libraryBox.key];
    expect(keys).toHaveLength(5);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
