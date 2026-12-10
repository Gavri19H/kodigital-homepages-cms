import type { ControlId } from "../../types";

// Shared reason rows of part-trust (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-trust/content/show": "NEEDS: a stored choice for Both across badges and logos.",
  "part-trust/content/logos": "NEEDS: L4-03b / L1-G4-22. Existing LogoStrip props.logos rows need mediaId and alt editors. E28 keeps the multi-logo strip retired.",
  "part-trust/style/logo-height": "NEEDS: a strip-wide logo height. Each stored logo can have its own size.",
};
