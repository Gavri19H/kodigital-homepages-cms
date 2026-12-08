import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "colour";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "8b",
  owns: [],
  source: { kind: "script", html: () => "", script: "" },
});
