import { registerL12AdminRoutes } from "../../../../admin/leadgen/dynamic/l12/flow-routes";
import { registerL12FlowTab } from "../../../../admin/leadgen/dynamic/l12/flow-tab";
import { registerDynAlwaysPack } from "../registry";
import { registerL12Area } from "./area";
import { registerL12Clone } from "./clone";
import { registerL12Ready } from "./ready";
import { registerL12ReportName } from "./report-name";
import { registerL12Rules } from "./rules";

export function register(): void {
  registerL12Area();
  registerL12Ready();
  registerL12ReportName();
  registerL12Rules();
  registerL12Clone();
  registerL12AdminRoutes();
  registerL12FlowTab();
  registerDynAlwaysPack({ lane: "l12", pack: "l12" });
}
