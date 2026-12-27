// T40.1: what stops Save on the Connectors tab. Written from the page alone (tasks/T40-tester.md), before any product code
// of it was read. Readings: rows 2 to 5 start from a store that already holds Rose (Global name history) and Post's old cell.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { add, applyCell, atBox, cell, choose, done, edit, fill, list, PICKER, plan, post, reads, rose, save, say, startT40, value, type Page, type Quote } from "./helpers/dyn-t40-kit";

const T = 90_000, OTHER_NAME = "Choose another pixel name.", EMPTY = /no value for pin|always empty|pin.*(empty|never leaves)/i;
let t: Awaited<ReturnType<typeof startT40>>, page: Page;
beforeAll(async () => { t = await startT40(); }, T);
afterAll(async () => { await t?.close(); }, 30_000);
beforeEach(async () => { await page?.context().close().catch(() => {}); page = await t.operator(); });

async function newRose(global: string, script: string) {
  await add(page, "pixel");
  await page.locator("[name=pixel_preset]:visible").selectOption({ label: "Custom" }); await page.waitForTimeout(200);
  for (const [k, v] of [["name", "Rose"], ["script_url", script], ["pixel_id", "PX9"], ["pixel_global", global]] as const) await fill(page, k, v);
  await page.getByRole("group", { name: "Call style" }).getByRole("button", { name: "Function", exact: true }).click();
  await fill(page, "pixel_init", "init"); await fill(page, "pixel_track", "track");
  await done(page);
}
const withOld = (q: Quote) => t.put(q, [rose("history"), post], [cell("email_given", "join", [value("pin", "answer:stored_pin")])]);
const openCell = async () => { await page.locator('[data-l11-cell-key="cell-email_given-join"]:visible').click(); await page.waitForTimeout(600); };

