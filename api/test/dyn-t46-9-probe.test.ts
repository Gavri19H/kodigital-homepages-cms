import { mkdirSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import { EDITOR, button, editSection, go, next, openStage, press, until, words, yesNo, type Page } from "./helpers/t39-stage";
const dir = process.env.HAND_PICTURES ?? "/tmp/hand-pictures"; mkdirSync(dir, { recursive: true });
let n = 0;
async function shot(p: Page, name: string, sel = "body") {
  const f = `${dir}/${String(++n).padStart(2, "0")}-${name}`;
  await p.screenshot({ path: f + ".png" }).catch(() => {});
  writeFileSync(f + ".aria.txt", await p.locator("body").ariaSnapshot().catch(e => String(e)));
  writeFileSync(f + ".html", await p.locator(sel).first().evaluate((r: any) => r.outerHTML.replace(/<(script|style)[\s\S]*?<\/\1>/g, "")).catch(e => String(e)));
}
it("probe", async () => {
  const s = await openStage();
  const step = async (name: string, f: () => Promise<unknown>) => { try { await f(); console.log("P ok", name); } catch (e) { console.log("P FAIL", name, String(e).slice(0, 300)); } };
  await s.send("POST", "/offers", { offer_name: "Cover", provider: "Cover", activity: "Buyers", vertical: "finance", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-39"], calls_provider_api: true, bid_source: "response", cap_enabled: false });
  const welcome = await s.section("Welcome", [words("Welcome text"), next(1)], { activity: "Readers" });
  const ready = await s.section("Ready", [yesNo("Ready?", "ready"), words("A text one", 1), words("C ".repeat(200), 2), next(2)], { activity: "Readers" });
  const f = await s.funnel("Hidden", welcome, [ready], "Readers"); s.link("hid", f.id, null);
  for (const w of [1280, 390]) {
    const p = await s.open(w); p.setDefaultTimeout(8000);
    await step("open" + w, () => go(p, editSection(ready, f.id)));
    await shot(p, `sec-${w}`);
    await step("add" + w, () => until(p, p.locator("[data-part-id]").filter({ visible: true }), () => p.locator('[data-rail-tab="add"]:visible').click()));
    console.log("PARTS", w, JSON.stringify(await p.locator("[data-part-id]").evaluateAll((l: any[]) => l.map(e => `${e.dataset.partId}|${e.textContent.replace(/\s+/g, " ").trim()}`))));
    for (const id of ["part-bars-chart", "part-stars"]) { await step(id + w, () => p.locator(`[data-part-id="${id}"]:visible`).first().click()); await p.waitForTimeout(900); await shot(p, `${id}-${w}`); }
    await step("showwhen" + w, () => press(p, "Show when")); await p.waitForTimeout(400); await shot(p, `when-${w}`);
    await step("cond" + w, () => button(p, /\+ (Condition|Add a show\/hide rule)/).click()); await p.waitForTimeout(700); await shot(p, `cond-${w}`);
    console.log("SENT", JSON.stringify(p.sent.map(x => x.path)));
  }
  for (const w of [1280, 390]) {
    const p = await s.open(w); p.setDefaultTimeout(8000);
    await step("board" + w, () => go(p, f.edit)); await shot(p, `board-${w}`);
    await step("tab" + w, () => until(p, p.locator('[data-insp-tab-btn="Name and activity"]').filter({ visible: true }), () => p.locator("[data-tab=builder]:visible").first().click()));
    await step("na" + w, () => p.locator('[data-insp-tab-btn="Name and activity"]:visible').first().click()); await p.waitForTimeout(800); await shot(p, `name-${w}`);
    await step("set" + w, () => until(p, p.locator("[data-quote-activity]").filter({ visible: true }), () => button(p, "Settings").click())); await shot(p, `settings-${w}`);
    await step("chip" + w, () => p.locator("[data-quote-activity]:visible").first().click()); await p.waitForTimeout(800); await shot(p, `choice-${w}`);
    console.log("SENT", JSON.stringify(p.sent.map(x => x.path)));
  }
  await s.close?.();
}, 400_000);
