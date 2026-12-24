// Look role "link": linked words. Legal line (dynamic/legal): the sanitized copy's own `a`, a linked phrase or pop-up
// opener `.lg-legal-link` (client/pack.ts:14, index.ts:32 :126) and the older Text part's `[data-l2-link]`; the old Link
// colour and Link decoration are drawn on exactly these three (index.ts:87).
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "link", label: "Link", owner: "S3",
  elements: [
    { part: "part-legal", selector: "div.lg-legal a" },
    { part: "part-legal", selector: "div.lg-legal .lg-legal-link" },
    { part: "part-legal", selector: "div.lg-legal [data-l2-link]" },
  ],
};
