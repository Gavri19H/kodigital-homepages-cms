// T263, two planted reds after the end (S0-0739); pictures and proof only, never merged. Copied from dyn-t263-1-looks: labels, menu entries and one choice bar have the measures of the finished screens. From the page tasks/T263-tester.md alone,
// in the real editor at 390 and 1280. Red only for the three rows; what the page's older look breaks is printed (T263 MARK), never expected.
import { afterEach, describe, expect, it, vi } from "vitest";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { byName, check, lineCount, notWhole, openAt, settle } from "./helpers/dyn-t238-pieces";
import { openPlace, tabOver } from "./helpers/quote-tabs";
import { EDITOR, editSection, next, openStage, words, type Locator, type Obj, type Stage, type Tab } from "./helpers/t39-stage";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const T = 120_000, WIDTHS = [390, 1280] as const, TOP = "[data-studio-topbar]", MENU = "[data-t263=menu]", TOOLS = ".studio-outline-tools > details";
const NAVY = "rgb(27, 58, 92)", GREY = "rgb(107, 116, 134)", WHITE = "rgb(255, 255, 255)", LINE = "rgb(225, 230, 238)", RED = "rgb(192, 57, 43)";
// S0: these six are a label and bars, no menu entries. Select all cards isn't measured either.
const SIX = ["Used in 1 funnel", "Part settings", "Library", "Preview settings", "Layout", "Settings"], NO_LINE = [...SIX, "Select all cards"];
const LONG = "Red one was picked, so this long line of words stands here for everybody who likes to read a little more";
const parts = (red: string): Obj => ({ components: [
  { type: "ButtonAnswerGroup", question_id: "q_which", question_key: "which", internal_field: "which", answer_type: "enum", required: true, props: { label: "Which one", auto_advance: false },
    choices: [{ label: "Red one", value: "red", analytics_id: "which_red" }, { label: "Green one", value: "green", analytics_id: "which_green" }] },
  { ...words(red, 1), conditional: { when: "which", op: "eq", value: "red" } }, words("For all", 2), next()] });

