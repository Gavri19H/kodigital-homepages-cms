// Look role "progress_track" (X34): the progress bar's track inside the progress row — the classic bar's
// .lg-progress-track and the bars the named-steps / counter script draws ([data-lg-progress-track]).
import type { RoleDef } from "../roles";

// X57 #42: only the classic track takes the frame's thickness. Both tracks take a stored fill (X38).
export const CLASSIC_PROGRESS_TRACK = ".lg-progress-track";

export const role: RoleDef = {
  id: "progress_track", label: "Progress track", owner: "S2",
  elements: [
    { part: "frame", selector: CLASSIC_PROGRESS_TRACK, within: "progress_row" },
    { part: "frame", selector: "[data-lg-progress-track]", within: "progress_row" },
  ],
};
