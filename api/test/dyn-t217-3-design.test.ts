// T217, the CMS design (DESIGN.md) of the Event plan after a change in another window and of its bars: the screens the page names,
// at 390 and 1280, in their states, a planted fault beside each check. Written from the page of the task and DESIGN.md alone.
import { judge } from "./helpers/t216-data-design";
import { beforeAll, describe, it } from "vitest";
import type { Page } from "playwright";
import { breakIt, labels, noteBreak, twice, type Finding, type Region } from "./helpers/cms-design";
import { keep, mark } from "./helpers/dyn-t142-page";
import { bar, barFaults, barPlants, bounds, button, check, connections, dots, grid, linePlants, openStart, OTHER, pick, pickedOf, press, prove, readPage, receipt, refused, rename, save, settings,
  shoot, showGrid, shown, spring, table, type Shot, type Spring, type Which } from "./helpers/dyn-t217-page";

const RULES = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
const USED = ["funnel-list", "screens-funnel", "connections-add", "data-amplitude", "data-ads"] as const;
type Changed = "top-data" | "data-connections" | "data-grid" | "data-plan-field" | "data-plan-save" | "data-plan-settings";
const TABS = ["Screens", "Look", "Logic", "Data", "Launch"], TABS_AT = ".lg-qgroups > [role=tab]", NAMES = "[data-t217-name]", PLAN = "[data-t142-plan]";
const TOP: Region = { root: ".lg-editor-head", fits: true, content: ".lg-editor-title" }, TABBAR: Region = { root: ".lg-qtabs", tabs: TABS, tabsAt: TABS_AT };
const AT: Record<Changed, Region> = { "top-data": TOP, "data-connections": { root: PLAN, content: NAMES }, "data-grid": { root: PLAN, content: NAMES, tables: true },
  "data-plan-field": { root: "[data-t142-cell]", fits: true, content: NAMES }, "data-plan-save": { root: "[data-t217-foot]" }, "data-plan-settings": { root: "[data-t142-bar]" } };
const ALL = /^\s*All moments\s*$/, SENDING = /^\s*Sending only\s*$/, EVENT = /^\s*Event\s*$/, USER = /^\s*User properties\s*$/, FIXED = /^\s*Fixed value\s*$/;
const asLook = (all: string[]) => all.map(says => ({ rule: "Look", says }));

