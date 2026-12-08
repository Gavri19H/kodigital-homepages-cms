import { containerGroups } from "../../../../admin/leadgen/dynamic/l3/container";
import { textImageGroups } from "../../../../admin/leadgen/dynamic/l3/text-image";
import { registerDynInspectorGroup } from "../../../../admin/leadgen/dynamic/slots";
import { registerDynAlwaysPack, registerDynOptionGroup } from "../registry";
import { l3OptionGroups } from "./options";
import { registerL3RankVariables } from "./rank";

export function register(): void {
  registerDynAlwaysPack({ lane: "l3", pack: "l3-prefetch" });
  for (const option of l3OptionGroups) registerDynOptionGroup(option);
  registerL3RankVariables();
  for (const group of [...textImageGroups, ...containerGroups]) registerDynInspectorGroup(group);
}
