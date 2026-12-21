import { expect, it } from "vitest";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookKeyOffered, validateLook } from "../src/public/leadgen/look/shape";

const rows = rowsFor("theme-progress");

it("classifies all 21 progress controls and requires a mapping for every unblocked visual", () => {
  const content = ["style/step-names-named-steps", "style/marker-icon-on-track", "style/marker-image"];
  const behaviour = [
    "style/fills-by", "style/count-the-current-screen-as-done",
    "look/track-same-colour-as-chart-colours-track", "look/stays-on-top-while-scrolling",
  ];
  expect(rows).toHaveLength(21);
  for (const row of rows) {
    const id = row.control.slice("theme-progress/".length);
    if (content.includes(id) || behaviour.includes(id)) {
      expect(row.kind, id).toBe(content.includes(id) ? "content" : "behaviour");
      expect(row.why.trim(), id).not.toBe("");
      expect(row.look, id).toEqual([]);
      continue;
    }
    // X57 #45 is the only widget whose visual needs a quote-area reader.
    if (id === "style/hide-on-screens-that-are-in-no-step" && row.kind === "") {
      expect(row.why).toMatch(/^X20: CR-S5-PROGRESS-45\b/);
      expect(row.role).toBe("progress_row");
      expect(row.binding).toMatchObject({
        owner: "quote-area:progress", owns: ["sections.hide_unmapped", "sections.count_current"],
      });
      continue;
    }
    expect(row.kind, id).toBe("look");
    expect(row.why, id).toBe("");
    expect(row.role, id).toMatch(/^progress_(row|label|track|fill)$/);
    expect(row.look.length, id).toBeGreaterThan(0);
    expect(["value", "preset", "state"], id).toContain(row.look_kind);
    for (const key of row.look) expect(lookKeyOffered(row.role, key), id).toBe(true);
    if (row.look_kind === "preset") {
      expect(Object.keys(row.options).sort(), id).toEqual(row.binding.valueMap.map(v => String(v.stored)).sort());
      for (const values of Object.values(row.options)) {
        expect(validateLook({ [row.role]: values }, "funnel"), id).toEqual([]);
      }
    }
  }
});

it("projects pinned and label states while the script owns weight and the chart keeps its track (X35, X38)", () => {
  const frame = {
    progress: {
      style: "dyn_sections", position: "in_card", show_label: false, align: "right", width: "full",
      label_active: "own_123456", label_upcoming: "own_abcdef", color_role: "own_345678",
      row_height_px: 48, row_margin_top_px: 0, row_padding_px: 6, thickness: "s",
    },
    mobile: { progress_position: "top" },
  };
  const theme = { dyn: { visuals: { track: "#778899" } } };
  const src = { rows, old: { funnel: { frame, theme }, theme: { theme } } };
  const row = effectiveLook("progress_row", src);
  const label = effectiveLook("progress_label", src);
  expect(row).toEqual({
    "place.region": "in_card", "place.region@phone": "top",
    "place.left": "auto", "place.right": 0, "text.align": "right",
    "size.max_width": "none", "box.pad.left": 0, "box.pad.right": 0,
    "state.stuck.min_height": 48, "state.stuck.above": 0, "state.stuck.pad_y": 6,
  });
  expect(label).toEqual({
    "place.variant": "no_label", "state.picked.text_colour": "#123456",
    "state.upcoming.text_colour": "#abcdef", "state.upcoming.opacity": 1,
  });
  expect(lookKeyOffered("progress_label", "text.weight")).toBe(false);
  expect(effectiveLook("progress_label", { rows })).toEqual({});
  expect(markupRecord({ progress: { style: frame.progress.style } }, { progress_row: row, progress_label: label }, rows)).toEqual({
    progress: { style: "dyn_sections", position: "in_card", show_label: false }, mobile: frame.mobile,
  });
  expect(effectiveLook("progress_fill", src)).toEqual({ "box.fill.colour": "#345678" });
  expect(rows.find(r => r.binding.path === "dyn.visuals.track")).toMatchObject({
    kind: "behaviour", binding: { owner: "theme" }, role: "", look: [],
  });
  expect(effectiveLook("progress_track", src)).toEqual({ "size.height": "4px" });
  const track = { "box.fill.colour": "#223344" };
  expect(effectiveLook("progress_track", { ...src, savedTheme: { progress_track: track } }))
    .toEqual({ ...track, "size.height": "4px" });
});
