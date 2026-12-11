import type { KeyDef } from "./index";

export const KEYS_R6_P14: readonly KeyDef[] = [{
  id: "KR6-P14-01", record: "section", path: "dyn.create_account", owner: "9a", status: "new",
  type: "sparse registration form settings",
  backs: [
    "action/after-success", "style/eye-to-show-the-password", "style/field-look", "style/labels",
    "animation/how-it-appears", "animation/starts", "animation/extra-wait-before-it-starts", "animation/keeps-drawing-attention",
    "style/more-placement/fine-tune-position-up-to-48-px-each-way",
    "style/more-placement/space-above-and-below-overrides-the-section-gap", "content/advanced/raw-part-data",
    "style/more-placement/width-in-its-row", "style/more-placement/side-by-side-with-the-next-part",
    "style/more-placement/pull-up-over-the-part-above", "content/advanced/saved-looks",
  ].map(suffix => "part-create-account/" + suffix),
}, {
  // FULL-FD (C-18): "Look for the whole funnel" is M02's quote area part_looks, entry "part-create-account"
  // ({ "dyn.create_account.<key>": value }). "Saved looks" are M01's component-presets list (KV lg-component-presets,
  // component_type "part-create-account", look { key: value }).
  id: "KR6-P14-02", record: "quote-area:part_looks", path: "part-create-account", owner: "9a", status: "new",
  type: "object (dyn.create_account.<key> -> value; keys field_look, labels, show_password, enter, start, delay_s, loop)",
  backs: ["part-create-account/style/look-for-the-whole-funnel"],
}];
