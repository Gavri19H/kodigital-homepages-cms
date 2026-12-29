// T117.2 The same bar everywhere: twelve rows at 390 and 1280, expected values from the page of the task only.
import { exactWait } from "./helpers/page-ready";
import { afterEach, describe, expect, it } from "vitest";
import { LIGHT, NAVY, OTHER, PLACES, FIVE, WHITE, all, bar, byEdit, chosenIn, closePreview, field, inPreview, inter, nameIs, onTop, openChecks, openPreview, pick, press, refusedByField, region, say, see, settings, settle, startWorld, top, type World } from "./helpers/dyn-t117-editor";
import { noteBreak } from "./helpers/cms-design";
import type { Page } from "playwright";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 240_000 };
const open = async (width: number) => { w = await startWorld(width); await byEdit(w); return w.page; };
const saveButton = async (page: Page) => (await bar(page)).find(b => b.text === "Save")!;
const nameOnTop = async (page: Page) => { const b = await bar(page); return b.filter(x => !x.click).map(x => x.text); };
const isList = (page: Page) => new URL(page.url()).pathname === new URL(w.list).pathname;
const nameWrites = () => w.writes.filter(x => x.method === "PATCH" && /Summer|quote_name/.test(x.body));

for (const width of [390, 1280]) describe(`T117.2 at ${width}`, () => {
  const phone = width === 390;
  it(`T117.2 row 1 ${width} the same bar in one row on each destination`, T, async () => {
    const page = await open(width), wrong: string[] = [];
    const want = phone ? ["Back", "Member cover", "Draft", "Preview", "Publish", "Save", "⋯"] : ["Back", "Member cover", "Draft", "⋯", "Checks", "Preview", "Publish", "Save"];
    for (const p of PLACES) {
      const at = `${p.tab} ${p.label}: `; await pick(page, p.tab, p.label); const b = await bar(page);
      const called = b.map(x => /^(⋯|…|•••|\.\.\.)$/.test(x.text) ? "⋯" : /^(back|funnels|back to (the )?funnels( list)?|all funnels)$/i.test(x.spoken) || x.text === "Funnels" ? "Back" : x.text || x.spoken);
      if (JSON.stringify(called) !== JSON.stringify(want)) wrong.push(at + JSON.stringify(called) + " instead of " + JSON.stringify(want));
      if (!phone && b[0]!.text !== "Funnels") wrong.push(at + "Back says " + b[0]!.text);
      if (phone && b.some((x, i) => (called[i] === "Back" || called[i] === "Preview") && x.text)) wrong.push(at + "‹ and ▶ stand with words");
      if (Math.max(...b.map(x => x.mid)) - Math.min(...b.map(x => x.mid)) > 4) wrong.push(at + "more than one row: " + JSON.stringify(b.map(x => [x.text, x.mid])));
      for (const [i, x] of b.entries()) {
        const n = called[i];
        if (x.click) { const g = n === "Save" ? NAVY : n === "Back" ? LIGHT : WHITE; if (x.ground !== g) wrong.push(`${at}${n} on ${x.ground} instead of ${g}`); }
        if (x.cut) wrong.push(at + n + " is cut"); if (x.covered) wrong.push(`${at}${n} is covered by ${x.covered}`);
        if (i && x.left < b[i - 1]!.right - 0.5) wrong.push(`${at}${n} lies over ${called[i - 1]}`);
      }
    }
    if (phone) { await onTop(page, "⋯"); const items = await page.evaluate(`T117.clicks("${await region(page, "menu")}")`) as string[]; if (!items.some(t => /^Checks/.test(t))) wrong.push("no Checks inside ⋯: " + JSON.stringify(items)); }
    expect(wrong, JSON.stringify(wrong)).toEqual([]);
  });

  it(`T117.2 row 2 ${width} Back opens the Funnels list`, T, async () => {
    const page = await open(width); await pick(page, "Logic", "Flow"); await onTop(page, "Back"); await settle(page);
    await expect.poll(() => page.url(), { timeout: 8000 }).toMatch(/\/admin\/leadgen\/quotes\/?$/); expect(await all(page)).toContain("Member cover"); expect(w.asked).toEqual([]);
  });

  it(`T117.2 row 3 ${width} Back with an unsaved name asks first, staying keeps Summer`, T, async () => {
    const page = await open(width); await nameIs(page, "Summer"); w.stay = true;
    await onTop(page, "Back"); await page.waitForTimeout(800);
    const box = page.locator("dialog[open], [role=dialog], [role=alertdialog]").filter({ visible: true, hasText: /leave|unsaved|not saved|discard/i });
    if (!w.asked.length) { expect(await box.count(), "nothing asked before leaving; at " + page.url()).toBeGreaterThan(0); await box.first().getByRole("button", { name: /stay|cancel|keep/i }).first().click(); }
    await settle(page);
    expect(isList(page), "stayed in the editor").toBe(false); expect(await (await field(page, "Name")).inputValue()).toBe("Summer"); expect(w.stored()).toBe("Member cover");
  });

  it(`T117.2 row 4 ${width} Checks opens the build checklist, steps 0 to 8`, T, async () => {
    const page = await open(width), root = await openChecks(page); // the region is only found with "Build checklist" and each of the nine numbers
    const words = await page.evaluate(`T117.words(document.querySelector("${root}"))`) as string[];
    say(`row 4 ${width}`, words.join(" | ").slice(0, 900));
    expect(words.map(t => /^(?:step )?(\d)\s*(?:[.·:)–-]|$|\s\D)/i.exec(t)?.[1]).filter(Boolean).filter((n, i, a) => a.indexOf(n) === i), JSON.stringify(words)).toEqual([..."012345678"]);
  });

  it(`T117.2 row 5 ${width} Preview on each tab opens Welcome, only there stands Preview in`, T, async () => {
    const page = await open(width);
    for (const tab of FIVE) {
      await pick(page, tab); expect(await see(page, /^Preview in/), `Preview in on ${tab} before Preview`).toBe(false);
      await openPreview(page);
      expect(await chosenIn(page, "Preview in"), tab).toBe("CMS fallback branding");
      expect(await all(page), "the words Preview in can be read, on " + tab).toMatch(/Preview in/);
      await expect.poll(async () => { const f = await inPreview(page); return f.length > 0 && f.every(t => /Welcome/.test(t) && !/Details/.test(t)) ? "Welcome" : JSON.stringify(f); }, { message: tab, timeout: 15_000 }).toBe("Welcome");
      await closePreview(page); expect(await see(page, /^Preview in/), `Preview in on ${tab} after closing`).toBe(false);
    }
  });

  it(`T117.2 row 6 ${width} Preview in: East stays picked, a late answer for East doesn't replace West, nothing is saved`, T, async () => {
    const page = await open(width), n = w.writes.length; await openPreview(page);
    const before = w.previews.length; await (await field(page, "Preview in")).selectOption({ label: "East — Not activated yet" });
    await expect.poll(() => w.previews.slice(before).some(p => /\beast\b/i.test(p)) ? "names East" : JSON.stringify(w.previews.slice(before)), { timeout: 10_000 }).toBe("names East");
    const shows = (who: string) => expect.poll(async () => { const f = await inPreview(page); return f.length > 0 && f.every(t => t.includes(`Welcome (${who})`)) ? who : JSON.stringify(f); }, { timeout: 15_000 }).toBe(who);
    await shows("east"); await closePreview(page); await openPreview(page);
    expect(await chosenIn(page, "Preview in")).toBe("East — Not activated yet"); await shows("east");
    await (await field(page, "Preview in")).selectOption({ label: "West — Not activated yet" }); await shows("west");
    w.hold.east = true; await (await field(page, "Preview in")).selectOption({ label: "East — Not activated yet" });
    await expect.poll(() => w.held.length, { message: "East's request is on its way", timeout: 10_000 }).toBeGreaterThan(0);
    await (await field(page, "Preview in")).selectOption({ label: "West — Not activated yet" }); await shows("west");
    w.hold.east = false; for (const h of w.held) h.go(); await page.waitForTimeout(1500);
    await shows("west"); expect(await chosenIn(page, "Preview in")).toBe("West — Not activated yet");
    expect(w.writes.slice(n)).toEqual([]); expect(w.live()).toBe(0);
  });

  it(`T117.2 row 7 ${width} Publish opens Activation under Launch and saves nothing`, T, async () => {
    const page = await open(width), n = w.writes.length; await onTop(page, "Publish"); await settle(page);
    const t = await top(page); expect(JSON.stringify([t.line, t.picked])).toBe(JSON.stringify([["Launch"], ["Activation"]])); expect(await all(page)).toMatch(/\bEast\b/);
    expect(w.writes.slice(n)).toEqual([]); expect(w.live()).toBe(0); expect((await nameOnTop(page))).toContain("Draft");
  });

  it(`T117.2 row 8 and row 9 ${width} Save pressed twice while the reply is held: off, one write, Saved., Summer on top, also after a reload`, T, async () => {
    const page = await open(width); await nameIs(page, "Summer"); w.hold.name = "reply";
    await onTop(page, "Save"); await expect.poll(() => w.held.length, { message: "row 8: the save is on its way", timeout: 10_000 }).toBe(1);
    const s = await saveButton(page); expect(s.off, "row 8: Save is off while it waits").toBe(true);
    await page.mouse.click((s.left + s.right) / 2, s.mid); await exactWait(page, 3000);
    expect((await saveButton(page)).off, "row 8: still off after three seconds").toBe(true); expect(await see(page, /^Saved\.$/), "row 8: Saved. before the reply").toBe(false);
    w.hold.name = undefined; w.held[0]!.go();
    await expect.poll(async () => { const b = await bar(page); return b.some(x => x.text === "Saved.") || await see(page, /^Saved\.$/); }, { message: "row 8: Saved.", timeout: 10_000 }).toBe(true);
    expect(nameWrites().length, "row 8: " + JSON.stringify(nameWrites())).toBe(1); expect(w.stored()).toBe("Summer"); expect(await nameOnTop(page), "row 8").toContain("Summer");
    await page.reload(); await settle(page); expect(await nameOnTop(page), "row 9").toContain("Summer");
  });

  it(`T117.2 row 10 ${width} an empty name is refused`, T, async () => {
    const page = await open(width); await nameIs(page, ""); const before = new Set(await page.evaluate("T117.words()") as string[]);
    await onTop(page, "Save"); await page.waitForTimeout(1500);
    const fresh = (await page.evaluate("T117.words()") as string[]).filter(t => !before.has(t)), atField = await refusedByField(page, "Name");
    say(`row 10 ${width}`, { fresh, atField, asked: w.asked });
    expect(w.stored()).toBe("Member cover"); expect(fresh.some(t => /^Saved\.?$/.test(t))).toBe(false);
    expect(atField || [...fresh, ...w.asked].some(t => /name|empty|required|enter/i.test(t)), "a word that it was refused: " + JSON.stringify(fresh)).toBe(true);
  });

  it(`T117.2 row 11 ${width} no reply to Save: after 15 seconds a message, Summer editable, Save available`, T, async () => {
    const page = await open(width); await nameIs(page, "Summer"); w.hold.name = "before";
    await onTop(page, "Save"); await expect.poll(() => w.held.length, { timeout: 10_000 }).toBe(1);
    // 81c855bbad standardised the message for an unanswered Save.
    const NO = /Save not confirmed\. Try again\./; let after = 0;
    while (Date.now() - w.held[0]!.at < 40_000 && !after) { if (NO.test(await all(page)) || (await bar(page)).some(b => NO.test(b.text))) after = Date.now() - w.held[0]!.at; else await exactWait(page, 250); }
    expect(after, "no message that no answer came: " + (await all(page)).slice(0, 700)).toBeGreaterThan(0); expect(after, "too early").toBeGreaterThan(13_500); expect(after, "too late").toBeLessThan(22_000);
    const f = await field(page, "Name"); expect(await f.inputValue()).toBe("Summer"); expect(await f.isEditable()).toBe(true); expect((await saveButton(page)).off).toBe(false); expect(w.stored()).toBe("Member cover");
  });

  it(`T117.2 row 12 ${width} ⋯: the rest stays, Rename funnel and Activity open the fields under Name, Publish only on top`, T, async () => {
    const page = await open(width); await onTop(page, "⋯"); const root = await region(page, "menu");
    const items = await page.evaluate(`T117.clicks("${root}")`) as string[], words = (await page.evaluate(`T117.words(document.querySelector("${root}"))`) as string[]).join(" | ");
    say(`row 12 ${width}`, { items, words });
    for (const [what, re] of STAYS) expect(words, `${what} stays in ⋯`).toMatch(re);
    expect(items.filter(t => /^Publish$/.test(t)), "Publish in ⋯").toEqual([]); expect(await page.evaluate(`T117.inputs("${root}")`), "fields inside ⋯").toBe(0);
    await page.keyboard.press("Escape"); // at 390 the open menu lies over the tabs
    for (const [item, label] of [["/^Rename funnel/", "Name"], ["/^Activity/", "Activity"]] as const) {
      await pick(page, "Look"); await onTop(page, "⋯"); await press(page, item, await region(page, "menu")); await settle(page);
      const t = await top(page); expect(JSON.stringify([t.line, t.picked]), item).toBe(JSON.stringify([["Screens"], ["Name"]]));
      expect([await settings(page, "Name"), await settings(page, "Activity")], "one field each after " + label).toEqual([1, 1]);
    }
    await pick(page, "Launch", "Activation"); expect((await page.evaluate("T117.clicks('body')") as string[]).filter(t => t === "Publish"), "Publish on the page").toEqual(["Publish"]);
  });

  it(`T117.2 row 13 ${width} Inter 400, 600, 700 come with 200 from the same address in both editors, and without them the page opens and saves`, T, async () => {
    w = await startWorld(width);
    for (const [what, url] of [["the funnel editor", w.edit], ["a section's editor", w.section]] as const) {
      w.asks.length = 0; const page = await w.window(); await page.goto(url); await settle(page);
      await expect.poll(() => inter(page), { message: "Inter loaded in " + what, timeout: 10_000 }).toBe("400, 600, 700");
      const fonts = w.asks.filter(a => a.font), host = new URL(w.edit).host;
      expect(fonts.length, what + ": font files").toBeGreaterThan(0); expect(fonts.filter(f => f.status !== 200), what + ": " + JSON.stringify(fonts)).toEqual([]);
      expect(w.asks.map(a => a.url).filter(u => new URL(u).host !== host), what + ": asked of another host").toEqual([]); await page.context().close();
    }
    w.noFonts = true;
    for (const [url, words] of [[w.section, /Details/], [w.edit, /Welcome/]] as const) {
      const page = await w.window(); await page.goto(url); await settle(page); const now = await inter(page);
      expect(now, "the same check without the files").not.toBe("400, 600, 700"); noteBreak("Look", `row 13 ${width}: the font files refused on ${url === w.edit ? "the funnel editor" : "a section's editor"}`, `Inter loaded in the weights "${now}" instead of 400, 600, 700`);
      expect((await page.evaluate("T117.panel()")) as string, "the page still opens").toMatch(words);
      if (url === w.edit) { await nameIs(page, "Summer"); await onTop(page, "Save"); await expect.poll(() => w.stored(), { message: "and still saves", timeout: 10_000 }).toBe("Summer"); }
      await page.context().close();
    }
  });

  // Rows 14 to 17 were added on S0's word ("no feature is dropped"); they aren't rows of the page.
  // 17d8be2389 moved the library into the section picker on the board.
  const sections = async (page: Page) => {
    await pick(page, "Screens", "Pages");
    // T138 reveals the page actions on hover or focus within the card.
    const card = page.locator("[data-funnel-col] [data-page-card]:visible").first();
    await card.hover();
    await card.locator("[data-add-section]").click();
    const list = page.locator(".lg-section-list-menu:visible");
    await list.waitFor();
    return list;
  };
  const other = async () => {
    w = await startWorld(width, { other: true });
    await byEdit(w);
    const list = await sections(w.page);
    expect(await list.innerText(), "before the change").not.toContain("Harbour");
    await w.page.keyboard.press("Escape");
    await list.waitFor({ state: "hidden" });
    return w.page;
  };
  const choose = async (page: Page) => { await pick(page, "Screens", "Name"); await (await field(page, "Activity")).selectOption(OTHER); };
  const activity = () => String((w.kit.database.prepare("SELECT activity AS a FROM leadgen_quotes").get() as { a: string }).a);

  it(`T117.2 row 14 (added) ${width} a new Activity saved on top: Pages offers its sections without a reload`, T, async () => {
    const page = await other(); let loads = 0; page.on("load", () => loads++);
    await choose(page); await onTop(page, "Save"); await expect.poll(activity, { message: "stored", timeout: 10_000 }).toBe(OTHER); await settle(page);
    const list = await sections(page); await expect.poll(() => list.innerText(), { message: "Pages offers the new activity's section", timeout: 10_000 }).toContain("Harbour"); expect(loads, "no reload").toBe(0);
  });

  /** Types a value under Settings and leaves it unsaved; back come the value and what the fields hold now. */
  const typed = async (page: Page, row: string) => {
    await pick(page, "Screens", "Settings");
    // T133 keeps the lander fields inside Opening lander, also after reload.
    const headline = async () => {
      const fold = page.locator("[data-funnel-settings]:visible [data-fs-fold=lander]");
      await fold.waitFor();
      if (await fold.getAttribute("open") === null) await fold.locator("summary").click();
      const box = fold.locator("#lg-lander-headline");
      await box.waitFor();
      return box;
    };
    const value = "Kept words", box = await headline();
    expect(await box.isEditable(), row + " editable Settings headline").toBe(true);
    await box.fill(value);
    return { value, values: async () => [await (await headline()).inputValue()] };
  };
  const SAVE_FIRST = "Activity saved. Save Settings to see its sections.", RELOAD = "Activity saved. Reload to see its sections.";
  const lines = async (page: Page, line: string) => (await page.evaluate("T117.words()") as string[]).filter(t => t === line).length;

  const ownSave = async (page: Page, value: string, row: string) => {
    // The panel's own Save: visible, not in the top bar, Cancel beside it, and nothing over it once a person has scrolled to it.
    await bar(page); const own = await page.evaluate(`(() => { const C = [...document.querySelectorAll("button, [role=button]")].filter(e => T117.seen(e) && !e.closest("[data-t117=bar]")), t = e => e.innerText.trim();
      const L = C.filter(e => /^Save\\b/.test(t(e)) && C.some(c => t(c) === "Cancel" && c.parentElement.contains(e))); if (L.length === 1) L[0].setAttribute("data-t117-own", ""); return { found: L.map(t), all: C.map(t) }; })()`) as { found: string[]; all: string[] };
    expect(own.found.length, "one Save beside Cancel in the panel: " + JSON.stringify(own)).toBe(1);
    const button = page.locator("[data-t117-own]"); await button.scrollIntoViewIfNeeded();
    const at = await button.evaluate((e: any) => { const r = e.getBoundingClientRect(), d = (globalThis as any).document, hit = d.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { left: r.left, right: r.right, wide: (globalThis as any).innerWidth, free: !!hit && (hit === e || e.contains(hit)), off: e.disabled }; });
    say(`${row} ${width} own Save`, { ...own, at }); expect(at.free && !at.off && at.left >= 0 && at.right <= at.wide, "a person can press it: " + JSON.stringify(at)).toBe(true);
    const before = w.writes.length, { x, y, width: W, height: H } = (await button.boundingBox())!; await page.mouse.click(x + W / 2, y + H / 2);
    await expect.poll(() => w.writes.slice(before).some(r => r.body.includes(value)), { message: "Settings are sent", timeout: 10_000 }).toBe(true); await settle(page);
    say(`${row} ${width} saved`, w.writes.slice(before).map(r => [r.method, r.path.slice(-60), r.body.slice(0, 200)]));
  };

  it(`T117.2 row 15 (added) ${width} an unsaved value under Settings outlives the Save of a new Activity, saved there Pages offers its sections`, T, async () => {
    const page = await other(), { value, values } = await typed(page, "row 15"); let loads = 0; page.on("load", () => loads++);
    await choose(page); await onTop(page, "Save"); await expect.poll(activity, { message: "stored", timeout: 10_000 }).toBe(OTHER); await settle(page);
    expect(await lines(page, SAVE_FIRST), "the line after the Save: " + (await all(page)).slice(0, 900)).toBe(1);
    await pick(page, "Screens", "Settings"); expect(await values(), "the typed value after the Save").toContain(value);
    await ownSave(page, value, "row 15");
    const list = await sections(page); await expect.poll(() => list.innerText(), { message: "Pages offers the new activity's section", timeout: 10_000 }).toContain("Harbour"); expect(loads, "no reload").toBe(0);
    await page.reload(); await settle(page); await pick(page, "Screens", "Settings"); expect(await values(), "stored, after a reload").toContain(value);
  });

  // The expected words with an unsaved value were changed by the coordinator: first saving Settings, because a reload would lose the value.
  const NOW = { during: "a value typed meanwhile: save Settings first", clean: "nothing unsaved: Reload, and another tab brings the sections", after: "a value typed afterwards outlives Reload" };
  for (const when of ["during", "clean", "after"] as const) it(`T117.2 row 17 ${when} (added) ${width} the board's own fetch fails once after a new Activity, ${NOW[when]}`, T, async () => {
    const page = await other(); await choose(page); let loads = 0; page.on("load", () => loads++);
    const refused: string[] = [], seen: string[] = []; let refuse = () => {}; const go = new Promise<void>(done => { refuse = done; });
    // The board's fetch is the first one after the save whose answer brings the new activity's section; only that one is held, then refused, once.
    await page.route("**/*", async route => { const r = route.request(), u = new URL(r.url()), path = u.pathname + u.search;
      if (refused.length || r.method() !== "GET" || !/^(fetch|xhr)$/.test(r.resourceType()) || !/^\/(api\/)?admin\//.test(u.pathname) || activity() !== OTHER) return route.fallback();
      seen.push(path); const has = (await (await w.kit.ask(path, { method: "GET", headers: r.headers() })).text()).includes("Harbour");
      if (!has || refused.length) return route.fallback(); refused.push(path); await go; return route.abort().catch(() => {}); });
    const told = async (line: string, no: string, what: string) => { await expect.poll(() => lines(page, line), { message: what, timeout: 10_000 }).toBe(1); expect(await lines(page, no), what + ", and not the other line").toBe(0); };
    const reload = async () => (await page.evaluate("T117.visible('body')") as string[]).filter(t => t === "Reload").length;
    await onTop(page, "Save"); await expect.poll(activity, { message: "stored", timeout: 10_000 }).toBe(OTHER);
    for (let i = 0; i < 50 && !refused.length; i++) await page.waitForTimeout(200);
    expect(refused.length, "the board's fetch is on its way; asked: " + JSON.stringify(seen)).toBe(1);
    const early = when === "during" ? await typed(page, "row 17") : null; refuse(); await page.waitForTimeout(3000); await settle(page);
    if (early) {
      await told(SAVE_FIRST, RELOAD, "with an unsaved value the line asks to save Settings"); expect(await early.values(), "the typed value stands").toContain(early.value); expect(loads, "no reload by itself").toBe(0);
      await ownSave(page, early.value, "row 17");
    } else {
      await told(RELOAD, SAVE_FIRST, "nothing unsaved: the line offers Reload"); expect(await reload(), "a Reload button").toBe(1); expect(loads, "no reload by itself").toBe(0);
      if (when === "after") {
        const { value, values } = await typed(page, "row 17"); expect(await reload(), "Reload still stands").toBe(1); await press(page, "Reload"); await page.waitForTimeout(1500); await settle(page);
        await told(SAVE_FIRST, RELOAD, "after Reload the line asks to save Settings"); await pick(page, "Screens", "Settings"); expect(await values(), "the value after Reload").toContain(value); expect(loads, "the page wasn't loaded again").toBe(0); return;
      }
      await pick(page, "Look"); await pick(page, "Screens");
    }
    const list = await sections(page); await expect.poll(() => list.innerText(), { message: "Pages offers the new activity's section", timeout: 10_000 }).toContain("Harbour"); expect(loads, "still no reload").toBe(0);
    if (early) { await page.reload(); await settle(page); await pick(page, "Screens", "Settings"); expect(await early.values(), "stored, after a reload").toContain(early.value); }
  });

  for (const way of ["tab", "Fix"] as const) it(`T117.2 row 16 (added) ${width} the tab changed while Activity is saved: back on Screens by the ${way} the board takes presses`, T, async () => {
    if (way === "tab") await other(); else { w = await startWorld(width, { other: true, empty: true }); await byEdit(w); }
    const page = w.page; await choose(page); w.hold.name = "reply"; await onTop(page, "Save"); await expect.poll(() => w.held.length, { message: "the save is on its way", timeout: 10_000 }).toBe(1);
    await pick(page, way === "tab" ? "Look" : "Launch", way === "tab" ? "" : "Activation"); w.hold.name = undefined; w.held[0]!.go(); await page.waitForTimeout(1500); await settle(page);
    if (way === "tab") await pick(page, "Screens");
    else {
      // T272 replaced Activation's preflight. The publishing check in ⋯ still links to the empty funnel.
      await onTop(page, "⋯");
      const check = page.locator(".builder-context .builder-why");
      await check.locator("summary").click();
      await check.getByRole("button", { name: "Add a section to this funnel", exact: true }).click();
      await settle(page);
    }
    expect((await top(page)).line).toEqual(["Screens"]); if (way === "Fix") await pick(page, "Screens", "Funnel");
    await press(page, "/^\\+ Rule$/"); await expect.poll(() => all(page), { message: "+ Rule opens its window", timeout: 8000 }).toContain("New rule"); // T128: its new words
  });
});
/** What ⋯ must still hold (row 12). */
const STAYS: [string, RegExp][] = [["Navigation", /navigation/i], ["The publishing check", /publishing check|\bready\b|\bblocked\b/i], ["The reference", /reference/i]];