/* ---------- reading ---------- */
/** One element as it is drawn: the font of its words, the space, corners and lines around them. */
const look = (it: Locator) => it.evaluate((e: any) => {
  const w = globalThis as any, s = w.getComputedStyle(e), r = e.getBoundingClientRect(), up = w.getComputedStyle(e.parentElement), walker = e.ownerDocument.createTreeWalker(e, 4);
  let t = e, ground = ""; for (let n; (n = walker.nextNode());) if (n.data.trim() && n.parentElement.checkVisibility()) { t = n.parentElement; break; }
  for (let p = e; p && !ground; p = p.parentElement) { const g = w.getComputedStyle(p).backgroundColor; if (g !== "rgba(0, 0, 0, 0)") ground = g; }
  const f = w.getComputedStyle(t);
  return { name: String(e.textContent).replace(/\s+/g, " ").trim(), font: f.fontSize + " " + f.fontWeight, caps: f.textTransform, space: f.letterSpacing, color: f.color, ground, off: !!e.disabled || e.getAttribute("aria-disabled") === "true",
    pad: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(" "), round: s.borderRadius, pressed: e.getAttribute("aria-pressed"), x: r.x, y: r.y, w: r.width, h: r.height,
    edge: ["Top", "Right", "Bottom", "Left"].map(k => s["border" + k + "Style"] !== "none" && parseFloat(s["border" + k + "Width"]) ? s["border" + k + "Color"] : up["border" + k + "Style"] !== "none" && parseFloat(up["border" + k + "Width"]) ? up["border" + k + "Color"] : "none"),
    upRound: up.overflow === "visible" ? "" : up.borderRadius };
});
type Seen = Awaited<ReturnType<typeof look>>;
const not = (what: string, got: unknown, want: unknown) => got === want ? [] : [`${what}: ${got}, not ${want}`];
async function labelSays(it: Locator, what: string): Promise<string[]> {
  await it.scrollIntoViewIfNeeded(); const l = await look(it), whole = await notWhole(it);
  return [...not(`${what}, font`, l.font, "10.5px 600"), ...not(`${what}, inside`, l.pad, "2px 8px 2px 8px"), ...not(`${what}, corners`, l.round, "999px"), ...not(`${what}, capitals`, l.caps, "none"),
    ...not(`${what}, letter spacing`, l.space, "normal"), ...not(`${what}, lines`, await lineCount(it), 1), ...(whole ? [`${what} isn't whole: ${whole}`] : [])];
}
/** LINES of the open menu: what one can press in it, without its lists, its switch, its bar and the label. */
async function linesOf(p: Tab): Promise<{ it: Locator; l: Seen }[]> {
  const all = p.locator(MENU).locator("button, a, summary, [role=button], [role=menuitem]").filter({ visible: true }), out: { it: Locator; l: Seen }[] = [];
  for (let i = 0; i < await all.count(); i++) { const it = all.nth(i);
    if (await it.evaluate((e: any) => e.matches("[role=switch]") || !!e.closest("[data-studio-usage-list], [role=listbox]"))) continue;
    const l = await look(it); if (l.name && !NO_LINE.includes(l.name)) out.push({ it, l }); }
  return out;
}
async function menuSays(p: Tab, must: string, saw: string[]): Promise<string[]> {
  const bad: string[] = [], lines = await linesOf(p); check(lines.some(x => x.l.name === must), `${must} is in the menu`, lines.map(x => x.l.name));
  const menu = await notWhole(p.locator(MENU)); if (menu) bad.push(`the menu isn't whole in the window: ${menu}`);
  for (const { it, l } of lines) {
    await it.scrollIntoViewIfNeeded(); const n = await lineCount(it), whole = await notWhole(it), at = `LINE ${l.name}`; saw.push(`${l.name}${l.off ? " (off)" : ""} ${l.font} ${l.pad} ${l.round} ${l.color}`);
    bad.push(...not(`${at}, font`, l.font, "11.5px 600"), ...not(`${at}, inside`, l.pad, "4px 7px 4px 7px"), ...not(`${at}, corners`, l.round, "6px"), ...not(`${at}, lines`, n, 1));
    if (whole) bad.push(`${at} is cut: ${whole}`); if (/^(Archive|Delete)$/.test(l.name) && !l.off) bad.push(...not(`${at}, colour`, l.color, RED));
  }
  return bad;
}
const viewOf = (p: Tab, name: string) => byName(p, name, "[data-template-view]");
async function barSays(p: Tab, picked: "Layout" | "Settings", saw: string[]): Promise<{ bad: string[]; size: string }> {
  const a = await look(await viewOf(p, "Layout")), b = await look(await viewOf(p, "Settings")), t = await look(await byName(p, "Theme ›", "button, a")), bad: string[] = [], at = `${picked} picked`, gap = b.x - a.x - a.w;
  for (const [l, sides, round] of [[a, [0, 2, 3], "7px 0px 0px 7px"], [b, [0, 1, 2], "0px 7px 7px 0px"]] as const) {
    const on = l.name === picked, me = `${at}, ${l.name}`; saw.push(`${me} ${l.font} ${l.color} on ${l.ground}, corners ${l.round}, line ${l.edge.join("/")}, ${l.w.toFixed(1)} x ${l.h.toFixed(1)}`);
    bad.push(...not(`${me}, font`, l.font, "10.5px 600"), ...not(`${me}, colour`, l.color, on ? WHITE : GREY), ...not(`${me}, ground`, l.ground, on ? NAVY : WHITE), ...not(`${me}, pressed`, l.pressed, String(on)));
    for (const s of sides) bad.push(...not(`${me}, line ${["on top", "right", "below", "left"][s]}`, l.edge[s], on ? NAVY : LINE));
    if (l.round !== round && !(l.upRound === "7px" && ["0px", round].includes(l.round))) bad.push(`${me}, corners: ${l.round}, not ${round}`);
  }
  if (gap < -1.1 || gap > 0.1) bad.push(`${at}: Layout and Settings aren't joined, ${gap.toFixed(1)} px between them`);
  if (Math.abs(a.h - b.h) > 0.1 || Math.abs(a.y - b.y) > 0.1) bad.push(`${at}: not equally high, ${a.h} at ${a.y} and ${b.h} at ${b.y}`);
  if (Math.abs(t.y + t.h / 2 - b.y - b.h / 2) > 4) bad.push(`${at}: Theme › isn't in the same row, ${t.y} and ${b.y}`); else if (t.x - b.x - b.w < 4) bad.push(`${at}: Theme › follows ${(t.x - b.x - b.w).toFixed(1)} px behind Settings, not 4 or more`);
  return { bad, size: `${(b.x + b.w - a.x).toFixed(1)} x ${a.h.toFixed(1)}` };
}

