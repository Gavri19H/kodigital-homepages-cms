import { registerDynOptionGroup } from "../registry";
import { varsOption } from "./vars-option";

export function register(): void {
  registerDynOptionGroup(varsOption);
}
