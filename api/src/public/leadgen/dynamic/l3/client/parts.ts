import type { LgDynHooks } from "../../client/hooks";
import { compareHooks } from "./compare";
import { countUpHooks } from "./count-up";
import { mediaHooks } from "./media";

export { countUpIsOn } from "./count-up";
export const partHooks: Partial<LgDynHooks>[] = [countUpHooks, mediaHooks, compareHooks];
