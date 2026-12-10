import { registerInspectorWidget } from "../../adapter";
import { visualWidgetScript } from "../../../../../public/leadgen/dynamic/r6-p10/editor-controls";
import { barsWidgetScript } from "../../../../../public/leadgen/dynamic/r6-p10/bars-widget";
import { registerRatingWidget } from "../../../../../public/leadgen/dynamic/r6-p10/rating-widget";
import { bindChartCanvas } from "../../../../../public/leadgen/dynamic/r6-p10/canvas";

registerInspectorWidget({ id: "r6-p10", lane: "4", owns: [],
  source: { kind: "script", html: () => "", script: visualWidgetScript + bindChartCanvas },
});
registerInspectorWidget({ id: "r6-p10-2", lane: "4", owns: [],
  source: { kind: "script", html: () => "", script: barsWidgetScript },
});
registerRatingWidget();
