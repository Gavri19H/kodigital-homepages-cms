import { afterAll, beforeAll, it } from "vitest";
import { EDITOR } from "./helpers/t02-nothing-lost";
import { parts, startKit, settings, type Kit } from "./helpers/dyn-t91-hands";
let kit: Kit;
beforeAll(async () => { kit = await startKit(); }, 60_000);
afterAll(async () => { await kit?.close(); });
for (const origin of [EDITOR, "http://127.0.0.1:4555"]) for (const two of [0, 1, 2]) it("probe", async () => {
  const q = await kit.quote("P" + two + origin.length, ["Start", "Roof"].map(h => ({ headline: h, parts: parts("x") })));
  if (two) { const b = await kit.send("POST", `/quotes/${q.id}/funnels`, { funnel_name: "B" });
    await kit.send("PUT", `/variants/${b.variants[0].public_id}`, { pages: [{ name: "1", slots: [{ kind: "fixed", section_id: q.sections[0] }] }] });
    if (two === 2) { const { token } = await kit.send("GET", `/dyn/looks-move/${b.public_id}/compare`); console.log("PROBE move", JSON.stringify(await kit.send("POST", `/dyn/looks-move/${b.public_id}`, { token })).slice(0, 300)); } }
  kit.live(q);
  const p = await kit.open(1280, 1000, origin);
  await p.goto(`${origin}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`);
  await settings(p, "theme-header", "Header", "theme-header/header/show-the-header").catch(() => {}); await p.waitForTimeout(1500);
  console.log("PROBE", origin, two, (await p.locator("[data-insp-control]").evaluateAll((a: any[]) => a.filter(e => /theme-header\/header/.test(e.dataset.inspControl)).map(e => e.dataset.inspControl.split("/").pop() + (e.checkVisibility() ? "" : "(HIDDEN)")))).join(", "));
}, 90_000);
