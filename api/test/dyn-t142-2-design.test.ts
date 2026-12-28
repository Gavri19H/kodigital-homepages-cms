// T142, the CMS design (DESIGN.md) of a refused save: the screens and their states at 390 and 1280, a planted fault beside each check.
// Written from the page of the task and DESIGN.md, before any product code of the subject was read.
import { beforeAll, describe, it } from "vitest";
import { ANSWERS, applyNick, check, keep, mark, NO_FUNNEL, NOT_SAVED, ownLine, proveLine, read, refusal, shoot, spring, standing, store, there, visible,
  type Shot, type Which } from "./helpers/dyn-t142-page";
import { breakIt, labels, noteBreak, twice, type Finding, type Region } from "./helpers/cms-design";
import { judgeData } from "./helpers/dyn-look-design-orders";
import { openPart } from "./helpers/t41-stage";
import type { Page } from "playwright";

const RULES = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
const CHANGED = ["top-data", "data-plan-save", "data-plan-settings", "data-plan-field"] as const;
const USED = ["funnel-list", "screens-funnel", "data-connections", "connections-add", "data-amplitude", "data-grid", "data-values", "panel-content"] as const;
type Changed = typeof CHANGED[number];
const TABS = ["Screens", "Look", "Logic", "Data", "Launch"], TABS_AT = ".lg-qgroups > [role=tab]", NAMES = "[data-t142-name]";
const TOP: Region = { root: ".lg-editor-head", fits: true, content: ".lg-editor-title" }, TABBAR: Region = { root: ".lg-qtabs", tabs: TABS, tabsAt: TABS_AT };
const AT: Record<Changed, Region> = { "top-data": TOP, "data-plan-save": { root: "[data-t142-plan]", content: NAMES }, "data-plan-settings": { root: "[data-t142-bar]" }, "data-plan-field": { root: "[data-t142-cell]", fits: true, content: NAMES } };

async function topBar(p: Page): Promise<Finding[]> {
  const found = await judgeData(p, TABBAR);
  const names = await visible(p, ".lg-editor-head :is(button, a, [role=button], summary)").evaluateAll(es => es.map((e: any) => [e.innerText, e.getAttribute("aria-label"), e.title].filter(Boolean).join(" ").replace(/\s+/g, " ")));
  for (const name of [/Back|‹/i, /Preview|▶/i, /Publish/i, /\bSave\b/i]) if (!names.some(n => name.test(n))) found.push({ rule: "Funnel editor", says: `no ${name} on top: ${JSON.stringify(names)}` });
  return found;
}
/** Beside each check its break, on the real screen. */
async function breaks(p: Page, screen: Changed, key: string): Promise<Finding[]> {
  const region = AT[screen], missed: Finding[] = [];
  const add = (html: string) => `document.querySelector(${JSON.stringify(region.root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`, undo = `document.querySelectorAll("[data-t142-fault]").forEach(e => e.remove())`;
  const plants: [string, string, Region, string][] = [
    ["Funnel editor", "a sixth tab", TABBAR, `document.querySelector(${JSON.stringify(TABS_AT)}).insertAdjacentHTML("afterend", '<div data-t142-fault role=tab>Extra</div>')`],
    ["Words", "a label of five words", region, add("<div data-t142-fault><label>A label with five words</label></div>")],
    ["Controls", "a slider", region, add("<div data-t142-fault><input type=range></div>")],
    ["Look", "words in another font", region, add('<div data-t142-fault style="font-family:serif !important">Other font</div>')],
    // The plan's panel may scroll sideways, so words past its edge are reachable there: its fault is words cut off.
    screen === "data-plan-save" ? ["Phone and computer", "words cut off", region, add('<div data-t142-fault style="width:30px;overflow:hidden;white-space:nowrap">Words that are cut off</div>')]
      : ["Phone and computer", "words past the edge", region, add('<div data-t142-fault style="position:relative;left:300vw">Far away</div>')],
    ...(region.fits ? [["Minimal", "something 2000 px high", region, add('<div data-t142-fault style="height:2000px;flex:none"><p style="margin-top:1900px">Deep down</p></div>')] as [string, string, Region, string]] : []),
  ];
  for (const [rule, what, where, put] of plants) if (!await breakIt(p, where, rule, `${key}: ${what}`, put, undo) && !await breakIt(p, where, rule, `${key}: ${what}`, put, undo)) missed.push({ rule, says: `${key} didn't notice: ${what}` });
  await p.evaluate(add("<div data-t142-fault><label>Twin</label><label>Twin</label></div>"));
  const red = twice(await labels(p, region.root)).find(f => /twin/.test(f.says)); await p.evaluate(undo);
  if (red) noteBreak("One place", `${key}: a label twice`, red.says); else missed.push({ rule: "One place", says: `${key} didn't notice: a label twice` });
  return missed;
}

