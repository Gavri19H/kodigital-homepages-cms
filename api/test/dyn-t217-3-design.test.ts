import { describe, it } from "vitest";
import { check, inSpring, shoot } from "./helpers/dyn-t217-page";
for (const width of [390, 1280]) describe(width + "px", () => {
  it("T217 set-up", () => inSpring(width, async s => {
    const why = await shoot(s.p, "data-grid");
    check(!why, "The picture", why);
  }), 90_000);
});
