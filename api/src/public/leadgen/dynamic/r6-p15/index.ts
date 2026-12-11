import { registerBoardAb } from "./board-ab-server";
import { registerCheckPreference } from "./check-preference";
import { registerThemeDefaults } from "./theme-defaults";

export function register(): void {
  registerBoardAb();
  registerCheckPreference();
  registerThemeDefaults();
}
