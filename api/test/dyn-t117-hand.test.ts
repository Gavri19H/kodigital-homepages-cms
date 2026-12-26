// A look at the seven panels as a person meets them (words, fields, buttons, requests). No expectation; throwaway.
import { it } from "vitest";
import { byEdit, pick, press, say, settle, startWorld, onTop } from "./helpers/dyn-t117-editor";
import { mkdirSync } from "node:fs";
const DIR = process.env.HAND_PICTURES || "/tmp/hand"; mkdirSync(DIR, { recursive: true });
for (const width of [1280, 390]) it("look " + width, { timeout: 600_000 }, async () => {
  const w = await startWorld(width, { second: true }); await byEdit(w); const page = w.page; let n = 0, seen = 0;
  const look = async (what: string) => { await settle(page).catch(() => {}); const d = await page.evaluate(`(() => { const F = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")].filter(T117.seen).map(e => [e.tagName[0] + ":" + e.type, e.getAttribute("aria-label") || e.labels?.[0]?.innerText || e.placeholder, String(e.value).slice(0, 30), Object.keys(e.dataset).filter(k => !/t117/.test(k)).join()].join("~"));
      const B = [...document.querySelectorAll("button, summary, a[href]")].filter(T117.seen).map(e => (e.innerText || e.ariaLabel || "").trim().replace(/\\s+/g, " ").slice(0, 40) + (e.disabled ? "(off)" : "") + "{" + Object.keys(e.dataset).filter(k => !/t117/.test(k)).join() + "}"); return { F: F.slice(0, 45), B: B.slice(12, 60), T: [...document.querySelectorAll("[role=alert], [role=status], .toast, dialog[open], [role=dialog]")].filter(T117.seen).map(e => e.innerText.slice(0, 700)), words: T117.panel().slice(0, 1200) }; })()`).catch(e => String(e));
    say(`${width} ${what}`, { d, w: width > 800 ? w.writes.slice(seen).map(x => [x.method, x.path, x.body.slice(0, 500)]) : 0 }); seen = w.writes.length; await page.screenshot({ path: `${DIR}/${++n}-${what.replace(/\W+/g, "-")}-${width}.png` }); };
  const go = async (name: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { say(name + " STOPPED", String(e).slice(0, 700)); } await look(name); };
  const again = async () => { await page.goto("about:blank"); await page.goto(w.edit); await settle(page); };
  const kit = w.kit, db = kit.database as any, q = await kit.ask("/api/admin/leadgen/quotes/" + w.id, { method: "GET" }).then((r: any) => r.json()).catch(e => String(e));
  say("quote", JSON.stringify(q).slice(0, 1500));
  const own = async (sel: string) => { const b = page.locator(sel).filter({ visible: true }).first(); say(width + " own", [sel, await b.isEnabled(), await b.boundingBox()]); await b.click(); await page.waitForTimeout(1500); };
  const dirty = async (name: string, sel: string, f: () => Promise<unknown>) => { await go(name + " changed", f); await go(name + " own", () => own(sel)); };
  await go("prep", async () => {
    const d = db.prepare("SELECT id, public_id FROM leadgen_sections WHERE section_name = 'Details'").get();
    const p = await kit.send("POST", "/sections", { section_name: "Offer box", headline_text: "Offer box", activity: "quote_funnel", vertical: "health", status: "active", continue_mode: "button", display_mode: "popup", content_json: { components: [{ type: "ContinueButton", question_id: "go_box", props: { label: "Continue" } }] } });
    const v = db.prepare("SELECT public_id FROM leadgen_funnel_variants ORDER BY id LIMIT 1").get().public_id;
    await kit.send("PUT", "/variants/" + v, { pages: [{ slots: [{ kind: "fixed", section_id: d.id }] }, { slots: [{ kind: "fixed", section_id: p.id }] }] });
  });
  await again(); await go("popups2", () => pick(page, "Logic", "Pop-ups")); await dirty("popups2", "[data-l7-save]", () => press(page, "Add a pop-up rule"));
  await again(); await pick(page, "Logic", "Variables"); await dirty("vars", "[data-l1-save]", () => page.locator('[data-l1-sample][aria-label="Sample value for City"]').first().fill("Boston"));
  await again(); await pick(page, "Data"); await dirty("data", "[data-l11-save]", () => page.locator('input[type=button][aria-label="Row on · Answer"]:visible').first().click());
  await again(); await pick(page, "Data"); await go("data connector", () => page.locator("[data-l11-add]:visible").first().click());
  await again(); await pick(page, "Launch", "A/B"); await go("ab c", () => press(page, "Create A/B test")); await go("ab s", () => page.locator("[data-start-experiment]:visible").click()); await go("ab v", () => page.locator("#lg-add-variant").click());
  await go("ab dialog", () => page.locator("dialog[open] button:visible:enabled, [role=dialog] button:visible:enabled").filter({ hasText: /add|create|copy|continue/i }).last().click());
  await again(); await go("ab2", () => pick(page, "Launch", "A/B")); await dirty("ab2", "button:text-is('Save allocations')", async () => { const L = page.locator("[data-alloc-input]:visible"), n = await L.count(); say("shares", n); for (let i = 0; i < n; i++) await L.nth(i).fill(i ? "40" : "60"); });
  await again(); await pick(page, "Launch", "Activation"); await dirty("act address", "[data-save-activation]", () => page.locator("[data-site-slug]:visible").first().fill("kept-way"));
  await dirty("act on", "[data-save-activation]", () => page.locator("[data-site-enabled]:visible").first().click());
  await again(); await pick(page, "Screens", "Settings"); await dirty("settings", "[data-funnel-settings-save]", async () => { await (await import("./helpers/dyn-t117-editor")).field(page, "Lander headline").then(f => f.fill("Kept words")); });
  await w.close();
});