async function names(p: Page) {
  await mark(p);
  await p.evaluate(() => {
    const d = (globalThis as any).document;
    d.querySelectorAll("[data-t217-foot], [data-t217-name]").forEach((e: any) => { e.removeAttribute("data-t217-foot"); e.removeAttribute("data-t217-name"); });
    [...d.querySelectorAll("[data-l11-save]")].find((e: any) => e.checkVisibility())?.parentElement.setAttribute("data-t217-foot", "");
    for (const e of d.querySelectorAll('.lg-qpanel[data-panel="dyn-connectors"] *')) if (/^(Spring|Pine|Shop|Start|Begin|Next|Red|Rose|Blue)$/.test(e.textContent.trim())) e.setAttribute("data-t217-name", "");
  });
}
async function topBar(p: Page): Promise<Finding[]> {
  const found = await judge(p, TABBAR);
  const said = await shown(p, ".lg-editor-head :is(button, a, [role=button], summary)").evaluateAll(es => es.map((e: any) => [e.innerText, e.getAttribute("aria-label"), e.title].filter(Boolean).join(" ").replace(/\s+/g, " ")));
  for (const name of [/Back|‹/i, /Preview|▶/i, /Publish/i, /\bSave\b/i]) if (!said.some(n => name.test(n))) found.push({ rule: "Funnel editor", says: `no ${name} on top: ${JSON.stringify(said)}` });
  return found;
}
const whole = async (what: string, at: ReturnType<typeof save>): Promise<Finding[]> => {
  const seen = await bounds(at);
  return seen.length === 1 && seen[0]!.whole ? [] : [{ rule: "Minimal", says: `${what} isn't whole in the window without scrolling: ${JSON.stringify(seen.map(b => [b.x, b.y, b.right, b.bottom, b.blocked]))}` }];
};
/** What the page says of the table besides the shared rules: the bar Show, its name beside it, the names of the events. */
async function plan(p: Page, picked = "All moments"): Promise<Finding[]> {
  await names(p); // the table is drawn anew after a press
  const out = asLook(barFaults("Show", await bar(p, ALL), picked));
  const gap = await button(p, ALL).first().evaluate((e: any) => {
    const w = globalThis as any, d = w.document, word = [...d.querySelectorAll('.lg-qpanel[data-panel="dyn-connectors"] *')].find((x: any) => x.checkVisibility() && [...x.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim() === "Show"));
    if (!word) return null;
    const range = d.createRange(); range.selectNodeContents(word);
    const a = range.getBoundingClientRect(), b = e.parentElement.getBoundingClientRect();
    return Math.round(10 * Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom)) / 10;
  });
  if (gap === null || gap < 3 || gap > 16) out.push({ rule: "Look", says: `the word Show stands ${gap} px from its bar, not 3 to 16` });
  const cells = await shown(grid(p), "button" + NAMES).evaluateAll(es => es.map((e: any) => { const s = (globalThis as any).getComputedStyle(e); return [e.innerText.trim(), s.fontWeight, s.padding]; }));
  const wrong = cells.filter(c => c[1] !== "400" || c[2] !== "3px 5px");
  if (!cells.length || wrong.length) out.push({ rule: "Look", says: "event names must be 400 inside 3 by 5: " + JSON.stringify(cells) });
  return [...out, ...await whole("Save", save(p))];
}
/** Beside each shared check its break, on the real screen. */
async function breaks(p: Page, region: Region, key: string): Promise<Finding[]> {
  const missed: Finding[] = [], undo = `document.querySelectorAll("[data-t217-fault]").forEach(e => e.remove())`;
  const add = (html: string) => `document.querySelector(${JSON.stringify(region.root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`;
  const plants: [string, string, Region, string][] = [
    ["Funnel editor", "a sixth tab", TABBAR, `document.querySelector(${JSON.stringify(TABS_AT)}).insertAdjacentHTML("afterend", '<div data-t217-fault role=tab>Extra</div>')`],
    ["Words", "a label of five words", region, add("<div data-t217-fault><label>A label with five words</label></div>")],
    ["Controls", "a slider", region, add("<div data-t217-fault><input type=range></div>")],
    ["Look", "words in another font", region, add('<div data-t217-fault style="font-family:serif !important">Other font</div>')],
    ["Phone and computer", "words cut off", region, add('<div data-t217-fault style="width:30px;overflow:hidden;white-space:nowrap">Words that are cut off</div>')],
    ...(region.fits ? [["Minimal", "something 2000 px high", region, add('<div data-t217-fault style="height:2000px;flex:none"><p style="margin-top:1900px">Deep down</p></div>')] as [string, string, Region, string]] : []),
  ];
  for (const [rule, what, where, put] of plants) {
    let seen = false;
    for (let i = 0; i < 3 && !seen; i++) seen = await breakIt(p, where, rule, `${key}: ${what}`, put, undo);
    if (!seen) missed.push({ rule, says: `${key} didn't notice: ${what}` });
  }
  await p.evaluate(add("<div data-t217-fault><label>Twin</label><label>Twin</label></div>"));
  const red = twice(await labels(p, region.root)).find(f => /twin/.test(f.says));
  await p.evaluate(undo);
  if (red) noteBreak("One place", `${key}: a label twice`, red.says); else missed.push({ rule: "One place", says: `${key} didn't notice: a label twice` });
  return missed;
}

