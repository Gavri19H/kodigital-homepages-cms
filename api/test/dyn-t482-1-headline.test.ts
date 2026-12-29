import { describe, expect, it } from "vitest";
import { rowsFor } from "../src/public/leadgen/look/map";
import { funnel } from "./helpers/dyn-t482-headline";

describe("piece 6", () => {
  for (const width of ["390", "1280"] as const) {
    it("T482.1-13 P03:OL-50 headline preset overrides both facing section gaps " + width, async () => {
      // X68. The preset owns both edges. Editing one keeps the other step until it too is reset.
      const preset = rowsFor("part-headline").find(row => row.look.includes("place.above") && row.look.includes("place.below"));
      expect(preset?.kind, "headline space above and below must be mapped together").toBe("look");
      const base = (await funnel().gaps())[width];
      const zero = (await funnel("none").gaps())[width];
      const old = funnel("xl"), large = (await old.gaps())[width];
      for (const side of ["above", "below"] as const) {
        expect(large[side], "XL must override default gap " + side).toBeGreaterThan(base[side]);
        expect(zero[side], "None removes default gap " + side).toBeLessThan(base[side]);
      }
      await old.type({ "place.above": 77 });
      expect(old.stored()).toEqual({ old: undefined, look: { "place.above": 77, "place.below": "xl" } });
      const edited = (await old.gaps())[width];
      expect(edited.below).toBe(large.below);
      expect(edited.above - zero.above).toBeCloseTo(77, 0);
      await old.type({ "place.above": null, "place.below": null });
      expect((await old.gaps())[width]).toEqual(base);
    }, 60_000);
  }
});
