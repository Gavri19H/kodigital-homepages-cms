import type { Page } from "./dyn-t249";
import { measure, NAMES, type State } from "./dyn-t290";
import { measureNone } from "./dyn-t305";

// T305.1 shows Split and In the funnel only after a variant is picked.
export const namesFor = (state: State) => state === "offer-rules-none" ? NAMES.slice(0, 3)
  : state === "offer-rules" ? [...NAMES, "Rules"] : NAMES;
export const measureVariant = (p: Page, state: State) =>
  state === "offer-rules-none" ? measureNone(p) : measure(p, state);
