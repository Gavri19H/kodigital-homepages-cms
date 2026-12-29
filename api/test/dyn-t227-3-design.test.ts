// T227, the CMS design (DESIGN.md) of the connections and the Event plan: every screen the page names, at 390 and 1280, a planted fault beside
// each check. One case per screen and width: it sets up a funnel of its own, opens the screen, takes its picture and measures all rules there.
import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { judge as cms } from "./helpers/cms-design";
import { breakIt, labels, noteBreak, twice, type Region } from "./helpers/cms-design";
import { EDITOR } from "./helpers/t02-nothing-lost";
import { inPlace, js, keep, look, openStart, refusedSettings, shoot, until, W60, type Arrow, type Place, type Setup } from "./helpers/dyn-t227-page";

const PANEL = '.lg-qpanel[data-panel="dyn-connectors"]', NAMES = "[data-t227-name]", TABS = ["Screens", "Look", "Logic", "Data", "Launch"], TABS_AT = ".lg-qgroups > [role=tab]";
const TABBAR: Region = { root: ".lg-qtabs", tabs: TABS, tabsAt: TABS_AT }, SPRING: Setup = { plan: "spring" };
const SCREENS: { screen: string; place: Place; setup?: Setup; open?: string; walk?(p: Page): Promise<unknown>; tables?: boolean }[] = [
  { screen: "data-connections", place: "connections", tables: true }, { screen: "connections-add", place: "connections", walk: plus },
  ...([["data-amplitude", "Pine"], ["data-facebook", "Fern"], ["data-google", "Moss"], ["data-ads", "Adler"], ["data-applovin", W60], ["data-account", "Oak"], ["data-pixel", "Rose"], ["data-web", "Post"], ["data-loops", "Loom"]] as const).map(([screen, open]) => ({ screen, place: "connections" as const, open })),
  { screen: "data-loops-new", place: "connections", walk: async p => { await plus(p); await p.locator("button", { hasText: /^\s*Loops\s*$/ }).filter({ visible: true }).last().click(); await p.waitForTimeout(400); } },
  { screen: "data-grid", place: "plan", setup: SPRING, tables: true }, { screen: "data-cell", place: "plan", setup: SPRING, walk: openStart },
  { screen: "data-plan-settings", place: "plan", setup: SPRING, walk: p => refusedSettings(p, false) }, { screen: "data-plan-settings-long", place: "plan", setup: SPRING, walk: p => refusedSettings(p, true) },
];
async function plus(p: Page) { await p.locator("[data-l11-add]").filter({ visible: true }).first().click(); if (!await until(p, () => js<boolean>(p, "!!T129.picker()"), Boolean, 5000)) throw new Error("the nine kinds don't show"); await p.waitForTimeout(150); }
/** A person's own names and the ordered arrows (#6B7688, read on their own in the loop) aren't judged. */
const marks = (p: Page) => js(p, `(() => { document.querySelectorAll("[data-t227-name]").forEach(e => e.removeAttribute("data-t227-name")); for (const e of document.querySelectorAll('${PANEL} *')) if (e.children.length === 0 && (/^(Spring|Pine|Fern|Moss|Adler|Loom|Oak|Post|Rose|Shop|Start|Red|Blue|W{60})$/.test(e.textContent.trim()) || /^[\\u25B8\\u25BE]$/.test(e.textContent.trim()))) e.setAttribute("data-t227-name", ""); })()`);
const arrowCry = (f: { rule: string; says: string }) => f.rule === "Look" && /6B7688|107, 118, 136/i.test(f.says);
// T229 puts Data navigation in the panel's own header. Here the panel is
// already the root, so looking for a second panel inside it misses both tabs.
async function judge(p: Page, region: Region) {
  const findings = await cms(p, region);
  if (region.root !== PANEL) return findings;
  const tabs = await p.locator(PANEL).locator("[data-insp-host] > .builder-head > .lg-insp-screens > [data-insp-screen]:visible")
    .evaluateAll(items => items.map((item: any) => ({
      id: item.getAttribute("data-insp-screen"), name: item.textContent.trim(),
      radius: item.ownerDocument.defaultView.getComputedStyle(item).borderTopLeftRadius,
      active: item.getAttribute("aria-pressed"),
    })));
  if (tabs.map(t => t.id).join("|") !== "scr-connections|scr-event-plan" ||
      tabs.map(t => t.name).join("|") !== "Funnel connections|Event plan" ||
      tabs.some(t => t.radius !== "999px") || tabs.filter(t => t.active === "true").length !== 1) {
    findings.push({ rule: "Controls", says: "Data navigation: " + JSON.stringify(tabs) });
  } else {
    const pair = findings.findIndex(f => f.rule === "Controls" &&
      f.says === "round loose choices instead of a bar: Funnel connections, Event plan");
    if (pair >= 0) findings.splice(pair, 1);
  }
  return findings;
}
async function measure(p: Page, region: Region): Promise<string[]> {
  // The shared check takes the arrow at the end of a row for the start of the column State; State's own edge is read in the loop.
  const arrows = await js<(Arrow | null)[]>(p, `T227.arrows("connections")`), ofArrow = (says: string) => { const at = /^head STATE at [\d.]+, column at ([\d.]+)/i.exec(says); return !!at && arrows.some(a => a && Math.abs(a.left - Number(at[1])) <= 1); };
  await marks(p); const found = [...await judge(p, region), ...twice(await labels(p, region.root)), ...await judge(p, TABBAR)].filter(f => !arrowCry(f) && !ofArrow(f.says)).map(f => `${f.rule}: ${f.says}`);
  const said = await js<string[]>(p, `T227.q(".lg-editor-head :is(button, a, [role=button], summary)").map(e => [e.innerText, e.getAttribute("aria-label"), e.title].filter(Boolean).join(" "))`);
  for (const name of [/Back|‹/i, /Preview|▶/i, /Publish/i, /\bSave\b/i]) if (!said.some(t => name.test(t))) found.push(`Funnel editor: no ${name} on top: ${JSON.stringify(said)}`);
  if (await js<number>(p, "document.documentElement.scrollWidth - innerWidth") > 1) found.push("Phone and computer: the page scrolls sideways");
  return [...new Set(found)];
}
async function breaks(p: Page, region: Region, key: string): Promise<string[]> {
  const blind: string[] = [], undo = `document.querySelectorAll("[data-t227-fault]").forEach(e => e.remove())`, add = (html: string) => `document.querySelector(${JSON.stringify(region.root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`;
  for (const [rule, what, where, put] of [
    ["Funnel editor", "a sixth tab", TABBAR, `document.querySelector(${JSON.stringify(TABS_AT)}).insertAdjacentHTML("afterend", '<div data-t227-fault role=tab>Extra</div>')`],
    ["Words", "a label of five words", region, add("<div data-t227-fault><label>A label with five words</label></div>")], ["Controls", "a slider", region, add("<div data-t227-fault><input type=range></div>")],
    ["Look", "words in another font", region, add('<div data-t227-fault style="font-family:serif !important">Other font</div>')], ["Phone and computer", "words cut off", region, add('<div data-t227-fault style="width:30px;overflow:hidden;white-space:nowrap">Words that are cut off</div>')],
  ] as [string, string, Region, string][]) { let seen = false; for (let i = 0; i < 3 && !seen; i++) seen = await breakIt(p, where, rule, `${key}: ${what}`, put, undo); if (!seen) blind.push(`${rule}: blind for ${what}`); }
  await p.evaluate(add("<div data-t227-fault><label>Twin</label><label>Twin</label></div>")); const red = twice(await labels(p, region.root)).find(f => /twin/i.test(f.says)); await p.evaluate(undo);
  if (red) noteBreak("One place", `${key}: a label twice`, red.says); else blind.push("One place: blind for a label twice"); return blind;
}
for (const width of [390, 1280]) describe(width + "px", () => {
  for (const S of SCREENS) it(`Design Funnel editor, One place, Words, Controls, Look, Minimal, Phone and computer ${S.screen} ${width}`, () => inPlace(width, S.place, S.setup ?? {}, async (_w, p) => {
    const out: string[] = [], region: Region = { root: PANEL, content: NAMES, tables: S.tables };
    // A row that can't be found (the version before has none) is opened by its name, so that the screen is pictured and judged all the same.
    if (S.open) { await p.locator(PANEL).getByText(S.open, { exact: true }).filter({ visible: true }).first().click(); await p.locator("button", { hasText: /^\s*Cancel\s*$/ }).filter({ visible: true }).first().waitFor({ timeout: 5000 }); await p.waitForTimeout(200); }
    await S.walk?.(p);
    const why = await shoot(p, S.screen); if (why) out.push("Look: " + why);
    if (S.screen === "data-connections" || S.screen === "data-grid") { // Minimal: the table and its Save stand in the window as the page opens
      const end = await js<number>(p, `Math.max(0, ...T227.q("button", document.querySelector('${PANEL}')).filter(b => /^save$/i.test(T227.flat(b.innerText))).map(b => b.getBoundingClientRect().bottom))`), high = p.viewportSize()!.height;
      if (!end || end > high) out.push(`Minimal: the list's Save ends at ${Math.round(end)} in ${high}`);
      const gone = await js<number>(p, `(() => { const e = document.createElement("div"); e.style.cssText = "height:900px"; document.querySelector('${PANEL}').prepend(e); const b = Math.max(0, ...T227.q("button", document.querySelector('${PANEL}')).filter(b => /^save$/i.test(T227.flat(b.innerText))).map(b => b.getBoundingClientRect().bottom)); e.remove(); return b; })()`);
      if (gone > high) noteBreak("Minimal", `${S.screen} ${width}: 900 px over the table`, `the list's Save ends at ${Math.round(gone)} in ${high}`); else out.push("Minimal: blind for 900 px over the table");
    }
    if (S.open && S.place === "connections") { const g = await look(p, "connections"), a = await js<(Arrow | null)[]>(p, `T227.arrows("connections")`), n = g?.rows.findIndex(r => r.kind === "open") ?? -1; if (n < 1 || a[n - 1]?.sign !== "▾" || a[n - 1]?.ink !== "#6B7688") out.push(`Controls: the opened row doesn't end in ▾ #6B7688 with its settings under it: ${JSON.stringify(a[n - 1] ?? "no table")}`); }
    out.push(...await measure(p, region), ...await breaks(p, region, `${S.screen} ${width}`));
    expect(out, `${S.screen} ${width}: ${JSON.stringify(out)}`).toEqual([]);
  }), 90_000);

  // Used on the way: a picture each; what the shared check finds there is written into USED-<width>.md (their own passes prove them).
  it(`Picture funnel-list, screens-funnel, top-data, data-plan-save ${width}`, () => inPlace(width, "plan", SPRING, async (w, p) => {
    const out: string[] = [], notes: string[] = [];
    const shot = async (name: string, root: string) => { const why = await shoot(p, name); if (why && name !== "funnel-list") out.push(`${name}: ${why}`); await marks(p); notes.push(`## ${name} ${width}`, ...(why ? [why] : []), ...(await judge(p, { root, content: NAMES })).map(f => `- ${f.rule}: ${f.says}`)); };
    await shot("top-data", ".lg-editor-head"); const before = w.writes.length;
    await p.locator("button", { hasText: /^\s*Red\s*$/ }).filter({ visible: true }).first().click(); await p.locator('input[name="event"]').filter({ visible: true }).first().fill("Rose"); await p.locator("button", { hasText: /^\s*Save cell\s*$/ }).filter({ visible: true }).click(); await p.locator("[data-l11-save]").filter({ visible: true }).click();
    if (!await until(p, () => js<boolean>(p, `T227.q("[data-l11-status]").some(e => /^Saved\\.?$/.test(T227.flat(e.innerText)))`), Boolean, 6000) || w.writes.length !== before + 1) out.push("data-plan-save: no Saved after one Save: " + JSON.stringify(w.writes.map(x => x.method + " " + x.path)));
    await shot("data-plan-save", PANEL);
    await p.goto(`${EDITOR}/admin/leadgen/quotes/${w.quote}/edit#tab=screens`, { waitUntil: "load" }); await p.reload({ waitUntil: "load" }); await p.getByText("Screens", { exact: true }).filter({ visible: true }).first().click(); await p.evaluate("document.fonts.ready"); await p.waitForTimeout(800); await shot("screens-funnel", "body");
    await p.goto(`${EDITOR}/admin/leadgen/quotes`, { waitUntil: "load" }); await p.getByText("Spring", { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 8000 }); await p.waitForTimeout(300); await shot("funnel-list", "body");
    keep(`USED-${width}.md`, notes.join("\n") + "\n"); expect(out, JSON.stringify(out)).toEqual([]);
  }), 90_000);
});
