import { registerDynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { registerDynInspectorGroup } from "../slots";
import { groups as buttonGroups } from "./button-inspector";
import { screensHandler } from "./screens-handler";
import { groups as timingGroups } from "./timing-inspector";

export function registerL4Admin(): void {
  registerDynAdminRoute({ lane: "l4", method: "GET", path: "screens", handler: screensHandler });
  buttonGroups.forEach(registerDynInspectorGroup);
  timingGroups.forEach(registerDynInspectorGroup);
}
