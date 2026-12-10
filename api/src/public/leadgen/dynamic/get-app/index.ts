import { registerDynLibraryTile } from "../../../../admin/leadgen/dynamic/slots";
import { leadgenIconSvg } from "../../components/icons.generated";
import { COMPONENT_CATALOG } from "../../components/registry";
import { registerDynComponent } from "../registry";
import { projectGetApp, renderGetApp, validateGetApp } from "./model";

export function register(): void {
  const { category, scope, tokenSlots } = COMPONENT_CATALOG.ContinueButton;
  registerDynComponent({
    lane: "get-app",
    type: "GetApp",
    catalog: { category, scope, produces: "", tokenSlots },
    validate: validateGetApp,
    project: projectGetApp,
    renderServer: renderGetApp,
    packs: ["get-app"],
  });
  registerDynLibraryTile({
    lane: "get-app",
    dataName: "get-app",
    label: "Get the app",
    defaultType: "GetApp",
    defaultProps: { badge_look: "rating" },
    svg: leadgenIconSvg("device-mobile", 24),
  });
}
