// T121 by hand: what the version before stores and says. Never part of the final test.
import { mkdirSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import { F12, startWorld } from "./helpers/dyn-t121-world";
const DIR = process.env.HAND_PICTURES ?? "/tmp/t121"; mkdirSync(DIR, { recursive: true });
it("walks", { timeout: 300_000 }, async () => {
  const w = await startWorld(1280, { theme: F12, second: true }), page = w.page, out: string[] = [];
  const note = async (what: string) => { await page.waitForTimeout(1800); out.push(`## ${what}\nstored ${w.raw(w.a)}\nwrites ${JSON.stringify(w.writes.splice(0))}\nlast preview ${w.previews.at(-1)?.path} ${w.previews.at(-1)?.body.slice(-420)}\nerrors ${await page.evaluate(`[...document.querySelectorAll("[role=alert], [role=status], [class*=error], [class*=toast], .is-invalid")].filter(e => e.checkVisibility() && e.innerText.trim()).map(e => e.className + ": " + e.innerText.trim().slice(0, 200)).join(" // ")`)}`); };
  const set = async (sel: string, v: string) => { const e = page.locator(sel); await e.fill(v); await e.blur(); };
  try {
    await page.goto(w.edit + "#tab=themes"); await page.waitForTimeout(5000); await note("open");
    const pad = '[data-theme-key="card_defaults.padding_px"]';
    await set(pad, "65"); await note("padding 65"); await page.screenshot({ path: `${DIR}/pad65.png` }); await set(pad, "16"); await note("padding 16"); await set(pad, ""); await note("padding empty");
    await page.evaluate(`document.querySelector('[data-role-reset=accent]').closest('details').open = true`);
    await page.locator('[data-role-pick=success][data-role-pick-for="palette.accent"]').click(); await note("accent success");
    await page.locator('[data-harmony-role=accent][data-harmony-step=darker]').click(); await note("accent darker");
    await page.locator('[data-role-reset=accent]').click(); await note("accent reset");
    await page.locator('[data-role-pick=border][data-role-pick-for="theme:card_defaults.background_role"]').click(); await note("card background border");
    await page.locator("#lg-variant-save").click(); await note("save"); await page.locator("#lg-variant-save").click(); await note("save again");
    await page.locator("#lg-theme-advanced > summary").click(); await note("advanced"); await page.locator("#lg-theme-advanced").screenshot({ path: `${DIR}/advanced.png` });
    out.push(String(await page.evaluate(`[...document.querySelectorAll("#lg-theme-advanced *")].filter(e => e.checkVisibility() && e.matches("input, button, select, label, p, code, span")).map(e => e.tagName + " " + [...e.attributes].map(a => a.name + "=" + a.value.slice(0, 60)).join(" ") + " :: " + (e.innerText || e.value || "").slice(0, 100)).slice(0, 60).join("\\n")`)));
    const adv = page.locator("#lg-theme-advanced input:visible").first(); if (await adv.count()) { await adv.fill("red"); await adv.blur(); await note("advanced red"); }
    await page.locator("#lg-theme-target-select").selectOption({ label: "Birch" }); await note("birch"); await page.screenshot({ path: `${DIR}/birch.png` });
    await page.goto(`${w.edit}?variant=${w.second}#tab=themes`); await page.waitForTimeout(5000);
    await page.getByText("Override for this variant").click(); await note("override"); await page.screenshot({ path: `${DIR}/override.png` });
    await page.locator('[data-theme-key="scales.radius"]').selectOption("sharp"); await note("override corners sharp");
    out.push(JSON.stringify(w.kit.database.prepare("SELECT * FROM leadgen_quote_variants WHERE public_id = ?").get(w.second)).slice(0, 1500));
    await page.getByText("Same as funnel").click(); await note("same"); out.push(JSON.stringify(w.asked));
  } catch (e) { out.push("STOPPED " + String(e)); } finally { writeFileSync(`${DIR}/walk.txt`, out.join("\n\n")); await w.close(); }
});