/* ---------- opening ---------- */
const row = (p: Tab, id: string) => p.locator(`[data-outline-qid="${id}"] > [data-outline-row]`).filter({ visible: true });
/** The label when of the Text: one, drawn, found by its word in the Text's own line of Layers. */
async function badge(p: Tab): Promise<Locator> {
  const item = p.locator('[data-outline-qid="t_words1"]'), it = item.locator("[data-outline-badge]").filter({ visible: true, hasText: /^\s*when\b/ });
  for (let i = 0; i < 25 && await it.count() !== 1; i++) await p.waitForTimeout(200);
  check(await it.count() === 1, "one label when in the Text's row", (await item.evaluateAll((es: any[]) => es.map(e => e.outerHTML).join(" "))).slice(0, 900)); return it;
}
function world(s: Stage) {
  const get = (sql: string) => s.db.prepare(sql).get() as Obj, id = String(get("SELECT public_id FROM leadgen_sections WHERE section_name='Walk 13 height'").public_id);
  const quote = String(get("SELECT public_id FROM leadgen_quotes WHERE id=16").public_id), funnel = String(get("SELECT public_id FROM leadgen_funnels WHERE quote_id=16 ORDER BY id").public_id);
  const store = (red: string) => s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(parts(red)), id);
  return {
    async section(width: number, red = "Only red") { store(red); const p = await openAt(s, editSection(id, quote), width, TOP); await p.locator("[data-outline-qid=t_words2]").first().waitFor({ state: "attached" });
      await p.waitForFunction(`/^Used in \\d/.test(document.querySelector("[data-studio-usage]")?.textContent.trim() ?? "")`); await settle(p); return p; },
    async templates(width: number) { const p = await openAt(s, `${EDITOR}/admin/leadgen/quotes/${quote}/edit?funnel=${funnel}`, width, tabOver("templates"));
      await openPlace(p, "templates"); await p.locator("[data-template-view]").filter({ visible: true }).first().waitFor(); await settle(p); return p; },
  };
}
async function layers(p: Tab) { if (!await row(p, "t_words2").count()) await (await byName(p, "Layers")).click(); await row(p, "t_words2").waitFor(); await settle(p); }
/** Marks the open menu around something in it: the box that floats. */
const mark = (inside: Locator) => inside.evaluate((e: any) => { let p = e.parentElement; while (p.parentElement !== e.ownerDocument.body && !p.matches(".builder-pop") && !/absolute|fixed/.test((globalThis as any).getComputedStyle(p).position)) p = p.parentElement; p.setAttribute("data-t263", "menu"); });
async function topMenu(p: Tab) { await (await byName(p.locator(TOP), "⋯")).click(); const it = p.locator("#lg-section-archive"); await it.filter({ visible: true }).waitFor(); await settle(p); await mark(it); }
async function rowMenu(p: Tab, id: string) {
  await layers(p); await row(p, id).click(); await settle(p); await layers(p);
  const box = p.locator(TOOLS).filter({ has: p.locator('[data-outline-act="delete"]') }); await box.locator(":scope > summary").click();
  const it = box.locator('[data-outline-act="delete"]'); await it.filter({ visible: true }).waitFor(); await settle(p); await mark(it);
}

