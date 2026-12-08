import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "frame";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "8b",
  owns: [],
  source: { kind: "script", html: () => "", script: "" },
});
