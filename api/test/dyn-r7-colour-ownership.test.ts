import { Script } from "node:vm";
import { expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { exactSectionStyles } from "../src/public/leadgen/dynamic/exact-style/css";
import { miniDocument } from "./helpers/mini-dom";

it("stores the colour once with opacity and restores the theme without clearing size", () => {
  ensureDynamicRegistered();
  const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: ["part-text"] }));
  const ui = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__").runInNewContext({ document, window: {}, Event });
  const row = document.querySelector('[data-insp-control="part-text/style/text-colour"]')!;
  const select = row.querySelector("select")!;
  const record = {
    type: "TextBlock", question_id: "words", design_overrides: { featureColor: "accent" },
    props: { role: "body", text: "Example", dyn: { exact_style: { "part-text": { root: { size: 21.5 } } } } },
  };
  ui.select(record);
  ui.setColour(select, "own_2bae8e");
  select.fire("change");
  const solid = ui.collect(record).record;
  expect(solid).toEqual({ ...record, design_overrides: { featureColor: "own_2bae8e" } });
  expect(renderComponent(solid, getFunnelDesign())).toContain("color:#2bae8e");

  const opacity = row.querySelector('[aria-label="Colour opacity"]')!;
  opacity.value = "35";
  opacity.fire("input");
  const saved = structuredClone(ui.collect(record).record);
  expect(saved.design_overrides).toEqual({});
  expect(exactSectionStyles([saved], undefined).css).toContain("color:rgb(43 174 142 / 35%)");
  ui.select(saved);
  expect(ui.collect(saved)).toEqual({ record: saved, changed: false });
  ui.setColour(select, "own_123456");
  select.fire("change");
  const edited = ui.collect(saved).record;
  expect(edited.design_overrides).toEqual({});
  expect(edited.props.dyn.exact_style["part-text"].root).toEqual({ size: 21.5, colour: { hex: "#123456", alpha: 35 } });
  select.value = "error";
  select.fire("change");
  expect(ui.collect(saved).record).toEqual({ ...solid, design_overrides: { featureColor: "error" } });
});
