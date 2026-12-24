// Own saves of the settings on an Animation tab.
import type { OwnFamily } from "../dyn-look-p05-asold";

export const animation: OwnFamily = {
  controls: /\/animation\//,
  content: [
    [/^part-(number|date)\/.*live-line/, { dyn: { live_line: { live_line_under: { title: "Your result", line: "It is noted" } } } }],
  ],
};
