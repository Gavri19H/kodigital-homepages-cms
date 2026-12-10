import type { ControlId } from "../../types";
import { content } from "./reasons";

// Shared reason rows of part-highlight (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-highlight/content/number": "NEEDS: a range editor for K6b-02 and K6b-30. Switching to One number must also clear the far endpoint.",
  "part-highlight/content/or-a-value": "NEEDS: L1-G4-32. The value-ref picker needs a format action and the selected range endpoint.",
  "part-highlight/content/written-as": "NEEDS: L1-G4-32. A format belongs only to the variable branch of the selected ValueRef.",
  "part-highlight/content/several-stats": content,
  "part-highlight/content/tiles-under-the-number": "NEEDS: L4-03b / L1-G4-22. BigNumber tiles have named fields, picked spans and per-row rules.",
  "part-highlight/style/number-size": content,
  "part-highlight/style/number-weight": content,
  "part-highlight/style/label-position": content,
  "part-highlight/style/tile-labels": content,
  "part-highlight/style/number-colour": content,
  "part-highlight/animation/speed": "NEEDS: L6a-21 / K6a-08. BigNumber accepts count_up, but its validator does not accept speed.",
  "part-highlight/animation/tiles-appear": content,
  "part-highlight/animation/gap-between-tiles": content,
  "part-highlight/action/show-a-tile-only-when": "NEEDS: L4-03b / L1-G4-22. BigNumber tiles have named fields, picked spans and per-row rules.",
};
