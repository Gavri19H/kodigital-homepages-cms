// T40.2: a hand-made quote maps its own answers. Written from the page alone, before any product code of it was read.
// Readings: 'End's headline' = the Title part's Headline field; the section's own Title field is a case of its own.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { plan, applyCell, cell, choose, offered, PICKER, post, POST, press, reads, save, say, startT40, value, type Obj, type Page, type Quote } from "./helpers/dyn-t40-kit";
import { openPlace } from "./helpers/quote-tabs";

const T = 120_000;
let t: Awaited<ReturnType<typeof startT40>>, page: Page, q: Quote;
beforeAll(async () => { t = await startT40(); q = await t.funnel({ lists: true }); await t.live(q); }, T);
afterAll(async () => { await t?.close(); }, 30_000);
beforeEach(async () => { await page?.context().close().catch(() => {}); page = await t.operator(); });

const supply = (ref: string) => t.put(q, [post], [cell("email_given", "join", [value("goal", ref)])]);
const openCell = async () => { await page.locator("[data-l11-cell-key]:visible").filter({ hasText: "join" }).click(); await page.waitForTimeout(600); };
const ABOVE = /events? (?:has|have) no answer to send/i, STAYS = /goal/i;
const cellSays = async () => (await page.locator("td[data-l11-connector]:visible").filter({ hasText: "join" }).allInnerTexts()).join(" ").replace(/\s+/g, " ");
const goalPicker = async () => { await openCell(); await page.locator("[data-l11-cell][open] [data-dyn-var-target^=l11-plan]").first().click(); return offered(page); };
const section = (s: string, classic = false) => page.goto(`https://editor.test/admin/leadgen/sections/${q.screens[s]}/edit?quote_id=${q.id}${classic ? "&inspector=1" : ""}`).then(() => page.waitForTimeout(1200));
const layer = async (id: string) => { await page.locator(`[data-outline-qid="${id}"] [data-outline-row]`).first().click(); await page.waitForTimeout(900); };
const NO_PASSWORD = (list: string[]) => list.filter((x) => /password|stored_pin|^lock/i.test(x) && !/set password/i.test(x));

// T115: the Title part's box shows the section's own title; its value is added at the Section row's Title, and the
// formats of the values in it stand on the Title part under More, + Variable.
async function openSectionTitle() {
  await section("End");
  await page.locator("[data-outline-current-section]").click(); await page.waitForTimeout(700);
  await page.locator("#lg-section-headline:visible").click();
  await page.keyboard.press("End");
}
const titleButton = (kind: "value" | "format") => page.locator(`#lg-section-headline:visible ~ [data-l1-${kind}-button]:visible, :has(> #lg-section-headline) [data-l1-${kind}-button]:visible`).first();
async function openTitleFormats() {
  await section("End");
  await layer("t_end");
  const panel = page.locator('[data-insp-entry="part-headline"]:visible');
  for (const name of ["More", "+ Variable"]) {
    const sum = panel.locator("summary:visible").filter({ hasText: new RegExp(`^\\s*${name.replace("+", "\\+")}\\s*$`) }).first();
    if (!await sum.evaluate((e: any) => e.parentElement.open)) await sum.click();
    await page.waitForTimeout(300);
  }
}

