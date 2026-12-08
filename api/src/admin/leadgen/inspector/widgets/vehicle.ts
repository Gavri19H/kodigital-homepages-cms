import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "vehicle";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: [],
  source: { kind: "script", html: () => "", script: "" },
});
