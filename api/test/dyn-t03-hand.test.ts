// T03 by hand, on GitHub: walks as a person would and keeps pictures. Never part of the final test.
import type { Page } from "playwright";
import { afterAll, beforeAll, it } from "vitest";
import { EDITOR, VISITOR, WIDTHS, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { click, texts, typeOver, until } from "./helpers/dyn-t03-rows";

let kit: Awaited<ReturnType<typeof openKit>>;
const DIR = process.env.HAND_PICTURES ?? "hand-pictures", T = 240_000;
const cont = { type: "ContinueButton", question_id: "c", props: { label: "Continue" } }, text = (id: string, t: string): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: t } });
const shot = async (p: Page, name: string, w: number, fullPage = false) => { await p.waitForTimeout(400); await p.screenshot({ path: `${DIR}/${name}-${w}.png`, fullPage }); };
const mid = (p: Page, sel: string) => p.locator(sel).filter({ visible: true }).first().evaluate((e: any) => e.scrollIntoView({ block: "center" })).catch(() => {});
const says = async (p: Page, what: string, re: RegExp) => console.log(`HAND ${what}: ${[...new Set((await texts(p)).filter(t => re.test(t) && t.length < 260))].join(" // ")}`);
/** On a phone the part's panel may stand behind a button; a press by the page itself reaches it as well. */
const press = (p: Page, sel: string) => click(p, sel).catch(() => p.locator(sel).first().evaluate((e: any) => e.click()));

beforeAll(async () => { kit = await openKit(); kit.env.LEADGEN_REDIRECT_URL_ALLOWLIST = "allowed.example.com"; }, T);
afterAll(async () => { await kit?.close(); });

