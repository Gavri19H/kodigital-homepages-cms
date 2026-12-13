import { registerL4Admin } from "../../../../admin/leadgen/dynamic/l4";
import { registerDynCloneStep, registerDynOptionGroup, registerDynSectionField } from "../registry";
import { buttonLookGroup, group } from "./button-action";
import { step } from "./clone";
import { secretGroup } from "./copy-secret";
import { delayField, field } from "./continue-timing";

export function register(): void {
  registerDynOptionGroup(group);
  registerDynOptionGroup(buttonLookGroup);
  registerDynOptionGroup(secretGroup);
  registerDynSectionField(field);
  registerDynSectionField(delayField);
  registerDynCloneStep(step);
  registerL4Admin();
}
