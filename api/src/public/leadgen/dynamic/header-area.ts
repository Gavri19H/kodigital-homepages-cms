import { getHeaderSettingsRoute, putHeaderSettingsRoute } from "../../../admin/leadgen/looks-header/settings";
import { projectHeaderArea, validateHeaderArea, type HeaderArea } from "./header-area/model";
import { registerDynAdminRoute, registerDynQuoteArea } from "./registry";

export function register(): void {
  registerDynQuoteArea({
    lane: "header-area", area: "header", packs: [],
    validate: validateHeaderArea,
    project: projectHeaderArea,
    sections(projected: HeaderArea | undefined) {
      return projected ? [projected.section] : [];
    },
  });
  registerDynAdminRoute(getHeaderSettingsRoute);
  registerDynAdminRoute(putHeaderSettingsRoute);
}
