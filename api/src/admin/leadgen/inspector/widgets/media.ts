import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "media";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "4",
  owns: [],
  source: { kind: "script", html: () => "", script: "" },
});
