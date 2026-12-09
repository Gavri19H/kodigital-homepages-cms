import { expect, it } from "vitest";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { KEYS_8A } from "../src/public/leadgen/dynamic/keys/8a";

it("matches the lane's stored keys in ID order", () => {
  const rows = KEYS_8A.map(({ id, record, path, type, backs }) => [id, record, path, type, backs]);
  expect(rows).toStrictEqual([
    ["K8a-01", "theme", "typography.font_media", "media id (passes the existing media reference check)",
      ["theme-fonts/fonts/your-own-font"]],
    ["K8a-02", "theme", "typography.line_height", "enum: tight / normal / airy",
      ["theme-fonts/sizes/line-height"]],
    ["K8a-03", "theme", "typography.small_labels", "enum: as_written / capitals_spaced",
      ["theme-fonts/sizes/small-labels"]],
    ["K8a-04", "frame", "header.brand_name", "string",
      ["theme-header/header/brand-name-from-site-settings-override-here"]],
    ["K8a-05", "quote-area:progress", "counter.place", "enum: header (Off = absent)",
      ["theme-header/header/screen-counter-today-s-progress-counter-shown-in-the-header"]],
    ["K8a-06", "quote-area:progress", "counter.side", "enum: left / right",
      ["theme-header/header/counter-side"]],
    ["K8a-07", "frame", "header.background_role", "theme role (one of the 14)",
      ["theme-header/header/header-background"]],
    ["K8a-08", "frame", "header.tagline_source", "enum: site / own (absent = own stored text)",
      ["theme-header/extras/tagline-text"]],
    ["K8a-10", "frame", "section_slot.max_width_px", "number",
      ["theme-frame/background/content-area/width-on-desktop"]],
    ["K8a-11", "frame", "mobile.side_margin_px", "number",
      ["theme-frame/background/content-area/side-margin-on-phones"]],
    ["K8a-12", "frame", "section_slot.padding", "enum value added: none (today: s / m / l)",
      ["theme-frame/background/content-area/padding"]],
    ["K8a-14", "frame", "footer.blocks[type=socials].socials_source", "enum: site / manual (absent = manual, today)",
      ["theme-frame/footer/social-links-block-uses"]],
    ["K8a-16", "theme", "controls.field_look", "enum: outline / filled / underline",
      ["part-defaults/fields/field-look"]],
    ["K8a-17", "theme", "controls.field_label", "enum: above_field / inside_field",
      ["part-defaults/fields/label"]],
    ["K8a-18", "theme", "controls.field_focus_role", "theme role (one of the 14)",
      ["part-defaults/fields/focus-colour"]],
    ["K8a-19", "quote-area:progress", "counter.format", "enum: number / step_words",
      ["theme-header/header/screen-counter-today-s-progress-counter-shown-in-the-header"]],
    // contract part-defaults/shapes, L8a-40
    ["K8a-20", "theme", "dyn.shape",
      "object: { corners?: square / soft / rounded / round / pill, radius_px?: number 0..48, border?: none / thin / medium / thick }",
      ["part-defaults/shapes/corners", "part-defaults/shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px",
        "part-defaults/shapes/borders"]],
    // contract theme-colours/readable, L8a-41
    ["K8a-21", "theme", "dyn.links.colour", "hex colour or theme role (one of the 14)",
      ["theme-colours/readable/brand-as-link-text-is-hard-to-read-on-the-page-suggested-ff6"]],
  ]);
  for (const key of KEYS_8A) expect(key.owner, key.id).toBe("8a");
});

it("includes the stored keys in the index and omits the three dropped IDs", () => {
  expect(ALL_KEYS.filter(key => key.owner === "8a")).toStrictEqual(KEYS_8A);
  const ids = ALL_KEYS.map(key => key.id);
  for (const dropped of ["K8a-09", "K8a-13", "K8a-15"]) expect(ids).not.toContain(dropped);
});

it("uses each stored path once within its record", () => {
  for (const record of new Set(KEYS_8A.map(key => key.record))) {
    const paths = KEYS_8A.filter(key => key.record === record).map(key => key.path);
    expect(new Set(paths).size, record).toBe(paths.length);
  }
});

it("carries only the drawn starts specified by the catalogue", () => {
  const starts = KEYS_8A.filter(key => "drawnStart" in key).map(key => [key.id, key.drawnStart]);
  expect(starts).toStrictEqual([
    ["K8a-02", "Normal"],
    ["K8a-03", "CAPITALS, spaced"],
    ["K8a-06", "Right"],
    ["K8a-08", "Site tagline"],
    ["K8a-14", "Site social links (from Site settings)"],
    ["K8a-16", "Outline"],
    ["K8a-17", "Above the field"],
    ["K8a-19", "number"],
  ]);
});

it("assigns the progress validators to 6a and marks padding as an added value", () => {
  const validators = KEYS_8A.filter(key => "validator" in key).map(key => [key.id, key.validator]);
  expect(validators).toStrictEqual([["K8a-05", "6a"], ["K8a-06", "6a"], ["K8a-19", "6a"]]);
  for (const key of KEYS_8A) expect(key.status, key.id).toBe(key.id === "K8a-12" ? "value" : "new");
});
