// Look role "headline" (draw-api v1 §5; §10 CR-S3-2 (1)): the screen headline and a Text part's heading.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "headline", label: "Headline", owner: "S2",
  elements: [
    { part: "part-headline", selector: "h1.lg-headline" },
    { part: "part-text", selector: "h2.lg-text-heading" },
  ],
};
