// By hand, throwaway: walks as an operator and saves pictures.
import { mkdirSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import { EDITOR, button, editSection, go, next, openStage, until, words, yesNo } from "./helpers/t39-stage";
const dir = process.env.HAND_PICTURES ?? "/tmp/hand-pictures"; mkdirSync(dir, { recursive: true });
it("by hand", async () => {
  const s = await openStage(), when = (value: string) => ({ conditional: { when: "ready", op: "eq", value } });
  await s.send("POST", "/offers", { offer_name: "Cover", provider: "Cover", activity: "Buyers", vertical: "finance", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-39"], calls_provider_api: true, bid_source: "response", cap_enabled: false });
  await s.section("First", [next(1)], { activity: "Readers" });
  const quote = async (name: string, activity: string) => String((await s.send("POST", "/quotes", { quote_name: name, funnel_name: name, activity, verticals: ["finance"], status: "active" })).public_id);
  const summer = await quote("Summer", "Buyers"); await quote("Long ago", "Old");
  const bars = (id: string, v: string) => ({ type: "Visual", question_id: id, props: { kind: "bars", fill: { value: { num: 0 }, seconds: 1, show: "none" }, bars: { direction: "across", shares: false, items: [{ label: "Miles", value: { num: 10 } }] } }, ...when(v) });
  const parts = [yesNo("Ready?", "ready"), bars("v1", "true"), bars("v2", "false"), { type: "Rating", question_id: "r1", props: { stars: 5 }, ...when("true") }, { type: "Rating", question_id: "r2", props: { stars: 5 }, ...when("false") },
    { ...words("Your plan is ready and waiting for you this morning", 1), ...when("true") }, { ...words("Your plan is ready and waiting for you this evening", 2), ...when("false") }, { ...words("We made this plan from what you told us about your days and your walks and your sleep, ".repeat(5).slice(0, 400), 3), ...when("true") }, next(2)];
  for (const w of [1280, 390]) {
    const p = await s.open(w, 1000), ready = await s.section(`Ready ${w}`, parts), pic = (n: string) => p.screenshot({ path: `${dir}/${w}-${n}.png` });
    await go(p, editSection(ready)); await p.waitForTimeout(1500); await pic("1-opened");
    const hidden = p.locator("[data-canvas-hidden-pick]").filter({ visible: true });
    await hidden.last().scrollIntoViewIfNeeded(); await hidden.last().hover(); await p.waitForTimeout(600); await pic("2-list-long-name");
    await hidden.nth(3).click(); await p.waitForTimeout(1200); await p.locator('[data-insp-tab-btn="Show when"]:visible, [role=tab]:visible').first().scrollIntoViewIfNeeded(); await pic("3-second-stars-pressed");
    await go(p, `${EDITOR}/admin/leadgen/quotes/${summer}/edit`);
    const tab = p.locator('[data-insp-tab-btn="Name and activity"]').filter({ visible: true });
    await until(p, tab, () => button(p, "Board").click()); await tab.first().click(); await p.waitForTimeout(900);
    const choice = p.locator('[data-insp-control$="name-and-activity/activity"] select');
    writeFileSync(`${dir}/${w}-board-options.txt`, (await choice.locator("option").allTextContents()).join("\n"));
    // A closed browser choice opens outside the picture: shown as an open list for the picture only.
    await pic("4-board"); await choice.evaluate((e: any) => { e.size = e.options.length; e.style.height = "auto"; }); await choice.scrollIntoViewIfNeeded(); await pic("5-board-activities");
  }
  await s.close();
}, 300_000);
