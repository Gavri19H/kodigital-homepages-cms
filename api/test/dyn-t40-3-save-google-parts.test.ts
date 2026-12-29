import { planChoice } from "./helpers/event-plan-choice";
// T40.3: what Save, Google Analytics and the Parts filter say. Written from the page alone, before any product code of it
// was read. The funnel is T40.2's after its row 4; the site is published before the Checkout is added.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { plan, add, applyCell, cell, choose, done, edit, fill, offered, PICKER, post, POST, press, reads, save, say, split, startT40, value, type Obj, type Page, type Quote } from "./helpers/dyn-t40-kit";
import { openPlace } from "./helpers/quote-tabs";

const T = 120_000, SITE_ID = "G-ZX98YU76TR";
const SIX = ["select_plan", "begin_checkout", "add_payment_info", "purchase", "account_created", "stripe_promo_validated"];
let t: Awaited<ReturnType<typeof startT40>>, page: Page, q: Quote, s: Awaited<ReturnType<typeof split>>;
beforeAll(async () => {
  t = await startT40(); q = await t.funnel({ lists: true });
  t.put(q, [post], [cell("email_given", "join", [value("goal", "answer:nick")])]);
  await t.live(q); s = await split(t, q);
  page = await t.operator(); await t.connectors(page, q); await add(page, "amplitude"); await done(page); await save(page);
  await t.send("PUT", `/dyn/l8/auctions/${s.auction}/members`, { members: [{ offer: s.A, share: 50 }, { offer: s.B, share: 50 }] });
  await t.send("PATCH", "/variants/" + q.variant, { auction_id: s.id }).catch(() => t.send("PUT", "/variants/" + q.variant, { auction_id: s.id }));
}, T);
afterAll(async () => { await t?.close(); }, 30_000);
beforeEach(async () => { await page?.context().close().catch(() => {}); page = await t.operator(); });
const blue = async () => (await t.stored(q)).connectors.find((c: Obj) => c.name === "Blue") as Obj | undefined;
const usual = () => page.locator('input[aria-label^="Add the usual events"]:visible, button:visible:has-text("Add the usual events")');
async function haveBlue() { if (await blue()) return; await t.connectors(page, q); await add(page, "ga4_server"); await fill(page, "name", "Blue"); await fill(page, "url", "https://post.example/g/collect"); await done(page); await save(page); expect(await blue(), "SET-UP: Blue is stored").toBeTruthy(); }
const refs = (c: Obj) => JSON.stringify(c.fields).match(/"var":"[^"]+"/g)?.map((x) => x.slice(7, -1)) ?? [];
const section = async () => {
  await page.goto(`https://editor.test/admin/leadgen/sections/${q.screens.End}/edit?quote_id=${q.id}`); await page.waitForTimeout(1200);
  await page.locator('[data-outline-qid="q_pay"] [data-outline-row]').first().click(); await page.waitForTimeout(700);
  // T238: Checkout puts Price list and Timer under More.
  const more = page.locator("summary:visible").filter({ hasText: /^\s*More\s*$/ }).first();
  if (!await more.evaluate((e: any) => e.parentElement.open)) await more.click();
};
const field = (label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true }).first();
// T263: a short list may be drawn as one bar of buttons, the pressed one being what is picked.
const picked = (label: string) => field(label).evaluate((e: any) => {
  const list = e.tagName === "SELECT", all = [...(list ? e.options : e.querySelectorAll("button"))];
  const chosen: any = list ? e.selectedOptions[0] : all.find((b: any) => b.getAttribute("aria-pressed") === "true");
  return { picked: (chosen?.textContent ?? "").trim() as string, options: all.map((o: any) => o.textContent.trim() as string) };
});
const checkout = () => t.send("PATCH", "/sections/" + q.screens.End, { content_json: { components: [{ type: "QuestionHeadline", question_id: "t_end", bind: "section_headline" }, { type: "TextBlock", question_id: "e1", props: { role: "body", text: "That is all." } },
  { type: "Checkout", question_id: "q_pay", props: { source: { offer: s.A }, mode: "buy", show: { plans: true, summary: false, payment: false, guarantee: false } } }, { type: "ContinueButton", question_id: "e2", props: { label: "Continue" } }] } });
