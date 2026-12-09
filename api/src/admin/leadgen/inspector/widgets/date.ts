import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "date";

const boundEditor = {
  populate: "populateDateBound",
  fill: ["record", { config: "bound" }],
  // The select runs collectDateBound and the native date input runs collectValidationProp.
  // Both listeners write the selected node before the event reaches the widget slot.
  direct: true,
  collect: "",
} as const;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: ["props.min", "props.max"],
  source: {
    kind: "legacy-dom",
    selector: ":not(*)", // An unconfigured slot has no date bound to move.
    populate: "",
    collect: "",
    uses: {
      min: { ...boundEditor, roots: ['[data-vprop="min"]'] },
      max: { ...boundEditor, roots: ['[data-vprop="max"]'] },
    },
  },
});
