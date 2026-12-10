import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";

const entries = ["existing-funnels", "fn-check"] as const;

export const EXISTING_SAVE_ACTION = "existing-save";
export const EXISTING_WHAT_YOU_SEE = "existing-funnels:what-you-see";

// L1-30: "Save 1 change" / "Undo" call the host's own guarded save and the Studio's undo
// (engine.ts registers the handler); "What you see" lists the catalogue's own rows.
const bindings: Record<ControlId, Binding> = {
  "existing-funnels/when-you-save/save": { kind: "action", action: EXISTING_SAVE_ACTION },
  "existing-funnels/when-it-opens/what-you-see": { kind: "readonly", source: "computed", describe: EXISTING_WHAT_YOU_SEE },
};

export const spec: SpecFile = {
  lane: "1",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !Object.hasOwn(bindings, id)),
};