// A saved section opens itself again (?quote_id=…&q=q_pay&tab=content); the next page is opened only after that has loaded.
const saveForAll = async () => {
  const again = page.waitForEvent("load"), all = page.getByRole("button", { name: /^Save for all/ }).filter({ visible: true }).first();
  await page.locator("#lg-section-save").click();
  if (await Promise.race([again.then(() => false), all.waitFor().then(() => true)])) await all.click();
  await again;
};
const storedCheckout = () => t.partsOf(q.screens.End!).find((p) => p.question_id === "q_pay") as Obj;

describe("T40.3", () => {
  it("row 1: Samples shows [Nickname] and name@example.com", async () => {
    await page.goto(q.at); await openPlace(page, "dyn-variables"); await page.waitForTimeout(700); await page.locator('[data-insp-tab-btn="Samples"]:visible').click(); await page.waitForTimeout(300);
    const box = (n: string) => page.locator(`[aria-label="Sample value for ${n}"]:visible`).inputValue(); const got = [await box("Nickname"), await box("Email")]; say("3.1", got);
    expect(got).toEqual(["[Nickname]", "name@example.com"]);
  }, T);

  it("row 2: a saved Amplitude key shows its last four, leaves nothing unsaved, and is still there when reopened", async () => {
    await t.connectors(page, q); await edit(page, "Amplitude"); await fill(page, "api_key", "local-key-1357"); await press(page, "Save key");
    await page.getByText("•••• 1357", { exact: true }).filter({ visible: true }).first().waitFor(); await done(page); await page.waitForTimeout(500);
    const unsaved = await reads(page, /unsaved/i); say("3.2", { unsaved, savePressable: await page.locator("[data-l11-save]:visible").isEnabled() }); expect(unsaved).toEqual([]);
    await t.connectors(page, q); await edit(page, "Amplitude"); const again = await reads(page, /•••• /); say("3.2 reopened", again); expect(again.join(" ")).toMatch(/•••• 1357/);
  }, T);

  it("row 3: Question names used as fields has Nickname alongside nick", async () => {
    await t.connectors(page, q); await page.locator("[data-insp-screen=scr-event-plan]:visible").click(); await page.waitForTimeout(600);
    await page.getByText("Names in reports", { exact: true }).click();
    const heads = await reads(page, /^Questions$/i), rows = (await page.locator("tr:visible").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => /nick/i.test(x)); say("3.3", { heads, rows });
    expect(heads.length).toBeGreaterThan(0); expect(rows).toContain("Nickname nick");
  }, T);

  it("row 4: Blue shows the site's Measurement ID, read-only", async () => {
    await haveBlue(); await t.connectors(page, q); await edit(page, "Blue"); const seen = await reads(page, /G-ZX98YU76TR|Measurement ID/); say("3.4", seen);
    expect(seen).toContain(SITE_ID); expect(await page.locator("input:visible, textarea:visible").evaluateAll((e) => e.filter((x: any) => /G-ZX98/.test(x.value) && !x.readOnly && !x.disabled).length)).toBe(0);
  }, T);

  it("row 5: Add the usual events gives Blue its six cells", async () => {
    await haveBlue(); await t.connectors(page, q); await plan(page); await page.locator('summary[aria-label="Blue options"]').click(); expect(await usual().count()).toBe(1); await usual().first().click(); await page.waitForTimeout(500); expect(await usual().count()).toBe(0);
    const shown = (await page.locator("[data-l11-cell-key]:visible").allInnerTexts()).filter((x) => x !== "join"); await save(page);
    const own = t.cells(await t.stored(q), (await blue())!.id); say("3.5", { shown, stored: own.map((c) => [c.moment, c.event, c.rules]), refs: [...new Set(own.flatMap(refs))] });
    expect(shown.sort()).toEqual([...SIX].sort()); expect(own.map((c) => c.event).sort()).toEqual([...SIX].sort());
    for (const c of own) { expect(JSON.stringify(c.fields.find((f: Obj) => f.name === "tid")?.source)).toMatch(/measurement_id/); expect(refs(c).filter((r) => /^answer:|email|phone/.test(r))).toEqual([]); expect(c.rules.screens ?? []).toEqual([]); }
  }, T);

  it("rows 6 and 7: ep.one and ep.two are refused by name, the edits stay; without them the six are saved and Post is as before", async () => {
    await haveBlue(); const before = await t.stored(q), id = (await blue())!.id; t.put(q, before.connectors, before.plan.map((r: Obj) => ({ ...r, cells: r.cells.filter((c: Obj) => c.connector_id !== id) })).filter((r: Obj) => r.cells.length));
    const post0 = t.cells(await t.stored(q), POST); await t.connectors(page, q); await plan(page); await page.locator('summary[aria-label="Blue options"]').click(); await usual().first().click(); await page.waitForTimeout(500);
    const open = async () => { await page.locator("[data-l11-cell-key]:visible").filter({ hasText: /^purchase$/ }).click(); await page.waitForTimeout(500); }, names = () => page.locator("[data-l11-cell][open] [name=field_name]");
    await open(); const had = await names().count();
    for (const n of ["ep.one", "ep.two"]) { await page.locator("[data-l11-add-field]:visible").click(); await page.waitForTimeout(200); await names().last().fill(n); await planChoice(page.locator("[data-l11-cell-field]").last(), "source_kind", "Fixed value"); await page.waitForTimeout(200); await page.locator("[data-l11-cell][open]").getByLabel("Fixed value", { exact: true }).last().fill("x"); }
    await applyCell(page); const closed = !await page.locator("[data-l11-cell][open]").count(); if (closed) await save(page);
    const lines = [...new Set((await page.locator("[role=status]:visible, [role=alert]:visible").allInnerTexts()).flatMap((x) => x.split("\n")).map((x) => x.trim()).filter((x) => /ep\./.test(x)))], stored = t.cells(await t.stored(q), id); say("3.6", { closed, lines, stored: stored.length });
    for (const n of ["ep.one", "ep.two"]) { expect(lines.filter((x) => x.includes(n) && /Purchase/.test(x) && /Blue/.test(x) && /"purchase"/.test(x) && /ep\. prefix/.test(x)), n).toHaveLength(1); }
    expect(lines).toHaveLength(2); expect(stored).toEqual([]);
    if (closed) await open(); expect(await names().count()).toBe(had + 2); expect(await names().last().inputValue()).toBe("ep.two");
    for (const _ of [1, 2]) await page.locator("[data-l11-cell][open] [data-l11-remove-field]").last().click(); await applyCell(page); await save(page);
    const now = await t.stored(q); say("3.7", t.cells(now, id).map((c) => c.event)); expect(t.cells(now, id).map((c) => c.event).sort()).toEqual([...SIX].sort()); expect(t.cells(now, POST)).toEqual(post0);
  }, T);

  const partList = () => page.locator("select[name=parts]:visible").evaluate((e: any) => [...e.options].map((o: any) => o.text.trim() as string));
  async function seen() { await t.connectors(page, q, true); await page.locator('[aria-label="Add cell for Part seen and Post"]:visible').click(); await page.waitForTimeout(500); await page.locator("select[name=screens]:visible").selectOption(q.screens.Details!); await page.waitForTimeout(500); }
  it("row 8: Parts lists only Details' parts, by report and editor name", async () => {
    await seen(); const list = await partList(); say("3.8", list); expect(list).toContain('nick · sent as "Nickname"'); expect(list.filter((x) => /email|Hello|Your address|That is all|Bye/i.test(x))).toEqual([]); expect(list.some((x) => /Swim|hobbies/i.test(x))).toBe(true);
  }, T);

  it("row 9: Post gets one 'seen', for the part Nickname", async () => {
    await seen(); await page.locator("select[name=parts]:visible").selectOption({ label: 'nick · sent as "Nickname"' }); await page.locator("input[name=event]:visible").fill("seen");
    await page.locator("[data-l11-add-field]:visible").click(); await page.locator("[name=field_name]:visible").fill("part"); await page.locator("[data-dyn-var-target^=l11-plan]:visible").click(); await offered(page); await page.locator(PICKER + " input[type=search]").fill("part name"); await page.waitForTimeout(400); await choose(page, /This moment: part name/i); await applyCell(page); await save(page);
    say("3.9 stored", t.cells(await t.stored(q), POST).filter((c) => c.event === "seen").map((c) => [c.rules, c.fields]));
    const v = await t.visit(); try { await v.on("Hello."); await v.press("Continue"); await v.on("About you."); await v.page.locator('input[placeholder="Type here"]').scrollIntoViewIfNeeded(); await v.quiet(); const got = v.toPost().filter((x) => /seen/.test(x)); say("3.9 Post got", got); expect(got).toHaveLength(1); expect(got[0]).toMatch(/"part":"Nickname"/); } finally { await v.close(); }
  }, T);

  it("rows 10 and 11: Spring is kept with 'Pick a timer'; the new timer is then offered beside it", async () => {
    await checkout(); await section(); const from = await picked("Offer from"); await field("Price list").selectOption({ label: "Spring" }); await page.waitForTimeout(500); say("3.10 before Save", { from: from.picked, words: await reads(page, /timer/i) });
    await saveForAll(); await section(); const kept = await picked("Price list"), words = await reads(page, /pick a timer/i); say("3.10", { kept, words, stored: storedCheckout().props }); expect(kept.picked).toBe("Spring"); expect(words.length).toBeGreaterThan(0);
    await page.goto(q.at); await openPlace(page, "dyn-variables"); await page.waitForTimeout(600); await page.locator('[data-insp-tab-btn="Timer"]:visible').click(); await page.locator("[data-l1-new-timer]:visible").click(); await page.waitForTimeout(300);
    await field("Timer name").fill("Sale"); const starts = (await picked("Starts when")).options.find((o) => /^Details.*first shows/.test(o))!; await field("Starts when").selectOption({ label: starts }); await field("Minutes").fill("5"); await field("Seconds").fill("0"); await page.locator("[data-l1-save-timer]:visible").click(); await page.waitForTimeout(300);
    await page.locator("[data-l1-save]:visible").click(); await page.waitForTimeout(1200); await section(); const timer = await picked("Timer"), list = await picked("Price list"); say("3.11", { timer, list }); expect(timer.options.some((o) => /Sale/.test(o))).toBe(true); expect(list.picked).toBe("Spring");
  }, T);

  it("row 12: forcing B warns that no checkout can show it", async () => {
    await checkout(); await page.goto(q.at); await openPlace(page, "dyn-flow"); await page.waitForTimeout(700); await page.getByText("Test links", { exact: true }).filter({ visible: true }).first().click(); await field("Force a product offer").selectOption({ label: "B" }); await page.getByRole("button", { name: "Make a test link" }).filter({ visible: true }).click(); await page.waitForTimeout(1500);
    const words = await reads(page, /checkout/i); say("3.12", words); // Reading: B is named as "the selected offer", beside the list where B is picked.
    expect(words.some((x) => /no checkout/i.test(x) && /can show (B|the selected offer)/i.test(x))).toBe(true); expect((await picked("Force a product offer")).picked).toBe("B");
  }, T);

  it("row 13: the split warns that B's visitors miss Spring", async () => {
    await page.goto(s.shares); await page.waitForTimeout(800); const words = await reads(page, /Spring/); say("3.13", words); expect(words.some((x) => /^B has no price list Spring\b/.test(x) && /Visitors sent to B will not get that price/.test(x))).toBe(true);
  }, T);
});
