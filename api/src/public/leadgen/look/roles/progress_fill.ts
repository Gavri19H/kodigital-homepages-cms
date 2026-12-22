// Look role "progress_fill" (X34): the filled part of the progress bar inside the progress row — the classic bar's
// .lg-progress-fill and the script-drawn fill ([data-lg-progress-fill]).
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "progress_fill", label: "Progress fill", owner: "S2",
  elements: [
    { part: "frame", selector: ".lg-progress-fill", within: "progress_row" },
    { part: "frame", selector: "[data-lg-progress-fill]", within: "progress_row" },
  ],
};
