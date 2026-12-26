import { afterAll, beforeAll, it } from "vitest";
import { EDITOR } from "./helpers/t02-nothing-lost";
import { parts, startKit, settings, type Kit } from "./helpers/dyn-t91-hands";
let kit: Kit;
beforeAll(async () => { kit = await startKit(); }, 60_000);
afterAll(async () => { await kit?.close(); });
for (const how of ["logo", "order", "both"]) it("probe", async () => {
  const id = async (n: string) => (await kit.send("POST", "/sections", { section_name: n + how, headline_text: n, activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button", content_json: { components: parts("x") } })).public_id;
  const q = await kit.send("POST", "/quotes", { quote_name: "P" + how, funnel_name: "P" + how, activity: "quote_funnel", verticals: ["life"], status: "active" });
  const all = [q.funnels[0]]; const second = () => kit.send("POST", `/quotes/${q.public_id}/funnels`, { funnel_name: "B" });
  if (how !== "logo") all.push(await second());
  for (const f of all) {
    await kit.send("PUT", `/variants/${f.variants[0].public_id}`, { pages: [{ name: "1", slots: [{ kind: "fixed", section_id: await id("Start" + f.public_id) }] }] });
    const { token } = await kit.send("GET", `/dyn/looks-move/${f.public_id}/compare`); await kit.send("POST", `/dyn/looks-move/${f.public_id}`, { token });
  }
  kit.live({ id: q.public_id });
  if (how !== "order") kit.database.prepare("INSERT OR IGNORE INTO site_settings (site_id, key, value) VALUES ('sample', 'site_logo_url', '/media/hero.webp')").run();
  const p = await kit.open(1280, 1000, EDITOR);
  await p.goto(`${EDITOR}/admin/leadgen/quotes/${q.public_id}/edit?funnel=${q.funnels[0].public_id}`);
  await settings(p, "theme-header", "Header", "theme-header/header/show-the-header").catch(() => {}); await p.waitForTimeout(1500);
  const box = p.locator('[data-insp-control="theme-header/header/show-the-header"] input');
  console.log("PROBE", how, await box.isChecked(), (await p.locator("[data-insp-control]").evaluateAll((a: any[]) => a.filter(e => /theme-header\/header/.test(e.dataset.inspControl) && !e.checkVisibility()).map(e => e.dataset.inspControl.split("/").pop()))).join(", "));
  console.log("PROBE chain", how, await p.locator('[data-insp-control="theme-header/header/counter-total"]').first().evaluate((e: any) => { const out = []; for (; e; e = e.parentElement) if (e.hidden || (globalThis as any).getComputedStyle(e).display === "none") out.push(e.outerHTML.slice(0, 260)); return out.join(" ## "); }).catch(String));
}, 90_000);
