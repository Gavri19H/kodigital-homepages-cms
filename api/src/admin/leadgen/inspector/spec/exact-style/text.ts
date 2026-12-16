import type { Presets } from "./groups";

const alignment = { alignment: "align" };
const placement = { ...alignment, width: "width", "more-placement/height": "height" };
const ink = { "text-colour": "colour" };
const title = { ...ink, size: "size" };
const copy = { ...title, weight: "weight" };
const body = { ...copy, "line-height": "lineHeight" };
const box = { "box-colour": "background", "box-shape": "corners" };

// The line-height control supports both the native percentage and exact pixels.
export const presets: Presets = {
  "part-headline": { root: { size: placement, text: copy } },
  "part-subheadline": { root: { size: placement, text: title } },
  "part-text": { root: { size: placement, text: body, box } },
  "part-legal": {
    root: { size: { ...alignment, position: "position" }, text: { ...ink, size: "size" } },
    link: { text: { "link-colour": "colour" } },
  },
  "part-highlight": {
    root: { size: placement },
    panel: { box: { "panel-colour": "background" } },
    number: { text: { "number-size": "size", "number-weight": "weight", "number-colour": "colour" } },
    tileLabel: { text: { "tile-labels": "capitals" } },
  },
  "part-iconlist": {
    root: { size: alignment, text: { "text-size": "size" } },
    icon: { text: { "icon-size": "size", "icon-colour": "colour" } },
  },
  "part-trust": {
    root: { size: alignment, text: body, box },
    icon: { text: { "icon-colour": "colour" } },
    logo: { size: { "logo-height": "height" } },
  },
  "part-divider": {
    root: { size: { height: "height" } },
    rule: { size: { "line-width": "width" }, box: { "line-colour": "border", line: "borderWidth" } },
  },
};
