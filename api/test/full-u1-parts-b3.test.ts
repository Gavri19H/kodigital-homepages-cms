// FULL-U1 (sweep B3): Pop-up › Action › After an answer › "Go to a screen" before a screen is chosen shows its reason
// on the row and writes nothing; it never throws an uncaught InspectorSaveError at the page (sweep: 5 page errors).
// The driven proof is the Chromium run (FULL-U1 evidence b3.mjs: 0 page errors, then a chosen screen saves 200).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const p09 = readFileSync(new URL("../src/admin/leadgen/inspector/widgets/r6/p09.ts", import.meta.url), "utf8");

describe("FULL-U1 B3 — After an answer › Go to a screen is a step, not a page error", () => {
  it("shows the reason and returns instead of throwing", () => {
    expect(p09).not.toContain("throw saveError(slot, 'After an answer'");
    expect(p09).toContain("if (view.value === null) { saveError(slot, 'After an answer', 'Choose the screen to go to.'); return; }");
  });
});
