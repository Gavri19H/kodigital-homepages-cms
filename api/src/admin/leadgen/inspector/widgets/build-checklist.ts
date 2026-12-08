import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "build-checklist";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "9b",
  owns: [],
  source: { kind: "script", html: () => "", script: "" },
});
