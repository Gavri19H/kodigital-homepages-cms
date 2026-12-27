// T133: the approved CMS design on the six screens of the page and in the states no picture shows, 390 and 1280: one check per rule that
// can be measured, beside it its break. Layout, Side panel and Canvas have nothing to say here (the page), Clear is the reviewer's.
import { afterAll, describe, it } from "vitest";
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { L, LONG, clean, enter, flip, item, js, message, openMenu, openName, openSettings, press, put, saveOwn, saveTop, startWorld, there, until, type Options, type World } from "./helpers/dyn-t133-page";

const RULES = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Rule = (typeof RULES)[number];
type Part = "head" | "menu" | "dialog" | "settings" | "name";
interface Screen { name: string; part: Part; world?: Options; funnel?: string; do?: (w: World) => Promise<unknown>; line?: string }
const ask = async (w: World, name = "West") => { await item(w, "Delete", name); if (!await until(w.page, () => js<boolean>(w.page, "!!T133.dialog()"), Boolean, 6000)) throw new Error("no question; there stands: " + await there(w.page)); await w.page.waitForTimeout(400); };
const refuse = async (w: World, name?: string) => { await ask(w, name); await press(w.page, /^Delete for good$/, "T133.dialog()"); };
const N = "T133.name()";
const SCREENS: Screen[] = [
  { name: "screens-funnel", part: "head", world: { versions: true } }, { name: "screens-actions", part: "menu", do: w => openMenu(w) }, { name: "screens-delete", part: "dialog", do: w => ask(w) },
  { name: "screens-settings", part: "settings", do: async w => { await openSettings(w, "West", false); await put(w.page, "auction", "Plain"); } }, { name: "screens-settings-more", part: "settings", do: w => openSettings(w) }, { name: "screens-name", part: "name", do: w => openName(w) },
];
const STATES: Screen[] = [
  { name: "state-long-menu", part: "menu", world: { long: true }, funnel: LONG, do: w => openMenu(w, LONG) }, { name: "state-long-settings", part: "settings", world: { long: true }, funnel: LONG, do: w => openSettings(w, LONG, false) }, { name: "state-long-delete", part: "dialog", world: { long: true, pages: 6, rule: LONG }, funnel: LONG, do: w => ask(w, LONG) },
  { name: "state-typed", part: "settings", do: async w => { await openSettings(w); await put(w.page, "headline", "Hello"); await put(w.page, "bots", true); } }, { name: "state-name-typed", part: "name", do: async w => { await openName(w); await put(w.page, "name", "Summer", N); } },
  { name: "state-delete-default", part: "dialog", line: L.other, do: w => refuse(w, "East") }, { name: "state-delete-rule", part: "dialog", world: { rule: "Moon" }, line: L.rule("Moon"), do: w => refuse(w) }, { name: "state-delete-test", part: "dialog", world: { testing: true }, line: L.test, do: w => refuse(w) },
  { name: "state-no-vertical", part: "name", line: L.vertical, do: async w => { await openName(w); await flip(w.page, /^Home$/, N); await saveTop(w.page); } }, { name: "state-no-name", part: "name", line: L.name, do: async w => { await openName(w); await put(w.page, "name", "", N); await saveTop(w.page); } },
  { name: "state-no-activity", part: "name", line: L.activity, do: async w => { await openName(w); await put(w.page, "activity", "New activity", N); await w.page.waitForTimeout(300); await saveTop(w.page); } },
  { name: "state-delete-many", part: "dialog", world: { pages: 6, seven: true }, do: w => ask(w) }, { name: "state-answer-lost", part: "settings", line: "Save not confirmed. Try again.", do: async w => { await openSettings(w); await put(w.page, "headline", "Hello"); w.answer = { to: /PUT|PATCH/, as: "lost", times: 1 }; await saveOwn(w.page); } },
  { name: "state-fold-set", part: "settings", world: { set: true }, do: w => openSettings(w, "West", false) },
];
const FIND = (s: Screen) => s.part === "head" ? `T133.head(${JSON.stringify(s.funnel ?? "West")})` : `T133.${s.part}()`;
/** The five tabs in this order in one row, and Back, Preview, Publish, Save. */
const editor = (page: World["page"]) => js<string[]>(page, `(() => { const want = ["Screens", "Look", "Logic", "Data", "Launch"], t = want.map(n => T133.press(new RegExp("^" + n + "$")).sort((a, b) => T133.box(a).top - T133.box(b).top)[0]), out = want.filter((n, i) => !t[i]).map(n => "no tab " + n); if (!out.length && t.some((e, i) => i && (T133.box(e).left <= T133.box(t[i - 1]).left || Math.abs(T133.box(e).top - T133.box(t[0]).top) > 2))) out.push("the five tabs aren't one row in this order"); for (const re of [/^(back|funnels)/i, /^Preview/, /^Publish/, /^Save$/]) if (!T133.press(re).length) out.push("no " + re); return out; })()`);
const place = async (page: World["page"], root: string) => twice([...await labels(page, root), ...await js<string[]>(page, `T133.q("button, a, [role=menuitem]", document.querySelector('${root}')).map(T133.text)`)]).map(f => f.says);
/** Names that end in … lie inside their panel: the box that cuts them is measured, not the letters behind it. */
const cutFits = (page: World["page"], root: string) => js<boolean>(page, `T133.at(${JSON.stringify(LONG)}, document.querySelector('${root}')).every(e => { let p = e; const R = document.querySelector('${root}'); while (p !== R && getComputedStyle(p).textOverflow !== "ellipsis") p = p.parentElement; if (p === R) return e.scrollWidth <= e.clientWidth + 1 && T133.box(e).right <= T133.box(R).right; const a = T133.box(p), b = T133.box(R); return a.left >= b.left && a.right <= b.right; })`);
const putIn = (root: string, html: string) => `{ const d = document.createElement("div"); d.innerHTML = ${JSON.stringify(html)}; const e = d.firstElementChild; e.id = "t133-put"; document.querySelector('${root}').append(e); }`, gone = `document.getElementById("t133-put")?.remove()`;
const breaks = (root: string): [Rule, string, string][] => [
  ["Words", "a label of seven words", putIn(root, "<label class='form-label'>Choose here what the visitor gets first</label>")], ["Controls", "a slider of the browser", putIn(root, "<input type='range'>")],
  ["Look", "a button in orange", putIn(root, "<button type='button' style='background:#ff8800;color:#fff;border-radius:7px'>Go</button>")], ["Phone and computer", "a sheet over the words", putIn(root, "<div style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Sheet</div>")],
  ["Minimal", "a block 2,000 px high", putIn(root, "<div style='width:20px;height:2000px;flex:none'>x</div>")],
];
interface Seen { found: Partial<Record<Rule, string[]>>; blind: string[]; line: string[] }
const kept = new Map<string, Promise<Seen>>(), worlds: World[] = [];
async function look(s: Screen, width: number): Promise<Seen> {
  const w = await startWorld(width, s.world); worlds.push(w); const { page } = w, seen: Seen = { found: {}, blind: [], line: [] }, note = (r: Rule, all: string[]) => { seen.found[r] = [...new Set([...seen.found[r] ?? [], ...all])]; };
  try {
    let lost = ""; try { await enter(w, s.funnel ? ["East"] : undefined); await s.do?.(w); } catch (e) { lost = (e as Error).message.split("\n")[0]!.slice(0, 400); }
    if (s.line && !lost) seen.line = await message(page, s.line); await page.waitForTimeout(300);
    await picture(page, s.name).catch(e => { lost ||= "no picture: " + (e as Error).message.split("\n")[0]; });
    if (!lost && !await js<boolean>(page, `!!T133.mark("${s.part}", ${FIND(s)})`)) lost = `${s.part} isn't there; there stands: ${await there(page)}`;
    if (lost) { for (const r of RULES) note(r, [lost]); seen.line = [lost]; return seen; }
    if (s.name === "screens-funnel") { const was = await editor(page); note("Funnel editor", was); await js(page, `for (const e of T133.press(/^Publish/)) { e.dataset.t133Off = ""; e.style.setProperty("display", "none", "important"); }`); const red = (await editor(page)).find(x => !was.includes(x)); if (red) noteBreak("Funnel editor", `${s.name} ${width}: Publish hidden`, red); else seen.blind.push("Funnel editor: Publish hidden"); await js(page, `for (const e of document.querySelectorAll("[data-t133-off]")) e.style.removeProperty("display")`); }
    const root = `[data-t133=${s.part}]`, region: Region = { root, content: "[data-t133-content]", fits: s.part !== "settings" || s.name !== "screens-settings-more" && s.name !== "state-typed" && s.name !== "state-answer-lost" };
    // The person's own names: funnels, pages, auctions, rules, verticals. The rest of the words is the page's.
    await js(page, `for (const e of T133.q("*", document.querySelector('${root}'))) if (${JSON.stringify([LONG, "East", "West", "Winter", "Plain", "Amber", "Moon", "Home", "Boat", "Bike", "Pet", "Travel", "Farm", "Life"])}.includes(T133.own(e))) e.setAttribute("data-t133-content", "")`);
    const long = s.world?.long ? await cutFits(page, root) : true; if (!long) note("Phone and computer", ["a long name runs out of its box"]);
    note("One place", await place(page, root));
    for (const f of await judge(page, region)) if (!(long && s.world?.long && /M{20}/.test(f.says) && /edge|covered/.test(f.says))) note((RULES as readonly string[]).includes(f.rule) ? f.rule as Rule : "Controls", [`${s.part}: ${f.says}`]);
    for (const [rule, what, plant] of breaks(root).filter(b => region.fits || b[0] !== "Minimal")) { let ok = false; for (let i = 0; i < 3 && !ok; i++) ok = await breakIt(page, region, rule, `${s.name} ${width}: ${what}`, plant, gone); if (!ok) seen.blind.push(`${rule}: ${what}`); }
    const old = await place(page, root); await js(page, putIn(root, "<div><button>Twin</button><button>Twin</button></div>")); const red = (await place(page, root)).find(x => !old.includes(x)); await js(page, gone); if (red) noteBreak("One place", `${s.name} ${width}: a button twice`, red); else seen.blind.push("One place: a button twice");
  } finally { await w.close(); }
  return seen;
}
const seenOf = (s: Screen, width: number) => { const k = s.name + width; if (!kept.has(k)) { const p = look(s, width); p.catch(() => {}); kept.set(k, p); } return kept.get(k)!; };
afterAll(async () => { for (const w of worlds) await w.close().catch(() => {}); });
const T = { timeout: 120_000 };
for (const width of [1280, 390]) for (const [group, all] of [["screens", SCREENS], ["states", STATES]] as const) describe(`${width}px-${group}`, () => { for (const s of all) describe(s.name, () => {
  for (const rule of RULES) if (rule !== "Funnel editor" || s.name === "screens-funnel") it(`Design ${rule} ${s.name} ${width}`, T, async () => clean(`${rule} on ${s.name} at ${width}`, (await seenOf(s, width)).found[rule] ?? []));
  if (s.line) it(`State ${s.name} ${width}: its line`, T, async () => clean(s.name, (await seenOf(s, width)).line));
  it(`Design breaks ${s.name} ${width}: each fault put in is noticed`, T, async () => clean("blind for", (await seenOf(s, width)).blind));
}); });
