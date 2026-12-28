import { afterEach, describe, it } from "vitest";
import type { Page } from "playwright";
import { judgeAll, keepBreaks, LONG, print, WAIT } from "./helpers/dyn-t244-offer";
import { item, openMenu, type World } from "./helpers/dyn-t133-page";
import { here, world } from "./helpers/dyn-t249";
import { EDITOR } from "./helpers/t39-stage";
import { C, planStart } from "./helpers/dyn-t129-page";
import { beside, between, board, boxes, calm, ELSEWHERE, hear, LINE_FAULTS, measure, old, openTab, planted, pressName, QUESTION_FAULTS, said, SAVE_FAULTS, shoot, toTab, type Want } from "./helpers/dyn-t325d";

// T325, the design of what the task draws: the line for another window and its places, Save on top beside a Save of a tab, the question before another funnel.
// Every picture is taken before a fault is planted. A step the page doesn't allow is told as SET-UP and the picture is taken all the same.
const visible = (p: Page, css: string) => p.locator(css).filter({ visible: true });
for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  const open: (() => Promise<unknown>)[] = [];
  afterEach(async () => { for (const close of open.splice(0)) await close(); }, WAIT);
  const funnel = async () => { const w = await board(width); open.push(() => w.close()); return w; };
  const auction = async () => { const w = await world(); open.push(() => w.close()); const h = await here(w, width); return { w, p: h.p as Page }; };
  /** A step that may fail: told, never thrown, so that the picture still comes. */
  const step = async (what: string, run: () => Promise<unknown>) => { try { const more = await run(); return Array.isArray(more) ? more as string[] : []; } catch (e) { return [`SET-UP: ${what}: ${String(e).split("\n")[0]!.slice(0, 300)}`]; } };
  const end = (screen: string, findings: string[]) => { print(`T325 | design ${screen} | ${width} | ${findings.length ? "WRONG: " + findings.join("; ") : "ok"}`); judgeAll(findings); };
  const db = (w: World) => w.kit.database;
  const wide = (p: Page, want: Want, screen: string) => width === 1280 ? between(p, want, screen) : Promise.resolve([]);

  it(`T325 design screens-actions ${width}`, async () => {
    const w = await funnel(), p = w.page, screen = "screens-actions", findings = await step("⋯ of West", () => openMenu(w));
    await shoot(p, screen); await beside(p, screen);
    findings.push(...await measure(p, { funnel: true }));
    // Another window adds a funnel and makes it the default; this one still shows East.
    await p.keyboard.press("Escape");
    await w.kit.send("POST", `/quotes/${w.quote}/funnels`, { funnel_name: "North" });
    db(w).prepare("UPDATE leadgen_quotes SET default_funnel_id = (SELECT id FROM leadgen_funnels WHERE funnel_name = 'North' AND quote_id = leadgen_quotes.id) WHERE public_id = ?").run(w.quote);
    findings.push(...await step("Make default", () => item(w, "Make default")), ...await hear(p, ELSEWHERE));
    await shoot(p, screen + "-refused");
    const want: Want = { line: ELSEWHERE, inWindow: true, funnel: true };
    findings.push(...await measure(p, want), ...await wide(p, want, screen));
    end(screen, findings);
  }, LONG);

  it(`T325 design screens-ab ${width}`, async () => {
    const w = await funnel(), p = w.page, screen = "screens-ab";
    const id = (name: string) => Number((db(w).prepare("SELECT id FROM leadgen_sections WHERE section_name = ?").get(name) as { id: number }).id);
    await w.kit.send("PUT", "/variants/" + w.variants.East, { pages: [{ slots: [{ kind: "ab", allocations: [{ section_id: id("Details"), bp: 4000 }, { section_id: id("Extra"), bp: 6000 }] }] }, { slots: [{ kind: "fixed", section_id: id("Finish") }] }] });
    await openTab(w, "builder");
    const findings = await step("the window A/B this slot", async () => {
      if (width === 390 && await visible(p, "[data-insp-tab-btn='Pages']").count()) await visible(p, "[data-insp-tab-btn='Pages']").first().click();
      const chip = visible(p, "[data-sec-chip]").filter({ hasText: "Details" }).first();
      if (width === 390) await chip.tap(); else await chip.hover();
      await visible(p, "[data-chip-kebab]").and(chip.locator("[data-chip-kebab]")).first().click();
      await pressName(p, /^\s*A\/B this slot\s*$/);
      await p.getByText("Use one section", { exact: true }).filter({ visible: true }).waitFor();
    });
    await shoot(p, screen); await beside(p, screen);
    findings.push(...await measure(p, {}));
    end(screen, findings);
  }, LONG);

  it(`T325 design launch-ab ${width}`, async () => {
    const w = await funnel(), p = w.page, screen = "launch-ab", at = "Save allocations";
    await openTab(w, "ab");
    const type = async (a: string, b: string) => { const boxes = visible(p, ".lg-qpanel[data-panel='ab'] input[type=number]"); await boxes.nth(0).fill(a); await boxes.nth(1).fill(b); };
    const findings = await step("the shares of West", async () => { const list = visible(p, "[data-ab-funnel]"); if (await list.count()) await list.selectOption({ label: "West" }); await visible(p, ".lg-qpanel[data-panel='ab'] input[type=number]").nth(1).waitFor(); });
    // The other window stored 60 and 40.
    for (const [i, row] of (db(w).prepare("SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.funnel_name = 'West' ORDER BY v.id").all() as { id: number }[]).entries()) db(w).prepare("UPDATE leadgen_funnel_variants SET traffic_allocation_bp = ? WHERE id = ?").run(i ? 4000 : 6000, row.id);
    findings.push(...await step(at, async () => { await type("70", "30"); await p.locator("#lg-save-allocations").click(); }), ...await hear(p, ELSEWHERE));
    await p.locator("#lg-save-allocations").scrollIntoViewIfNeeded().catch(() => {});
    await shoot(p, screen);
    const want: Want = { line: ELSEWHERE, at, inWindow: true, funnel: true };
    findings.push(...await measure(p, want), ...await wide(p, want, screen));
    const kept = await visible(p, ".lg-qpanel[data-panel='ab'] input[type=number]").evaluateAll((all: any[]) => all.slice(0, 2).map(e => e.value));
    if (kept.join() !== "70,30") findings.push(`Clear: 70 and 30 do not stay typed, there stands ${kept.join(" and ")}`);
    findings.push(...await keepBreaks(() => planted(p, want, screen, LINE_FAULTS)));
    // The line belongs to the shares: it isn't there under Screens.
    findings.push(...await step("Screens", async () => { await visible(p, "button, a, [role=tab]").filter({ hasText: /^\s*Screens\s*$/ }).first().click(); await calm(p); return (await said(p)).some(t => t.includes(ELSEWHERE)) ? ["Layout: the line of the shares stands under Screens too"] : []; }));
    end(screen, findings);
  }, LONG);

  // Both changed places of Data. The line names the word picked in the second row of tabs (decision 14).
  const saveBar = async (screen: string, name: string, other: string, change: (w: World, p: Page) => Promise<unknown>, faults: typeof SAVE_FAULTS) => {
    const w = await funnel(), p = w.page, findings = await step(name + " changed", () => change(w, p)), before = await boxes(p);
    print(`T325 | ${screen} ${width} | Saves before the press ${JSON.stringify(before)}`);
    if (before.length < 2) findings.push(`SET-UP: ${before.length} Save in sight, two were expected`);
    findings.push(...await step("Save on top", async () => { const b = before[0]!; await p.mouse.click(b.x + b.w / 2, b.y + b.h / 2); await p.waitForTimeout(2500); }));
    await shoot(p, screen);
    // No sentence is given by the page: it has to name the place as its tab is called.
    const spoken = await said(p), line = spoken.find(t => t.includes(name)) ?? spoken.find(t => /connect|plan/i.test(t)) ?? spoken[0];
    if (!line) findings.push(`Words: Save on top says nothing about ${name}`);
    if (before.length > 1) {
      const want: Want = { ...(line && { line }), names: name, never: ["Connectors", other], inWindow: true, funnel: true, saves: { top: before[0]!, lower: before.at(-1)! } };
      findings.push(...await measure(p, want), ...await wide(p, want, screen), ...await keepBreaks(() => planted(p, want, screen, faults)));
    }
    end(screen, findings);
  };
  it(`T325 design save-bar ${width}`, () => saveBar("save-bar", "Funnel connections", "Event plan", async (w, p) => {
    await openTab(w, "dyn-connectors"); await pressName(p, /^\s*\+ Connection\s*$/); await pressName(p, /^\s*Google Ads\s*$/);
    await visible(p, "input[name=name]").fill("Harbour tag"); await visible(p, "input[name=tag_id]").fill("AW-123456"); await pressName(p, /^\s*Done\s*$/); await calm(p);
  }, SAVE_FAULTS), LONG);
  it(`T325 design save-bar-plan ${width}`, () => saveBar("save-bar-plan", "Event plan", "Funnel connections", async (w, p) => {
    // One stored connection, so that only the plan is changed here.
    const id = (db(w).prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(w.quote) as { id: number }).id;
    db(w).prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'").run(id);
    db(w).prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)").run(id, JSON.stringify({ v: 1, connectors: [C.Pine], plan: [], secret_answers: [] }));
    await openTab(w, "dyn-connectors"); await pressName(p, /^\s*Event plan\s*$/); await p.waitForTimeout(500); await planStart(p); await calm(p);
  }, SAVE_FAULTS.filter(f => f[0] === "Minimal")), LONG);

  it(`T325 design picker-question ${width}`, async () => {
    const w = await funnel(), p = w.page, screen = "picker-question", want: Want = { question: true };
    await openTab(w, "templates");
    const findings = await step("a theme setting changed, then the other funnel picked", async () => {
      await visible(p, '[data-tplbox-pick="progress"]').first().click(); await p.waitForTimeout(700);
      const style = visible(p, '[data-insp-entry="theme-progress"] select, [data-tplbox-editor] select').first();
      await style.selectOption(await style.evaluate((e: any) => [...e.options].map((o: any) => o.value).find(v => v && v !== e.value) as string));
      await toTab(p, "themes");
      const all = p.locator("[data-panel=themes] [data-lg-target-funnel]"), i = await all.evaluateAll((l: any[]) => l.findIndex(e => e.tagName === "SELECT" && e.options.length > 1));
      if (i < 0) throw new Error(`no picker with two funnels among ${await all.count()}`);
      print(`T325 | picker-question ${width} | unsaved ${await p.evaluate("typeof __lgUnsaved === 'function' ? String(__lgUnsaved()) : 'not told'")}, before ${await all.nth(i).evaluate((e: any) => e.selectedOptions[0].text)}`);
      await all.nth(i).evaluate((e: any) => { e.value = [...e.options].map((o: any) => o.value).find(v => v && v !== e.value); e.dispatchEvent(new Event("change", { bubbles: true })); });
      return hear(p, "Leave without saving?");
    });
    await shoot(p, screen);
    const seen = await measure(p, want);
    findings.push(...seen);
    if (!seen.some(f => f.startsWith("Words"))) findings.push(...await keepBreaks(() => planted(p, want, screen, QUESTION_FAULTS)));
    end(screen, findings);
  }, LONG);

  it(`T325 design auction ${width}`, async () => {
    const { w, p } = await auction(), screen = "auction", edit = `${EDITOR}/admin/leadgen/auction/${w.auction}/edit`;
    await p.goto(edit); await calm(p);
    const go = async (name: string) => { await visible(p, "button, a, [role=tab]").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).last().click(); await calm(p); };
    const findings = await step("the tab Offers", () => go("Offers"));
    if (!p.url().includes("/auction/")) { await p.goto(edit); await calm(p); }
    await shoot(p, screen); await beside(p, screen);
    findings.push(...await measure(p, {}));
    end(screen, findings);
  }, LONG);

  it(`T325 design auction-refused ${width}`, async () => {
    const { w, p } = await auction(), screen = "auction-refused";
    await p.goto(`${EDITOR}/admin/leadgen/auction/${w.auction}/edit`); await calm(p);
    const findings = await step("Settings", async () => { await visible(p, "button, a, [role=tab]").filter({ hasText: /^\s*Settings\s*$/ }).last().click(); await calm(p); });
    w.s.db.prepare("UPDATE leadgen_auctions SET auction_name = 'Leads split there' WHERE public_id = ?").run(w.auction);
    findings.push(...await step("the name typed and saved", async () => {
      const at = await visible(p, "input").evaluateAll((all: any[]) => all.findIndex(e => e.value === "Leads split"));
      if (at < 0) throw new Error("no box with the auction's name under Settings");
      await visible(p, "input").nth(at).fill("Leads split here");
      await visible(p, "button").filter({ hasText: /^\s*Save\s*$/ }).first().click();
    }), ...await hear(p, ELSEWHERE));
    await shoot(p, screen);
    const want: Want = { line: ELSEWHERE, inWindow: true, older: screen };
    findings.push(...await measure(p, want), ...await wide(p, want, screen));
    end(screen, findings);
  }, LONG);

  it(`T325 design rules-page-refused ${width}`, async () => {
    const { w, p } = await auction(), screen = "rules-page-refused";
    const variant = String((w.s.db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnel_rules r ON r.variant_id = v.id LIMIT 1").get() as { public_id: string }).public_id);
    await p.goto(`${EDITOR}/admin/leadgen/dyn/r6-p16/scr-funnel-offer-rules?quote=${w.quote}&version=${variant}`); await calm(p);
    const findings = await step("Winter opened", async () => { await p.getByText("Winter", { exact: true }).filter({ visible: true }).first().click(); await calm(p); });
    await w.there({ priority: 9 });
    findings.push(...await step("another priority saved", async () => {
      await p.getByLabel(/^Priority/).filter({ visible: true }).first().fill("5");
      await pressName(p, /^\s*Save( rule| changes)?\s*$/);
    }), ...await hear(p, ELSEWHERE));
    await shoot(p, screen);
    for (const words of await said(p)) old(screen, width, "says " + words);
    const want: Want = { line: ELSEWHERE, inWindow: true, older: screen };
    findings.push(...await measure(p, want), ...await wide(p, want, screen));
    end(screen, findings);
  }, LONG);
});
