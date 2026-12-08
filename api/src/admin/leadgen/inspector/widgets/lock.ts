import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "lock";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "1",
  owns: [],
  source: { kind: "script", html: () => "", script: "" },
});
