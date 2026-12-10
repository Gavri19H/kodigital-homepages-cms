import type { ControlId } from "../../types";
import { theme } from "./reasons";

// Shared reason rows of theme-header (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "theme-header/header/show-the-header": theme,
  "theme-header/header/logo": theme,
  "theme-header/header/logo-file-cms-media-library": theme,
  "theme-header/header/logo-description-for-screen-readers": theme,
  "theme-header/header/logo-size": theme,
  "theme-header/header/logo-size-on-phones": theme,
  "theme-header/header/alignment": theme,
  "theme-header/header/brand-name-from-site-settings-override-here": theme,
  "theme-header/header/screen-counter-today-s-progress-counter-shown-in-the-header": theme,
  "theme-header/header/counter-side": theme,
  "theme-header/header/header-stays-on-top-while-scrolling": theme,
  "theme-header/header/header-background": theme,
  "theme-header/extras/tagline-under-the-logo": theme,
  "theme-header/extras/tagline-text": theme,
  "theme-header/extras/own-tagline": theme,
  "theme-header/extras/secure-badge": theme,
  "theme-header/extras/badge-text": theme,
};
