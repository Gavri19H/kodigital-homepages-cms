import { registerInspectorWidget } from "../adapter";
import type { ValueMapEntry } from "../types";

export const WIDGET_ID = "timeline";

export const MOTION_ABSENT_OPTION = {
  appear: "Funnel default",
  starts: "With the section timing",
  attention: "No",
} as const;

export const MOTION_VALUE_MAP: Record<keyof typeof MOTION_ABSENT_OPTION, readonly ValueMapEntry[]> = {
  // The part's "fade_up" starts at translateY(16px). "fade" changes only opacity (l5/client/motion.ts:26–29).
  appear: [
    { option: "None", stored: "none" },
    { option: "Fade up", stored: "fade_up" },
    { option: "Slide in", stored: "slide" },
    { option: "Pop", stored: "pop" },
  ],
  // A positive wait with section timing uses start "delay" (l5/motion-option.ts:27).
  starts: [
    { option: "When the part above finishes", stored: "after_prev" },
    { option: "When scrolled into view", stored: "scroll" },
  ],
  attention: [
    { option: "Pulse", stored: "pulse" },
    { option: "Shine", stored: "shine" },
    { option: "Float", stored: "float" },
  ],
};

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "4",
  owns: ["props.dyn.motion"],
  source: { kind: "script", html: () => "", script: "" },
});
