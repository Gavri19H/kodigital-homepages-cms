import { registerL1StudioGroups } from "../../../../admin/leadgen/dynamic/l1/studio-vars";
import { registerL1AdminRoutes } from "../../../../admin/leadgen/dynamic/l1/variables-routes";
import { registerL1VariablesTab } from "../../../../admin/leadgen/dynamic/l1/variables-tab";
import { registerDynOptionGroup } from "../registry";
import { registerL1Area } from "./area";
import { registerL1Clone } from "./clone";
import { L1_INPUT_GROUPS } from "./inputs";
import { registerL1Ready } from "./ready";
import { registerL1RuleFields } from "./rules";
import { registerL1SectionVars } from "./section-vars";
import { registerL1Source } from "./source";
import { varsOption } from "./vars-option";
import { registerL1VisitorRoute } from "./visitor-route";

export function register(): void {
  registerDynOptionGroup(varsOption);
  for (const group of L1_INPUT_GROUPS) registerDynOptionGroup(group);
  registerL1Area();
  registerL1Ready();
  registerL1Source();
  registerL1SectionVars();
  registerL1RuleFields();
  registerL1Clone();
  registerL1VisitorRoute();
  registerL1AdminRoutes();
  registerL1VariablesTab();
  registerL1StudioGroups();
}
