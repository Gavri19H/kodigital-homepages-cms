import { expect, it } from "vitest";
import "../src/admin/leadgen/inspector/engine";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { validateThemeBody } from "../src/admin/leadgen/themes-handlers";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { popupShapes } from "../src/public/leadgen/dynamic/l7/popups-model";
import { popupsThemeGroup, popupThemeValues } from "../src/public/leadgen/dynamic/l7/theme-popups";

const shape = "theme-popups/pop-up-frame/shape";

it("maps Side drawer to the saved theme shape and keeps every existing popup choice", () => {
  const binding = spec.bindings[shape];
  expect(binding).toMatchObject({ kind: "scalar", owner: "theme", path: "dyn.popups.shape" });
  if (binding?.kind !== "scalar") throw new Error("Missing popup shape binding");
  expect(binding.valueMap).toContainEqual({ option: "Side drawer", stored: "side_drawer" });
  expect(binding.valueMap?.map(item => item.stored).sort()).toEqual([...popupShapes].sort());
});

it("round-trips the inspector selection through saved theme validation", () => {
  ensureDynamicRegistered();
  const state = load({
    name: "Sample",
    roles: { brand_primary: "#123456", accent: "#DD6611", page_bg: "#FFFFFF", card: "#F4F3F0",
      text: "#112233", success: "#007733", error: "#AA3322" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    dyn: { popups: { shape: "card", backdrop: 40 } },
  }, { live: true });
  touch(state, shape);
  const edit = collect(state, spec.bindings, () => "Side drawer", () => {});
  expect(edit.paths).toEqual(["dyn.popups.shape"]);
  const { value, errors } = validateThemeBody(edit.record);
  expect(errors).toEqual({});
  const settings = value?.dyn?.popups;
  expect(settings).toEqual({ shape: "side_drawer", backdrop: 40 });
  expect(popupsThemeGroup.validate(settings)).toEqual([]);
  expect(popupThemeValues(settings).shape).toBe("side_drawer");
});
