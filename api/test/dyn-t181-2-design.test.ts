// T181, the CMS design (DESIGN.md) where an answer is removed: the five screens and their states at 390 and 1280, a planted fault beside
// each check. Written from the page of the task and DESIGN.md, before any product code of the subject was read.
import { beforeAll, describe, it } from "vitest";
import { choices, deleteOnCanvas, foldOf, groups, inReach, isOpen, keep, labelBox, layout, line, mark, nameTags, NAMES, openAt, openFold, openTable, PANEL, pickOnCanvas, place, press, quiet, rect,
  removeUnderMore, save, setBox, shoot, stageAt, standing, TABLE, there, tight, toTop, trouble, typeOver, undo, visible, wholePanel, frame, type Locator, type Stage, type Tab } from "./helpers/dyn-t181-page";
import { breakIt, judge, labels, noteBreak, twice, type Finding, type Region } from "./helpers/cms-design";

const SCREENS = ["panel-content", "panel-picked", "panel-answers", "save-bar", "canvas-phone", "state-after-open", "state-typed-not-saved", "state-one-left", "state-undo-done"] as const;
type Screen = typeof SCREENS[number];
const RULES = ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"] as const;
const TABS = ["Content", "Style", "Animation", "Show when"], TABS_AT = "[data-insp-tab-btn]";
const CONTENT = "legend span, [data-outline-words], b[title], #lg-section-name"; // names and words of the person's own
const part = async (p: Tab): Promise<Region> => ({ root: await wholePanel(p, PANEL), content: CONTENT, tabs: TABS, tabsAt: TABS_AT });

