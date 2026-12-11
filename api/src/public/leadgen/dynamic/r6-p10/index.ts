import { extendDynOptionGroupTypes, registerDynOptionGroup } from "../registry";
import { chartGroup } from "./options";

export function register(): void {
  extendDynOptionGroupTypes("r6-p10", "pull_up", ["Visual"]);
  registerDynOptionGroup(chartGroup);
}
