// T117, states no picture shows (STATES.md of the task): what is open closes for the next, a message stays on its own tab, a funnel that isn't ready.
import { afterEach, describe, expect, it } from "vitest";
import { PLACES, all, bar, byEdit, field, nameIs, onTop, openChecks, pick, press, region, rows, say, settle, startWorld, top, type Rows, type World } from "./helpers/dyn-t117-editor";
import type { Page } from "playwright";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 300_000 };
type Key = "checks" | "preview" | "menu";
const KEYS: Key[] = ["checks", "preview", "menu"], WORD: Record<Key, string> = { checks: "/^Checks/", preview: "Preview", menu: "⋯" };
const isOpen = (page: Page, k: Key) => page.evaluate(`!!T117.region("${k}")`) as Promise<boolean>;
const becomes = async (page: Page, k: Key, yes: boolean) => { for (let i = 0; i < 40; i++) { if (await isOpen(page, k) === yes) return true; await page.waitForTimeout(150); } return false; };
/** One press of the hand where the button stands. False: something covers it. */
const hand = async (page: Page, word: string, inside: string): Promise<boolean> => {
  if (!await page.evaluate(`T117.find(${JSON.stringify(word)}, ${JSON.stringify(inside)})`)) throw new Error(`no ${word} in ${inside}: ${(await all(page)).slice(0, 500)}`);
  const at = await page.evaluate(`(() => { const e = document.querySelector("[data-t117-press]"), r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y); return { x, y, free: !!h && (h === e || e.contains(h)) }; })()`) as { x: number; y: number; free: boolean };
  if (at.free) await page.mouse.click(at.x, at.y); return at.free;
};
const show = async (page: Page, k: Key) => {
  await bar(page); if (k === "checks" && page.viewportSize()!.width < 800) { await onTop(page, "⋯"); await hand(page, WORD.checks, await region(page, "menu")); } else await hand(page, WORD[k], "[data-t117=bar]");
  if (!await becomes(page, k, true)) throw new Error(`${k} doesn't open`); await settle(page);
};
const words = (page: Page, root = "") => page.evaluate(`T117.words(${root ? `document.querySelector("${root}")` : ""})`) as Promise<string[]>;

