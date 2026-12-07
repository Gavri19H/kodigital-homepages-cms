import { registerL4Admin } from "../../../../admin/leadgen/dynamic/l4";
import { registerDynCloneStep, registerDynOptionGroup, registerDynSectionField } from "../registry";
import { group } from "./button-action";
import { step } from "./clone";
import { field } from "./continue-timing";

export function register(): void {
  registerDynOptionGroup(group);
  registerDynSectionField(field);
  registerDynCloneStep(step);
  registerL4Admin();
}