for (const width of [390, 1280]) describe(width + "px", () => {
  // The measuring itself: green on a right line, red on each fault. It needs nothing of what this batch builds.
  it(`T142 calibration ${width}: a right line at each Save is right, each fault is seen`, async () => {
    const w = await spring(width), wrong: unknown[] = [];
    try {
      await applyNick(w.p);
      const before = await read(w.p, "Save", NOT_SAVED);
      for (const [which, line] of [["Save", NOT_SAVED], ["Save settings", NO_FUNNEL]] as [Which, string][]) {
        const undo = await ownLine(w.p, which, line), found = await refusal(w.p, which, line, ["Zebra"], before);
        if (found.length) wrong.push({ which, found });
        wrong.push(...await proveLine(w.p, which, line, before, `the test's own line at ${which} ${width}`, noteBreak));
        await undo();
      }
    } finally { await w.close(); }
    check(!wrong.length, "The measuring is wrong", wrong);
  }, 120_000);

  describe("Design", () => {
    const found = Object.fromEntries(CHANGED.map(s => [s, [] as Finding[]])) as Record<Changed, Finding[]>, used = new Map<string, string[]>();
    beforeAll(async () => {
      const say = (screen: Changed, key: string, all: Finding[]) => found[screen].push(...all.map(f => ({ rule: f.rule === "Clear" ? "Controls" : f.rule, says: `${key} ${width}: ${f.says}` })));
      /** A changed screen in one state: its picture first, then all its rules, then (once) the breaks. */
      const look = async (screen: Changed, key: string, p: Page, prove = false) => {
        const why = await shoot(p, key);
        if (why) say(screen, key, [{ rule: "Look", says: why }]);
        await mark(p);
        const all = [...await judgeData(p, AT[screen]), ...twice(await labels(p, AT[screen].root)), ...await topBar(p)];
        say(screen, key, all);
        if (prove && !all.some(f => f.rule === "Clear")) say(screen, key, await breaks(p, screen, `${key} ${width}`));
      };
      const seen: Shot = async (name, p) => {
        if (name === "data-plan-field") {
          await look("data-plan-field", name, p, true);
          // DESIGN, Look: a mark keeps 3 px or more from the button beside it (Nickname and its x).
          const space = () => p.evaluate(() => { const d = (globalThis as any).document, all = [...d.querySelectorAll("[data-t142-cell] *")].filter((e: any) => e.checkVisibility()), box = (e: any) => e.getBoundingClientRect();
            const chip = all.filter((e: any) => /^\s*Nickname\s*$/.test(e.textContent)).at(-1) as any; if (!chip) return null;
            const m = box(chip), beside = all.filter((e: any) => e.tagName === "BUTTON" && box(e).left >= m.right - 2 && box(e).top < m.bottom && box(e).bottom > m.top).map((e: any) => Math.round((box(e).left - m.right) * 10) / 10);
            return beside.length ? Math.min(...beside) : null; });
          const gap = await space();
          if (gap === null || gap < 3 || gap > 8) say("data-plan-field", name, [{ rule: "Look", says: `Nickname stands ${gap} px from its x, not 3 to 8` }]);
          return;
        }
        const why = await shoot(p, name);
        used.set(name, [...(why ? [why] : []), ...(await judgeData(p, { root: "body" })).map(f => `${f.rule}: ${f.says}`)]);
      };
      let at = "the set-up";
      try {
        const w = await spring(width, seen), { p } = w;
        try {
          at = "nick typed"; await applyNick(p, seen);
          const before = await read(p, "Save", NOT_SAVED);
          await look("top-data", "state-typed", p);
          const refused = async (which: Which, answer: string, screen: Changed, names: string[], prove: boolean) => {
            at = `${which} answered with ${answer}`;
            const { line, raw, answer: reply } = ANSWERS[answer]!;
            await store(w, which, reply, line);
            const all = await refusal(p, which, line, raw, before); // before the judge, which scrolls
            if (which === "Save settings" && width === 390) {
              // T229.2 gives the alert the full row below Save settings. Measure
              // the vertical gap to the words, and alignment to the head's left edge.
              const r = await read(p, which, line), words = r.lines.find(x => x.drawn);
              const alert = visible(p, '.lg-qpanel[data-panel="dyn-connectors"] .builder-head > .lg-insp-host-save > [role=alert]');
              if (words && r.save && await alert.count() === 1) {
                const full = await alert.evaluate((el: any, left) => {
                  const css = el.ownerDocument.defaultView.getComputedStyle(el);
                  const head = el.closest(".builder-head"), style = el.ownerDocument.defaultView.getComputedStyle(head);
                  const box = head.getBoundingClientRect(), row = el.getBoundingClientRect();
                  return css.textAlign === "left" && Math.abs(left - row.left) <= 1 &&
                    Math.abs(row.left - box.left - parseFloat(style.paddingLeft)) <= 1 &&
                    Math.abs(row.right - box.right + parseFloat(style.paddingRight)) <= 1;
                }, words.box.l);
                const gap = words.box.t - r.save.b;
                const old = all.findIndex(f => f.rule === "Minimal" && f.says.startsWith("the line must stand 3 to 16 px beside or under the pressed Save settings "));
                if (full && gap >= 2.99 && gap <= 16.01 && old >= 0) all.splice(old, 1);
              }
            }
            for (const name of names) await look(screen, name, p, prove && name === names[0]);
            say(screen, names[0]!, all);
            if (prove) say(screen, names[0]!, await proveLine(p, which, line, before, `${names[0]} ${width}`, noteBreak));
          };
          await refused("Save", "400 empty", "data-plan-save", ["data-plan-save", "state-refused-save"], true);
          await look("top-data", "top-data", p, true);
          if (!before.dot || !(await read(p, "Save", NOT_SAVED)).dot) say("top-data", "top-data", [{ rule: "Controls", says: "no orange dot behind the name of a draft that isn't saved: " + await standing(p) }]);
          await refused("Save", "400 with 200 letters", "data-plan-save", ["state-long-error"], false);
          await refused("Save", "404", "data-plan-save", ["state-404"], false);
          await refused("Save settings", "400 empty", "data-plan-settings", ["data-plan-settings", "state-refused-settings"], true);
          await refused("Save settings", "404", "data-plan-settings", ["state-404-settings"], false);
          at = "the good Save";
          await store(w, "Save");
          await look("data-plan-save", "state-saved", p);
          const now = await read(p, "Save", NO_FUNNEL);
          if (now.lines.length || now.texts.includes(NOT_SAVED) || now.alerts.length || now.dot) say("data-plan-save", "state-saved", [{ rule: "Words", says: "after the good Save the refusal or the dot still stands: " + JSON.stringify({ lines: now.lines.map(l => l.where), alerts: now.alerts, dot: now.dot }) }]);
          at = "the section editor";
          await openPart(p, w.details, w.id, "q_nick");
          // Hide typing stands in the panel's fold More; on a phone the panel stands below the canvas.
          const more = p.locator("details:visible > summary").filter({ hasText: /^\s*More\s*$/ });
          for (let n = 0; n < await more.count() && !await p.getByText(/^\s*Hide typing\s*$/).filter({ visible: true }).count(); n++) await more.nth(n).click();
          await p.getByText(/^\s*Hide typing\s*$/).filter({ visible: true }).first().scrollIntoViewIfNeeded().catch(() => {});
          await there("Hide typing in Content", p.getByText(/^\s*Hide typing\s*$/).filter({ visible: true })).catch(e => used.set("panel-content", [String(e)]));
          const kept = used.get("panel-content") ?? [];
          await seen("panel-content", p, "body");
          used.set("panel-content", [...kept, ...used.get("panel-content")!]);
        } finally { await w.close(); }
      } catch (error) {
        for (const screen of CHANGED) for (const rule of RULES) found[screen].push({ rule, says: `${width}: the walk stopped at ${at}: ${String(error).slice(0, 1800)}` });
      }
      keep(`USED-${width}.md`, [...used].map(([name, all]) => `## ${name} ${width}\n${all.map(x => "- " + x).join("\n") || "- nothing"}`).join("\n\n") + "\n");
    }, 240_000);

    for (const screen of CHANGED) for (const rule of RULES) it(`Design ${rule} ${screen} ${width}`, () => {
      const all = found[screen].filter(f => f.rule === rule).map(f => f.says);
      check(!all.length, `${rule} ${screen} ${width}`, all);
    });
    // Used screens are proven by their own batches: what is found there is written down in USED-<width>.md, not judged here.
    for (const screen of USED) it(`Picture ${screen} ${width}`, () => { check(used.has(screen), `No picture of ${screen}`, [...used.keys()]); });
  });
});
