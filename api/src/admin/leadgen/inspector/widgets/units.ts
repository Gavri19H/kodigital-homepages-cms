import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "units";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: [],
  source: { kind: "script", html: () => "", script: "" },
});