describe("T40.2", () => {
  it("row 1: one warning above, and the cell says goal stays empty", async () => {
    supply("answer:primary_goal"); await t.connectors(page, q); await plan(page);
    const above = await reads(page, ABOVE), says = await cellSays(); say("2.1", { above, says });
    expect(above).toHaveLength(1); expect(says).toMatch(/goal/); expect(says).toMatch(/goal: no such question here\./i);
  }, T);

  it("row 2: with 'Skip the event if empty' the cell says never sent, naming goal", async () => {
    supply("answer:primary_goal"); await t.connectors(page, q); await plan(page); await openCell();
    await page.locator("[data-l11-cell-field] summary").first().click();
    await page.locator("[data-l11-cell][open] [name=skip_if_empty]").check(); await applyCell(page);
    const says = await cellSays(); say("2.2", says);
    expect(says).toMatch(/never (be )?sen[dt]s?|not sent|never/i); expect(says).toMatch(STAYS);
  }, T);

  it("row 3: both pickers offer Nickname and not Password", async () => {
    supply("answer:primary_goal"); await t.connectors(page, q); await plan(page);
    const goal = await goalPicker(); say("2.3 goal", goal.slice(0, 5));
    await openSectionTitle(); await titleButton("value").click();
    const head = await offered(page); say("2.3 headline", head.slice(0, 5));
    for (const list of [goal, head]) expect(list.some((x) => /^Nickname/.test(x))).toBe(true);
    expect({ goal: NO_PASSWORD(goal), headline: NO_PASSWORD(head) }).toEqual({ goal: [], headline: [] }); expect(head.filter((x) => /custom field/i.test(x))).toEqual([]);
  }, T);

  it("row 4: with Nickname saved for goal both warnings are gone", async () => {
    supply("answer:primary_goal"); await t.connectors(page, q); await plan(page); await goalPicker(); await choose(page, /^Nickname/); await applyCell(page); await save(page);
    for (const when of ["now", "after a reload"]) {
      const above = await reads(page, ABOVE), says = await cellSays(); say("2.4 " + when, { above, says });
      expect(above).toEqual([]); expect(says).not.toMatch(/empty|no value|never/i); await t.connectors(page, q); await plan(page);
    }
    const f = t.cells(await t.stored(q), POST)[0]!.fields; say("2.4 stored", f); expect(JSON.stringify(f)).toMatch(/answer:nick/);
  }, T);

  it("rows 5 and 6: the password never leaves; Back and Continue send no second join", async () => {
    const ref = t.cells(await t.stored(q), POST)[0]?.fields?.[0]?.source?.spans?.a?.var; supply(/nick/.test(ref ?? "") ? ref : "answer:nick");
    const v = await t.visit(), joins = () => v.toPost().filter((x) => /join/.test(x));
    try {
      await v.on("Hello."); await v.press("Continue"); await v.on("About you.");
      const boxes = v.page.locator("input:visible"); say("2.5 boxes", await boxes.evaluateAll((e) => e.map((x: any) => x.type + " " + x.name)));
      await v.page.locator("input[type=password]:visible").first().pressSequentially("Bluebird99"); await v.page.locator('input[placeholder="Type here"]').pressSequentially("Sky");
      await v.page.getByText("Swim", { exact: true }).first().click(); await v.press("Continue"); await v.on("Your address.");
      await v.page.locator("input[type=email]:visible").fill("sky@example.com"); await v.page.keyboard.press("Tab"); await v.quiet();
      say("2.5 before Continue", { joins: joins(), hint: await reads(v.page, /You like/) });
      await v.press("Continue"); await v.on("That is all."); await v.quiet();
      say("2.5 after Continue", joins()); say("2.5 headline", await reads(v.page, /^Bye/));
      const leaked = [...v.fromPage.map((x) => "page to " + x.to + " " + x.body), ...v.all()].filter((x) => x.includes("Bluebird99")); say("2.5 requests looked at", { page: v.fromPage.length, server: v.all().length, leaked });
      expect(joins().length, "a join reached Post").toBeGreaterThan(0); expect(leaked).toEqual([]);
      say("2.6 Back on End", await v.page.locator("[data-lg-back]").evaluateAll((e) => e.map((x: any) => `${x.checkVisibility()} ${x.outerHTML.slice(0, 200)}`)));
      await v.press("Back"); await v.on("Your address."); expect(await v.page.locator("input[type=email]:visible").inputValue()).toBe("sky@example.com");
      await v.press("Continue"); await v.on("That is all."); await v.quiet();
      say("2.6 joins", joins()); say("2.6 the page's own sends", v.fromPage.filter((x) => /email_given/.test(x.body)).map((x) => x.to));
      expect(joins()).toHaveLength(1); expect(joins()[0]).toMatch(/"goal":"Sky"/);
    } finally { await v.close(); }
  }, T);

  const selects = () => page.locator("[data-panel=dyn-variables] select:visible").evaluateAll((all) => all.map((s: any) => ({ name: s.ariaLabel as string, options: [...s.options].map((o: any) => o.text as string) })));
  it("row 7: If … then … else offers Nickname, not Password or Custom field", async () => {
    await page.goto(q.at); await openPlace(page, "dyn-variables"); await page.waitForTimeout(600); await page.locator('[data-insp-tab-btn="Calculation"]:visible').click();
    await page.locator("[data-l1-new-calc]:visible").click(); await page.waitForTimeout(300);
    await page.locator("[data-l1-kind=ifelse]:visible").click(); await page.waitForTimeout(300); await press(page, /\+ Add condition/);
    const lists = (await selects()).filter((s) => /^(Field|Value)$/.test(s.name)); say("2.7", lists.map((s) => ({ ...s, options: s.options.slice(0, 5) })));
    expect(lists.map((s) => s.name)).toEqual(["Field", "Value", "Value"]);
    for (const s of lists) { expect(s.options).toContain("Nickname"); expect(NO_PASSWORD(s.options)).toEqual([]); expect(s.options.filter((o) => /custom field/i.test(o))).toEqual([]); }
  }, T);
  it("row 7, beside it: the lists of the other kinds of calculation offer no Password either", async () => {
    await page.goto(q.at); await openPlace(page, "dyn-variables"); await page.waitForTimeout(600); await page.locator('[data-insp-tab-btn="Calculation"]:visible').click();
    await page.locator("[data-l1-new-calc]:visible").click(); await page.waitForTimeout(300); const bad: string[] = [];
    for (const kind of ["arith", "answer_words", "points_total"]) { await page.locator(`[data-l1-kind=${kind}]:visible`).click(); await page.waitForTimeout(400); for (const s of await selects()) if (NO_PASSWORD(s.options).length) bad.push(`${kind} · ${s.name}: ${s.options.slice(0, 4).join(", ")}`); }
    say("2.7 other kinds", bad); expect(bad).toEqual([]);
  }, T);

  /* If the password is chosen there all the same: a funnel of its own, saved through the editor's own Save requests. */
  it("row 7, beside it: a calculation made from the password carries nothing of it out of the page", async () => {
    const f = await t.funnel({ lists: true }), at = "/dyn/l1/variables?quote_id=" + f.id, now = await t.send("GET", at);
    const lock = now.answers.find((a: Obj) => a.label === "Password").id as string, nick = now.answers.find((a: Obj) => a.label === "Nickname").id as string;
    const words = (from: string, map: Obj) => ({ op: "answer_words", args: [{ var: from }], lookup: { words: map, when_empty: "none" } });
    const calcs = [{ id: "c1", label: "Triple", tree: { op: "mul", args: [{ var: lock }, { num: 3 }] } }, { id: "c2", label: "Told", tree: words(lock, { "12345678": "Leakword" }) }, { id: "c3", label: "Control", tree: words(nick, { Sky: "Blue sky" }) }];
    await t.send("PUT", at, { ...now.settings, calcs });
    await t.send("PUT", `/dyn/l11/quotes/${f.id}/connectors`, { v: 1, connectors: [post], plan: [cell("email_given", "join", [value("triple", "calc:c1"), value("told", "calc:c2"), value("control", "calc:c3")])] });
    const span = (n: number) => ({ var: "calc:c" + n });
    await t.send("PATCH", "/sections/" + f.screens.End, { headline_text: "Bye {{v:s1}} / {{v:s2}} / {{v:s3}}", dyn: { vars_section: { spans: { s1: span(1), s2: span(2), s3: span(3) } } } });
    say("2.7 calculations of the password", "all three saves accepted"); await t.live(f);
    const SECRET = /12345678|37037034|Leakword/, rows = () => (t.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Obj[]).flatMap(({ name }) => (t.db.prepare(`SELECT * FROM "${name}"`).all() as Obj[]).map((r) => name + " " + JSON.stringify(r)).filter((r) => SECRET.test(r)));
    const before = rows(), v = await t.visit();
    try {
      await v.on("Hello."); await v.press("Continue"); await v.on("About you.");
      await v.page.locator("input[type=password]:visible").first().pressSequentially("12345678"); await v.page.locator('input[placeholder="Type here"]').pressSequentially("Sky"); await v.press("Continue");
      await v.on("Your address."); await v.page.locator("input[type=email]:visible").fill("sky@example.com"); await v.press("Continue"); await v.on("That is all."); await v.quiet();
      const joins = v.toPost(), headline = await reads(v.page, /^Bye/), carried = v.fromPage.filter((x) => /control|Blue sky/.test(x.body)).map((x) => x.to + " " + (/"values":\{.*?\}/.exec(x.body)?.[0] ?? "")), added = rows().filter((r) => !before.includes(r));
      const left = [...v.fromPage.map((x) => x.to + " " + x.body), ...v.all()].filter((x) => SECRET.test(x)); say("2.7 calculations of the password", { joins, headline, carried, left, added, looked: [v.fromPage.length, v.all().length] });
      expect(joins.join(" "), "a calculation does reach Post").toMatch(/"control":"Blue sky"/); expect(headline.join(" ")).toMatch(/Blue sky$/); expect(headline.join(" ")).not.toMatch(SECRET); expect(left).toEqual([]); expect(added).toEqual([]);
    } finally { await v.close(); await t.live(q); }
  }, T);

  /* The formats of a saved hobbies value, in each of the three places. */
  const PLACES: Record<string, () => Promise<void>> = {
    "End's headline": openTitleFormats,
    "Email's message": async () => { await section("Contact"); await layer("q_email"); const box = page.locator("[data-m07=valid]").filter({ visible: true }); if (!await box.count()) await page.locator("summary:visible", { hasText: "Answer message" }).first().click(); await page.waitForTimeout(700); if (!await page.getByLabel(/Format for Hobbies/).filter({ visible: true }).count() && !/Format for Hobbies/.test(await box.first().innerText())) await box.first().locator(".badge:visible, [data-l1-chip]:visible").first().click(); },
    "the step's name": async () => { await page.goto(q.at + "?inspector=1"); await page.waitForTimeout(500); await page.locator("[data-tab=templates]:visible").click(); await page.waitForTimeout(500); await page.locator("[data-tplbox-pick=progress]").click(); }
  };
  const formats = () => page.evaluate(() => { const d = (globalThis as any).document, all = [...d.querySelectorAll("select, [role=listbox], [role=radiogroup], fieldset, label > *, [data-m07] *")].filter((e: any) => e.checkVisibility() && /As words/.test(e.textContent) && /Capitalised/.test(e.textContent)); return all.map((e: any) => (e.options ? [...e.options].map((o: any) => o.textContent.trim()) : e.innerText.split("\n").map((x: string) => x.trim()))); }) as Promise<string[][]>;
  /** Also a list that opens on a press: what it holds counts. */
  const anywhere = () => page.evaluate(() => [...(globalThis as any).document.querySelectorAll("select")].map((e: any) => [...e.options].map((o: any) => o.textContent.trim())).filter((o: string[]) => o.includes("Capitalised"))) as Promise<string[][]>;
  const NOTE = /could not load|couldn.t load|can.t load/i;
  const refuse = (on: boolean) => { t.rule.refuse = on ? (r) => /\/api\/admin\/leadgen\/dyn\/l1\/variables\?/.test(r.path) && /[?&]answer_refs=1/.test(r.path) ? Response.json({ error: "Internal Server Error" }, { status: 500 }) : null : null; };
  const extra = { "End, a Text part as Heading": async () => {
    await t.send("PATCH", "/sections/" + q.screens.End, { content_json: { components: [{ type: "QuestionHeadline", question_id: "t_end", bind: "section_headline" }, { type: "TextBlock", question_id: "e0", props: { role: "heading", text: "So {{v:s1}}", dyn: { vars: { spans: { s1: { var: "answer:hobbies" } } } } } }, { type: "ContinueButton", question_id: "e2", props: { label: "Continue" } }] } });
    await section("End"); await layer("e0"); await page.locator("textarea[data-dyn-spans]:visible").first().click(); await page.keyboard.press("End"); await page.locator("[data-l1-format-button]:visible").first().click();
  }, "End, the section's own Title": async () => { await section("End"); await page.locator("#lg-section-headline:visible").click(); await page.keyboard.press("End"); await page.locator("[data-l1-format-button]:visible").first().click(); } } as Obj;
  for (const [place, open] of Object.entries({ ...PLACES, ...extra }) as Array<[string, () => Promise<void>]>) {
    it(`row 8, ${place}: without the list a note explains the missing formats and how to retry`, async () => {
      refuse(true); try { await open(); await page.waitForTimeout(1500); const note = await reads(page, NOTE), list = await formats(); say("2.8 " + place, { note, list });
        expect(note.join(" ")).toMatch(/list formats/i); expect(note.join(" ")).toMatch(/again|retry/i); } finally { refuse(false); }
    }, T);
    it(`row 9, ${place}: with the list the note is gone and 'A, B and C' is offered`, async () => {
      await open(); await page.waitForTimeout(1500); const note = await reads(page, NOTE), list = /Heading/.test(place) ? await anywhere() : await formats(); say("2.9 " + place, { note, list });
      expect(note).toEqual([]); expect(list.flat()).toContain("A, B and C");
    }, T);
  }
});