/** The seven pictures of one width, each group on a page of its own; `visit` hears what the row finds there. */
type Visit = (name: string, p: Tab, root: string, says: () => Promise<string[]>) => Promise<void>;
async function tour(width: number, visit: Visit, saw: string[]): Promise<string[]> {
  const bad: string[] = [], s = await openStage({ runtimeAssets: true }), none = async () => [] as string[];
  const group = async (what: string, open: () => Promise<Tab>, go: (p: Tab) => Promise<unknown>) => { let p: Tab | null = null;
    try { p = await open(); await go(p); } catch (e) { bad.push(`SET-UP ${what}: ${String((e as Error).message).slice(0, 400)}`); } finally { await p?.context().close().catch(() => {}); } };
  try {
    const w = world(s), used = async (p: Tab) => labelSays(await byName(p.locator(TOP), "Used in 1 funnel"), "Used in 1 funnel");
    const note = async (what: string, it: Locator) => { const l = await look(it); saw.push(`${what} "${l.name}" ${l.font} ${l.pad} ${l.round} ${l.caps} spacing ${l.space}, ${l.h.toFixed(1)} high`); };
    await group("section-bar", () => w.section(width), async p => { await layers(p);
      await visit("section-bar", p, TOP, async () => { const when = await badge(p); await note("when", when); if (width === 1280) await note("Used", p.locator("[data-studio-usage]"));
        // the whole line of Layers is [data-outline-qid]; [data-outline-row] inside it is only its name (as T118 reads it)
        const a = await look(p.locator('[data-outline-qid="t_words1"]')), b = await look(p.locator('[data-outline-qid="t_words2"]')); saw.push(`rows of Layers: the Text ${a.h}, For all ${b.h}`);
        return [...width === 1280 ? await used(p) : [], ...await labelSays(when, "when"), ...Math.abs(a.h - b.h) > 0.5 || Math.abs(b.h - 23) > 0.5 ? [`the Text's row is ${a.h} high, For all ${b.h}, not 23`] : []]; }); });
    await group("section-menu", () => w.section(width), async p => { await topMenu(p);
      await visit("section-menu", p, MENU, async () => { if (width === 390) await note("Used", p.locator("[data-studio-usage]")); return [...width === 390 ? await used(p) : [], ...await menuSays(p, "Archive", saw)]; });
      await p.locator("#lg-section-archive").scrollIntoViewIfNeeded(); await settle(p); await visit("state-menu-end", p, MENU, none); });
    await group("layers-menu", () => w.section(width), async p => { await rowMenu(p, "t_words2"); await visit("layers-menu", p, MENU, () => menuSays(p, "Delete", saw)); });
    await group("state-when-menu", () => w.section(width, LONG), async p => { await rowMenu(p, "t_words1"); await visit("state-when-menu", p, MENU, none); });
    await group("frame-view", () => w.templates(width), async p => { const root = await p.locator("[data-builder]").count() ? "[data-builder]" : "body"; let size = "";
      await visit("frame-view", p, root, async () => { const got = await barSays(p, "Layout", saw); size = got.size; return got.bad; });
      await (await viewOf(p, "Settings")).click(); await settle(p);
      await visit("frame-settings", p, root, async () => { const got = await barSays(p, "Settings", saw); return [...got.bad, ...not("the bar's size after Settings", got.size, size)]; });
      await (await viewOf(p, "Layout")).click(); await settle(p); const back = await barSays(p, "Layout", saw); bad.push(...[...back.bad, ...not("the bar's size after Layout", back.size, size)].map(t => `back again: ${t}`)); });
  } finally { await s.close(); }
  return bad;
}

