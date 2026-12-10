import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "phone";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: ["props.phone_format"],
  source: {
    kind: "legacy-dom",
    selector: "[data-content-phoneformat-block]",
    populate: "populatePhoneFormatControls",
    collect: "collectPhoneFormat",
  },
});
