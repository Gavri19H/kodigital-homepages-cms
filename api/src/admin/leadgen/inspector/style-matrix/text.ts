import { alignment, native, rows } from "./model";

export const DONE = true;
const rich = { text: "root emphasis link value" };

export const text = rows("text", {
  "part-headline": rich,
  "part-subheadline": rich,
  "part-text": { text: rich.text + " eyebrow quote body number item", group: "list" },
  "part-legal": rich,
  "part-highlight": { group: "root panel tiles tile", text: "number label small tileLabel tileNumber" },
  "part-iconlist": { group: "root item", illustration: "icon", text: "label line" },
  "part-trust": { group: "root", text: "icon label title", picture: "logo" },
  "part-divider": { group: "root", box: "rule", text: "word" },
}, {
  ...alignment("headline subheadline highlight trust"),
  ...native("text legal", "root", "align", "alignment", "props.dyn.text_look.align"),
  ...native("iconlist", "root", "align", "alignment", "props.dyn.icon_list_style.align"),
  ...native("headline subheadline", "root", "size", "size", "props.dyn.title_appearance.size_px"),
  ...native("text trust", "root", "size", "size", "props.dyn.text_look.size_px"),
  ...native("text trust", "root", "lineHeight", "line-height", "props.dyn.text_look.line_height_pct"),
  ...native("highlight", "number", "size", "number-size", "props.dyn.highlight_style.number_size_px"),
});