/* ---------- the design marks ---------- */
const RULES = ["Layout", "Minimal", "One place", "Words", "Controls", "Look", "Clear", "Canvas", "Phone and computer"] as const, SAVE = "#lg-section-save, #lg-variant-save";
/** What the shared reader doesn't know: the order of the top bar, where Save stands, words on the canvas a visitor never sees. */
const more = (p: Tab) => p.evaluate(`(() => { const out = [], seen = e => e.checkVisibility() && e.getBoundingClientRect().height > 1, at = e => e.getBoundingClientRect();
  const save = [...document.querySelectorAll(${JSON.stringify(SAVE)})].find(seen), back = [...document.querySelectorAll("a, button")].find(e => seen(e) && /^[‹←]/.test(e.innerText.trim()));
  if (!save) out.push({ rule: "Layout", says: "no Save on the page" }); if (!back) out.push({ rule: "Layout", says: "no ‹ on the page" });
  if (save && back && Math.abs(at(save).top - at(back).top) > 60) out.push({ rule: "Layout", says: "Save stands " + Math.round(at(save).top - at(back).top) + " px from ‹, not in the same bar" });
  if (save && at(save).top > innerHeight) out.push({ rule: "Clear", says: "Save starts at " + Math.round(at(save).top) + " px in a window of " + innerHeight + ": it must be searched" });
  for (const f of document.querySelectorAll("iframe")) if (seen(f) && f.contentDocument) for (const h of f.contentDocument.querySelectorAll("[data-lg-editor-only], [data-admin-preview-hint], .lg-frame-logo-fallback")) if (seen(h) && h.innerText.trim()) out.push({ rule: "Canvas", says: "the canvas shows words a visitor never sees: " + h.innerText.trim().slice(0, 80) });
  return out; })()`) as Promise<Finding[]>;
const marks = async (p: Tab, root: string): Promise<Finding[]> => [...await more(p), ...twice(await labels(p, root)),
  ...(await judge(p, { root, menu: root === MENU, fits: root !== "body" && root !== "[data-builder]" })).filter(f => !(/^menu entry/.test(f.says) && SIX.some(n => f.says.endsWith(": " + n))))];
const bar = (js: string) => `{ const bar = document.querySelector("${TOP}"); ${js} }`, add = (html: string) => bar(`bar.insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`);
const PLANT: Record<typeof RULES[number], string> = {
  "Layout": bar(`document.querySelector("#lg-section-save").remove()`), "Minimal": add('<div style="height:1800px">.</div>'), "One place": add("<label>Planted twice</label><label>Planted twice</label>"),
  "Words": add("<p>This is a planted sentence with far more than twelve words, so that the reader has to say something about it</p>"), "Controls": add('<input type="file">'),
  "Look": bar(`document.querySelector("#lg-section-save").style.cssText = "background:#ff69b4;font-size:17px"`), "Clear": bar(`document.querySelector("#lg-section-save").style.cssText = "position:relative;top:3000px"`),
  "Canvas": `document.querySelector("#lg-studio-canvas-frame").contentDocument.body.insertAdjacentHTML("afterbegin", "<p data-admin-preview-hint style='display:block!important;height:20px'>Planted hint</p>")`, "Phone and computer": add('<div style="width:2000px">wide</div>'),
};


