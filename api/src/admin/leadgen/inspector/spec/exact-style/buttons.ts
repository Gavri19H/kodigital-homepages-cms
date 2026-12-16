import type { Presets } from "./groups";

export const presets: Presets = {
  "part-button": {
    root: {
      size: { size: "dimensions", position: "position", "more-style/alignment": "align" },
      box: { corners: "corners", colour: "background", "more-style/shadow": "shadow" },
      text: { letters: "capitals" },
    },
    buttonLabel: { text: { "label-weight": "weight", "label-size": "size" } },
    disabled: { box: { "disabled-fill": "background" } },
  },
  "part-yes-no": {
    root: { size: { width: "width", alignment: "align" } },
    answer: { size: { "more-style/height": "dimensions" }, box: { corners: "corners", "card-colour": "background" } },
    yes: {
      size: { "yes-button/size": "dimensions" }, box: { "yes-button/colour": "background" },
      text: { "yes-button/text-colour": "colour", "yes-button/text": "weight" },
    },
    no: { size: { "no-button/size": "dimensions" }, box: { "no-button/colour": "background" } },
  },
  "part-sticky": {
    root: { size: { "inner-space": "padding", "stick-to": "position" }, box: { background: "background", shadow: "shadow" } },
  },
};
