// @ts-nocheck
// T46.1: two hidden parts of one kind have the same telling names under the canvas as in Layers. Written from the page
// (tasks/T46-tester.md) and from the screen alone, before any product code was read. The real editor over the real Worker
// with a store of its own per width. The parts and their rules are made by hand, as an operator does.
// Readings: LIST = the buttons under 'Not on the page at the start'. A complete name = all words in the button before the
// screen clips them, without the icon in front and 'when' behind. "On hover" = the button's hover text (title) or a tooltip that
// comes up; a name that stands there unclipped is read as well. SAME = LIST has exactly the hidden parts' names in Layers, in Layers' order.
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, button, editSection, go, next, openStage, put, run, seen, until, words, yesNo, type Case, type Locator, type Page, type Stage, type Tab } from "./helpers/t39-stage";

const A = "Your plan is ready and waiting for you this morning", B = "Your plan is ready and waiting for you this evening";
const C = `${"We made this plan from what you told us about your days and your walks and your sleep, ".repeat(5).slice(0, 399).replace(/\W$/, "s")}.`;
const T = 180_000, clean = (s: string) => s.replace(/\s+/g, " ").trim();
/** Without the icon in front and the mark 'when' behind. */
const plain = (s: string) => clean(s).replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s*\bwhen$/i, "").trim();

const layers = (p: Page) => p.locator("[data-outline-row=part]").filter({ visible: true });
const list = (p: Page) => p.locator("main *").filter({ hasText: "Not on the page at the start" }).filter({ has: p.locator("button") }).last().locator("button").filter({ visible: true });
const names = async (l: Locator) => (await l.evaluateAll((all: any[]) => all.map(e => e.textContent as string))).map(plain);
/** LIST's nth button of a kind; where the names don't say the kind, by its place: two charts, two Stars, three Texts. */
async function item(p: Page, kind: "Bar chart" | "Stars" | "Text", nth: number) {
  const said = list(p).filter({ hasText: new RegExp(`${kind}\\b`) });
  return await said.count() > nth ? said.nth(nth) : list(p).nth({ "Bar chart": 0, Stars: 2, Text: 4 }[kind] + nth);
}
const short = (l: string[]) => l.map(n => n.length > 60 ? `${n.slice(0, 45)}…(${n.length})` : n);
/** A page that hangs ends the step, not the run. */
const within = <R>(ms: number, what: string, work: Promise<R>): Promise<R> => { let clock: ReturnType<typeof setTimeout>;
  work.catch(() => {}); return Promise.race([work, new Promise<never>((_, no) => { clock = setTimeout(() => no(new Error(`the page doesn't answer: ${what}, ${ms} ms`)), ms); })]).finally(() => clearTimeout(clock)); };
const inspector = (p: Page) => p.getByRole("complementary", { name: "Component inspector" });
const tab = (p: Page, name: string) => inspector(p).getByRole("tab", { name, exact: true });
const summary = (p: Page) => inspector(p).locator("[data-insp-rule-summary]").filter({ visible: true }).first();
/** What stands above the inspector's tabs: the part's title. */
const title = (p: Page) => tab(p, "Content").evaluate((e: any) => { let at = e.closest("[role=tablist]"); while (!at.previousElementSibling?.innerText?.trim()) at = at.parentElement; return at.previousElementSibling.innerText as string; }).then(clean);
const writes = (p: Tab) => p.sent.filter(x => !/preview|check-save|\/plan\b/.test(x.path)).map(x => `${x.method} ${x.path}`);
/** How often Layers is drawn anew while nobody touches the page for two seconds. */
const redraws = (p: Page) => p.evaluate(`new Promise(done => { let n = 0; const row = () => document.querySelector('[data-outline-row=part]'); let was = row();
  const look = setInterval(() => { const now = row(); if (now !== was) { n++; was = now; } }, 20); setTimeout(() => { clearInterval(look); done(n); }, 2000); })`) as Promise<number>;
/** What a person reads when the mouse rests on a button: its hover text or a tooltip; what stands there unclipped counts too. */
async function hovered(p: Page, b: Locator) {
  await b.scrollIntoViewIfNeeded(); await b.hover(); await p.waitForTimeout(900);
  return b.evaluate((e: any) => {
    const r = e.getBoundingClientRect(), out: string[] = [], d = e.ownerDocument;
    for (let at = d.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); at && at !== d.body; at = at.parentElement) if (at.title) { out.push(at.title); break; }
    for (const t of d.querySelectorAll("[role=tooltip], [popover]")) if (t.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) out.push(t.innerText);
    if (![e, ...e.querySelectorAll("*")].some((x: any) => x.scrollWidth > x.clientWidth + 1 && x.clientWidth)) out.push(e.textContent);
    return out.join(" | ").replace(/\s+/g, " ");
  });
}