describe.skipIf(!hasSqlite)("T263 marks", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it("T263 planted: Funnel editor and Side panel", async () => {
    const said: string[] = [], wrong: string[] = [], s = await openStage({ runtimeAssets: true });
    const FIVE = ["Screens", "Look", "Logic", "Data", "Launch"], RAIL = ".studio-cell-inspector";
    const drawn = (p: Tab, css: string) => p.evaluate(`[...document.querySelectorAll(${JSON.stringify(css)})].filter(e => e.checkVisibility()).map(e => { const r = e.getBoundingClientRect(); return e.textContent.trim().slice(0, 16) + " " + [r.left, r.top, r.right, r.bottom].map(Math.round).join(","); })`) as Promise<string[]>;
    /** One plant: what each reading says new, and that it is gone when the plant is taken out. */
    const plant = async (p: Tab, rule: string, where: string, what: string, css: string, style: string, regions: [string, Parameters<typeof judge>[1]][], shot: string) => {
      const read = async () => { const out: string[] = []; for (const [n, r] of regions) out.push(...(await judge(p, r)).map(f => `${f.rule}: ${f.says} (${n})`)); return out; };
      const before = await read(), it = p.locator(css).filter({ visible: true }).first(); await it.evaluate((e: any, c: string) => { e.dataset.was = e.getAttribute("style") ?? ""; e.style.cssText += ";transition:none!important;" + c; e.dataset.planted = "1"; }, style); await settle(p);
      const fresh = (await read()).filter(t => !before.includes(t)), own = fresh.find(t => t.startsWith(rule + ": ")); if (process.env.HAND_PICTURES) await p.screenshot({ path: `${process.env.HAND_PICTURES}/${shot}-${p.viewportSize()!.width}.png` });
      said.push(`${rule} | ${where} | ${what} | ${own ? "HEARD" : "NOT HEARD"} | new: ${fresh.join(" ;; ").slice(0, 500) || "nothing"} | rule clean before: ${!before.some(t => t.startsWith(rule + ": "))}`);
      if (own) noteBreak(rule, `PLANTED on ${where}, the real page shows no red: ${what}`, own.slice(rule.length + 2));
      await p.locator("[data-planted]").evaluate((e: any) => { if (e.dataset.was) e.setAttribute("style", e.dataset.was); else e.removeAttribute("style"); delete e.dataset.was; delete e.dataset.planted; }); await settle(p);
      const left = (await read()).filter(t => !before.includes(t)); if (left.length) wrong.push(`${what}: taken out again, still ${left.join(" ;; ")}`);
    };
    try { const w = world(s);
      for (const width of WIDTHS) { const p = await w.templates(width), five: [string, Parameters<typeof judge>[1]] = ["five tabs", { root: ".lg-qtabs", tabs: FIVE, tabsAt: ".lg-qgroup" }], second: [string, Parameters<typeof judge>[1]] = ["second row", { root: ".lg-qtabs", tabs: ["Themes", "Templates"], tabsAt: ".lg-qtab" }];
        said.push(`tabs at ${width}: ${(await drawn(p, ".lg-qgroup, .lg-qtab")).join(" | ")}`); const at = `Look, Templates at ${width}`;
        await plant(p, "Funnel editor", at, "Look loses its own second row, Themes and Templates", "*:has(> .lg-qtab)", "display:none!important", [five, second, ["whole page", { root: "[data-builder]" }]], "plant-look-row");
        await plant(p, "Funnel editor", at, "the tab Look taken away", ".lg-qgroup[data-qgroup=Look]", "display:none!important", [five], "plant-look-tab"); await p.context().close(); }
      for (const width of WIDTHS) { const p = await w.section(width); await layers(p); await row(p, "t_words2").click(); await settle(p); const panel = p.locator(RAIL).first(); await panel.scrollIntoViewIfNeeded(); await settle(p);
        said.push(`panel at ${width}: ${JSON.stringify(await panel.boundingBox())} of ${p.viewportSize()!.width}; tabs ${(await drawn(p, RAIL + " [role=tab]")).join(" | ")}`);
        const tabs: [string, Parameters<typeof judge>[1]] = ["panel's tabs", { root: RAIL, tabs: ["Content", "Style", "Animation", "Show when"], tabsAt: RAIL + " [role=tab]", panelSpacing: true }], at = `section editor, Text For all picked, at ${width}`;
        if (width === 390) await plant(p, "Side panel", at, "the panel stands beside the page, over its right half", RAIL, "position:fixed!important;left:195px!important;top:46px!important;width:195px!important;height:700px!important;z-index:99!important", [tabs, ["whole page", { root: "[data-builder]", fits: true }]], "plant-panel-beside");
        await plant(p, "Side panel", at, "the tab Style taken away", RAIL + " [role=tab]:nth-of-type(2)", "display:none!important", [tabs], "plant-panel-tab"); await p.context().close(); }
    } finally { await s.close(); console.log(said.map(t => `T263 TWO | ${t}`).join("\n")); }
    expect(wrong, wrong.join("\n")).toEqual([]);
  }, T);
});
