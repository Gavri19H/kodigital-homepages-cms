import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "values";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: ["props.dyn.vars"],
  source: { kind: "dyn-group", groupKey: "vars" },
});