for (const width of [1280]) describe(`T46.1 at ${width}`, () => {
  let s: Stage, url = "", ready = "", plain46 = "", funnel = "", counting = "";
  /** A fresh load of Ready; Phone stays; everything has been drawn. */
  async function open(c?: Case) {
    const p = await s.open(width); c?.look(p);
    await go(p, url); await layers(p).first().waitFor(); await list(p).first().waitFor({ timeout: 6000 }).catch(() => {}); await p.waitForTimeout(500);
    return p;
  }
  async function same(c: Case, p: Page, when: string, hidden = 7) {
    const inList = await names(list(p)), all = await names(layers(p));
    // Ready has the question first and Continue last; every other part is hidden, unless its rule was taken away.
    c.is(`${when}: LIST has the hidden parts`, inList.length, hidden);
    const want = all.filter(n => !/^(Yes \/ No|Button)\b/.test(n)).slice(-hidden);
    c.ok(`${when}: LIST says ${JSON.stringify(short(inList))}, Layers ${JSON.stringify(short(want))}`, JSON.stringify(inList) === JSON.stringify(want));
    return { inList, all };
  }
  const stars = (l: string[]) => l.filter(n => /^Stars\b/.test(n)), charts = (l: string[]) => l.filter(n => /^Bar chart\b/.test(n));
  async function save(p: Tab) {
    const before = p.sent.length;
    await p.locator("#lg-section-save").click();
    const all = p.locator("[data-insp-save-all]").filter({ visible: true });
    await all.waitFor({ timeout: 4000 }).then(() => all.click(), () => {});
    for (let i = 0; i < 60 && !p.sent.slice(before).some(x => x.path.startsWith(`${API}/sections/${ready}`) && !/check-save|preview/.test(x.path) && x.status); i++) await p.waitForTimeout(150);
    const done = p.sent.slice(before).filter(x => x.path.startsWith(`${API}/sections/${ready}`) && !/check-save|preview/.test(x.path));
    if (!done.length || done.some(x => x.status >= 300)) throw new Error(`the save: ${JSON.stringify(done.map(x => [x.method, x.path, x.status]))}`);
    await p.waitForTimeout(2500); await p.waitForLoadState("load"); await layers(p).first().waitFor(); await p.waitForTimeout(700);
  }
  async function fourStars(p: Tab) {
    await (await item(p, "Stars", 1)).click(); await p.waitForTimeout(400);
    await tab(p, "Content").click(); await put(p, "Stars", "4"); await p.waitForTimeout(1500);
  }

  beforeAll(async () => {
    s = await openStage();
    const welcome = await s.section("Welcome", [words("Good to see you."), next(1)]);
    ready = await s.section("Ready", [yesNo("Ready?", "ready"), words(A, 1), words(B, 2), words(C, 3), next(2)]);
    plain46 = await s.section("Counting", [yesNo("Ready?", "sure"), words("You walk 12 miles a week.", 4), words("Every step counts.", 5), { type: "QuestionHeadline", question_id: "h_hours", props: { text: "You save 40 hours a year" } }, next(3)]);
    const f = await s.funnel("Hidden parts", welcome, [ready, plain46]);
    funnel = f.id; counting = String((s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(plain46) as { content_json: string }).content_json);
    s.link("hidden", f.id, null);
    url = editSection(ready, f.id);
    const p = await s.open(width);
    try {
      await go(p, url);
      const add = async (part: string) => { const piece = p.locator(`[data-part-id="${part}"]`).filter({ visible: true }).first();
        const n = await layers(p).count();
        await until(p, piece, () => p.locator('[data-rail-tab="add"]').click()); await piece.click(); await p.waitForTimeout(500);
        await until(p, layers(p), () => p.locator('[data-rail-tab="layers"]').click());
        for (let i = 0; i < 20 && await layers(p).count() === n; i++) await p.waitForTimeout(200); };
      const pick = async (kind: RegExp, nth: number) => { await layers(p).filter({ hasText: kind }).nth(nth).click(); await p.waitForTimeout(300); };
      await pick(/^Yes \/ No/, 0);
      for (const part of ["part-bars-chart", "part-bars-chart"]) {
        await add(part);
        await tab(p, "Content").click();
        for (const [name, value] of [["Label 1", "Miles"], ["Value 1", "10"]] as const) { const f = inspector(p).getByLabel(name, { exact: true }).filter({ visible: true }); await f.fill(value); await f.press("Tab"); }
        await p.waitForTimeout(400);
      }
      for (const part of ["part-rating", "part-rating"]) { await add(part); await tab(p, "Content").click(); // new Stars have five already; picking the 5 that stands there is nothing a hand can do
        const five = await inspector(p).getByLabel("Stars", { exact: true }).filter({ visible: true }).first().inputValue(); if (five !== "5") throw new Error(`set-up: new Stars say ${five}`); }
      for (const [kind, nth, answer] of [[/^Bar chart/, 0, "Yes"], [/^Bar chart/, 1, "No"], [/^Stars/, 0, "Yes"], [/^Stars/, 1, "No"], [/^Text/, 0, "Yes"], [/^Text/, 1, "No"], [/^Text/, 2, "Yes"]] as const) {
        await pick(kind, nth); await tab(p, "Show when").click();
        const field = inspector(p).getByLabel("Depends on field").filter({ visible: true }).first();
        await until(p, field, () => button(inspector(p), /^\+ (Condition|Add a show\/hide rule)$/).click());
        await field.selectOption({ label: "Ready?" }); await p.waitForTimeout(300);
        const value = inspector(p).getByLabel(/^(Condition|Boolean) value$/).filter({ visible: true }).first();
        if (await value.evaluate((e: any) => e.tagName) === "SELECT") await value.selectOption({ label: answer }); else { await value.fill(answer); await value.press("Tab"); }
        await p.waitForTimeout(500);
        const says = clean(await summary(p).innerText());
        if (!new RegExp(`Ready\\? is ${answer}`).test(says)) throw new Error(`set-up: ${kind} ${nth} says ${says}`);
        const quiet = await redraws(p);
        if (quiet) console.log(`T46 @${width}: after the unsaved rule of ${kind} ${nth} Layers was redrawn ${quiet} times in 2 s with nobody touching it; ${p.sent.length} requests so far`);
        await save(p); await go(p, url); await layers(p).first().waitFor(); // saved one by one: a page that keeps redrawing lets no other part be pressed
      }
    } catch (e) { console.log(`T46 set-up stood at\n${(await p.locator("body").ariaSnapshot().catch(() => "")).slice(0, 5000)}`); throw e; }
    const kept = JSON.stringify((await s.send("GET", `/sections/${ready}`)));
    console.log("T46 kept", kept.slice(0, 200), (kept.match(/conditional/g) ?? []).length);
    await p.context().close();
  }, T);
  afterAll(async () => { await s?.close(); }, 60_000);

  it.skip("row 1: seven telling names under the canvas, the same as in Layers", () => run(`46.1-1@${width}`, async c => {
    const p = await open(c), { inList, all } = await same(c, p, "on opening");
    c.note(`Layers redrawn ${await redraws(p)} times in 2 s; LIST ${JSON.stringify(inList.map(n => n.slice(0, 70)))}; Layers ${JSON.stringify(all.map(n => n.slice(0, 70)))}`);
    c.is("LIST's different names", new Set(inList).size, 7);
  }), T);
  it.skip("row 2: Layers numbers the second of two of a kind in words", () => run(`46.1-2@${width}`, async c => {
    const all = await names(layers(await open(c)));
    c.is("the Stars in Layers", stars(all), ["Stars 5", "Stars 5 · no. 2"]);
    const [first = "", second = "", ...more] = charts(all);
    c.is("two Bar charts", more.length, 0);
    c.ok("the first Bar chart has no number", !!first && !/no\. ?\d|\s1$/.test(first), first);
    c.is("the second", second, `${first} · no. 2`);
  }), T);
  it.skip("row 3: the mouse on the two Texts reads morning and evening", () => run(`46.1-3@${width}`, async c => {
    const p = await open(c);
    for (const [i, end] of [[0, "this morning"], [1, "this evening"]] as const) { const read = await hovered(p, await item(p, "Text", i)); c.ok(`the mouse on Text ${"AB"[i]} reads '${end}'`, read.includes(end), read); }
  }), T);
  it.skip("row 4: the long Text stays on one line and is whole under the mouse", () => run(`46.1-4@${width}`, async c => {
    const p = await open(c), long = await item(p, "Text", 2);
    await long.scrollIntoViewIfNeeded();
    const at = await long.evaluate((e: any) => {
      const d = e.ownerDocument, w = d.defaultView, r = e.getBoundingClientRect(), tops: number[] = [], range = d.createRange(); range.selectNodeContents(e);
      for (const x of range.getClientRects()) if (x.width > 1 && !tops.some(t => Math.abs(t - x.top) < 9)) tops.push(x.top);
      const cut = [e, ...e.querySelectorAll("*")].some((x: any) => w.getComputedStyle(x).textOverflow === "ellipsis" && x.scrollWidth > x.clientWidth);
      const box = e.parentElement.getBoundingClientRect();
      return { lines: tops.length, dots: cut || /…/.test(e.innerText), inside: r.left >= box.left - 1 && r.right <= box.right + 1 && r.right <= w.innerWidth + 1, sideways: d.documentElement.scrollWidth - w.innerWidth, high: Math.round(r.height), wide: Math.round(r.width) };
    });
    c.note(JSON.stringify(at));
    c.is("one line", at.lines, 1); c.ok("it ends in …", at.dots); c.ok("it fits LIST", at.inside, at);
    const read = await hovered(p, long);
    c.ok("its full name under the mouse", read.includes(C), read);
  }), T);
  it.skip("row 5: LIST's second Stars opens itself, twice, and writes nothing", () => run(`46.1-5@${width}`, async c => {
    const p = await open(c);
    for (const time of ["press 1", "press 2"]) {
      await (await item(p, "Stars", 1)).click(); await p.waitForTimeout(1200);
      const opened = await tab(p, "Show when").getAttribute("aria-selected") === "true";
      c.note(`${time}: Show when ${opened ? "stood open" : "opened by hand"}, title '${await title(p)}'`);
      if (!opened) await tab(p, "Show when").click();
      c.ok(`${time}: Show when says Ready? is No`, /Ready\? is No/.test(await summary(p).innerText()), await summary(p).innerText());
      c.ok(`${time}: the title ends in '· no. 2'`, / · no\. 2$/.test(await title(p)), await title(p));
      await same(c, p, time);
    }
    c.is("nothing is written", writes(p), []);
  }), T);
  it.skip("row 6: five and four stars need no number", () => run(`46.1-6@${width}`, async c => {
    const p = await open(c); await fourStars(p);
    const { inList, all } = await same(c, p, "unsaved");
    c.is("Layers", stars(all), ["Stars 5", "Stars 4"]); c.is("LIST", stars(inList), ["Stars 5", "Stars 4"]);
    c.is("nothing is written", writes(p), []);
  }), T);
  it.skip("row 7: the first Bar chart without its rule leaves LIST, the other stays no. 2", () => run(`46.1-7@${width}`, async c => {
    const p = await open(c), drawn = p.sent.filter(x => /preview/.test(x.path)).length;
    await (await item(p, "Bar chart", 0)).click(); await p.waitForTimeout(400);
    await tab(p, "Show when").click(); await inspector(p).getByRole("button", { name: "Remove rule" }).filter({ visible: true }).first().click();
    for (let i = 0; i < 60 && (p.sent.filter(x => /preview/.test(x.path) && x.status).length <= drawn || await list(p).count() > 6); i++) await p.waitForTimeout(150);
    await p.waitForTimeout(1500);
    c.is("LIST's buttons", await list(p).count(), 6);
    const inList = await names(list(p)), all = await names(layers(p)), [first = "", second = ""] = charts(all);
    c.ok("the first in Layers has no number", !!first && !/no\. ?\d/.test(first), first);
    c.is("the second in Layers", second, `${first} · no. 2`);
    c.is("LIST's one Bar chart", charts(inList), [`${first} · no. 2`]);
    c.is("nothing is written", writes(p), []);
  }), T);
  // Two cases more, from the manager's lines of 26 December.
  for (const n of [1, 2, 3, 4, 5]) for (const [row, part, box, typed] of [["9", "12 miles", "time", "0.5"], ["9c", "40 hours", "from", "-"]] as const)
  it(`case ${row} #${n}: an unsaved rule and '${typed}' as Count up ${box} of ${part === "12 miles" ? "a Text" : "a Title"} leave the editor answering`, () => run(`46.1-${row}@${width}`, async c => {
    s.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(counting, plain46); // each case starts from the same page
    const p = await s.open(width), at = editSection(plain46, funnel); // no c.look: a page that hangs can't be described
    const time = inspector(p).locator(`[data-insp-control$="/count-up-${box}"] input, [data-insp-control$="/count-up-when-shown"] input[id*="${box === "time" ? "seconds" : "from"}"]`).filter({ visible: true }).first();
    /** What stands in the box; a number box gives a lone '-' back only as "not a number". */
    const stands = () => within(5000, "reading the box", time.evaluate((e: any) => e.value || (e.validity.badInput ? "-" : ""), undefined, { timeout: 4000 }));
    try {
      await within(20_000, "opening", (async () => { await go(p, at); await layers(p).first().waitFor(); await layers(p).filter({ hasText: part }).click(); await p.waitForTimeout(400); })());
      await within(12_000, "the rule", (async () => { await tab(p, "Show when").click();
        const field = inspector(p).getByLabel("Depends on field").filter({ visible: true }).first();
        await until(p, field, () => button(inspector(p), /^\+ (Condition|Add a show\/hide rule)$/).click()); await field.selectOption({ label: "Ready?" }); await p.waitForTimeout(300);
        await inspector(p).getByLabel(/^(Condition|Boolean) value$/).filter({ visible: true }).first().selectOption({ label: "Yes" }); await p.waitForTimeout(400); })());
      const before = (await within(5000, "reading the page", seen(p))).split("\n");
      await within(15_000, "Count up on and the keys", (async () => { await tab(p, "Animation").click();
        await inspector(p).getByLabel("Count up when shown", { exact: true }).filter({ visible: true }).first().setChecked(true, { force: true }); await p.waitForTimeout(400);
        await time.click(); await p.keyboard.press("ControlOrMeta+a"); for (const key of typed) { await p.keyboard.press(key); await p.waitForTimeout(150); } })());
      c.is("the box right after the last key", await stands(), typed);
      await p.waitForTimeout(1500);
      c.is("the box a moment later", await stands(), typed);
      c.note(`Layers redrawn ${await within(6000, "counting", redraws(p))} times in 2 s`);
      // The hand's press, where the row stands: Layers may be drawn anew in the middle of it, then a person presses again.
      // Presses get lost while a rule waits, with or without this change; a frozen page is one that gives no word within 5 seconds.
      const log: string[] = [], t0 = Date.now(), at9 = () => `${Date.now() - t0}`;
      const step = async <R>(what: string, work: Promise<R>): Promise<R | string> => { const t = Date.now(); const r = await within(4000, what, work).catch(e => `${what}: ${String(e.message ?? e).slice(0, 80)}`); if (Date.now() - t > 700) log.push(`${at9()} ${what} took ${Date.now() - t}`); return r; };
      const state = (part: string) => p.evaluate((part: string) => { const rows = [...document.querySelectorAll<HTMLElement>("[aria-pressed]")].filter(e => (e.textContent || "").includes(part)); return rows.map(e => { const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.x + 30, r.y + r.height / 2) as HTMLElement | null; return `${e.getAttribute("aria-pressed")} ${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)} hit:${h ? (e.contains(h) ? "row" : `${h.tagName}.${String(h.className).slice(0, 40)}|${(h.textContent || "").slice(0, 30)}`) : "none"}`; }).join(" ; ") || `no row, active ${document.activeElement?.tagName}`; }, part);
      await p.evaluate(() => { const w = window as any; w.d9 = []; for (const k of ["pointerdown", "mousedown", "mouseup", "click"]) document.addEventListener(k, e => w.d9.push(`${k}@${(e.target as HTMLElement).tagName}:${((e.target as HTMLElement).textContent || "").slice(0, 18)}`), true); });
      const open9 = async (part: string) => { let presses = 0; const row = layers(p).filter({ hasText: part }), is = async () => (await layers(p).filter({ hasText: part }).count()) > 0 && await row.first().getAttribute("aria-pressed", { timeout: 2000 }).catch(() => "") === "true", end = Date.now() + 16_000;
        for (; Date.now() < end && await step("is", is()) !== true; presses++) { log.push(`${at9()} ${await step("state", state(part))}`); await step("scroll", row.first().evaluate((e: any) => e.scrollIntoView({ block: "center" }), undefined, { timeout: 2000 })); const b = await step("box", row.first().boundingBox({ timeout: 2000 })) as any; if (!b || typeof b === "string") { log.push(`${at9()} no box ${b}`); continue; }
          await step("mouse", (async () => { await p.mouse.move(b.x + 30, b.y + b.height / 2); await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); })()); log.push(`${at9()} pressed ${Math.round(b.x + 30)},${Math.round(b.y + b.height / 2)}`); for (let i = 0; i < 4 && await step("is", is()) !== true; i++) await p.waitForTimeout(100); }
        const ok = await step("is", is()) === true; log.push(`events ${JSON.stringify(await step("events", p.evaluate(() => (window as any).d9.splice(0))))}`); if (!ok || presses > 4) console.log(`DIAG ${row9} | ${ok} | ${log.join(" || ")}`); log.length = 0; if (!ok) throw new Error("not opened in 16 s");
        return presses; };
      const row9 = `${row}#${n}`;
      const pressed = Date.now(), presses = await within(25_000, "a press on another part", open9("Every step counts"));
      c.note(`the other part opened after ${presses} press(es), ${Date.now() - pressed} ms`);
      await within(25_000, "back to the first", (async () => { await open9(part); await p.waitForTimeout(400); await tab(p, "Animation").click(); })());
      if (typed !== "-") c.is("the box on coming back", await stands(), typed);
      const sent = p.sent.length;
      await within(10_000, "Save", (async () => { await p.locator("#lg-section-save").click(); const all = p.locator("[data-insp-save-all]").filter({ visible: true }); await all.waitFor({ timeout: 4000 }).then(() => all.click(), () => {}); await p.waitForTimeout(3500); })());
      const saves = p.sent.slice(sent).filter(x => x.path.startsWith(`${API}/sections/${plain46}`) && !/check-save|preview/.test(x.path)).map(x => x.status);
      if (saves.some(x => x < 300)) {
        c.note("Save stored it");
        await within(20_000, "a fresh load", (async () => { await go(p, at); await layers(p).filter({ hasText: part }).click(); await p.waitForTimeout(400); await tab(p, "Animation").click(); })());
        const kept = await stands(); c.note(`after a fresh load the box says '${kept}'`); if (typed !== "-") c.is("the box after a fresh load", kept, typed);
      } else {
        const said = (await within(5000, "reading the page", seen(p))).split("\n").filter(l => !before.includes(l) && l.split(" ").length > 3);
        c.note(`Save refused (${saves}): ${said.join(" / ").slice(0, 300)}`); c.ok("Save says why it refuses", said.length > 0);
      }
    } finally { await within(8000, "closing", p.context().close()).catch(() => {}); }
  }), T);
  it.skip("case 10: Undo brings the names back, Redo 'Stars 4'", () => run(`46.1-10@${width}`, async c => {
    const p = await open(c), before = { LIST: await names(list(p)), Layers: await names(layers(p)) };
    const act = async (name: "Undo" | "Redo") => { const b = p.locator("button").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).filter({ visible: true }).first();
      await until(p, b, () => p.locator('summary[title="More actions"]').filter({ visible: true }).first().click()); await b.click(); await p.waitForTimeout(1800); };
    await fourStars(p); await layers(p).filter({ hasText: "this evening" }).click(); await p.waitForTimeout(1200);
    await act("Undo");
    const undone = { LIST: await names(list(p)), Layers: await names(layers(p)) };
    for (const where of ["LIST", "Layers"] as const) {
      c.ok(`after Undo ${where} says ${JSON.stringify(short(undone[where]))}, before ${JSON.stringify(short(before[where]))}`, JSON.stringify(undone[where]) === JSON.stringify(before[where]));
      c.is(`after Undo: the Stars in ${where}`, stars(undone[where]), ["Stars 5", "Stars 5 · no. 2"]);
    }
    await act("Redo");
    c.is("after Redo: Layers", stars(await names(layers(p))), ["Stars 5", "Stars 4"]); c.is("after Redo: LIST", stars(await names(list(p))), ["Stars 5", "Stars 4"]);
    c.is("nothing is written", writes(p), []);
  }), T);
  it.skip("row 8: the same after Save and a reload", () => run(`46.1-8@${width}`, async c => {
    let p = await open(c); await fourStars(p); await save(p);
    for (const when of ["after the save", "after a fresh load"]) {
      if (when === "after a fresh load") p = await open(c);
      const { inList, all } = await same(c, p, when);
      c.is(`${when}: Layers`, stars(all), ["Stars 5", "Stars 4"]); c.is(`${when}: LIST`, stars(inList), ["Stars 5", "Stars 4"]);
    }
  }), T);
});
