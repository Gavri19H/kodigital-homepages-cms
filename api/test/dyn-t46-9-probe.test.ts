// T46.1: two hidden parts of one kind have the same telling names under the canvas as in Layers. Written from the page
// (tasks/T46-tester.md) and from the screen alone, before any product code was read. The real editor over the real Worker
// with a store of its own per width. The parts and their rules are made by hand, as an operator does.
// Readings: LIST = the buttons under 'Not on the page at the start'. A complete name = all words in the button before the
// screen clips them, without the icon in front and 'when' behind. "On hover" = the button's hover text (title) or a tooltip that
// comes up; a name that stands there unclipped is read as well. SAME = LIST has exactly the hidden parts' names in Layers, in Layers' order.
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, button, editSection, go, next, openStage, put, run, until, words, yesNo, type Case, type Locator, type Page, type Stage, type Tab } from "./helpers/t39-stage";

const A = "Your plan is ready and waiting for you this morning", B = "Your plan is ready and waiting for you this evening";
const C = `${"We made this plan from what you told us about your days and your walks and your sleep, ".repeat(5).slice(0, 399).replace(/\W$/, "y")}.`;
const T = 180_000, clean = (s: string) => s.replace(/\s+/g, " ").trim();
/** Without the icon in front and the mark 'when' behind. */
const plain = (s: string) => clean(s).replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s*\bwhen$/i, "").trim();

const layers = (p: Page) => p.locator("[data-outline-row=part]").filter({ visible: true });
const list = (p: Page) => p.locator("main *").filter({ hasText: "Not on the page at the start" }).filter({ has: p.locator("button") }).last().locator("button").filter({ visible: true });
const names = async (l: Locator) => (await l.evaluateAll((all: any[]) => all.map(e => e.textContent as string))).map(plain);
const inspector = (p: Page) => p.getByRole("complementary", { name: "Component inspector" });
const tab = (p: Page, name: string) => inspector(p).getByRole("tab", { name, exact: true });
const summary = (p: Page) => inspector(p).locator("[data-insp-rule-summary]").filter({ visible: true }).first();
/** What stands above the inspector's tabs: the part's title. */
const title = (p: Page) => tab(p, "Content").evaluate((e: any) => { let at = e.closest("[role=tablist]"); while (!at.previousElementSibling?.innerText?.trim()) at = at.parentElement; return at.previousElementSibling.innerText as string; }).then(clean);
const writes = (p: Tab) => p.sent.filter(x => !/preview|check-save|\/plan\b/.test(x.path)).map(x => `${x.method} ${x.path}`);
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