for (const w of WIDTHS) {
  it(`the four boxes at ${w}`, async () => {
    const q = await kit.quote(`Boxes ${w}`, [{ headline: "One", parts: [text("a", "Hello"), cont] }]);
    const o = String((await kit.send("POST", "/offers", { offer_name: "Sample offer", provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpc",
      bid_source: "static", calls_provider_api: 0, cap_enabled: 0, placements: ["p1"], static_bid_value: 1, static_bid_currency: "USD", static_order: 2 })).public_id);
    await kit.send("PATCH", `/offers/${o}`, { region_rules: [{ dimension: "state", action: "exclude", values: ["CA"], priority: 7, enabled: true }] });
    await kit.send("POST", `/quotes/${q.id}/routing-rules`, { rule_name: "Way", priority: 5, match_mode: "all", conditions_json: { groups: [] }, redirect_pct: 50, redirect_url: "https://allowed.example.com/go" });
    for (const [name, tab, sel] of [["order", "Card", 'input[aria-label="Order among fixed-price offers"]'], ["region", "Who can get it", "[data-rule-field=priority]"]] as const) {
      const p = await kit.open(w, 1000); await p.goto(`${EDITOR}/admin/leadgen/offers/${o}/edit`);
      await until(p, p.locator(sel).first(), () => press(p, `[data-insp-tab-btn="${tab}"]`));
      await typeOver(p, p.locator(sel).first(), "-1"); await press(p, "[data-insp-host-save]"); await p.waitForTimeout(1500); await mid(p, sel);
      await says(p, `${name} ${w}`, /must be|0 or higher|fix the|failed/i); await shot(p, `1-${name}`, w); await p.context().close();
    }
    for (const [name, sel, v] of [["priority", "#lg-qr-priority", "-1"], ["redirect-percent", "[data-qr-redirect-pct]", "101"], ["redirect-address", "[data-qr-redirect-url]", "https://other.example.com/go"]] as const) {
      const p = await kit.open(w, 1000); await p.goto(`${EDITOR}/admin/leadgen/quotes/${q.id}/edit`);
      await until(p, p.locator("#lg-qr-name"), () => press(p, ".lg-qr-card [data-qr-edit]"));
      await typeOver(p, p.locator(sel), v); await press(p, "[data-qr-save]"); await p.waitForTimeout(1200); await mid(p, ".lg-qr-error");
      await says(p, `${name} ${w}`, /must be|0 or higher|allowlist|valid/i); await shot(p, `1-${name}`, w); await p.context().close();
    }
  }, T);
  it(`the look panels at ${w}`, async () => {
    const q = await kit.quote(`Panels ${w}`, [{ headline: "One", parts: [text("a", "Hello"), cont] }]);
    const id = String((await kit.send("POST", "/themes", { name: `Sample ${w}`, roles: { brand_primary: "#1B3A5C", accent: "#2E6BB0", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } })).item.id);
    for (const [name, url, before] of [["theme", `/admin/leadgen/themes?theme=${id}`, []], ["funnel", `/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`, ["[data-tab=templates]", "[data-template-view=settings]"]]] as const) {
      const p = await kit.open(w, 1000); await p.goto(EDITOR + url); await p.waitForTimeout(1000);
      for (const b of before) { await press(p, b); await p.waitForTimeout(500); }
      const kind = p.locator('[data-look-kind-toggle="slot"]');
      await until(p, kind, async () => { await press(p, "[data-insp-screen=part-defaults]"); await press(p, '[data-insp-tab-btn="Answers"]'); });
      await kind.click(); await p.locator('[data-look-kind="slot"] [data-look-tab-toggle="place"]').click(); await mid(p, '[data-look-kind="slot"] [data-look-tab-toggle="place"]');
      console.log(`HAND ${name} ${w}, part slot, Placement: ${(await p.locator('[data-look-kind="slot"] [data-look-key]').filter({ visible: true }).evaluateAll((l: any) => l.map((e: any) => e.getAttribute("data-look-key")))).join(", ")}`);
      await shot(p, `2-${name}-panel`, w); await p.context().close();
    }
  }, T);
  it(`side by side at ${w}`, async () => {
    const q = await kit.quote(`Row ${w}`, [{ headline: "One", parts: [text("a", "Hello left"), text("b", "World right"), cont] }]);
    const side = '[data-insp-control="part-text/style/more-placement/side-by-side-with-the-next-part"]', p = await kit.open(w, 1000);
    const url = `${EDITOR}/admin/leadgen/sections/${q.sections[0]}/edit?quote_id=${q.id}&funnel=${q.funnel}`;
    const show = () => until(p, p.locator(side), async () => { await press(p, "[data-outline-row=part]"); await press(p, '[data-insp-tab-btn="Style"]');
      if (!await p.locator(side).isVisible()) await p.locator("[data-insp-entry=part-text] summary").filter({ hasText: /^More placement$/, visible: true }).first().click({ timeout: 2000 }); });
    await p.goto(url); await show(); await p.locator(`${side} [data-insp-option^="Yes"]`).click(); await press(p, "#lg-section-save"); await p.waitForTimeout(2000);
    await p.goto(url); await show(); await mid(p, side); await shot(p, "2-part-panel-after-reload", w); await p.context().close();
    kit.live(q); const v = await kit.open(w, 900); await v.goto(`${VISITOR}/lg`); await v.getByText("Hello left").first().waitFor(); await shot(v, "2-page", w); await v.context().close();
  }, T);
  it(`Checks at ${w}`, async () => {
    const popup = async (n: string) => String((await kit.send("POST", "/sections", { section_name: `${n} ${w}`, activity: "quote_funnel", vertical: "life", headline_text: n, status: "active", display_mode: "popup", continue_mode: "button", content_json: { components: [text("x", n), cont] } })).public_id);
    const q = await kit.quote(`Checks ${w}`, [{ headline: "Start", parts: [text("a", "Hello"), cont] }, { headline: "Target", parts: [text("a", "There"), cont] }]), [one, two] = [await popup("One"), await popup("Two")], s = q.sections[0]!;
    const rules = (l: string[]) => kit.send("PUT", `/dyn/l7/settings?quote=${q.id}`, { rules: l.map((popup, i) => ({ id: `r${i}`, popup, trigger: { kind: "manual" }, where: [s], once: true })) });
    await rules([one, two]);
    await kit.send("PATCH", `/sections/${s}`, { content_json: JSON.stringify({ components: [
      { type: "ButtonAnswerGroup", question_id: "q", question_key: "size", internal_field: "size", answer_type: "enum", required: true, props: { label: "Which size", auto_advance: false, dyn: { after_answer: { then: "go_to", go_to: { small: q.sections[1] } } } },
        choices: [{ label: "Small one", value: "small", analytics_id: "s_s" }, { label: "Big one", value: "big", analytics_id: "s_b" }] },
      { ...text("t", "Read the terms here"), props: { role: "body", text: "Read the terms here", dyn: { linked_words: { links: [{ words: "terms", popup: two }] } } } },
      { type: "ContinueButton", question_id: "b", props: { label: "Tell me more", dyn: { button_action: { do: "popup_open", popup: one } } } }] }) });
    await kit.send("PUT", `/variants/${q.variant}`, { sections: [{ section_id: (kit.database.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(s) as Obj).id, position: 0 }] }); await rules([]);
    for (const x of [q.sections[1], one, two]) await kit.send("DELETE", `/sections/${x}`);
    const p = await kit.open(w, 1000); await p.goto(`${EDITOR}/admin/leadgen/sections/${s}/edit?quote_id=${q.id}&funnel=${q.funnel}`); await p.waitForTimeout(2500);
    await until(p, p.locator("[data-studio-check-panel]"), () => press(p, "[data-studio-validation-chip]")); await p.waitForTimeout(1200);
    await says(p, `Checks ${w}`, /no longer/i); await shot(p, "3-checks", w); await p.context().close();
  }, T);
}
