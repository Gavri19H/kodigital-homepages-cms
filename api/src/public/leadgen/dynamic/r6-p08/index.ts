import { registerDynAdminRoute } from "../registry";
import { scratchChoices } from "./choices";

import { registerContainerOptions } from "./containers";
import { registerStageOptions } from "./stages";
import { registerStoryOptions } from "./story";

export function register(): void {
  registerContainerOptions();
  registerStageOptions();
  registerStoryOptions();
  registerDynAdminRoute(scratchChoices);
}