for (const width of [390, 1280]) describe(`${width}px`, () => { describe("Design", () => {
  const found = Object.fromEntries(SCREENS.map(s => [s, [] as Finding[]])) as Record<Screen, Finding[]>, looked = new Set<Screen>();
  const say = (screen: Screen, rule: string, ...all: string[]) => found[screen].push(...all.map(says => ({ rule: rule === "Clear" || rule === "Funnel editor" ? "Controls" : rule, says })));

  /** No name twice: within one answer, within one group of When picked, set, and in the rest of the panel. */
  async function onePlace(p: Tab, root: string): Promise<string[]> {
    const out: string[] = [];
    for (const css of [`${root} [data-choice-row]`, `${root} fieldset`]) for (let i = 0, n = await visible(p, css).count(); i < n; i++) out.push(...twice(await labels(p, await mark(visible(p, css).nth(i), "one"))).map(f => f.says));
    const rest = await p.evaluate((css: string) => [...(globalThis as any).document.querySelectorAll(`${css} :is(label, legend, summary, .form-label)`)].filter((e: any) => e.checkVisibility() && !e.closest("[data-choice-row], fieldset"))
      .map((e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").trim()).filter(Boolean) as string[], root);
    const names = (await visible(p, `${root} fieldset legend`).allInnerTexts()).map(t => t.trim());
    return [...out, ...twice(rest).map(f => f.says), ...twice(names).map(f => `group ${f.says}`)];
  }
  /** All rules at one screen as it stands now; the picture first. */
  async function look(p: Tab, screen: Screen, region: Region, more: Region[] = []) {
    await p.mouse.move(2, p.viewportSize()!.height - 2);
    const why = await shoot(p, screen); looked.add(screen);
    if (why) say(screen, "Look", why);
    for (const r of [region, ...more]) { for (const f of await judge(p, r)) say(screen, f.rule, f.says); say(screen, "Look", ...await tight(p, r.root)); }
    say(screen, "One place", ...await onePlace(p, region.root));
    say(screen, "Layout", ...await layout(p));
    say(screen, "Side panel", ...await tabsRight(p));
    say(screen, "Canvas", ...(await nameTags(p)).filter(t => t.covers.length).map(t => `the name ${t.name} covers ${JSON.stringify(t.covers)}`));
  }
  /** The tabs that can be seen, each with its settings. */
  async function tabsRight(p: Tab): Promise<string[]> {
    const is = (await visible(p, "[data-insp-entry] > [role=tablist] > [role=tab]").allInnerTexts()).map(t => t.trim()), table = await visible(p, TABLE).count() > 0, want = table ? ["Content"] : TABS;
    const tops = new Set(await visible(p, "[data-insp-entry] > [role=tablist] > [role=tab]").evaluateAll((l: any[]) => l.map(e => Math.round(e.getBoundingClientRect().top))));
    return [...(JSON.stringify(is) === JSON.stringify(want) ? [] : [`tabs ${JSON.stringify(is)} instead of ${JSON.stringify(want)}`]), ...(tops.size === 1 ? [] : [`tabs in ${tops.size} rows`])];
  }
  /** Beside each check its break, on the real screen, inline and important. */
  async function breaks(p: Tab, screen: Screen, region: Region) {
    const add = (html: string) => `document.querySelector(${JSON.stringify(region.root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`, undoIt = `document.querySelectorAll("[data-t181-fault]").forEach(e => e.remove())`;
    const big = "position:static!important;display:block!important;";
    for (const [rule, what, html] of [
      ["Words", "a label of five words", `<div data-t181-fault style="${big}"><label style="${big}">A label with five words</label></div>`],
      ["Controls", "a slider", `<div data-t181-fault style="${big}"><input type=range style="${big}width:80px!important;height:20px!important;opacity:1!important"></div>`],
      ["Look", "words in another font", `<div data-t181-fault style="${big}font-family:serif!important">Other font</div>`],
      ["Phone and computer", "words cut off", `<div data-t181-fault style="${big}flex:none!important;width:30px!important;overflow:hidden!important;white-space:nowrap!important">Words that are cut off</div>`]] as const) {
      const put = rule !== "Phone and computer" ? add(html) : `(() => {
        ${add(html)};
        const e = document.querySelector("[data-t181-fault]"), {width, height} = e.getBoundingClientRect();
        if (width <= 1 || height <= 1 || e.scrollWidth <= e.clientWidth + 1)
          throw new Error("Expected measurable clipped text, saw " + width + "x" + height + ", text " + e.scrollWidth + " in " + e.clientWidth);
      })()`;
      const red = await breakIt(p, region, rule, `${screen} ${width}: ${what}`, put, undoIt);
      if (!red) say(screen, rule, `the check didn't notice: ${what}`);
    }
    const own = async (rule: string, what: string, put: string, back: string, see: () => Promise<string[]>) => {
      const was = await see();
      await p.evaluate(put); await frame(p);
      const red = (await see()).find(t => !was.includes(t));
      await p.evaluate(back); await frame(p);
      if (red) noteBreak(rule, `${screen} ${width}: ${what}`, red); else say(screen, rule, `the check didn't notice: ${what}`);
    };
    await own("One place", "a name twice", add(`<div data-t181-fault style="${big}"><label>Twin</label><label>Twin</label></div>`), undoIt, () => onePlace(p, region.root));
    await own("Look", "a button that touches a word", add(`<div data-t181-fault style="display:flex!important;gap:0!important"><span>Word</span><button style="margin:0!important">Press</button></div>`), undoIt, () => tight(p, region.root));
    const css = (sel: string, name: string, value: string) => [`(e => { e.dataset.t181Was = e.getAttribute("style") ?? ""; e.style.setProperty("transition", "none", "important"); e.style.setProperty(${JSON.stringify(name)}, ${JSON.stringify(value)}, "important"); })(document.querySelector(${JSON.stringify(sel)}))`,
      `(e => { e.setAttribute("style", e.dataset.t181Was); delete e.dataset.t181Was; })(document.querySelector(${JSON.stringify(sel)}))`] as const;
    const [away, home] = css(".studio-rail-tabs", "transform", "translate(3000px, 5000px)"); await own("Layout", "the list right of and under the phone", away, home, () => layout(p));
    const [hide, back] = css("#lg-section-save", "display", "none"); await own("Layout", "no Save on top", hide, back, () => layout(p));
    const inPhone = (js: string) => `(d => { ${js} })(document.querySelector("#lg-studio-canvas-frame").contentDocument)`;
    await own("Canvas", "a name over an answer", inPhone(`const r = d.querySelector("[data-lg-choice]").getBoundingClientRect(); d.body.insertAdjacentHTML("beforeend", '<div data-t181-tag style="position:fixed!important;left:' + r.left + 'px!important;top:' + r.top + 'px!important;width:60px!important;height:20px!important">Over</div>')`),
      inPhone(`d.querySelectorAll("[data-t181-tag]").forEach(e => e.remove())`), async () => (await nameTags(p)).filter(t => t.covers.length).map(t => `${t.name} covers ${t.covers.join(", ")}`));
    // Without the panel's own mark: a marked tab that holds no setting is hidden again by the panel at once.
    await mark(visible(p, "[data-insp-entry] > [role=tablist]").first(), "tabs");
    await own("Side panel", "a fifth tab", `document.querySelector('[data-t181=tabs]').insertAdjacentHTML("beforeend", '<div data-t181-fault role=tab style="display:block!important">Extra</div>')`, undoIt, () => tabsRight(p));
  }
  /** Minimal: the settings the page calls common end within one window, counted from the top of the panel (at 390 the panel stands under the canvas). */
  async function common(p: Tab, root: string, last: Locator): Promise<string[]> {
    const high = (await rect(last)).bottom - (await rect(visible(p, root).first())).top, room = width === 390 ? 844 : 900 - (await rect(visible(p, ".studio-topbar").first())).bottom;
    return high > room ? [`the common settings need ${Math.round(high)} px, the window has ${Math.round(room)}`] : [];
  }
  async function minimal(p: Tab, screen: Screen, root: string) {
    const last = visible(p, `${root} button`).filter({ hasText: /^\s*\+ Add choice\s*$/ }).first();
    await there("+ Add choice under the answers", last);
    say(screen, "Minimal", ...await common(p, root, last));
    await p.evaluate(`document.querySelector('${root} [data-choice-row]').insertAdjacentHTML("beforebegin", '<div data-t181-fault style="height:2000px!important"></div>')`);
    const red = (await common(p, root, last))[0]; await p.evaluate(`document.querySelectorAll("[data-t181-fault]").forEach(e => e.remove())`);
    if (red) noteBreak("Minimal", `${screen} ${width}: 2000 px before the answers`, red); else say(screen, "Minimal", "the check didn't notice 2000 px more");
  }
  const answersHead = (p: Tab, root: string) => visible(p, `${root} .form-label`).filter({ hasText: /^\s*Answers\s*$/ }).first();

  const walks: [name: string, screens: Screen[], walk: (s: Stage) => Promise<void>][] = [
    ["Remove under More, the fold, Save", ["panel-content", "panel-picked", "save-bar"], async s => {
      const at = await place(s), p = await openAt(s, at, width);
      if (await isOpen(foldOf(p, "More"))) say("panel-picked", "Minimal", "the fold More stands open when the part is picked");
      await removeUnderMore(p, "Green one");
      await toTop(p, await there("The answers", answersHead(p, PANEL)));
      await look(p, "panel-content", await part(p));
      await minimal(p, "panel-content", PANEL); await breaks(p, "panel-content", await part(p));
      const fold = await openFold(p, "More");
      const region: Region = { root: await mark(fold.locator("xpath=.."), "picked"), content: CONTENT };
      await toTop(p, fold); await look(p, "panel-picked", region);
      const is = await groups(p), odd = is.filter(g => g[2]);
      if (JSON.stringify(is.map(g => g[0])) !== '["Red one","Blue one","Grey one"]') say("panel-picked", "One place", `the groups are ${JSON.stringify(is)}`);
      if (odd.length) say("panel-picked", "One place", `a group doesn't hold ${NAMES.join(", ")}: ${JSON.stringify(odd)}`);
      await breaks(p, "panel-picked", region);
      const done = await save(s, p, at), says = done.ok ? await quiet(p) : await trouble(p);
      await visible(p, ".studio-topbar").first().evaluate(() => (globalThis as any).scrollTo(0, 0)); await frame(p);
      if (says.length) say("save-bar", "Words", `after the Save (${JSON.stringify(done.replies)}) there stands ${JSON.stringify(says)}`);
      const rail: Region = { root: await mark(visible(p, ".studio-rail-tabs").first().locator("xpath=.."), "rail"), content: CONTENT }, bar: Region = { root: ".studio-topbar", content: CONTENT, fits: true };
      await look(p, "save-bar", bar, [rail]);
      const oneRow = async () => { const tops = await visible(p, ".studio-topbar > :is(a, button, input), .studio-topbar > div > details > summary").evaluateAll((l: any[]) => l.map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })); return Math.max(...tops) - Math.min(...tops) > 4 ? [`the top bar has more than one row: ${tops}`] : []; };
      say("save-bar", "Phone and computer", ...await oneRow());
      // The page may still draw its bar anew after the Save: the fault is put in again, up to three times.
      let red: string | undefined;
      for (let n = 0; n < 3 && !red; n++) { await p.evaluate(`document.querySelector("#lg-section-save").style.setProperty("transition", "none", "important"); document.querySelector("#lg-section-save").style.setProperty("transform", "translateY(40px)", "important")`); red = (await oneRow())[0]; }
      await p.evaluate(`document.querySelector("#lg-section-save").style.removeProperty("transform")`);
      if (red) noteBreak("Phone and computer", `save-bar ${width}: Save in a second row`, red); else say("save-bar", "Phone and computer", "the check didn't notice a second row");
      await breaks(p, "save-bar", rail);
      await p.context().close();
    }],
    ["After", ["state-after-open"], async s => {
      const p = await openAt(s, await place(s), width);
      await removeUnderMore(p, "Green one");
      const fold = await openFold(p, "After"), region: Region = { root: await mark(fold.locator("xpath=.."), "after"), content: CONTENT };
      await toTop(p, fold); await look(p, "state-after-open", region);
      const to = await visible(p, `${region.root} select[aria-label^="Goes to, "]`).evaluateAll((l: any[]) => l.map(e => e.getAttribute("aria-label")).filter(t => t !== "Goes to, Any answer"));
      if (JSON.stringify(to) !== '["Goes to, Red one","Goes to, Blue one","Goes to, Grey one"]') say("state-after-open", "One place", `the screens under After are ${JSON.stringify(to)}`);
      await breaks(p, "state-after-open", region);
      await p.context().close();
    }],
    ["The full answers table", ["panel-answers"], async s => {
      const p = await openAt(s, await place(s), width);
      await openTable(p); await removeUnderMore(p, "Green one", TABLE);
      const region: Region = { root: await wholePanel(p, TABLE), content: CONTENT };
      await there("Back", visible(p, `${TABLE} button`).filter({ hasText: /Back/ }));
      await toTop(p, visible(p, TABLE).first()); await look(p, "panel-answers", region);
      await minimal(p, "panel-answers", TABLE); await breaks(p, "panel-answers", region);
      await p.context().close();
    }],
    ["The canvas", ["canvas-phone", "state-undo-done"], async s => {
      const p = await openAt(s, await place(s), width);
      await visible(p, "[data-outline-row=section]").first().click(); await p.mouse.move(2, p.viewportSize()!.height - 2);
      await there("The section's own settings", visible(p, "[data-insp-entry]:not([data-insp-entry=part-choice])")); await frame(p);
      const idle = await nameTags(p); if (idle.length) say("canvas-phone", "Canvas", `nothing is pointed at and no part is picked, and a name shows: ${JSON.stringify(idle)}`);
      await pickOnCanvas(p, "Green one"); await p.mouse.move(2, p.viewportSize()!.height - 2); await frame(p);
      const why = await shoot(p, "state-answer-picked"); if (why) say("canvas-phone", "Look", why);
      const framed = () => choices(p).filter({ hasText: "Green one" }).first().evaluate((e: any) => { const c = (globalThis as any).getComputedStyle(e); return [parseFloat(c.outlineWidth) > 0 && c.outlineStyle !== "none" ? c.outlineColor : "", c.boxShadow, c.borderTopColor].join(" ").includes("rgb(27, 58, 92)") ? [] : [`the picked answer has no navy frame: ${c.outline} / ${c.boxShadow} / ${c.borderTopColor}`]; });
      say("canvas-phone", "Canvas", ...await framed());
      const tags = await nameTags(p); if (!tags.length) say("canvas-phone", "Canvas", "a part is picked and its name doesn't show"); // else the check above proves nothing
      say("canvas-phone", "Canvas", ...tags.filter(t => t.covers.length).map(t => `the name ${t.name} covers ${JSON.stringify(t.covers)}`));
      const tools: Region = { root: "[data-studio-selection-toolbar]", content: CONTENT };
      for (const f of await judge(p, tools)) say("canvas-phone", f.rule, `with an answer picked: ${f.says}`);
      say("canvas-phone", "Look", ...await tight(p, tools.root));
      await deleteOnCanvas(p, "Green one", "key");
      const undoLine = await there("The line ‘Green one deleted’ with Undo", line(p, "Green one"));
      await frame(p); say("canvas-phone", "Canvas", ...await inReach(p, undoLine, "The line ‘Green one deleted’"));
      const region: Region = { root: await mark(undoLine, "line"), content: CONTENT, fits: true };
      // Keep the real notice alone for the picture. Its stack shrinks when Undo expires.
      const sample = await undoLine.evaluateHandle((e: any) => {
        const c = e.cloneNode(true), r = e.getBoundingClientRect();
        c.removeAttribute("data-t181"); c.removeAttribute("data-studio-undo-toast"); c.setAttribute("data-t181-copy", "");
        for (const [k, v] of Object.entries({ position: "fixed", left: `${r.left}px`, top: `${r.top - 100}px`,
          width: `${r.width}px`, "box-sizing": "border-box", "z-index": "9999" })) c.style.setProperty(k, v, "important");
        return c;
      });
      await look(p, "canvas-phone", region);
      await sample.evaluate(c => { c.ownerDocument.body.appendChild(c); });
      await sample.dispose();
      const copy = p.locator("[data-t181-copy]"), region2: Region = { root: "[data-t181-copy]", content: CONTENT };
      await breaks(p, "canvas-phone", region2);
      const was = await inReach(p, copy, "The line"); await copy.evaluate((e: any) => e.style.setProperty("top", "-20px", "important"));
      const red = (await inReach(p, copy, "The line")).find(t => !was.includes(t)); await copy.evaluate((e: any) => e.remove());
      if (red) noteBreak("Canvas", `canvas-phone ${width}: the line half out of the window`, red); else say("canvas-phone", "Canvas", "the check didn't notice a line half out of the window");
      // The line stays six seconds, less than the measuring above may take: Undo is pressed on a fresh one.
      await p.context().close(); const q = await openAt(s, await place(s), width); await deleteOnCanvas(q, "Green one", "key"); await undoDone(q);
    }],
    ["Typed, not saved", ["state-typed-not-saved"], async s => {
      const p = await openAt(s, await place(s, {}), width), fold = await openFold(p, "More");
      await typeOver(p, setBox(p, "Green one", "Price country"), "DE"); await typeOver(p, setBox(p, "Blue one", "Price country"), "FR");
      const region: Region = { root: await mark(fold.locator("xpath=.."), "typed"), content: CONTENT };
      await toTop(p, visible(p, `${PANEL} fieldset`).nth(1)); await look(p, "state-typed-not-saved", region);
      const says = await trouble(p); if (!says.some(t => /dot/.test(t))) say("state-typed-not-saved", "Controls", `no dot of unsaved changes: ${await standing(p)}`);
      await p.context().close();
    }],
    ["One left", ["state-one-left"], async s => {
      const p = await openAt(s, await place(s), width);
      for (const a of ["Red one", "Grey one", "Green one"]) await removeUnderMore(p, a);
      const fold = await openFold(p, "More");
      await toTop(p, answersHead(p, PANEL)); await look(p, "state-one-left", await part(p));
      const is = await groups(p); if (JSON.stringify(is) !== '[["Blue one",[]]]') say("state-one-left", "One place", `the groups are ${JSON.stringify(is)}`);
      await press(p, fold); await minimal(p, "state-one-left", PANEL);
      await p.context().close();
    }],
  ];
  async function undoDone(p: Tab) {
    await undo(p, "Green one"); await frame(p);
    await there("Green one's box again", await labelBox(p, "Green one"));
    await toTop(p, answersHead(p, PANEL)); await look(p, "state-undo-done", await part(p));
    await p.context().close();
  }

  beforeAll(async () => {
    const s = await stageAt(width);
    try {
      for (const [name, screens, walk] of walks) try { await walk(s); }
      catch (error) { for (const screen of screens) if (!looked.has(screen)) for (const rule of RULES) say(screen, rule, `the walk ‘${name}’ stopped: ${String(error).slice(0, 1500)}`); else say(screen, "Controls", `the walk ‘${name}’ stopped after the picture: ${String(error).slice(0, 1500)}`); }
      keep(`FOUND-${width}.md`, SCREENS.map(x => `## ${x}\n${[...new Set(found[x].map(f => `- ${f.rule}: ${f.says}`))].join("\n") || "- nothing"}`).join("\n\n") + "\n");
    } finally { await s.close(); }
  }, 420_000);

  for (const screen of SCREENS) for (const rule of RULES) it(`Design ${rule} ${screen} ${width}`, () => {
    const all = [...new Set(found[screen].filter(f => f.rule === rule).map(f => f.says))];
    if (!looked.has(screen) && !all.length) all.push("no picture was made");
    if (all.length) throw new Error(`${rule} ${screen} ${width} — ${JSON.stringify(all)}`);
  });
}); });
