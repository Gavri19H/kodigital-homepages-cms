import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, it } from "vitest";
import { judge, labels, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import type { Stage } from "./helpers/t39-stage";
import { visitor, type Tab } from "./helpers/t41-stage";
import { OLD, READ, TITLE, check, frame, holdDrawings, inlet, nameTags, newStage, now, openSection, panel, stable, typeOut, until, type Open, type Width } from "./helpers/dyn-t156-title";

const bar = "[data-studio-topbar]", list = ".studio-cell-library", rail = ".studio-rail-tabs", settings = ".studio-cell-inspector", sizes = ".studio-canvas-switch";
/** The page scrolls inside an element of its own, so the window's scrollTo does nothing: the top bar itself comes into sight. */
const toTop = `{ scrollTo(0, 0); document.querySelector("${bar}").scrollIntoView({ block: "start", behavior: "instant" }); }`;
const LONG = "Along the lake before the first train arrives, with a long rest at the old wooden pier";
const sides: Region = { root: panel, tabs: ["Content", "Timing", "Show when"], tabsAt: "[data-insp-tab-btn]" };
const titleRow = `[...document.querySelectorAll("[data-outline-row]")].find(r => r.checkVisibility() && r.querySelector("b")?.textContent.trim() === "Title")`;
/** `used` screens are proven by their own pass: a fault there is written down and doesn't turn the test red. */
const screens = {
  "section-layers": { used: false, regions: [{ root: bar, content: "#lg-section-name", fits: true }, { root: list, content: "[data-outline-words]" }, { root: rail, tabs: ["Layers", "Add"] }] as Region[],
    common: [`document.querySelector("[data-outline-current-section]")`, titleRow, ...["[data-studio-validation-chip]", "[data-preview-show]", "#lg-section-save"].map(s => `document.querySelector('${bar} ${s}')`)] },
  "section-content": { used: true, regions: [sides], common: [] },
  "section-activity": { used: true, regions: [sides], common: [] },
  "section-vertical": { used: true, regions: [sides], common: [] },
  "canvas-title": { used: false, regions: [{ root: sizes, fits: true }], common: ["mobile", "desktop"].map(s => `document.querySelector('[data-canvas-switch="${s}"]')`) },
  "canvas-stored": { used: false, regions: [{ root: sizes, fits: true }], common: ["mobile", "desktop"].map(s => `document.querySelector('[data-canvas-switch="${s}"]')`) },
} as const satisfies Record<string, { used: boolean; regions: Region[]; common: string[] }>;
type Screen = keyof typeof screens;
type Shown = Open & { screen: Screen; extra: Record<string, string[]> };
const rules = ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"] as const;
type Rule = typeof rules[number];

/** Faults go in inline and important, or as an element of their own, and come out of the element itself. */
const PLANT = `const undo = [], q = s => { const e = [...document.querySelectorAll(s)].find(e => e.checkVisibility()); if (!e) throw Error("no place for the break: " + s); return e; };
  const css = (e, props) => { const old = e.getAttribute("style"); e.style.setProperty("transition", "none", "important"); for (const k in props) e.style.setProperty(k, props[k], "important"); undo.push(() => old === null ? e.removeAttribute("style") : e.setAttribute("style", old)); };
  const add = (e, html, doc = document) => { const t = doc.createElement("div"); t.innerHTML = html; const n = t.firstElementChild; e.append(n); undo.push(() => n.remove()); };
  window.t156undo = () => undo.reverse().forEach(f => f());`;

const measures: Record<Rule, (s: Shown) => Promise<string[]>> = {
  async Layout({ page, width, opened }) {
    const out: string[] = [], [b, l, c, r] = await Promise.all([bar, list, ".builder-desk", settings].map(s => page.locator(s).first().boundingBox()));
    if (!b || !l || !c || !r || b.y + b.height > l.y + 1 || (width === 390 ? l.y + l.height > c.y + 1 || c.y + c.height > r.y + 1
      : l.x + l.width > c.x + 1 || c.x + c.width > r.x + 1 || Math.abs(l.width - 230) > 1 || Math.abs(r.width - 270) > 1)) out.push("Layout places " + JSON.stringify({ b, l, c, r }));
    if (opened !== "Phone") out.push("Layout: the canvas opens on " + opened);
    const items = await page.locator(bar).locator(".studio-back,#lg-section-name,[data-studio-status],[data-studio-validation-chip],.builder-context>summary,[data-preview-show],#lg-section-save")
      .filter({ visible: true }).evaluateAll((els: any[]) => els.map(e => { const r = e.getBoundingClientRect(); return { name: e.value || e.innerText, x: r.x, right: r.right, y: r.y + r.height / 2 }; }).sort((a, b) => a.x - b.x));
    if (items.length !== 7 || !items.every((m, i) => m.x >= 0 && m.right <= width && Math.abs(m.y - items[0]!.y) <= 2 && (!i || m.x >= items[i - 1]!.right - 0.5))) out.push("Layout top bar " + JSON.stringify(items));
    return out;
  },
  async "Side panel"({ page }) {
    const read = () => page.locator(`${panel} [data-insp-tab-btn]`).filter({ visible: true }).evaluateAll((els: any[]) => els.map(e => ({ name: e.innerText.trim(), top: Math.round(e.getBoundingClientRect().top), high: Math.round(e.getBoundingClientRect().height) })));
    const tabs = await read(), out: string[] = [];
    if (tabs.map(t => t.name).join() !== "Content,Timing,Show when" || new Set(tabs.map(t => t.top + "/" + t.high)).size !== 1) out.push("Side panel tabs " + JSON.stringify(tabs));
    await eachTab(page, async name => {
      const n = await page.locator(`${panel} :is(input,select,textarea,[role=switch],[data-choice-bar],[data-insp-control],button:not([data-insp-tab-btn]))`).filter({ visible: true }).count();
      if (!n) out.push(`Side panel: ${name} holds no setting`);
    });
    return out;
  },
  async "One place"({ page, screen }) {
    if (!screens[screen].used) {
      const names = await page.locator(screen === "section-layers" ? `${bar} :is(button,a,summary),${rail} button` : `${sizes} button`).filter({ visible: true }).evaluateAll((els: any[]) => els.map(e => e.getAttribute("aria-label") || e.innerText));
      return twice(names).map(f => f.says);
    }
    const all: string[] = [], ids: string[] = [];
    await eachTab(page, async () => {
      await page.evaluate(`document.querySelectorAll('${panel} details:not([open])').forEach(d => { d.open = true; d.dataset.t156 = ""; })`);
      all.push(...await labels(page, panel));
      ids.push(...await page.locator(`${panel} [data-insp-control]`).filter({ visible: true }).evaluateAll((els: any[]) => els.map(e => e.dataset.inspControl)));
      await page.evaluate(`document.querySelectorAll('[data-t156]').forEach(d => { d.open = false; delete d.dataset.t156; })`);
    });
    return [...twice(all).map(f => f.says), ...ids.filter((x, i) => ids.indexOf(x) !== i).map(x => "One place: the setting " + x + " stands there twice")];
  },
  Words: s => judged(s, "Words"), Controls: s => judged(s, "Controls"), Look: s => judged(s, "Look"),
  async Canvas({ page, kind }) {
    const names = (when: string) => page.evaluate(`(() => { ${READ}
      const doc = document.querySelector("${frame}").contentDocument, box = e => e.getBoundingClientRect();
      const tags = [...doc.querySelectorAll("${nameTags}")].filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && box(e).width > 1 && box(e).height > 1
        && (e.innerText.trim() || !["none", "normal", '""'].includes(doc.defaultView.getComputedStyle(e, "::after").content)));
      if (${JSON.stringify(when)} === "rest") return tags.map(e => "Canvas: a name shows with nothing pointed at: " + (e.getAttribute("aria-label") || e.innerText));
      return tags.flatMap(t => window.t156.drawn(true).filter(w => !t.contains(w)).filter(w => { const r = doc.createRange(); r.selectNodeContents(w); const a = box(t), b = box(r);
        return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1; }).map(w => "Canvas: the name covers " + w.textContent.trim())); })()`) as Promise<string[]>;
    await page.mouse.move(1, 1); await page.evaluate(stable);
    const out = await names("rest");
    const part = page.frameLocator(frame).getByText(kind === "stored" ? "Continue" : TITLE, { exact: true }).filter({ visible: true }).first();
    await part.hover({ timeout: 3000 }); await page.evaluate(stable);
    out.push(...await names("pointed")); await page.mouse.move(1, 1);
    await page.evaluate(toTop);
    return out;
  },
  async Minimal(s) {
    const { page, width } = s, out = (await judged(s, "Minimal"));
    await page.evaluate(toTop);
    for (const common of screens[s.screen].common) {
      const says = await page.evaluate(`(() => { const e = ${common}; if (!e?.checkVisibility()) return "is not shown"; const r = e.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight ? "stands from " + Math.round(r.top) + " to " + Math.round(r.bottom) + " of " + innerHeight : ""; })()`);
      if (says) out.push(`Minimal: a common setting ${says}: ${common}`);
    }
    if (screens[s.screen].used) {
      const b = await page.locator(panel).filter({ visible: true }).first().boundingBox();
      if (!b || (width === 1280 ? b.y + b.height > 900 : b.height > 844)) out.push("Minimal: the open tab is higher than the window " + JSON.stringify(b));
    }
    return out;
  },
  async "Phone and computer"(s) {
    return [...await judged(s, "Phone and computer"), ...await s.page.evaluate(`[document, document.querySelector("${frame}").contentDocument].map((d, i) => { const e = d.documentElement; return e.scrollWidth > e.clientWidth + 1 ? (i ? "the canvas" : "the page") + " scrolls sideways: " + e.scrollWidth + " in " + e.clientWidth : ""; }).filter(Boolean)`) as string[]];
  },
};
async function judged({ page, screen }: Shown, rule: Rule) {
  const out: string[] = [];
  for (const region of screens[screen].regions) out.push(...(await judge(page, region)).filter(f => f.rule === rule).map(f => region.root + ": " + f.says));
  return out;
}
async function eachTab(page: Tab, look: (name: string) => Promise<void>) {
  for (const name of ["Timing", "Show when", "Content"]) {
    const tab = page.locator(`${panel} [data-insp-tab-btn="${name}"]`);
    if (await tab.isVisible()) { await tab.click(); await page.evaluate(stable); await look(name); }
  }
}
function plants(rule: Rule, { screen, width }: Shown): [string, string][] {
  const root = screens[screen].regions[0]!.root, some = `q('${root} button')`, common = screens[screen].common[0];
  switch (rule) {
    case "Layout": return [["the list under the other columns", `css(q("${list}"), { position: "relative", ${width === 390 ? "top" : "left"}: "700px" })`], ["Save taken out of the bar", `css(q("#lg-section-save"), { display: "none" })`]];
    case "Side panel": return [["one tab in a second row", `css(q('${panel} [data-insp-tab-btn="Timing"]'), { position: "relative", top: "24px" })`]];
    case "One place": return screens[screen].used ? [["a setting named twice", `add(q('${panel}'), "<div><label>Sunset</label><label>Sunset</label></div>")`]] : [["a button doubled", screen === "section-layers" ? `add(q("${bar}"), "<button type=button>Save</button>")` : `add(q("${sizes}"), "<button type=button>Phone</button>")`]];
    case "Words": return [["a label of nine words", `add(q('${root}'), "<label>This one label has far too many words inside</label>")`]];
    case "Controls": return [["a slider of the browser", `add(q('${root}'), "<input type=range>")`]];
    case "Look": return [["words in pink", `css(${some}, { color: "rgb(255, 0, 200)" })`], ["another font", `css(${some}, { "font-family": "Times New Roman" })`]];
    case "Canvas": return [["a name over the button's word", `{ const d = document.querySelector("${frame}").contentDocument; add(d.body, '<span data-canvas-name="x" aria-label="Button" style="position:fixed!important;display:block!important;visibility:visible!important;opacity:1!important;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:9999">Button</span>', d); }`]];
    case "Minimal": return screens[screen].used ? [["a tab of 2000 px", `css(q('${panel}'), { "min-height": "2000px" })`]] : [["a common setting far below", `css(${common}, { position: "relative", top: "2000px" })`]];
    case "Phone and computer": return [["a button past the edge", `add(q('${root}'), '<button type=button style="position:fixed!important;top:200px;left:${width - 30}px;width:300px!important">Past the edge</button>')`]];
  }
}

async function show(stage: Stage, width: Width, screen: Screen, stored: { id: string; quote: string }): Promise<Shown> {
  const open = await openSection(stage, width, screen === "canvas-stored" ? "stored" : "new", stored), { page, title } = open;
  const s: Shown = { ...open, screen, extra: {} }, extra = (rule: Rule, says: string) => (s.extra[rule] ??= []).push(says);
  const shot = async (name: string) => {
    // At 390 the canvas stands above the settings: its title comes into sight for the picture, the measuring starts at the top again.
    if (screen.startsWith("canvas")) await page.evaluate(`document.querySelector("${frame}").contentDocument.querySelector('[data-component-type="QuestionHeadline"]').scrollIntoView({ block: "center", behavior: "instant" })`);
    await page.evaluate(stable); await picture(page, name).catch(e => extra("Look", "picture " + name + ": " + e.message)); };
  if (screen.startsWith("canvas")) {
    const style = () => page.evaluate(`(() => { ${READ} const e = window.t156.drawn(true)?.find(e => window.t156.words(e.textContent) === "${TITLE}"); if (!e) return "not drawn"; const s = getComputedStyle(e), r = e.getBoundingClientRect(); return [s.fontFamily, s.fontSize, s.fontWeight, s.color, s.textAlign, ...[r.x, r.y, r.width, r.height].map(Math.round)].join(" / "); })()`);
    await shot(screen + "-before");
    const line = await holdDrawings(page, stage);
    await title.click(); await title.selectText();
    await typeOut(page, TITLE);
    await until(() => line.held.some(h => h.title === TITLE), 6000);
    const typed = await style();
    await page.evaluate(toTop); await shot(screen + "-typing");
    line.stop(); for (const h of line.held) await h.go();
    await page.waitForTimeout(500);
    const drawn = await style();
    if (typed !== drawn) extra("Canvas", `the title while it is typed isn't drawn as in the finished drawing: ${typed} | ${drawn}`);
    if (screen === "canvas-stored") {
      const host = await visitor(stage, "inlet", width);
      const look = (doc: string, words: string) => `(() => { const d = ${doc}, e = [...d.querySelectorAll("h1,h2,h3,p,div,span")].find(e => !e.children.length && e.checkVisibility() && e.textContent.trim() === "${words}"); if (!e) return "not drawn"; const s = d.defaultView.getComputedStyle(e); return [s.fontFamily, s.fontSize, s.fontWeight, s.color, s.textAlign].join(" / "); })()`;
      await host.getByText(OLD, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 8000 }).catch(() => {});
      const [there, here] = [await host.evaluate(look("document", OLD)), await page.evaluate(look(`document.querySelector("${frame}").contentDocument`, TITLE))];
      await host.close();
      if (there !== here) extra("Canvas", `the title doesn't look as on the visitor page: canvas ${here} | visitor ${there}`);
    }
  } else {
    await title.fill(TITLE);
    await page.frameLocator(frame).getByText(TITLE, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 8000 });
  }
  if (screen === "section-activity" || screen === "section-vertical") {
    const id = screen === "section-activity" ? "#lg-section-activity" : "#lg-section-vertical";
    const field = page.locator(id), own = await field.evaluate((e: any) => e.tagName === "SELECT" && e.checkVisibility() && e.ownerDocument.defaultView.getComputedStyle(e).appearance !== "base-select");
    if (own) { // the browser draws this list outside the page: no picture can hold it
      await field.focus();
      check(await field.evaluate((e: any) => e.matches(":focus")), "SET-UP: the field has the focus", id);
      console.log(`${screen} ${width}: the list is the browser's own, it can't be pictured open; the picture shows the field focused`);
    } else {
      await page.locator(`${id}:visible,${id} + [data-choice-bar] button`).filter({ visible: true }).first().click();
      const menu = page.locator(":is([role=listbox],[role=menu],[popover],[data-choice-bar])").filter({ visible: true, hasText: "Sample" }).first();
      await menu.waitFor({ timeout: 3000 });
    }
  }
  if (screens[screen].used && width === 390) await page.locator(panel).first().evaluate((e: any) => e.scrollIntoView({ block: "start", behavior: "instant" }));
  else await page.evaluate(toTop);
  await page.waitForTimeout(300);
  await shot(screen);
  return s;
}

