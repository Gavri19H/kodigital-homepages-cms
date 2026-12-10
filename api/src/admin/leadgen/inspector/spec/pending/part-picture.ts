import type { ControlId } from "../../types";

// Shared reason rows of part-picture (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-picture/content/show": "NEEDS: pass the resolved site's logo to the ImageBlock renderer and render video in script-free previews.",
  "part-picture/style/height": "NEEDS: the ImageBlock renderer must consume design_overrides.size.height for both the site logo and media.",
};
