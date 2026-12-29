import { describe, it } from "vitest";
import { features, runProofs, verify } from "./helpers/dyn-t484-features";

// Collect the original files together once. Each keeps Vitest's configured
// case limits and module isolation. A failure in one never suppresses another.
const selected = Object.entries(features).filter(([key]) => ["F11", "B4", "B7"].includes(key));
const reports = await runProofs(selected.flatMap(([, names]) => names));

describe("piece 5", () => {
  for (const [feature, names] of selected)
    it(`T484.1-1 P10:HO-124 ${feature} ships 390 and 1280`, () => verify(reports, names));
});