for (const width of [390, 1280]) describe(width + "px", () => {
  /** One group = one Spring of its own; its screens are opened and measured there. */
  function group(title: string, screens: Changed[], walk: (g: Walk) => Promise<void>, used = false) {
    describe("Design " + title, () => {
      const found = new Map<Changed, Finding[]>(screens.map(s => [s, []])), looked = new Set<Changed>(), pictures = new Map<string, string[]>();
      beforeAll(async () => {
        let at = "the set-up";
        const say: Walk["say"] = (screen, key, all) => { found.get(screen)!.push(...all.map(f => ({ rule: RULES.some(r => r === f.rule) ? f.rule : "Controls", says: `${key} ${width}: ${f.says}` }))); };
        const shot: Shot = async (name, p) => {
          if (!used) return;
          const why = await shoot(p, name);
          // The list stands in the frame of the old CMS: judged is the list alone, from its search box to its rows.
          if (name === "funnel-list") await shown(p, 'a[href*="/quotes/"][href*="/edit"]').first().locator("xpath=ancestor::*[.//input][1]").evaluate((e: any) => e.setAttribute("data-t217-list", ""));
          pictures.set(name, [...(why ? ["Look: " + why] : []), ...(await judge(p, { root: name === "funnel-list" ? "[data-t217-list]" : "body" })).map(f => `${f.rule}: ${f.says}`)]);
        };
        try {
          const s = await spring(width, shot);
          try {
            await walk({ s, p: s.p, say, at: t => { at = t; },
              async look(screen, key, more = async () => [], proof = false) {
                at = key;
                const own = await more(), why = await shoot(s.p, key); // before the judge, which scrolls
                await names(s.p);
                say(screen, key, [...own, ...(why ? [{ rule: "Look", says: why }] : []), ...await judge(s.p, AT[screen]), ...twice(await labels(s.p, AT[screen].root)), ...await topBar(s.p)]);
                if (proof) say(screen, key, await breaks(s.p, AT[screen], `${key} ${width}`));
                looked.add(screen);
              } });
          } finally { await s.close(); }
        } catch (error) {
          for (const screen of screens) for (const rule of RULES) found.get(screen)!.push({ rule, says: `${width}: the walk stopped at ${at}: ${String(error).slice(0, 1800)}` });
        }
        if (used) keep(`USED-${width}.md`, [...pictures].map(([name, all]) => `## ${name} ${width}\n${all.map(x => "- " + x).join("\n") || "- nothing"}`).join("\n\n") + "\n");
      }, 240_000);
      for (const screen of screens) for (const rule of RULES) it(`Design ${rule} ${screen} ${width}`, () => {
        const all = found.get(screen)!.filter(f => f.rule === rule).map(f => f.says);
        check(looked.has(screen) && !all.length, `${rule} ${screen} ${width}`, all.length ? all : "never looked at");
      });
      // Used screens are proven by their own passes: what is found there is written into USED-<width>.md; the font counts here,
      // but for the funnel list, which loads no font at all (an older fault, for the next batch).
      if (used) for (const name of USED) it(`Picture ${name} ${width}`, () => {
        const all = pictures.get(name);
        check(all && (name === "funnel-list" || !all.some(t => /Inter is named and not loaded/.test(t))), `Picture ${name} ${width}`, all ?? "no picture");
      });
    });
  }
  /** The other window has saved Begin; Rose stands here, unsaved. */
  async function behind(s: Spring) {
    const other = await s.second();
    await rename(other.p, "Start", "Begin");
    await press(other, "Save", "Saved");
    check(other.puts[0]?.status === 200, "The other window's Save must be stored", other.puts.map(x => x.status));
    await showGrid(s.p);
    await rename(s.p, "Red", "Rose");
    return readPage(s.p, "Save", OTHER);
  }

  group("connections and top", ["data-connections", "top-data"], async ({ s, p, look, say }) => {
    const add = shown(p, "[data-l11-add]"), common = async () => [...await whole("+ Connection", add), ...await whole("Save", save(p))];
    await connections(p);
    await look("data-connections", "data-connections", common, true);
    await behind(s);
    // The page looks for something unsaved every 0.3 seconds: the dot gets two seconds to come.
    const come = async () => { for (let i = 0; i < 20 && await dots(p).count() !== 1; i++) await p.waitForTimeout(100); return dots(p).count(); };
    const dot = async (): Promise<Finding[]> => await come() === 1 ? [] : [{ rule: "Controls", says: "no orange dot behind the name of an unsaved draft" }];
    await look("top-data", "top-data", dot, true);
    say("top-data", "top-data", await prove(p, `top-data ${width}`, [{ rule: "Controls", what: "no orange dot", at: dots(p), css: { display: "none" } }], dot));
    await connections(p);
    await look("data-connections", "state-connections-typed", common);
    const before = await readPage(p, "Save", OTHER);
    for (const n of [1, 2]) {
      await press(s.here, "Save", OTHER);
      await look("data-connections", "state-refused-connections-" + n, () => refused(p, "Save", before, ""));
    }
    await look("top-data", "state-refused-top", dot);
    await showGrid(p);
    await look("top-data", "state-refused-back", dot);
  }, true);

  group("table and event", ["data-grid", "data-plan-field"], async ({ s, p, look, say }) => {
    await names(p);
    await look("data-grid", "data-grid", () => plan(p), true);
    say("data-grid", "data-grid", await prove(p, `data-grid ${width}`, [...barPlants(button(p, ALL), button(p, SENDING)),
      { rule: "Minimal", what: "Save under the edge", at: save(p), css: { translate: "0 1000px" } },
      { rule: "Look", what: "an event name at 600", at: shown(grid(p), "button" + NAMES), css: { "font-weight": "600" } }], () => plan(p)));
    await pick(p, SENDING);
    await look("data-grid", "state-sending-only", () => plan(p, "Sending only"));
    await pick(p, ALL);
    const cell = await openStart(p);
    const bars = async (picked: string) => {
      const source = await bar(cell, FIXED);
      return asLook([...barFaults("Send as", await bar(cell, USER), picked), ...(source.length || width === 1280 ? barFaults("Source", source, pickedOf(source)) : [])]);
    };
    await look("data-plan-field", "data-plan-field", () => bars("Event"), true);
    say("data-plan-field", "data-plan-field", await prove(p, `data-plan-field ${width}`, barPlants(button(cell, EVENT), button(cell, USER)), () => bars("Event")));
    await pick(cell, USER);
    await look("data-plan-field", "state-user-properties", () => bars("User properties"));
    await button(cell, /^\s*Cancel\s*$/).click();
    await rename(p, "Red", "Rose");
    await names(p);
    await look("data-grid", "state-typed", async () => [...await plan(p), ...await whole("Save settings", settings(p))]);
  });

  for (const which of ["Save", "Save settings"] as Which[]) {
    const screen: Changed = which === "Save" ? "data-plan-save" : "data-plan-settings", short = which === "Save" ? "save" : "settings";
    group("refused at " + which, [screen], async ({ s, p, look, say, at }) => {
      const before = await behind(s);
      await press(s.here, which, OTHER);
      await look(screen, screen, () => refused(p, which, before), true);
      say(screen, screen, await prove(p, `${screen} ${width}`, linePlants(p, which), () => refused(p, which, before)));
      await press(s.here, which, OTHER);
      await look(screen, `state-refused-twice-${short}`, () => refused(p, which, before));
      // The table beside the refusal keeps its rules too.
      await names(p);
      say(screen, `state-refused-twice-${short}, the table`, [...await plan(p), ...await judge(p, AT["data-grid"])]);
      at("the reload");
      await p.reload({ waitUntil: "load" });
      await showGrid(p);
      await rename(p, "Red", "Rose");
      await press(s.here, which, which === "Save" ? "Saved" : "Saved.");
      await look(screen, "state-saved-" + short, async () => (await receipt(p, which)).map(says => ({ rule: "Words", says })));
      const now = await table(p);
      if (now.join() !== "Begin,Rose,Blue") say(screen, "state-saved-" + short, [{ rule: "Controls", says: "the table reads " + now }]);
    });
  }
});
interface Walk {
  s: Spring; p: Page; at: (where: string) => void;
  say: (screen: Changed, key: string, all: Finding[]) => void;
  look: (screen: Changed, key: string, more?: () => Promise<Finding[]>, proof?: boolean) => Promise<void>;
}
