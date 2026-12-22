// Look role "slider" (draw-api v1 §5): the slider's track. Selectors verified at 537a7f60 (components/presets.ts):
// renderNumberRangeQuestion :1652 → part-slider draws `.lg-range-track` in the single :1406, stepper :1500 and dual /
// from_to :1564 forms (base rule designs/default-funnel/styles.ts:1413; the page script reads it,
// dynamic/l1/client/inputs-slider.ts:276). Its filled bar `.lg-range-fill` (:1407, runtime/render.ts:156) and handle
// `.lg-range-handle` (:1349) are other elements inside it: the frozen state model only lets a state part end with one
// of the role's own elements, so they are not declared here (gap, reported). The dial form's ring
// `.lg-range-radial-outer` (:1631) draws filled and unfilled in one conic background, not a track: not declared. No
// picked / hover / off style exists on the track today.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "slider", label: "Slider", owner: "S4",
  elements: [
    { part: "part-slider", selector: ".lg-range-track" },
  ],
};
