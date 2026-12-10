// INT-M18: registers L2's Section settings widget (spec/screens-editor.ts) as an ordered side-effect import,
// so the registry order matches WIDGET_IDS (an import is evaluated before any module-body statement).
import { registerInspectorWidget } from "../adapter";
import { sectionSettingsWidget } from "../spec/screens-editor";

registerInspectorWidget(sectionSettingsWidget);