for (const width of [390, 1280] as const) describe(width + "px", () => {
  let stage: Stage, stored: { id: string; quote: string };
  beforeAll(async () => { stage = await newStage(); stored = await inlet(stage); }, 60_000);
  afterAll(async () => { await stage?.close(); }, 30_000);
  for (const screen of Object.keys(screens) as Screen[]) describe(screen, () => {
    let s: Shown;
    beforeAll(async () => { s = await show(stage, width, screen, stored); }, 60_000);
    afterAll(async () => { await s?.page.close(); });
    for (const rule of rules) {
      if (rule === "Side panel" && !screens[screen].used) continue; // the panel is judged on the three screens that show it
      it(`Design ${rule} ${screen} ${width}`, async () => {
        const found = [...await measures[rule](s), ...s.extra[rule] ?? []], missed: unknown[] = [];
        for (const [what, put] of plants(rule, s)) {
          await s.page.evaluate(`{ ${PLANT} ${put}; }`);
          let after: string[];
          try { await s.page.evaluate(stable); after = await measures[rule](s); } finally { await s.page.evaluate("window.t156undo()"); }
          const red = after.find(f => !found.includes(f));
          if (red) noteBreak(rule, `${screen} ${width}: ${what}`, red); else missed.push({ what, after });
        }
        check(!missed.length, `${rule}: a planted fault stayed unnoticed`, missed);
        if (found.length && screens[screen].used) {
          const dir = process.env.DESIGN_PICS;
          console.log(`USED ${rule} ${screen} ${width}: ${JSON.stringify(found)}`);
          if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "USED.md"), found.map(f => `${rule} | ${screen} ${width} | ${f}\n`).join("")); }
        } else check(!found.length, `${rule} ${screen} ${width}`, found);
      }, 30_000);
    }
    if (screen === "section-layers") it(`Design Phone and computer ${screen} long title ${width}`, async () => {
      await s.title.fill(LONG);
      await until(() => false, 1200); await s.page.evaluate(stable);
      await s.page.evaluate(toTop); await picture(s.page, screen + "-long");
      const found = [...await measures["Phone and computer"](s), ...await measures.Layout(s)], seen = await now(s.page);
      check(!found.length && seen.layers.join() === LONG, `Phone and computer ${screen} long title ${width}`, { found, seen });
    }, 30_000);
  });
});
