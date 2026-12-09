import type { ScalarBinding } from "../../types";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-test-links";
const id = (label: string) => controlId(entry, "Content", label);

// dynamic/l12/area.ts:416 accepts true or omission. Switching off deletes the stored field.
export const testAllBinding: ScalarBinding = {
  kind: "scalar", owner: "quote-area:flow", key: "existing:test_all", path: "test_all", presence: { on: true },
};

export const part: EntrySpecPart = {
  entry,
  bindings: {
    // mark, force and fresh belong to POST /dyn/l8/test-link (dynamic/l8/test-link-handler.ts:52).
    [id("Mark as a test visit")]: { kind: "action", action: "test-link-mark" },
    [id("Force a product offer")]: { kind: "action", action: "test-link-force" },
    [id("Start fresh (clear saved progress, answers and timers)")]: { kind: "action", action: "test-link-fresh" },
    [id("")]: { kind: "action", action: "test-link" },
    [id("Test link")]: { kind: "readonly", source: "computed", describe: "test-link.url" },
  },
  pendingReasons: {
    [id("Treat every visit as a test")]:
      `NEEDS: lane 1 versioned ${testAllBinding.owner} sample for conformance check 4 (${testAllBinding.path})`,
  },
};
