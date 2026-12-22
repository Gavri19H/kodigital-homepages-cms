// Look role "progress_track" (X34): the progress bar's track inside the progress row — the classic bar's
// .lg-progress-track and the bars the named-steps / counter script draws ([data-lg-progress-track]).
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "progress_track", label: "Progress track", owner: "S2",
  elements: [
    { part: "frame", selector: ".lg-progress-track", within: "progress_row" },
    { part: "frame", selector: "[data-lg-progress-track]", within: "progress_row" },
    { part: "part-in-page-progress", selector: "[data-lg-inpage-progress]", only: ["place.variant"] },
  ],
};