for (const width of [1280, 390]) describe(`T46.1 at ${width}`, () => {
  let s: Stage, url = "", ready = "";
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
    c.is(`${when}: LIST says what Layers says`, inList, all.filter(n => !/^(Yes \/ No|Button)\b/.test(n)).slice(-hidden));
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
    await list(p).filter({ hasText: /Stars/ }).nth(1).click(); await p.waitForTimeout(400);
    await tab(p, "Content").click(); await put(p, "Stars", "4"); await p.waitForTimeout(1500);
  }

  beforeAll(async () => {
    s = await openStage();
    const welcome = await s.section("Welcome", [words("Good to see you."), next(1)]);
    ready = await s.section("Ready", [yesNo("Ready?", "ready"), words(A, 1), words(B, 2), words(C, 3), next(2)]);
    const f = await s.funnel("Hidden parts", welcome, [ready]);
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
      const watch = async (when: string) => console.log('T46 watch ' + when, JSON.stringify(await p.evaluate(`new Promise(r => { const w = window, d = document, t0 = performance.now(), out = []; let row = null, n = 0, frames = 0;
 const o = new MutationObserver(l => { for (const m of l) if ([...m.addedNodes].some(x => x.querySelector && (x.matches('[data-outline-row]') || x.querySelector('[data-outline-row]')))) { n++; if (out.length < 12) out.push(Math.round(performance.now() - t0) + ' ' + m.target.tagName + '.' + m.target.className + ' ' + JSON.stringify(m.target.dataset)); } }); o.observe(d.body, { childList: true, subtree: true });
 const f = () => { frames++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else { o.disconnect(); r({ n, frames, out, sizes: [...d.querySelectorAll('[data-outline-row=part]')].map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)].join() }), fs: [...d.querySelectorAll('[data-outline-row=part]')].map(e => e.textContent.slice(0, 14)) }); } }; f(); })`)));
      const pick = async (kind: RegExp, nth: number) => { try { await layers(p).filter({ hasText: kind }).nth(nth).click({ timeout: 4000 }); } catch (e) { await watch('stuck'); await p.mouse.move(5, 5); await watch('mouse away'); await p.screenshot({ path: `${process.env.HAND_PICTURES}/stuck-${width}.png` }); throw e; } await p.waitForTimeout(300); };
 for (const n of ['pointerdown','mousedown','focusout','change','focusin','pointerup','mouseup','click','dragstart','pointercancel']) addEventListener(n, e => say(n + ' ' + e.target.tagName + '.' + (e.target.title || e.target.className || e.target.parentElement?.title || '').slice(0, 30)), true);
 new MutationObserver(l => say('mut ' + l.length + ' ' + [...new Set(l.map(m => m.target.tagName + '.' + String(m.target.className).slice(0, 25)))].slice(0, 6).join(','))).observe(document.querySelector('aside,[role=complementary]') || document.body, { childList: true, subtree: true }); })()`);
const b = await layers(p).filter({ hasText: kind }).nth(nth).boundingBox(); await p.mouse.click(b!.x + 20, b!.y + b!.height / 2); await p.waitForTimeout(1500); console.log('T46 ev', JSON.stringify(await p.evaluate('window.__ev')), JSON.stringify(await names(layers(p))), await layers(p).evaluateAll((l: any[]) => l.map(e => e.getAttribute('aria-pressed') + '/' + e.closest('[data-outline-qid]').dataset.outlineQid).join(' '))); }); await p.waitForTimeout(300); };
      await pick(/^Yes \/ No/, 0);
      for (const part of ["part-bars-chart", "part-bars-chart"]) {
        await add(part);
        await tab(p, "Content").click();
        for (const [name, value] of [["Label 1", "Miles"], ["Value 1", "10"]] as const) { const f = inspector(p).getByLabel(name, { exact: true }).filter({ visible: true }); await f.fill(value); await f.press("Tab"); }
        await p.waitForTimeout(400);
      }
      for (const part of ["part-rating", "part-rating"]) { await add(part); await tab(p, "Content").click(); await put(p, "Stars", "5"); await p.waitForTimeout(400); }
      for (const [kind, nth, answer] of [[/^Bar chart/, 0, "Yes"], [/^Bar chart/, 1, "No"], [/^Stars/, 0, "Yes"], [/^Stars/, 1, "No"], [/^Text/, 0, "Yes"], [/^Text/, 1, "No"], [/^Text/, 2, "Yes"]] as const) {
        await pick(kind, nth); await tab(p, "Show when").click();
        await watch('before rule'); const field = inspector(p).getByLabel("Depends on field").filter({ visible: true }).first();
        await until(p, field, () => button(inspector(p), /^\+ (Condition|Add a show\/hide rule)$/).click());
        await field.selectOption({ label: "Ready?" }); await p.waitForTimeout(300);
        const value = inspector(p).getByLabel(/^(Condition|Boolean) value$/).filter({ visible: true }).first();
        if (await value.evaluate((e: any) => e.tagName) === "SELECT") await value.selectOption({ label: answer }); else { await value.fill(answer); await value.press("Tab"); }
        await p.waitForTimeout(500);
        const says = clean(await summary(p).innerText());
        if (!new RegExp(`Ready\\? is ${answer}`).test(says)) throw new Error(`set-up: ${kind} ${nth} says ${says}`);
        const redraws = await p.evaluate(`new Promise(r => { let n = 0; const o = new MutationObserver(l => { n += l.length ? 1 : 0; }); o.observe(document.querySelector('[data-outline-row=part]').closest('ul').parentElement, { childList: true, subtree: true }); setTimeout(() => { o.disconnect(); r(n); }, 3000); })`);
        console.log("T46 redraws of Layers in 3 s", redraws, JSON.stringify(p.sent.slice(-6).map(x => x.path)), JSON.stringify(p.said));
      }
      await save(p);
    } catch (e) { console.log(`T46 set-up stood at\n${(await p.locator("body").ariaSnapshot().catch(() => "")).slice(0, 5000)}`); throw e; }
    const kept = JSON.stringify((await s.send("GET", `/sections/${ready}`)));
    console.log("T46 kept", kept.slice(0, 200), (kept.match(/conditional/g) ?? []).length);
    await p.context().close();
  }, T);
  afterAll(async () => { await s?.close(); }, 60_000);

  it("row 1: seven telling names under the canvas, the same as in Layers", () => run(`46.1-1@${width}`, async c => {
    const p = await open(c), { inList, all } = await same(c, p, "on opening");
    c.note(`LIST ${JSON.stringify(inList.map(n => n.slice(0, 70)))}; Layers ${JSON.stringify(all.map(n => n.slice(0, 70)))}`);
    c.is("LIST's different names", new Set(inList).size, 7);
  }), T);
  it("row 2: Layers numbers the second of two of a kind in words", () => run(`46.1-2@${width}`, async c => {
    const all = await names(layers(await open(c)));
    c.is("the Stars in Layers", stars(all), ["Stars 5", "Stars 5 · no. 2"]);
    const [first = "", second = "", ...more] = charts(all);
    c.is("two Bar charts", more.length, 0);
    c.ok("the first Bar chart has no number", !!first && !/no\. ?\d|\s1$/.test(first), first);
    c.is("the second", second, `${first} · no. 2`);
  }), T);
  it("row 3: the mouse on the two Texts reads morning and evening", () => run(`46.1-3@${width}`, async c => {
    const p = await open(c), texts = list(p).filter({ hasText: /Text/ });
    for (const [i, end] of [[0, "this morning"], [1, "this evening"]] as const) { const read = await hovered(p, texts.nth(i)); c.ok(`the mouse on Text ${"AB"[i]} reads '${end}'`, read.includes(end), read); }
  }), T);
  it("row 4: the long Text stays on one line and is whole under the mouse", () => run(`46.1-4@${width}`, async c => {
    const p = await open(c), long = list(p).filter({ hasText: /We made this plan/ }).first();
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
  it("row 5: LIST's second Stars opens itself, twice, and writes nothing", () => run(`46.1-5@${width}`, async c => {
    const p = await open(c);
    for (const time of ["press 1", "press 2"]) {
      await list(p).filter({ hasText: /Stars/ }).nth(1).click(); await p.waitForTimeout(1200);
      const opened = await tab(p, "Show when").getAttribute("aria-selected") === "true";
      c.note(`${time}: Show when ${opened ? "stood open" : "opened by hand"}, title '${await title(p)}'`);
      if (!opened) await tab(p, "Show when").click();
      c.ok(`${time}: Show when says Ready? is No`, /Ready\? is No/.test(await summary(p).innerText()), await summary(p).innerText());
      c.ok(`${time}: the title ends in '· no. 2'`, / · no\. 2$/.test(await title(p)), await title(p));
      await same(c, p, time);
    }
    c.is("nothing is written", writes(p), []);
  }), T);
  it("row 6: five and four stars need no number", () => run(`46.1-6@${width}`, async c => {
    const p = await open(c); await fourStars(p);
    const { inList, all } = await same(c, p, "unsaved");
    c.is("Layers", stars(all), ["Stars 5", "Stars 4"]); c.is("LIST", stars(inList), ["Stars 5", "Stars 4"]);
    c.is("nothing is written", writes(p), []);
  }), T);
  it("row 7: the first Bar chart without its rule leaves LIST, the other stays no. 2", () => run(`46.1-7@${width}`, async c => {
    const p = await open(c), drawn = p.sent.filter(x => /preview/.test(x.path)).length;
    await list(p).filter({ hasText: /Bar chart/ }).first().click(); await p.waitForTimeout(400);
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
  it("row 8: the same after Save and a reload", () => run(`46.1-8@${width}`, async c => {
    let p = await open(c); await fourStars(p); await save(p);
    for (const when of ["after the save", "after a fresh load"]) {
      if (when === "after a fresh load") p = await open(c);
      const { inList, all } = await same(c, p, when);
      c.is(`${when}: Layers`, stars(all), ["Stars 5", "Stars 4"]); c.is(`${when}: LIST`, stars(inList), ["Stars 5", "Stars 4"]);
    }
  }), T);
});
