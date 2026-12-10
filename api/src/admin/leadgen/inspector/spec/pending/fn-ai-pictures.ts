import type { ControlId } from "../../types";
import { pictures } from "./reasons";

// Shared reason rows of fn-ai-pictures (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-ai-pictures/create/describe-the-picture-once": pictures,
  "fn-ai-pictures/create/how-many": pictures,
  "fn-ai-pictures/create/what-changes-between-them": pictures,
  "fn-ai-pictures/create/style-the-cms-ai-image-presets": pictures,
  "fn-ai-pictures/create/shape-and-size": pictures,
  "fn-ai-pictures/create/cost": pictures,
  "fn-ai-pictures/create/btns-9": pictures,
  "fn-ai-pictures/results/created": pictures,
  "fn-ai-pictures/results/btns-2": pictures,
  "fn-ai-pictures/results/change-only-this-picture": pictures,
  "fn-ai-pictures/size-and-crop/crop-to-the-box": pictures,
  "fn-ai-pictures/size-and-crop/btns-3": pictures,
  "fn-ai-pictures/size-and-crop/checks": pictures,
  "fn-ai-pictures/upload-and-library/add-a-picture": pictures,
  "fn-ai-pictures/upload-and-library/search-the-library-same-search-as-the-cms-media-page": pictures,
  "fn-ai-pictures/upload-and-library/library": pictures,
};
