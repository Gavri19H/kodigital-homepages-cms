// T125: the approved CMS design on the eight screens of the page and in the states no picture shows, 390 and 1280: one check per rule
// that can be measured, beside it its break. Side panel and Funnel editor have nothing to say here (the page), Clear is the reviewer's.
import { afterAll, describe, it } from "vitest";
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { L, LONG, SUMMER, canvas, clean, go, js, message, openAB, openApply, openList, openMenu, openNew, pickElement, press, remove, startWorld, enter, toSwitch, typeName, visitor, LIST_ACTIONS, type Options, type World } from "./helpers/dyn-t125-page";

const RULES = ["Layout", "Canvas", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Rule = (typeof RULES)[number];
interface Screen { name: string; parts: string[]; world?: Options; do?: (w: World) => Promise<unknown>; line?: string; /** As it opens: it must fit. */ fits?: true }
const DESK = ["bar", "list", "panel"], menus = "templates";
const SCREENS: Screen[] = [
  { name: "tpl-desk", parts: DESK }, { name: "tpl-desktop", parts: ["bar"], do: async w => { await press(w.page, /^Desktop$/); await w.page.waitForTimeout(900); } },
  { name: "tpl-saved", parts: [menus], fits: true, do: openList }, { name: "tpl-menu", parts: ["menu"], fits: true, do: w => openMenu(w) },
  { name: "tpl-new", parts: ["dialog"], fits: true, do: openNew }, { name: "tpl-apply", parts: ["dialog"], fits: true, do: openApply }, { name: "tpl-confirm", parts: ["dialog"], fits: true, do: w => toSwitch(w) }, { name: "tpl-ab", parts: ["dialog"], fits: true, do: openAB },
];
const STATES: Screen[] = [
  { name: "state-long", parts: [menus, "menu"], world: { long: true }, do: w => openMenu(w) },
  { name: "state-typed", parts: DESK, do: async w => { await pickElement(w.page, "Redirect"); await js(w.page, `T125.hit(T125.q("input:not([type]), input[type=text]", T125.panel())[0])`); await w.page.locator("[data-t125-hit]").fill("Begin", { timeout: 4000 }); await w.page.waitForTimeout(600); } },
  { name: "state-taken", parts: ["dialog"], line: L.taken, do: async w => { await openNew(w); await typeName(w, "Minimal"); await go(w); } },
  { name: "state-unsure", parts: ["dialog"], line: L.unsure, do: async w => { w.answer = { to: /./, as: "dropped", times: 1 }; await LIST_ACTIONS[0]!.first(w); } },
  { name: "state-in-use", parts: ["bar"], world: { long: true, used: true }, line: L.inUse, do: w => remove(w) },
  { name: "state-not-loaded", parts: ["bar"], line: L.notLoaded, do: async w => { w.reads = "500"; await LIST_ACTIONS[0]!.first(w); } },
  { name: "state-saving", parts: ["dialog"], do: async w => { await openNew(w); await typeName(w, "Autumn"); w.hold = /^POST/; await go(w); } },
];
const FIND: Record<string, (w: World) => string> = { bar: () => "T125.bar()", list: () => "T125.list()", panel: () => "T125.panel()", menu: () => "T125.menu()", dialog: () => "T125.dialog()", templates: w => `T125.templates(${JSON.stringify(w.names)})` };
const layout = (page: World["page"]) => js<string[]>(page, `(() => { const e = [T125.list(), T125.middle(), T125.panel()]; if (e.some(x => !x)) return ["list, canvas or settings isn't there"]; const [l, m, p] = e.map(T125.box), ok = innerWidth > 900 ? l.right <= m.left + 2 && m.right <= p.left + 2 : l.bottom <= m.top + 2 && m.bottom <= p.top + 2, on = T125.navy(T125.press("Phone")[0]); return [ok ? "" : "list, canvas, settings aren't " + (innerWidth > 900 ? "left to right" : "one under the other"), on ? "" : "the canvas isn't on Phone"].filter(Boolean); })()`);
const place = async (page: World["page"], root: string) => twice([...await labels(page, root), ...await js<string[]>(page, `T125.q("button, a", document.querySelector("${root}")).map(T125.text)`)]).map(f => f.says).filter(t => !/^(step name|remove step|variable|welcome|details) stands there/i.test(t)); // each step has its own
const put = (root: string, html: string) => `{ const d = document.createElement("div"); d.innerHTML = ${JSON.stringify(html)}; const e = d.firstElementChild; e.id = "t125-put"; document.querySelector('${root}').append(e); }`, gone = `document.getElementById("t125-put")?.remove()`;
const breaks = (root: string): [Rule, string, string][] => [
  ["Words", "a label of seven words", put(root, "<label class='form-label'>Choose here what the visitor gets first</label>")], ["Controls", "a slider of the browser", put(root, "<input type='range'>")],
  ["Look", "a button in orange", put(root, "<button type='button' style='background:#ff8800;color:#fff;border-radius:7px'>Go</button>")], ["Phone and computer", "a sheet over the words", put(root, "<div style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Sheet</div>")],
];
/** S0's own words against the shared measure: a refusal is red; a line of the list isn't a button of 5 x 12. */
const right = (says: string) => says === "label of 5 words: All versions of this funnel" || /^words in #a3302a: /.test(says) && [...Object.values(L), "Delete"].some(l => l.startsWith(says.slice(18)));

interface Seen { found: Partial<Record<Rule, string[]>>; blind: string[]; line: string[] }
const kept = new Map<string, Promise<Seen>>(), worlds: World[] = [];
async function look(s: Screen, width: number): Promise<Seen> {
  const w = await startWorld(width, s.world); worlds.push(w); const { page } = w, seen: Seen = { found: {}, blind: [], line: [] }, note = (r: Rule, all: string[]) => { seen.found[r] = [...new Set([...seen.found[r] ?? [], ...all])]; };
  try {
    let lost = ""; try { await enter(w); await s.do?.(w); } catch (e) { lost = (e as Error).message.split("\n")[0]!.slice(0, 300); } if (s.line && !lost) seen.line = await message(page, s.line);
    await page.waitForTimeout(300); await picture(page, s.name);
    for (const p of s.parts) if (!lost && !await js<boolean>(page, `!!T125.mark("${p}", ${FIND[p]!(w)})`)) lost = `${p} isn't there`;
    if (lost) { for (const r of RULES) note(r, [lost]); seen.line = [lost]; return seen; }
    await js(page, `for (const n of ${JSON.stringify([LONG, SUMMER])}) for (const e of T125.named(n)) e.setAttribute("data-t125-content", "")`);
    if (s.name === "tpl-desk") {
      const want = async () => { const v = await visitor(w, 390, "Welcome"); await v.page.close(); return v.words.sort().join(" | "); }, theirs = await want(), read = async () => { const have = (await canvas(page)).sort().join(" | "); return have === theirs ? [] : [`the drawing shows ${have}; the visitor sees ${theirs}`]; };
      for (const [rule, ask, what, plant] of [["Canvas", read, "a note in the drawing", `{ const p = document.createElement("p"); p.id = "t125-put"; p.textContent = "No logo"; T125.middle().append(p); }`], ["Layout", () => layout(page), "the settings on the left", `{ const p = T125.panel(); p.setAttribute("data-t125-moved", ""); for (const [k, v] of [["position", "fixed"], ["left", "0"], ["top", "0"]]) p.style.setProperty(k, v, "important"); }`]] as const) {
        const old = await ask(); note(rule, old); let red: string | undefined; for (let i = 0; i < 3 && !red; i++) { await js(page, plant); red = (await ask()).find(x => !old.includes(x)); } if (red) noteBreak(rule, `${s.name} ${width}: ${what}`, red); else seen.blind.push(`${rule}: ${what}`); await js(page, `${gone}; document.querySelector("[data-t125-moved]")?.removeAttribute("style")`);
      }
    }
    for (const p of s.parts) {
      const root = `[data-t125=${p}]`, region: Region = { root, content: "[data-t125-content], [data-t125=canvas], .lg-tpl2-ptype-thumb" /* the little pictures of the progress styles */, ...(s.fits && { fits: true }) }; await js(page, `T125.mark("${p}", ${FIND[p]!(w)})`);
      note("One place", await place(page, root));
      // T125 (f8353a702) uses regular type for the actions on a template row.
      // The menu region starts at the popover itself. The templates region contains the whole row.
      const entries = page.locator(p === "menu"
        ? `.lg-tpl-row .builder-pop${root} > button:visible`
        : `${root} .lg-tpl-row .builder-pop > button:visible`);
      const menu = await entries.evaluateAll(items => items.map((item: any) => {
        const style = item.ownerDocument.defaultView.getComputedStyle(item);
        return { text: item.textContent!.trim(), size: style.fontSize, weight: style.fontWeight };
      }));
      if (p === "menu" && menu.length !== 4) note("Look", [`menu: measured ${menu.length} of 4 template actions`]);
      const findings = await judge(page, region);
      for (const { text, size, weight } of menu) {
        const old = findings.findIndex(f => f.rule === "Look" && f.says === `menu entry in ${size}/${weight} instead of 11.5px/600: ${text}`);
        if (old >= 0) findings.splice(old, 1);
        if (size !== "11.5px" || weight !== "400") note("Look", [`${p}: ${text} in ${size}/${weight} instead of 11.5px/400`]);
      }
      for (const f of findings) if (!right(f.says)) note((RULES as readonly string[]).includes(f.rule) ? f.rule as Rule : "Controls", [`${p}: ${f.says}`]);
      const all = breaks(root); if (s.fits) all.push(["Minimal", "a block 2,000 px high", put(root, "<div style='width:20px;height:2000px;flex:none'>x</div>")]);
      for (const [rule, what, plant] of all) { let ok = false; for (let i = 0; i < 3 && !ok; i++) ok = await breakIt(page, region, rule, `${s.name} ${p} ${width}: ${what}`, plant, gone); if (!ok) seen.blind.push(`${p}, ${rule}: ${what}`); }
      const old = await place(page, root); await js(page, put(root, "<div><button>Twin</button><button>Twin</button></div>")); const red = (await place(page, root)).find(x => !old.includes(x)); await js(page, gone); if (red) noteBreak("One place", `${s.name} ${p} ${width}: a button twice`, red); else seen.blind.push(`${p}, One place`);
    }
  } finally { await w.close(); }
  return seen;
}
const seenOf = (s: Screen, width: number) => { const k = s.name + width; if (!kept.has(k)) { const p = look(s, width); p.catch(() => {}); kept.set(k, p); } return kept.get(k)!; };
afterAll(async () => { for (const w of worlds) await w.close().catch(() => {}); });
const T = { timeout: 120_000 };
for (const width of [1280, 390]) for (const [group, all] of [["screens", SCREENS], ["states", STATES]] as const) describe(`${width}px-${group}`, () => { for (const s of all) describe(s.name, () => {
  for (const rule of RULES) if (rule === "Minimal" ? s.fits : rule === "Layout" || rule === "Canvas" ? s.name === "tpl-desk" : true) it(`Design ${rule} ${s.name} ${width}`, T, async () => clean(`${rule} on ${s.name} at ${width}`, (await seenOf(s, width)).found[rule] ?? []));
  if (s.line) it(`State ${s.name} ${width}: its line`, T, async () => clean(s.name, (await seenOf(s, width)).line));
  it(`Design breaks ${s.name} ${width}: each fault put in is noticed`, T, async () => clean("blind for", (await seenOf(s, width)).blind));
}); });