describe("T40.1", () => {
  it("row 1a: a pixel named history is refused, the typing stays, nothing is stored", async () => {
    const q = await t.funnel(); await t.connectors(page, q);
    await newRose("history", "https://px.example/tag");
    // Reading: the refusal comes at Done or at Save; "typing stays" = Rose's form, opened again without a reload, holds it.
    const closed = !await page.locator("[data-l11-done]:visible").count(); if (closed) await save(page);
    if (closed && !await page.locator("[name=pixel_global]:visible").count()) await edit(page, "Rose");
    const seen = await reads(page, /another pixel name/i), at = await atBox(page, "pixel_global"); say("1.1a", { closed, seen, at });
    expect(at).toBe(OTHER_NAME);
    expect(await page.locator("[name=pixel_global]:visible").inputValue()).toBe("history");
    expect(await page.locator("[name=script_url]:visible").inputValue()).toBe("https://px.example/tag");
    expect((await t.stored(q)).connectors).toEqual([]);
    await t.connectors(page, q);
    expect(await page.locator("[data-l11-name]:visible").count()).toBe(0);
  }, T);

  it("row 1b: roseQ with the script address https://pixel is refused or warned about", async () => {
    const q = await t.funnel(); await t.connectors(page, q);
    await newRose("roseQ", "https://pixel");
    if (!await page.locator("[data-l11-done]:visible").count()) await save(page);
    if (!await page.locator("[name=script_url]:visible").count()) await edit(page, "Rose");
    const at = await atBox(page, "script_url"); say("1.1b", { at, all: await reads(page, /script|address|pixel/i) });
    expect(await page.locator("[data-l11-editor] [name=name]:visible").inputValue()).toBe("Rose");
    expect(at, "Rose's address is named as one that cannot load").toBe("Use a public script address.");
  }, T);

  it("row 2: the supplied Rose says its Global name never sends", async () => {
    const q = await t.funnel(); withOld(q); await t.connectors(page, q); await edit(page, "Rose");
    const at = await atBox(page, "pixel_global"); say("1.2", at);
    expect(at).toBe(OTHER_NAME); expect(await page.locator("[name=pixel_global]:visible").inputValue()).toBe("history");
  }, T);

  it("row 3: the cell and its field say that pin stays empty", async () => {
    const q = await t.funnel(); withOld(q); await t.connectors(page, q); await edit(page, "Rose"); await page.locator("[data-l11-cancel]:visible").click(); await plan(page);
    const inGrid = await reads(page, EMPTY); say("1.3 cell", inGrid);
    expect(inGrid.some((s) => /pin/.test(s))).toBe(true);
    await openCell();
    const inField = await reads(page, EMPTY, "[data-l11-cell][open]"); say("1.3 field", inField);
    expect(inField.length).toBeGreaterThan(0);
  }, T);

  it("row 4: renamed to code, the hidden answer is refused and a reload brings pin back", async () => {
    const q = await t.funnel(); withOld(q); const before = await t.stored(q);
    await t.connectors(page, q); await plan(page); await openCell();
    await page.locator("[data-l11-cell][open] [name=field_name]").fill("code"); await applyCell(page); await save(page);
    const seen = await reads(page, /hidden/i); say("1.4", seen);
    expect(seen.some((s) => /code/.test(s) && /hidden-typing answer can only/i.test(s))).toBe(true);
    expect(await t.stored(q)).toEqual(before);
    await t.connectors(page, q); await plan(page); await openCell();
    expect(await page.locator("[data-l11-cell][open] [name=field_name]").inputValue()).toBe("pin");
  }, T);

  it("row 5: Rose alone renamed to Lily is saved, both warnings remain", async () => {
    const q = await t.funnel(); withOld(q); await t.connectors(page, q); await edit(page, "Rose");
    await fill(page, "name", "Lily"); await done(page); await save(page);
    say("1.5 after Save", await reads(page, /saved|refus|never|only be used/i));
    expect((await t.stored(q)).connectors.map((c: { name: string }) => c.name)).toEqual(["Lily", "Post"]);
    await t.connectors(page, q);
    await plan(page); const grid = await reads(page, EMPTY); await list(page); await edit(page, "Lily"); const global = await atBox(page, "pixel_global");
    say("1.5 after reload", { grid, global });
    expect(grid.some((s) => /pin/.test(s))).toBe(true); expect(global).toBe(OTHER_NAME);
  }, T);

  const ASKS = /transaction id/i, asks = async () => (await reads(page, ASKS, "dialog[open]")).filter((s) => /choose|enter|add|needs?|required|missing/i.test(s));
  async function order(q: Quote) {
    await t.connectors(page, q, true); await add(page, "google_ads"); await fill(page, "tag_id", "AW-123456"); await done(page);
    await page.locator('[aria-label^="Add cell for Purchase and"]:visible').click(); await page.locator("input[name=event]:visible").fill("order");
  }
  it("row 6: Google Ads without a field asks for the transaction ID, both times", async () => {
    const q = await t.funnel(); await order(q);
    for (const n of [1, 2]) { await applyCell(page); const seen = await asks(); say("1.6 press " + n, seen); expect(seen).toHaveLength(1); }
    expect((await t.stored(q)).plan).toEqual([]);
  }, T);

  it("row 7: the request goes only once the field is filled, before Save cell", async () => {
    const q = await t.funnel(); await order(q); await applyCell(page);
    await page.locator("[data-l11-add-field]:visible").click(); await page.waitForTimeout(300); expect(await asks(), "an empty field").toHaveLength(1);
    await page.locator("[name=field_name]:visible").selectOption("transaction_id"); await page.waitForTimeout(300); expect(await asks(), "named, no value yet").toHaveLength(1);
    await page.locator("[name=source_kind]:visible").selectOption({ label: "Variable" }); await page.waitForTimeout(200);
    await page.locator("[data-dyn-var-target^=l11-plan]:visible").click(); await page.locator(PICKER + " input[type=search]").fill("transaction"); await page.waitForTimeout(400);
    say("1.7 picker", await page.locator(PICKER + " button:visible").allInnerTexts()); await choose(page, /This moment: transaction id/i);
    const left = await asks(); say("1.7 after filling", left); expect(left).toEqual([]);
    await applyCell(page); await save(page);
    expect((await t.stored(q)).plan.flatMap((r: { cells: { event: string }[] }) => r.cells.map((c) => c.event))).toEqual(["order"]);
  }, T);
});
