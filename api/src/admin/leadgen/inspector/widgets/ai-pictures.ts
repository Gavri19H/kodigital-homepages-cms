import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "ai-pictures";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "6b",
  owns: [],
  source: { kind: "script", html: () => "", script: "" },
});
