import { extendDynOptionGroupTypes, registerDynOptionGroup } from "../registry";
import { registerTrustEditor } from "./trust";
import { titleAppearance } from "./title-appearance";

export function register(): void {
  registerDynOptionGroup(titleAppearance);
  registerTrustEditor();
  extendDynOptionGroupTypes("r6-p06", "legal", ["TextBlock"]);
}
