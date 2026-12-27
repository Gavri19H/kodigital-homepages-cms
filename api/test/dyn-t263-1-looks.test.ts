// T263.1: labels, menu entries and one choice bar have the measures of the finished screens. From the page tasks/T263-tester.md alone,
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

describe.skipIf(!hasSqlite)("T263 looks", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  for (const width of WIDTHS) it(`T263.1 rows 1 to 3 looks at ${width} [S0:USED-IN-LABEL-SIZE, S0:SECTION-MENU-WEIGHT, S0:FRAME-VIEW-ROUND]`, async () => {
    const bad: string[] = [], saw: string[] = [], shots: string[] = [];
    bad.push(...await tour(width, async (name, p, _root, says) => {
      await picture(p, name).catch(e => shots.push(`T263 PICTURE | ${name} | ${width} | not taken: ${String(e.message).slice(0, 200)}`)); // the older look, no row
      await says().then(b => bad.push(...b.map(t => `${name}: ${t}`)), e => bad.push(`SET-UP ${name}: ${String(e.message).slice(0, 400)}`));
    }, saw));
    console.log([...shots, ...saw.map(t => `T263 SAW | ${width} | ${t}`)].join("\n"));
    expect(bad, bad.join("\n")).toEqual([]);
  }, T);

  it("T263.1 planted: each wrong measure is heard by the same reading", async () => {
    const bad: string[] = [], told: string[] = [], s = await openStage({ runtimeAssets: true });
    /** The wanted measures put on, so that a plant is heard on every version; an inline !important is stronger than this sheet. */
    const DRESS = `[data-t263-d=label]{font-size:10.5px!important;font-weight:600!important;padding:2px 8px!important;border-radius:999px!important;text-transform:none!important;letter-spacing:normal!important;white-space:nowrap!important}
      [data-t263-d=line]{padding:4px 7px!important;border-radius:6px!important;white-space:nowrap!important} [data-t263-d=line],[data-t263-d=line] *{font-size:11.5px!important;font-weight:600!important} [data-t263-red]{color:${RED}!important}
      [data-template-view]{font-size:10.5px!important;font-weight:600!important;margin:0!important;height:24px!important;border:1px solid ${LINE}!important;color:${GREY}!important;background:#fff!important;float:none!important;position:relative!important}
      [data-template-view][aria-pressed=true]{color:#fff!important;background:${NAVY}!important;border-color:${NAVY}!important} [data-template-view=layout]{border-radius:7px 0 0 7px!important} [data-template-view=settings]{border-radius:0 7px 7px 0!important}`;
    const put = (it: Locator, kind: string) => it.evaluate((e: any, k: string) => e.setAttribute("data-t263-d", k), kind);
    const plant = async (what: string, it: Locator, css: string, hears: RegExp, read: () => Promise<string[]>) => {
      const was = await it.evaluate((e: any, c: string) => { const old = e.getAttribute("style"); e.style.cssText += ";transition:none!important;" + c; return old; }, css); await settle(s_page!);
      const got = await read(), hit = got.find(t => hears.test(t)); told.push(`${what}: ${(hit ?? "NOT HEARD").slice(0, 140)}`); if (!hit) bad.push(`${what} isn't heard: ${JSON.stringify(got).slice(0, 300)}`);
      await it.evaluate((e: any, o: string | null) => { if (o === null) e.removeAttribute("style"); else e.setAttribute("style", o); }, was); await settle(s_page!);
      const left = await read(); if (left.length) bad.push(`${what} taken out again: ${JSON.stringify(left).slice(0, 300)}`);
    };
    let s_page: Tab | null = null;
    try {
      const w = world(s), p = s_page = await w.section(1280); await layers(p); await p.addStyleTag({ content: DRESS });
      const used = await byName(p.locator(TOP), "Used in 1 funnel"), when = await badge(p); await put(used, "label"); await put(when, "label"); await settle(p);
      const usedSays = () => labelSays(used, "Used in 1 funnel"), whenSays = () => labelSays(when, "when");
      bad.push(...[...await usedSays(), ...await whenSays()].map(t => `a right label: ${t}`));
      await plant("a label at 9.5 px", used, "font-size:9.5px!important", /font: 9\.5px/, usedSays);
      await plant("a label in capitals", used, "text-transform:uppercase!important", /capitals: uppercase/, usedSays);
      await plant("when inside 0 x 5", when, "padding:0 5px!important", /inside: 0px 5px/, whenSays);
      await topMenu(p); const lines = await linesOf(p); for (const { it, l } of lines) { await put(it, "line"); if (l.name === "Archive") await it.evaluate((e: any) => e.setAttribute("data-t263-red", "")); } await settle(p);
      const says = () => menuSays(p, "Archive", []), first = lines[0]!.it, two = lines.find(x => / /.test(x.l.name)), archive = p.locator("#lg-section-archive"); bad.push(...(await says()).map(t => `a right menu: ${t}`));
      check(two, "a LINE of two words", lines.map(x => x.l.name)); check(await archive.isEnabled(), "Archive can be pressed", "off");
      await plant("a LINE at 400", first, "font-weight:400!important", /font: 11\.5px 400/, says);
      await plant("a LINE on two lines", two.it, "white-space:normal!important;width:min-content!important;min-width:0!important;display:block!important;height:auto!important", /lines: (?!1,)\d+, not 1/, says);
      await plant("a LINE cut", two.it, "max-width:30px!important;min-width:0!important;overflow:hidden!important", /is cut/, says);
      await plant("Archive grey", archive, `color:${GREY}!important`, /Archive, colour/, says);
      await plant("the menu past the window", p.locator(MENU), "transform:translateX(900px)!important", /menu isn't whole/, says);
      await p.context().close();
      const q = s_page = await w.templates(1280); await q.addStyleTag({ content: DRESS + `#lg-tpl-theme-create{margin-left:8px!important}` }); await settle(q);
      // the two buttons are put side by side whatever stands around them on this version
      await q.evaluate(`document.querySelector("[data-template-view=layout]").parentElement.style.setProperty("gap", "0px", "important")`); await settle(q);
      const barNow = async () => (await barSays(q, "Layout", [])).bad, layout = await viewOf(q, "Layout"), settings = await viewOf(q, "Settings"); bad.push(...(await barNow()).map(t => `a right bar: ${t}`));
      await plant("the bar with a gap", settings, "left:6px!important", /aren't joined/, barNow);
      await plant("round corners", layout, "border-radius:7px!important", /Layout, corners/, barNow);
      await plant("both picked", settings, `color:#fff!important;background:${NAVY}!important`, /Settings, ground/, barNow);
      await plant("Theme › on a row of its own", await byName(q, "Theme ›", "button, a"), "position:relative!important;top:40px!important", /isn't in the same row/, barNow);
      await q.context().close();
    } finally { await s.close(); console.log(told.map(t => `T263 PLANTED | ${t}`).join("\n")); }
    expect(bad, bad.join("\n")).toEqual([]);
  }, T);

  it("T263.1 design marks planted where the real pages show none", async () => {
    const print: string[] = [], deaf: string[] = [], real = new Set<string>(), bad: string[] = [];
    for (const width of WIDTHS) bad.push(...(await tour(width, async (name, p, root) => {
      const found = await marks(p, root);
      for (const rule of RULES) { const says = [...new Set(found.filter(f => f.rule === rule).map(f => f.says.replace(/\s+/g, " ")))]; print.push(`T263 MARK | ${name} | ${width} | ${rule} | ${says.length} | ${says.slice(0, 4).join(" ;; ").slice(0, 420)}`);
        if (says.length && !real.has(rule)) { real.add(rule); noteBreak(rule, `${name} at ${width}, the real page, nothing planted`, says[0]!.slice(0, 200)); } }
    }, [])).filter(t => t.startsWith("SET-UP")));
    const s = await openStage({ runtimeAssets: true });
    try { const p = await world(s).section(1280), before = await marks(p, TOP);
      for (const rule of [...RULES].reverse()) if (!real.has(rule)) { await p.evaluate(PLANT[rule]); // Layout last: its plant takes Save away
        const red = (await marks(p, TOP)).find(f => f.rule === rule && !before.some(b => b.rule === rule && b.says === f.says));
        if (red) { noteBreak(rule, "PLANTED on the section editor's top bar at 1280, the real pages show no red", red.says); print.push(`T263 MARK planted | ${rule} | ${red.says.slice(0, 160)}`); } else deaf.push(rule); }
    } finally { await s.close(); console.log(print.join("\n")); }
    expect([...bad, ...deaf.map(r => `the plant for ${r} isn't heard`)]).toEqual([]);
  }, T);
});