for (const width of [390, 1280]) describe(`T117.4 at ${width}`, () => {
  const again = async () => { await w.page.reload(); await settle(w.page); await bar(w.page); await top(w.page); };

  it(`T117.4 row 1 ${width} Checks, Preview and ⋯ in every order: one press closes the one and opens the other`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page, wrong: string[] = [];
    for (const from of KEYS) for (const to of KEYS) {
      if (from === to || width < 800 && to === "checks" && from === "preview") continue; // at 390 Checks stands in ⋯: that is preview to ⋯, then ⋯ to checks
      await again(); await show(page, from); await bar(page);
      const free = await hand(page, WORD[to], width < 800 && to === "checks" ? await region(page, "menu") : "[data-t117=bar]");
      const opens = free && await becomes(page, to, true), closes = await becomes(page, from, false);
      if (!free || !opens || !closes) wrong.push(`${from} open, ${to} pressed once: ${free ? "" : "the button is covered; "}${to} ${opens ? "opens" : "stays closed"}, ${from} ${closes ? "closes" : "stays open"}`);
    }
    expect(wrong, JSON.stringify(wrong)).toEqual([]);
  });

  it(`T117.4 row 2 ${width} Escape, a press beside it and a press on a tab close what is open`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page, wrong: string[] = [];
    for (const k of KEYS) for (const how of ["Escape", "beside", "tab"]) {
      await again(); await show(page, k); let done = true;
      if (how === "Escape") await page.keyboard.press("Escape");
      else if (how === "tab") { await top(page); done = false; for (const t of ["Look", "Logic", "Data", "Launch"]) if (!done) done = await hand(page, t, "[data-t117=tabs]"); }
      else { const at = await page.evaluate(`(() => { const R = document.querySelector("[data-t117=${k}]").getBoundingClientRect(); for (let y = innerHeight - 6; y > 4; y -= 12) for (let x = 6; x < innerWidth; x += 24) { if (x > R.left - 4 && x < R.right + 4 && y > R.top - 4 && y < R.bottom + 4) continue;
        const e = document.elementFromPoint(x, y); if (e && !e.closest("button, a, input, select, textarea, label, iframe, summary, [role=button], [role=tab], [draggable=true]")) return { x, y }; } return null; })()`) as { x: number; y: number } | null; done = !!at; if (at) await page.mouse.click(at.x, at.y); }
      if (!done) { say(`row 2 ${width}`, `${k}: no place to press for ${how}, it covers them all`); continue; }
      if (!await becomes(page, k, false)) wrong.push(`${k} stays open after ${how}`);
    }
    expect(wrong, JSON.stringify(wrong)).toEqual([]);
  });

  /** Changes the first setting of the open panel that a hand can change. */
  const change = async (page: Page): Promise<string> => {
    const L = page.locator("input:visible, textarea:visible, select:visible"), n = await L.count();
    for (let i = 0; i < n; i++) {
      const e = L.nth(i), k = await e.evaluate((x: any) => ({ tag: x.tagName, type: x.type, name: x.getAttribute("aria-label") || x.labels?.[0]?.innerText || x.placeholder || "", off: x.disabled || x.readOnly, value: x.value, other: x.options ? [...x.options].map((o: any) => o.value).find((v: string) => v !== x.value) : "" }));
      if (k.off || /search|^preview/i.test(k.name)) continue;
      if (k.tag === "SELECT" ? k.other : /^(text|number|textarea)$/.test(k.type)) { if (k.tag === "SELECT") await e.selectOption(k.other); else { await e.fill(k.type === "number" ? String(Number(k.value || 1) + 1) : /^#/.test(k.value) ? "#224466" : "Kept words"); await e.blur(); } return k.name || k.type; }
    }
    return "";
  };
  // Launch, A/B, Save allocations: its message stands under Screens too; known, on the lead's list, so not asked here.
  // The coordinator's ruling: what the top Save refuses stays readable on every tab, on one line; 'Saved.' and a tab's own message don't leave their tab.
  const RULE = { "nothing changed": "gone under Screens, no row moved", saved: "gone under Screens, no row moved", refused: "stands under Screens too (one line, at 390 at most two), until it is saved" };
  for (const what of ["nothing changed", "saved", "refused"] as const) it(`T117.4 row 3 ${width} the message, ${what}, ${RULE[what]}`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page, wrong: string[] = [], met: [string, string, number, string[]][] = []; let refuse = false, seen = 0;
    await page.route("**/*", route => { const r = route.request(), p = new URL(r.url()).pathname; if (r.method() === "GET" || !/^\/(api\/)?admin\//.test(p) || /preview|check|validate/.test(p)) return route.fallback(); seen++; return refuse ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"not now"}' }) : route.fallback(); });
    // Look, Themes saves by itself and a refused theme value goes with its tab (T121): what the top Save stores is the name.
    for (const [tab, label] of [what === "nothing changed" ? ["Look", "Themes"] : ["Screens", "Name"], ["Logic", "Variables"], ["Data", ""], ["Launch", "A/B"]] as const) {
      await again(); await pick(page, "Screens", "Funnel"); const still = await rows(page), old = await words(page); await pick(page, tab, label);
      const changed = what === "nothing changed" ? "" : await change(page); if (what !== "nothing changed" && !changed) { met.push([tab, "nothing to change by hand", 0, []]); continue; }
      await page.waitForTimeout(300); const before = await words(page); seen = 0; refuse = what === "refused"; await onTop(page, "Save"); await page.waitForTimeout(1500); refuse = false;
      const said = (await words(page)).filter(t => t.length > 3 && !before.includes(t)); met.push([tab, changed, seen, said]); if (!said.length || what !== "nothing changed" && !seen) continue;
      await pick(page, "Screens"); await page.waitForTimeout(400); const left = (await words(page)).filter(t => said.includes(t) && !old.includes(t)), now = await rows(page);
      if (what === "refused") {
        const line = await page.evaluate(`[...document.querySelectorAll("body *")].filter(e => T117.seen(e) && ${JSON.stringify(said)}.some(t => e.innerText?.trim() === t) && !e.children.length).map(e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return { high: r.height, left: r.left, right: r.right }; })`) as { high: number; left: number; right: number }[];
        if (!line.some(l => l.high > 5 && l.high < (width < 800 ? 44 : 24) && l.left >= 0 && l.right <= width)) wrong.push(`${tab}: the failure isn't readable on one line under Screens: ${JSON.stringify({ said, left, line })}`);
        const low = now.tabs!.top - still.tabs!.top; if (low < 0 || low > (width < 800 ? 48 : 30) || Math.abs(now.row!.top - still.row!.top - low) > 0.6 || now.bar!.high !== still.bar!.high) wrong.push(`${tab}: more than one line's room: ${JSON.stringify(now)}`);
        await onTop(page, "Save"); await page.waitForTimeout(1500); await pick(page, "Look"); await pick(page, "Screens"); if (JSON.stringify(await rows(page)) !== JSON.stringify(still)) wrong.push(`${tab}: saved at last, the rows aren't back: ${JSON.stringify(await rows(page))}`);
        if ((await words(page)).some(t => said.includes(t) && !old.includes(t))) wrong.push(`${tab}: saved at last, the failure still stands`); continue;
      }
      if (left.length) wrong.push(`${tab}: under Screens still stands ${JSON.stringify(left)}`); if (JSON.stringify(now) !== JSON.stringify(still)) wrong.push(`${tab}: rows moved from ${JSON.stringify(still)} to ${JSON.stringify(now)}`);
    }
    say(`row 3 ${width} ${what}`, met); expect(met.some(m => m[3].length && (what === "nothing changed" || m[2])), "a message was seen: " + JSON.stringify(met)).toBe(true); expect(wrong, JSON.stringify(wrong)).toEqual([]);
  });

  it(`T117.4 row 4 ${width} a funnel that isn't ready: one short line per step, the full reasons in ⋯`, T, async () => {
    w = await startWorld(width, { blocked: true }); await byEdit(w); const page = w.page, long = await page.evaluate(`T117.long(document.querySelector("${await openChecks(page)}"))`) as string[], hints = await words(page, "[data-t117=checks]");
    await again(); await show(page, "menu"); let menu = await words(page, "[data-t117=menu]");
    if (menu.some(t => /^Blocked/.test(t))) { await page.locator("[data-t117=menu]").getByText(/^\s*Blocked/).filter({ visible: true }).first().click(); await settle(page); menu = await isOpen(page, "menu") ? await words(page, "[data-t117=menu]") : await words(page); } // the reasons stand folded behind it
    say(`row 4 ${width}`, { hints, menu });
    expect(long, JSON.stringify(long)).toEqual([]); const why = menu.filter(t => /section|page/i.test(t) && /\b(no|not|without|add|needs?|empty|at least|missing|must)\b/i.test(t));
    expect(why.some(t => /first page|shared/i.test(t)), "the first page's reason in ⋯: " + JSON.stringify(menu)).toBe(true); expect(why.length, "the way's reason beside it: " + JSON.stringify(menu)).toBeGreaterThanOrEqual(2);
  });

  it(`T117.4 row 5 ${width} after a message a reload with each old bookmark: bar and tab rows at the same height`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page, wrong: string[] = []; await pick(page, "Screens", "Funnel"); const still: Rows = await rows(page);
    for (const p of PLACES) {
      await pick(page, "Look", "Themes"); await onTop(page, "Save"); await page.waitForTimeout(500);
      await page.evaluate(`history.replaceState(null, "", "#tab=${p.old}")`); await page.reload(); await settle(page); const t = await top(page), now = await rows(page);
      if (t.line.join() !== p.tab || p.label && t.picked.join() !== p.label) wrong.push(`${p.old} opens ${t.line} ${t.picked}`);
      for (const k of Object.keys(now)) if (Math.abs(now[k]!.top - still[k]!.top) > 0.6 || Math.abs(now[k]!.high - still[k]!.high) > 0.6) wrong.push(`${p.old}: ${k} ${JSON.stringify(now[k])} instead of ${JSON.stringify(still[k])}`);
    }
    expect(wrong, JSON.stringify(wrong)).toEqual([]);
  });

  /** The orange dot right behind the funnel's name, spoken "Unsaved changes". */
  const dots = async (page: Page) => { await bar(page); return page.evaluate(`(() => { const B = document.querySelector("[data-t117=bar]"), n = B.querySelector("[data-t117-name]").getBoundingClientRect(), say = e => (e.getAttribute("aria-label") || e.getAttribute("title") || e.textContent).trim();
    return [...B.querySelectorAll("*")].filter(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e).backgroundColor.match(/[0-9.]+/g).map(Number); return T117.seen(e) && r.width <= 12 && r.height <= 12 && c[3] !== 0 && c[0] > 190 && c[1] > 80 && c[1] < 190 && c[2] < 90 && Math.abs(r.top + r.height / 2 - n.top - n.height / 2) < 8 && r.left >= n.left && r.left - n.right < 14; })
      .map(e => [e, e.parentElement, e.nextElementSibling, e.firstElementChild].filter(Boolean).some(x => say(x) === "Unsaved changes") ? "Unsaved changes" : "a dot that says nothing"); })()`) as Promise<string[]>; };
  for (const what of ["typed", "saved", "refused"] as const) it(`T117.4 row 6 ${width} the dot behind the name, ${what}: there exactly when Back asks`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page; await pick(page, "Screens", "Name"); const was = await rows(page); expect(await dots(page), "as opened").toEqual([]);
    if (what === "refused") { const list = await field(page, "Activity"), o = (await list.locator("option").allInnerTexts()).find(t => /^\s*\+\s*New activity/i.test(t))!; await list.selectOption({ label: o.trim() }); } else await nameIs(page, "Summer");
    if (what !== "typed") { await onTop(page, "Save"); if (what === "saved") await expect.poll(() => w.stored(), { timeout: 10_000 }).toBe("Summer"); await page.waitForTimeout(1500); await settle(page); }
    const want = what === "saved" ? [] : ["Unsaved changes"]; for (let i = 0; i < 20 && JSON.stringify(await dots(page)) !== JSON.stringify(want); i++) await page.waitForTimeout(150);
    const round = await page.evaluate(`[...document.querySelectorAll("[data-t117=bar] *")].filter(e => e === document.querySelector("[data-t117-name]") || /Unsaved changes/.test(e.textContent + e.getAttribute("aria-label") + e.title) && !e.children.length).map(e => { const r = e.getBoundingClientRect(); return [e.outerHTML.slice(0, 200), r.left, r.top, r.width, r.height, getComputedStyle(e).backgroundColor, T117.seen(e)]; })`);
    expect.soft(await dots(page), what + ": " + JSON.stringify(round)).toEqual(want); if (what === "typed") {
      const look = (p: Page) => p.evaluate(`[...document.querySelectorAll(".studio-unsaved")].map(e => { const s = getComputedStyle(e); return [s.backgroundColor, s.width, s.height, s.borderRadius].join(" "); })`) as Promise<string[]>;
      const other = await w.window(); await other.goto(w.section); await settle(other); const there = await look(other), here = await look(page); await other.context().close();
      say(`row 6 ${width}`, { here, there }); expect(here.length, "one dot in the funnel editor").toBe(1); expect(here, "the same dot as in the section editor").toEqual(there);
    }
    expect((await rows(page)).bar, "the bar keeps its line").toEqual(was.bar);
    w.stay = true; await onTop(page, "Back"); await page.waitForTimeout(1200); expect(w.asked.length > 0, "Back asks: " + JSON.stringify(w.asked)).toBe(what !== "saved");
  });

  it(`T117.4 row 7 ${width} a tab pressed with a half-filled + New activity: the edit stays on its own screen`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page; await pick(page, "Screens", "Name");
    const list = await field(page, "Activity"), o = (await list.locator("option").allInnerTexts()).find(t => /^\s*\+\s*New activity/i.test(t))!; await list.selectOption({ label: o.trim() }); await settle(page);
    await page.evaluate("T117.row('tabs', ['Screens', 'Look', 'Logic', 'Data', 'Launch'])"); await hand(page, "Look", "[data-t117=tabs]"); await page.waitForTimeout(1000); await settle(page);
    const t = await top(page), name = await page.evaluate(`T117.fields("Name")`) as number, shown = (await words(page)).join(" | ").slice(0, 600);
    say(`row 7 ${width}`, { line: t.line, picked: t.picked, name, shown }); expect([t.line, t.picked], "still Screens, Name: " + shown).toEqual([["Screens"], ["Name"]]); expect(name, "with its fields").toBeGreaterThan(0);
  });

  const NEEDS = "Enter an activity name.";
  const fresh = async (page: Page) => { await pick(page, "Screens", "Name"); const list = await field(page, "Activity"), o = (await list.locator("option").allInnerTexts()).find(t => /^\s*\+\s*New activity/i.test(t))!; await list.selectOption({ label: o.trim() }); await settle(page); };
  it(`T117.4 row 8 ${width} the new activity without a name, another label of Screens, then away: Name comes forward with its reason in sight`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page, wrong: string[] = [];
    for (const to of ["Look", "Logic", "Data", "Launch", "Publish"]) {
      await again(); await fresh(page); await pick(page, "Screens", "Settings"); await bar(page); await top(page);
      if (!await hand(page, to, to === "Publish" ? "[data-t117=bar]" : "[data-t117=tabs]")) { wrong.push(to + " is covered"); continue; }
      await page.waitForTimeout(1000); await settle(page); const t = await top(page), sight = await page.evaluate(`[...document.querySelectorAll("body *")].filter(e => T117.seen(e) && !e.children.length && e.textContent.trim() === "${NEEDS}").some(e => { const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.left + 5, r.top + r.height / 2); return r.top >= 0 && r.bottom <= innerHeight && !!h && (h === e || e.contains(h)); })`);
      if (t.line.join() !== "Screens" || t.picked.join() !== "Name" || !sight) wrong.push(`${to}: ${t.line} ${t.picked}, the reason ${sight ? "in sight" : "not in sight"}`);
    }
    expect(wrong, JSON.stringify(wrong)).toEqual([]);
  });

  for (const named of [false, true]) it(`T117.4 row 9 ${width} a value typed under Settings${named ? " and a changed name" : ""}, Save on top: the line leads to Settings' own Save`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page; if (named) await nameIs(page, "Summer"); await pick(page, "Screens", "Settings"); await (await field(page, "Lander headline")).fill("Kept words");
    const before = await words(page); await onTop(page, "Save"); if (named) await expect.poll(() => w.stored(), { message: "the name is stored", timeout: 10_000 }).toBe("Summer"); await page.waitForTimeout(2000); await settle(page);
    const said = (await words(page)).filter(t => !before.includes(t)); say(`row 9 ${width} ${named}`, said);
    expect(said.includes("Saved."), "no plain Saved.: " + JSON.stringify(said)).toBe(false); expect(said.some(t => /Settings/.test(t) && /\bsave\b/i.test(t)), "a line that names Settings and its Save: " + JSON.stringify(said)).toBe(true);
    if ((await top(page)).picked.join() !== "Settings") await pick(page, "Screens", "Settings"); expect(await (await field(page, "Lander headline")).inputValue(), "the value stands").toBe("Kept words"); expect(await dots(page), "the dot stays").toEqual(["Unsaved changes"]);
  });

  for (const from of ["Flow", "Screens with a changed name"] as const) it(`T117.4 row 14 ${width} something unsaved elsewhere, under Flow, Save on top from ${from}: no plain Saved.`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page; await pick(page, "Logic", "Flow"); await press(page, "From the link"); await press(page, "+ Add answer"); await settle(page); await (await field(page, "Link word")).fill("plan");
    if (from !== "Flow") await nameIs(page, "Summer"); const before = await words(page); await onTop(page, "Save"); if (from !== "Flow") await expect.poll(() => w.stored(), { message: "the name is stored", timeout: 10_000 }).toBe("Summer");
    const heard = new Set<string>(); for (let i = 0; i < 12; i++) { for (const t of await words(page)) if (!before.includes(t)) heard.add(t); await page.waitForTimeout(200); } const said = [...heard]; say(`row 14 ${width} ${from}`, said);
    expect(said.includes("Saved."), "no plain Saved.: " + JSON.stringify(said)).toBe(false); expect(said.some(t => /flow/i.test(t) && /\bsave\b/i.test(t)), "a line that names Flow and its Save: " + JSON.stringify(said)).toBe(true); expect(await dots(page), "the dot stays").toEqual(["Unsaved changes"]);
  });

  it(`T117.4 row 10 ${width} while the new activity's name is missing its red line isn't written anew, and the dot is there`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page; await fresh(page); await onTop(page, "Save"); await page.waitForTimeout(1500); await settle(page);
    const n = await page.evaluate(`(async () => { const L = [...document.querySelectorAll("body *")].filter(e => !e.children.length && e.textContent.trim() === "${NEEDS}" && T117.seen(e)); if (!L.length) return "no red line"; let n = 0;
      const o = new MutationObserver(m => { n += m.filter(x => L.some(e => e === x.target || e.contains(x.target) || [...x.removedNodes, ...x.addedNodes].some(y => y === e || y.contains(e) || y.textContent.trim() === "${NEEDS}"))).length; }); o.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      await new Promise(go => setTimeout(go, 3000)); o.disconnect(); return n; })()`);
    expect(n, "changes of the red line in three seconds").toBe(0); expect(await dots(page)).toEqual(["Unsaved changes"]);
  });

  it(`T117.4 row 11 ${width} the connection lost during the top Save: a plain sentence`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page; await nameIs(page, "Summer"); const before = await words(page); w.hold.name = "before";
    await onTop(page, "Save"); await expect.poll(() => w.held.length, { timeout: 10_000 }).toBe(1); w.hold.name = undefined; w.held[0]!.go(); await page.waitForTimeout(2000); await settle(page);
    const said = (await words(page)).filter(t => !before.includes(t)); say(`row 11 ${width}`, said);
    expect(said.filter(t => /failed to fetch|networkerror|load failed|typeerror|undefined|\[object/i.test(t)), JSON.stringify(said)).toEqual([]); expect(said.some(t => t.split(" ").length >= 4), "a sentence: " + JSON.stringify(said)).toBe(true); expect(said).not.toContain("Saved."); expect(await (await field(page, "Name")).inputValue()).toBe("Summer"); expect(w.stored()).toBe("Member cover");
  });

  it(`T117.4 row 12 ${width} Data: a stored connector key leaves no dot`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page; await pick(page, "Data"); await press(page, "+ Connection"); await settle(page);
    await page.locator("button").filter({ hasText: /^\s*Amplitude\s*$/, visible: true }).last().click(); await settle(page); await page.locator("input[type=password]:visible").first().fill("made-up-value-for-the-test"); await bar(page);
    const before = await words(page), n = w.writes.length, box = page.locator("[data-l11-editor]:visible"), inBox = await box.locator("button:visible").allInnerTexts(), pressed: string[] = [];
    // The open connection first (its key and itself), then the panel's Save.
    for (const re of [/^\s*(store|save|set|add|replace)\b.*key/i, /^\s*(save|add|done|apply|store)\b/i]) { const b = box.locator("button:visible:enabled").filter({ hasText: re }); if (await b.count()) { pressed.push(await b.last().innerText()); await b.last().click(); await page.waitForTimeout(1500); } }
    if (!await box.count()) { const b = page.locator("button:visible:enabled[data-l11-save]"); if (await b.count()) { pressed.push("the panel's Save"); await b.first().click(); } } await page.waitForTimeout(2000); await settle(page);
    const said = (await words(page)).filter(t => !before.includes(t)); say(`row 12 ${width}`, { inBox, pressed, open: await box.count(), said, writes: w.writes.slice(n).map(x => x.method + " " + x.path.slice(-50)), dots: await dots(page) });
    expect(w.writes.length, "stored: " + JSON.stringify(said)).toBeGreaterThan(n); expect(await dots(page), "no dot once the key is stored: " + JSON.stringify(said)).toEqual([]);
    w.stay = true; await onTop(page, "Back"); await page.waitForTimeout(1200); expect(w.asked, "Back doesn't ask").toEqual([]);
  });

  it(`T117.4 row 13 ${width} Logic, Flow: a typed link word shows the dot, and Back asks`, T, async () => {
    w = await startWorld(width); await byEdit(w); const page = w.page; await pick(page, "Logic", "Flow"); await press(page, "From the link"); await press(page, "+ Add answer"); await settle(page); await (await field(page, "Link word")).fill("plan");
    for (let i = 0; i < 20 && !(await dots(page)).length; i++) await page.waitForTimeout(150); const d = await dots(page); w.stay = true; await onTop(page, "Back"); await page.waitForTimeout(1200);
    expect({ dot: d.length > 0, asks: w.asked.length > 0 }).toEqual({ dot: true, asks: true });
  });
});
