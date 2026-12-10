// Frozen after the ENGINE-EXT C8 registry addition (OWNERSHIP.md, rule 7).
export { WIDGET_IDS } from "./ids";
import "./custom-kept";
import "./lock";
import "./advanced";
import "./answers-table";
import "./saved-values";
import "./rules";
import "./values";
import "./units";
import "./vehicle";
import "./address";
import "./phone";
import "./date";
import "./media";
import "./timeline";
import "./list";
import "./colour";
import "./font";
import "./frame";
import "./ai-pictures";
import "./build-checklist";
import "./offers-legacy";
import "./dyn-group";
import "./value-ref";
import "./funnel-board";
import "./flow-settings";
import "./checkout";
export { publishFieldsScript } from "./publish";
import { registerInspectorWidget } from "../adapter";
import { sectionSettingsWidget } from "../spec/screens-editor";

registerInspectorWidget(sectionSettingsWidget);

export { inspectorWidgets } from "../adapter";
