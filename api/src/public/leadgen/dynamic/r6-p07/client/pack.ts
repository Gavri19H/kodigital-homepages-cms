import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { foldStyle } from "../fold-style";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

// C-20: "When the slides finish" is the section's l4 continue_timing (l4/client/timing.ts holds and
// releases Continue or moves on). This pack only styles fold-out titles and lines.
const hooks: Partial<LgDynHooks> = {
  decorateComponent(comp) {
    const node = comp as typeof comp & { dyn?: { display_details?: { title_size_px?: number; title_weight?: string; title_size?: string; line_colour?: string } } };
    const settings = node.dyn?.display_details;
    if (!settings) return;
    if ((settings.title_size || settings.title_size_px || settings.title_weight || settings.line_colour) && !document.getElementById("lg-fold-details")) {
      const style = document.createElement("style");
      style.id = "lg-fold-details";
      style.textContent = foldStyle;
      document.head.appendChild(style);
    }
  },
};
if (typeof window !== "undefined") window.__LG_DYN__?.register("r6-p07", hooks);
