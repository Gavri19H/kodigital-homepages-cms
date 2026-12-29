import { describe, it } from "vitest";
import { auditA24 } from "./helpers/dyn-t484-a24";
import { frozenDiff } from "./helpers/dyn-t484-freeze";

describe("piece 1", () => {
  it("T484.1-3 P10:R8-188 Walk and Walk-fit causes and fixes delivered within the first hour", () => {
    const problems = auditA24();
    if (problems.length) throw new Error("Read L6a-02 against A24: " + problems.join(", "));
  });

  it("T484.1-5 P10:R7-472 auction, migrations, classic runtime and generated files stay within the allowed diff", () => {
    const problems = frozenDiff();
    if (problems.length) throw new Error(("Compared builder/integration and the working copy, saw " +
      problems.join(", ") + ". Expected frozen auction, new tables only, LG_DYN edits and integrator-only generation").replace(/\s+/g, " "));
  });
});
