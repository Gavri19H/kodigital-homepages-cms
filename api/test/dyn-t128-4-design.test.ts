// T128: the approved CMS design on the five screens of the page and in the states no picture shows, 390 and 1280: one check per rule that
// can be measured, beside it its break. Layout, Side panel and Canvas have nothing to say here (the page), Clear is the reviewer's.
import { afterAll, describe, it } from "vitest";
import { breakIt, labels, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { judgeRouting } from "./helpers/dyn-look-design-orders";
import { L, LONG, action, askDelete, clean, condition, enter, fill, js, message, openEdit, openMenu, openNew, press, save, startWorld, typeNew, type Options, type World } from "./helpers/dyn-t128-page";

const RULES = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Rule = (typeof RULES)[number];
type Part = "rail" | "menu" | "window" | "dialog";
interface Screen { name: string; parts: Part[]; world?: Options; do?: (w: World) => Promise<unknown>; line?: string }
const many: Options = { many: true };
const SCREENS: Screen[] = [
  { name: "screens-routing", parts: ["rail"], world: many }, { name: "screens-rule-menu", parts: ["rail", "menu"], world: many, do: w => openMenu(w) },
  { name: "screens-rule-new", parts: ["window"], world: many, do: w => typeNew(w) }, { name: "screens-rule-edit", parts: ["window"], world: many, do: w => openEdit(w) },
  { name: "screens-rule-actions", parts: ["window"], world: many, do: async w => { await typeNew(w); await action(w.page, "target", "West"); await action(w.page, "only", w.offer.offer_name); await press(w.page, /^More actions/, "T128.dialog()"); } },
];
const STATES: Screen[] = [
  { name: "state-long", parts: ["rail", "menu"], world: { long: true }, do: w => openMenu(w) },
  { name: "state-name-refused", parts: ["window"], line: L.noName, do: async w => { await typeNew(w, { name: "" }); await save(w.page); } },
  { name: "state-condition-refused", parts: ["window"], line: L.noField, do: async w => { await typeNew(w); await fill(w.page, "T128.conditions()[0].what", "Custom", "what the condition looks at"); await save(w.page); } },
  { name: "state-not-saved", parts: ["window"], line: L.refused, do: async w => { await typeNew(w); w.answer = { as: "400", times: 1 }; await save(w.page); } },
  { name: "state-not-confirmed", parts: ["window"], line: L.unsure, do: async w => { await typeNew(w); w.answer = { as: "dropped", times: 1 }; await save(w.page); } },
  { name: "state-not-loaded", parts: ["rail"], line: L.notLoaded, do: async w => { w.blind.on = true; w.reads = "500"; await enter(w); } },
  { name: "state-delete-asked", parts: ["dialog"], do: async w => { w.accept = false; await askDelete(w); } },
  { name: "state-warnings", parts: ["rail"], world: { twins: true } },
  { name: "state-two-conditions", parts: ["window"], do: async w => { await openNew(w); await condition(w.page, "UTM Source", "a long value of the campaign that runs all winter"); await condition(w.page, "UTM Campaign", "echo", 1); } },
];
const FIND: Record<Part, (w: World) => string> = { rail: () => "T128.rail()", menu: w => `T128.menu(T128.card(${JSON.stringify(w.names()[0])}, ${JSON.stringify(w.names())}))`, window: () => "T128.panel()", dialog: () => "T128.dialog()" };
/** The five tabs in this order, and Back, Preview, Publish, Save above them. */
const editor = (page: World["page"]) => js<string[]>(page, `(() => { const want = ["Screens", "Look", "Logic", "Data", "Launch"], t = want.map(n => T128.q("*").filter(e => T128.own(e) === n && e.closest("a, button, [role=tab]")).sort((a, b) => T128.box(a).top - T128.box(b).top)[0]), out = want.filter((n, i) => !t[i]).map(n => "no tab " + n); if (!out.length && t.some((e, i) => i && (T128.box(e).left <= T128.box(t[i - 1]).left || Math.abs(T128.box(e).top - T128.box(t[0]).top) > 2))) out.push("the five tabs aren't one row in this order"); for (const re of [/^(back|funnels)/i, /^Preview/, /^Publish/, /^Save$/]) if (!T128.press(re).length) out.push("no " + re); return out; })()`);
const place = async (page: World["page"], root: string) => twice([...await labels(page, root), ...await js<string[]>(page, `(() => {
  const scope = document.querySelector('${root}');
  const rows = T128.q(".lg-rb-row", scope);
  return T128.q("button, a", scope).map(button => {
    const name = T128.text(button), index = rows.indexOf(button.closest(".lg-rb-row"));
    return index >= 0 && /^(?:remove|[+]?[ ]*or)$/i.test(name) ? "Condition " + (index + 1) + " " + name : name;
  });
})()`)]).map(f => f.says).filter(t => !/^or stands there/.test(t)); // each condition has its own "+ or"
/** One word of the page broken into two lines ("Conditio / ns"), which the shared measure doesn't see. */
const broken = (page: World["page"], root: string) => js<string[]>(page, `T128.q("*", document.querySelector('${root}')).filter(e => /^\\S{2,}$/.test(T128.own(e)) && !e.matches("input, select, textarea, option") && !e.closest("[data-t128-content]")).filter(e => { const g = document.createRange(); g.selectNodeContents(e); return new Set([...g.getClientRects()].filter(q => q.width > 1).map(q => Math.round(q.top / 6))).size > 1 && !e.children.length; }).map(e => "a word broken into two lines: " + T128.own(e))`);
const put = (root: string, html: string) => `{ const d = document.createElement("div"); d.innerHTML = ${JSON.stringify(html)}; const e = d.firstElementChild; e.id = "t128-put"; document.querySelector('${root}').append(e); }`, gone = `document.getElementById("t128-put")?.remove()`;
const breaks = (root: string): [Rule, string, string][] => [
  ["Words", "a label of seven words", put(root, "<label class='form-label'>Choose here what the visitor gets first</label>")], ["Controls", "a slider of the browser", put(root, "<input type='range'>")],
  ["Look", "a button in orange", put(root, "<button type='button' style='background:#ff8800;color:#fff;border-radius:7px'>Go</button>")], ["Phone and computer", "a sheet over the words", put(root, "<div style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Sheet</div>")],
  ["Minimal", "a block 2,000 px high", put(root, "<div style='width:20px;height:2000px;flex:none'>x</div>")],
];

interface Seen { found: Partial<Record<Rule, string[]>>; blind: string[]; line: string[] }
const kept = new Map<string, Promise<Seen>>(), worlds: World[] = [];
async function look(s: Screen, width: number): Promise<Seen> {
  const w = await startWorld(width, s.world); worlds.push(w); const { page } = w, seen: Seen = { found: {}, blind: [], line: [] }, note = (r: Rule, all: string[]) => { seen.found[r] = [...new Set([...seen.found[r] ?? [], ...all])]; };
  try {
    let lost = ""; try { await enter(w); await s.do?.(w); } catch (e) { lost = (e as Error).message.split("\n")[0]!.slice(0, 300); }
    if (s.line && !lost) seen.line = await message(page, s.line);
    if (s.parts.includes("rail") && !s.parts.includes("menu")) await js(page, "T128.rail()?.scrollIntoView({ block: 'start' })"); await page.waitForTimeout(300);
    await picture(page, s.name).catch(e => { lost ||= "no picture: " + (e as Error).message.split("\n")[0]; });
    for (const p of s.parts) if (!lost && !await js<boolean>(page, `!!T128.mark("${p}", ${FIND[p](w)})`)) lost = `${p} isn't there`;
    if (lost) { for (const r of RULES) note(r, [lost]); seen.line = [lost]; return seen; }
    if (s.name === "screens-routing") { const was = await editor(page); note("Funnel editor", was); let red: string | undefined; for (let i = 0; i < 3 && !red; i++) { await js(page, `for (const e of T128.press(/^Publish/)) e.style.setProperty("display", "none", "important")`); red = (await editor(page)).find(x => !was.includes(x)); } if (red) noteBreak("Funnel editor", `${s.name} ${width}: Publish hidden`, red); else seen.blind.push("Funnel editor: Publish hidden"); await js(page, `for (const e of document.querySelectorAll("button, a")) if (/^\\s*Publish/.test(e.textContent)) e.style.removeProperty("display")`); }
    for (const p of s.parts) {
      const root = `[data-t128=${p}]`, region: Region = { root, content: "[data-t128-content]", fits: !(p === "rail" && s.parts.includes("menu")) }; await js(page, `T128.mark("${p}", ${FIND[p](w)})`);
      // The person's own names: rules, funnels, the offer. The rest of the words is the page's.
      await js(page, `for (const e of T128.q("*", document.querySelector('${root}'))) if (${JSON.stringify([LONG, ...w.names(), "West", w.offer.offer_name])}.includes(T128.own(e))) e.setAttribute("data-t128-content", ""); for (const e of T128.ownLines(${JSON.stringify(w.names())})) e.setAttribute("data-t128-content", "")`);
      // The menu lies over the next cards on purpose: the list is judged without it, the menu by itself.
      const over = (hidden: boolean) => js(page, `{ const m = document.querySelector("[data-t128=menu]"); if (m) m.style.${hidden ? 'setProperty("visibility", "hidden", "important")' : 'removeProperty("visibility")'}; }`), menuToo = p === "rail" && s.parts.includes("menu"); if (menuToo) { await js(page, `T128.mark("menu", ${FIND.menu(w)})`); await over(true); }
      const cut: string[] = []; if (p === "rail") for (const n of w.names()) if (await js<boolean>(page, `T128.cutFits(${JSON.stringify(n)}, ${JSON.stringify(w.names())})`)) cut.push(n.slice(0, 40)); // a name cut with …: its box was measured, not the letters behind it
      note("One place", await place(page, root)); const wasBroken = await broken(page, root); note("Phone and computer", wasBroken.map(x => `${p}: ${x}`));
      await js(page, put(root, "<div style='width:30px;overflow-wrap:anywhere;font-size:12px'>Reconsideration</div>")); const cutWord = (await broken(page, root)).find(x => !wasBroken.includes(x)); await js(page, gone); if (cutWord) noteBreak("Phone and computer", `${s.name} ${p} ${width}: a word in two lines`, cutWord); else seen.blind.push(`${p}, a word in two lines`);
      for (const f of await judgeRouting(page, region)) if (!cut.some(n => f.says === "stands past the edge: " + n || f.says === "covered by On: " + n)) note((RULES as readonly string[]).includes(f.rule) ? f.rule as Rule : "Controls", [`${p}: ${f.says}`]);
      for (const [rule, what, plant] of breaks(root).filter(b => region.fits || b[0] !== "Minimal")) { let ok = false; for (let i = 0; i < 3 && !ok; i++) ok = await breakIt(page, region, rule, `${s.name} ${p} ${width}: ${what}`, plant, gone); if (!ok) seen.blind.push(`${p}, ${rule}: ${what}`); }
      const old = await place(page, root); await js(page, put(root, "<div><button>Twin</button><button>Twin</button></div>")); const red = (await place(page, root)).find(x => !old.includes(x)); await js(page, gone); if (red) noteBreak("One place", `${s.name} ${p} ${width}: a button twice`, red); else seen.blind.push(`${p}, One place`); if (menuToo) await over(false);
    }
  } finally { await w.close(); }
  return seen;
}
const seenOf = (s: Screen, width: number) => { const k = s.name + width; if (!kept.has(k)) { const p = look(s, width); p.catch(() => {}); kept.set(k, p); } return kept.get(k)!; };
afterAll(async () => { for (const w of worlds) await w.close().catch(() => {}); });
const T = { timeout: 120_000 };
for (const width of [1280, 390]) for (const [group, all] of [["screens", SCREENS], ["states", STATES]] as const) describe(`${width}px-${group}`, () => { for (const s of all) describe(s.name, () => {
  for (const rule of RULES) if (rule !== "Funnel editor" || s.name === "screens-routing") it(`Design ${rule} ${s.name} ${width}`, T, async () => clean(`${rule} on ${s.name} at ${width}`, (await seenOf(s, width)).found[rule] ?? []));
  if (s.line) it(`State ${s.name} ${width}: its line`, T, async () => clean(s.name, (await seenOf(s, width)).line));
  it(`Design breaks ${s.name} ${width}: each fault put in is noticed`, T, async () => clean("blind for", (await seenOf(s, width)).blind));
}); });
