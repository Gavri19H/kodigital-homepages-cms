import { expect, it } from "vitest";
import { bindingCensus, censusKey } from "../scripts/dyn-look/binding-census";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { FRAME_BRAND_LOGO_LAYOUTS } from "../src/public/leadgen/designs/frames";
import { MAP_ROWS, rowsFor, rowsForKey } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { frameLookEdits, frameReadBack, frameWithoutEchoes, writeFrameEdits } from "../src/public/leadgen/look/write-through";

const control = "theme-frame/logos/layout";
const widget = "theme-frame/logos/logos-drag-to-reorder";
const path = "brand_logos.layout";
const frameRows = rowsFor("theme-frame");
const row = frameRows.find(r => r.control === control)!;
const rows = rowsForKey("brand_strip", "place.variant");

it("proves the single layout writer through the original brand logos widget", () => {
  const { controls, mapped } = bindingCensus([]);
  const writers = [...controls.values()].filter(c => bindingEvidence(c, controls)?.paths.includes(path));
  expect(writers.map(c => c.control)).toEqual([control]);
  const writer = writers[0]!;
  expect(writer.row).toBe(row);
  expect(writer.evidence).toBe("covered");
  expect(mapped).toContain(writer);
  expect(bindingEvidence(row, controls)).toMatchObject({
    source: widget, owner: "frame", paths: [path], binding: { kind: "widget", widget: "frame", owns: ["brand_logos"] },
  });
  expect(frameRows.find(r => r.control === widget)?.binding.owns).toEqual(["brand_logos"]);
  expect(rows).toEqual([row]);
  expect(row).toStrictEqual({
    control, entry: "theme-frame", binding: { kind: "widget", owner: "frame", path: "", owns: [path], valueMap: [] },
    kind: "look", look_kind: "value", role: "brand_strip", look: ["place.variant"],
    options: {}, desktop: false, why: "", owner: "S5",
  });
  expect(bindingProblems(row, controls)).toEqual([]);
  const wrong = { ...row, binding: { ...row.binding, owns: ["brand_logos.align"] } };
  expect(bindingProblems(wrong, controls)).toContainEqual(expect.stringContaining(`${censusKey(row)} frame:brand_logos.align —`));
});

it("round-trips each layout through the funnel look and leaves the other strip fields independent", () => {
  expect(FRAME_BRAND_LOGO_LAYOUTS).toEqual(["row", "grid"]);
  for (const layout of FRAME_BRAND_LOGO_LAYOUTS) {
    const siblings = { enabled: true, align: "right", slot: "below_footer", items: [{ media_id: "a.webp", alt: "A" }] };
    const before = { brand_logos: { ...siblings, layout: layout === "row" ? "grid" : "row" } };
    const frame = { brand_logos: { ...siblings, layout } };
    const cleared = { brand_logos: siblings };
    const looks = { brand_strip: { "place.variant": layout } };
    expect(effectiveLook("brand_strip", { rows, old: { funnel: { frame } } })).toEqual(looks.brand_strip);

    const edits = frameLookEdits(before, frame, undefined);
    expect(edits).toEqual([{ row, value: layout }]);
    const plan = planLookSave({ scope: "funnel", targetId: "f", current: { theme: {}, frame }, rows: MAP_ROWS,
      control: { id: control, value: layout } });
    expect(plan.clear).toEqual([{ owner: "frame", path, control }]);
    expect(lookSaveRequests(plan)).toStrictEqual([
      { method: "PUT", url: "/api/admin/leadgen/funnels/f/theme", body: { looks } },
      { method: "PUT", url: "/api/admin/leadgen/funnels/f/frame", body: { frame_config_json: cleared } },
    ]);
    const saved = writeFrameEdits("f", {}, frame, edits)!;
    expect(saved).toStrictEqual({ theme: { looks }, frame: cleared });
    const shown = frameReadBack(saved.frame, saved.theme.looks);
    expect(shown).toStrictEqual(frame);
    expect(frameLookEdits(saved.frame, shown, saved.theme.looks)).toEqual([]);
    expect(frameWithoutEchoes(saved.frame, shown, saved.theme.looks)).toStrictEqual(cleared);

    for (const change of [{ align: "left" }, { slot: "above_header" }, { enabled: false }, { items: [] }]) {
      const edited = { brand_logos: { ...frame.brand_logos, ...change } };
      expect(frameLookEdits(saved.frame, edited, saved.theme.looks, rows)).toEqual([]);
      expect(frameWithoutEchoes(saved.frame, edited, saved.theme.looks, rows))
        .toStrictEqual({ brand_logos: { ...siblings, ...change } });
    }
  }
});
