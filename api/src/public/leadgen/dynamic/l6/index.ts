// L6 Visual + frame styles
import { registerDynFrameProgressStyle, registerDynInspectorGroup, registerDynLibraryTile, registerDynThemeTab } from "../../../../admin/leadgen/dynamic/slots";
import { visualInspector, visualStyleInspector } from "../../../../admin/leadgen/dynamic/l6/inspector";
import { cycleChoicesRoute, visualKindsInspector } from "../../../../admin/leadgen/dynamic/l6/inspector-kinds";
import { progressGetRoute, progressPutRoute } from "../../../../admin/leadgen/dynamic/l6/progress-handlers";
import { progressStyles } from "../../../../admin/leadgen/dynamic/l6/progress-style";
import { visualsThemeTab } from "../../../../admin/leadgen/dynamic/l6/theme-tab";
import { ratingInspector, ratingTile } from "../../../../admin/leadgen/dynamic/l6/rating-inspector";
import { visualTile } from "../../../../admin/leadgen/dynamic/l6/tile";
import { registerDynAdminRoute, registerDynCloneStep, registerDynComponent, registerDynQuoteArea, registerDynThemeGroup } from "../registry";
import { progressCloneStep } from "./clone";
import { progressArea } from "./progress-area";
import { ratingDef } from "./rating";
import { visualsThemeGroup } from "./theme-visuals";
import { visualDef } from "./visual-def";

export function register(): void {
  registerDynComponent(visualDef);
  registerDynLibraryTile(visualTile);
  registerDynInspectorGroup(visualInspector);
  registerDynInspectorGroup(visualKindsInspector);
  registerDynInspectorGroup(visualStyleInspector);
  registerDynComponent(ratingDef);
  registerDynLibraryTile(ratingTile);
  registerDynInspectorGroup(ratingInspector);
  registerDynThemeGroup(visualsThemeGroup);
  registerDynThemeTab(visualsThemeTab);
  registerDynQuoteArea(progressArea);
  registerDynCloneStep(progressCloneStep);
  progressStyles.forEach(registerDynFrameProgressStyle);
  registerDynAdminRoute(progressGetRoute);
  registerDynAdminRoute(progressPutRoute);
  registerDynAdminRoute(cycleChoicesRoute);
}
