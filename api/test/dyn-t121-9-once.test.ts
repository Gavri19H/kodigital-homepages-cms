// A reading, no check: Fill Outline with funnel 12's theme, in the phone and on the visitor's page.
import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { F12, VISITOR, startWorld } from "./helpers/dyn-t121-world";
import { CHOICES, EYES, choose, drawn, js, openThemes, quiet, shot } from "./helpers/dyn-t121-themes";
it("T121 reading: Outline for the visitor", { timeout: 240_000 }, async () => {
  const w = await startWorld(390, { theme: F12 }); await openThemes(w); await choose(w.page, CHOICES[3]!, 2); await quiet(w); const phone = (await drawn(w.page))?.go, stored = w.theme(w.a).button_defaults;
  const v = await w.kit.open(390, 844); await v.goto(VISITOR + "/lg", { waitUntil: "domcontentloaded" }); await v.waitForTimeout(1500); await v.evaluate(EYES); const go = await js(v, "T121.visitor()"); await shot(v, "once-visitor");
  const out = JSON.stringify({ stored, phone, visitor: go }); process.stdout.write("ONCE " + out + "\n"); if (process.env.HAND_PICTURES) writeFileSync(process.env.HAND_PICTURES + "/ONCE.json", out); await w.close();
});
