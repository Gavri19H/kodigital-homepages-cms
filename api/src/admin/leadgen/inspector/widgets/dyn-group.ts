import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "dyn-group";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "1",
  owns: [],
  source: { kind: "dyn-group", groupKey: "$config" },
});
