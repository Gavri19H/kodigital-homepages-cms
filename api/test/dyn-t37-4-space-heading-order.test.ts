// T37.4: two spaces together, a heading, and the order of two versions. Written from tasks/T37-tester.md and its writer's
// corrections alone (WF 08 to 13; row 8 = in A, Plans, Move down again; 'move it in B too' is written down, not judged).
// Readings: the screen calls the Text's Role "Kind". Walk-fit = the funnel 'Walk-fit style (CMS build)' of the committed fixture.
import { setUp, reveal } from "./helpers/t37-controls";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { next, tell, type Made, type SetUp } from "./helpers/t37-set-up";
import type { Finding } from "./helpers/t37-operator";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { openPlace } from "./helpers/quote-tabs";

const space = (f: Finding) => /Age/.test(f.text) && /space/i.test(f.text);
const headline = (f: Finding) => /headline/i.test(f.text);
const order = (f: Finding) => /Plans/.test(f.text) && /Age/.test(f.text) && /before|after|order/i.test(f.text);
const WF = ["WF 08", "WF 09", "WF 10", "WF 11", "WF 12", "WF 13"];

describe.skipIf(!hasSqlite)("T37.4 two spaces together, a heading, the order of two versions", () => {
  let t: SetUp, q: Made, other: Made, age: string, b = "";
  beforeAll(async () => {
    t = await setUp();
    const a = await t.screen("Age", [next]); age = a.public_id;
    q = await t.funnel("Main", await t.plain("Welcome"), [a, await t.plain("Plans"), await t.plain("End")]);
    await t.op.screen(age, q.id); await writeQuestion("Heading");
    await t.op.tab("Style"); await verticalSpace("Large");
    await t.op.saveScreen();
  }, 180_000);
  afterAll(() => t?.close());

  async function verticalSpace(value: string) {
    const id = "part-text/style/more-placement/space-above-and-below-overrides-the-section-gap";
    await reveal(t.page.locator(`[data-insp-entry="part-text"]:visible [data-insp-control="${id}"]`));
    // T308: one value in one list, 'Vertical space'; once the part has a space of its own the list stands in a row of its own.
    await t.page.locator(`[data-insp-control="${id}"] select:visible, [data-look-preset="${id}"] select:visible`).selectOption({ label: value });
  }

  // T138: a page's menu shows while the pointer is over its card.
  async function pageMenu(section: string, item: string) {
    await t.page.locator(".lg-page-card").filter({ has: t.page.locator(".lg-sc-name", { hasText: section }) }).hover();
    await t.op.pageMenu(section, item);
  }
  async function writeQuestion(role: string) {
    await t.op.add("part-text");
    await t.page.locator('[data-insp-control="part-text/content/role"] select[data-insp-list]:visible').selectOption({ label: role });
    await t.page.locator("#lg-l1-v2-part-text-content-text:visible").fill("How old are you?");
    await t.op.layer(/^\s*\S*\s*Text/); await t.page.locator("[data-studio-act=move-up]:visible").click(); await t.page.waitForTimeout(400);
  }
  const parts = () => t.kit.stored(age).map(c => c.type as string);
  /** Adds a Spacer at the end and moves it up until it stands right above or right below the Text. */
  async function spacer(where: "above" | "below") {
    await t.op.screen(age, q.id); await t.op.add("part-spacer"); await t.op.option("Kind", "Empty space");
    await t.op.tab("Style"); // T308: one Height, a list.
    await t.op.setting("Height").locator("select:visible").selectOption({ label: "Medium" });
    const had = parts(), text = had.indexOf("TextBlock"), steps = had.length - (where === "above" ? text : text + 1);
    for (let i = 0; i < steps; i++) { await t.page.locator("[data-studio-act=move-up]:visible").click(); await t.page.waitForTimeout(400); }
    await t.op.saveScreen();
    const now = parts(), at = now.indexOf("TextBlock");
    expect(now[where === "above" ? at - 1 : at + 1], `set-up: ${now.join(", ")}`).not.toMatch(/TextBlock|ContinueButton/);
    console.log("T37 | T37.4 Age holds", now.join(", "));
  }

  it("before row 1: a Text with a space of its own and no Spacer: nothing is said about spaces", async () => {
    const all = await t.list(q); tell("T37.4 before", all);
    expect(all.filter(f => space(f) || order(f))).toEqual([]);
    expect(all.filter(f => /Age/.test(f.text) && headline(f)), "a question written as a heading is recognised").toEqual([]);
  }, 90_000);

  it("row 1: a Spacer right above the Text: one warning names Age and says the two spaces add up", async () => {
    await spacer("above");
    const all = await t.list(q); tell("T37.4 row 1", all);
    const mine = all.filter(space);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe("warning");
    expect(mine[0]!.text).toMatch(/add|together|sum|both/i);
  }, 120_000);

  it("row 2: a second Spacer right below the same Text: still one such warning", async () => {
    await spacer("below");
    const all = await t.list(q); tell("T37.4 row 2", all);
    expect(all.filter(space)).toHaveLength(1);
  }, 120_000);

  it("row 3: the Text's space back to Section gap: that warning goes", async () => {
    await t.op.screen(age, q.id); await t.op.layer(/^\s*\S*\s*Text/); await t.op.tab("Style"); const before = (await t.kit.send("GET", `/quotes/${q.id}/activation`)).activation_preflight.problems.filter((p: any) => /Age/.test(p.message) && /space/i.test(p.message)).length;
    await verticalSpace("Section gap"); await t.op.saveScreen();
    const all = await t.list(q); tell("T37.4 row 3", all);
    expect(all.filter(space)).toEqual([]);
    expect(before, "it stood there before, so that it could go").toBe(1);
  }, 120_000);

  it("rows 1 to 3 again with a space that an earlier editor stored: said once, once with two Spacers, gone with Section gap", async () => {
    const text = { type: "TextBlock", question_id: "q_t", props: { role: "heading", text: "How old are you?", dyn: { spacing: { space_above_below: "l" } } } };
    const spacer = (id: string) => ({ type: "Spacer", question_id: id });
    const old = await t.screen("Age from before", [text, next]), f = await t.funnel("Before", await t.plain("Hi"), [old]);
    const put = (components: unknown[]) => t.kit.send("PATCH", `/sections/${old.public_id}`, { content_json: { components } });
    const said = async (row: string) => { const all = await t.list(f); tell(`T37.4 ${row}, older form`, all); return all.filter(space).length; };
    expect(await said("no Spacer")).toBe(0);
    await put([spacer("s1"), text, next]); expect(await said("row 1")).toBe(1);
    await put([spacer("s1"), text, spacer("s2"), next]); expect(await said("row 2")).toBe(1);
    await t.op.screen(old.public_id, f.id); await t.op.layer(/^\s*\S*\s*Text/); await t.op.tab("Style"); await verticalSpace("Section gap"); await t.op.saveScreen(); expect(await said("row 3")).toBe(0);
  }, 180_000);

  it("row 4: Walk-fit: no 'shows no question headline' for WF 08 to 13, and each shows a heading on its screen", async () => {
    const row = t.kit.database.prepare("SELECT q.public_id quote, f.public_id funnel FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id WHERE q.quote_name LIKE 'Walk-fit style%'").get();
    const all = await t.op.list(row.quote, row.funnel); tell("T37.4 row 4", all.filter(headline));
    console.log("T37 | T37.4 row 4 | findings in all:", all.length);
    // The sentence tells a page by its number only, so none at all may stand there.
    expect(all.filter(headline)).toEqual([]);
    for (const name of WF) {
      const s = t.kit.database.prepare("SELECT public_id, section_name FROM leadgen_sections WHERE section_name LIKE ?").get(`${name} %`);
      await t.op.screen(s.public_id, row.quote); await t.page.waitForTimeout(800);
      let best = { size: 0, text: "" };
      for (const frame of t.page.frames().slice(1)) {
        const big = await frame.evaluate(() => { const g = globalThis as any; return [...g.document.querySelectorAll("h1,h2,h3,[role=heading],p,div,span")]
          .filter((e: any) => e.checkVisibility({ checkOpacity: true }) && [...e.childNodes].some((n: any) => n.nodeType === 3 && /[a-z]{3}/i.test(n.data)))
          .map((e: any) => ({ size: parseFloat(g.getComputedStyle(e).fontSize), text: e.textContent.replace(/\s+/g, " ").trim().slice(0, 90) }))
          .sort((x: any, y: any) => y.size - x.size).slice(0, 3).reduce((all: any, x: any) => ({ size: Math.max(all.size, x.size), text: `${all.text} / ${x.size}px ${x.text}` }), { size: 0, text: "" }); }).catch(() => ({ size: 0, text: "" }));
        if (big.size > best.size) best = big;
      }
      console.log(`T37 | T37.4 row 4 | ${s.section_name}: ${best.size}px "${best.text}"`);
      expect(best.size, `${s.section_name} shows a heading`).toBeGreaterThanOrEqual(20);
    }
  }, 240_000);

  it("row 5: Age with Body in place of Heading as a page of another framed funnel: a missing-headline warning for that page", async () => {
    // The screen is finished first and then put on the board: the board's save renews what is said about its screens.
    const start = await t.screen("Start", [{ type: "QuestionHeadline", question_id: "h", props: { text: "Start here" } }, next]), body = await t.screen("Age as body", [next]);
    other = await t.funnel("Other", await t.plain("Hello"), [start]);
    await t.op.screen(body.public_id, other.id); await writeQuestion("Body"); await t.op.saveScreen();
    await t.pages(other.variant, [start, body]);
    const all = await t.list(other); tell("T37.4 row 5", all);
    const mine = all.filter(headline);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe("warning");
    // The sentence tells the page by its number: Age as body is page 2, Start with a Title is page 1.
    expect(mine[0]!.text).toMatch(/Age as body|\b2\b/);
    // The same page with Heading in place of Body, saved on the board: the warning goes.
    const parts = t.kit.stored(body.public_id).map(c => c.type === "TextBlock" ? { ...c, props: { ...c.props, role: "heading" } } : c);
    await t.kit.send("PATCH", `/sections/${body.public_id}`, { content_json: { components: parts } });
    tell("T37.4 row 5, Heading again, board not saved", await t.list(other));
    // Pages saved unchanged renew nothing: the page is taken off the board and put back.
    await t.pages(other.variant, [start]); await t.pages(other.variant, [start, body]);
    expect((await t.list(other)).filter(headline), "with Heading nothing is missing").toEqual([]);
  }, 180_000);

  it("row 6: version B added with 50%, both active: no warning about page order", async () => {
    const ab = async () => { await t.op.board(q.id, q.funnel); await openPlace(t.page, "ab"); await t.op.settle(); };
    // Each of these presses loads the page again; the next one starts after that load.
    const loaded = async (press: () => Promise<unknown>, path: RegExp) => { await Promise.all([t.page.waitForEvent("load"), t.op.sends(press, path)]); };
    await ab(); await loaded(() => t.page.locator("#lg-create-experiment").click(), /experiments$/);
    await ab(); await loaded(() => t.page.locator("[data-start-experiment]").click(), /start$/);
    await ab(); await loaded(() => t.page.locator("#lg-add-variant").click(), /fork|variants/);
    const versions = t.kit.database.prepare("SELECT public_id, variant_label, status, traffic_allocation_bp FROM leadgen_funnel_variants WHERE funnel_id = (SELECT id FROM leadgen_funnels WHERE public_id = ?)").all(q.funnel) as any[];
    console.log("T37 | T37.4 row 6 versions |", JSON.stringify(versions));
    expect(versions.map(v => [v.variant_label, v.status, v.traffic_allocation_bp])).toEqual([["A", "active", 5000], ["B", "active", 5000]]);
    b = versions[1].public_id;
    const all = await t.list(q); tell("T37.4 row 6", all);
    expect(all.filter(order)).toEqual([]);
  }, 150_000);

  it("row 7: in A, Plans, Move up: one warning says Plans comes before Age in A and after it in B", async () => {
    await t.op.board(q.id, q.funnel, q.variant); await pageMenu("Plans", "Move up");
    await t.op.board(q.id, q.funnel, q.variant); const a = await t.op.order(); expect(a.slice(-3)).toEqual(["Plans", "Age", "End"]);
    await t.op.board(q.id, q.funnel, b); console.log("T37 | T37.4 row 7 | board opened on B shows", (await t.op.order()).join(" > "));
    const all = await t.list(q); tell("T37.4 row 7", all);
    const mine = all.filter(order);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe("warning");
    expect(mine[0]!.text).toMatch(/Plans.*before.*Age.*\bA\b.*after.*\bB\b/);
    console.log("T37 | T37.4 row 7 says to move it in B too:", /\bB\b.*(too|as well|also)|move.*\bB\b/i.test(mine[0]!.text));
  }, 120_000);

  it("row 8 (as corrected): in A, Plans, Move down again: the order warning goes", async () => {
    await t.op.board(q.id, q.funnel, q.variant); await pageMenu("Plans", "Move down");
    await t.op.board(q.id, q.funnel, q.variant); expect((await t.op.order()).slice(-3)).toEqual(["Age", "Plans", "End"]);
    const all = await t.list(q); tell("T37.4 row 8", all);
    expect(all.filter(order)).toEqual([]);
  }, 120_000);
});
