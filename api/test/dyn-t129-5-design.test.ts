// T129: the approved CMS design on the twelve screens of the page and in the states no picture shows, 390 and 1280: one check per rule
// that can be measured and beside it its break. Layout, Side panel and Canvas have nothing to say here (the page), Clear is the reviewer's.
import { afterAll, describe, expect, it } from "vitest";
import { breakIt, judge, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { LINES, LONG, NINE, SENDS, add, clean, controls, done, enter, hit, inWorld, isOpen, js, message, opened, planStart, press, proven, saveAll, saveField, set, startWorld, store, toList, unfold, until, type Obj, type Options, type World } from "./helpers/dyn-t129-page";
import type { Page } from "playwright";

const RULES = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Rule = (typeof RULES)[number]; type Part = "root" | "box" | "picker" | "ask";
interface Screen { name: string; world: Options; part: Part; /** As it opens: it must fit. */ opens?: true; do?: (page: Page, w: World) => Promise<unknown>; /** A line this state must show. */ line?: string }
const ALL = ["Pine", "Fern", "Moss", "Adler", "Lime", "Loom", "Oak", "Rose", "Post"], EIGHT = ALL.filter(n => n !== "Rose"), PINE: Options = { have: ["Pine", "Fern"] };
const AREA = /^PUT .*\/connectors(\?|$)/, VAULT = /^PUT .*\/vault\//;
const ASK = "T129.ask()";
const one = (screen: string, name: string): Screen => ({ name: screen, world: { have: ALL, keys: { Pine: "local-key-1357" } }, part: "box", opens: true, do: (page, w) => opened(w, name) });
const open = (kind: string, name: string): Screen => ({ name: `state-${kind}-open`, world: { have: ALL }, part: "box", do: async (page, w) => { await opened(w, name); await unfold(page); } });
const fresh = async (page: Page, kind: string) => { await add(page, kind); if (kind === "Pixel") await set(page, /platform/i, "Custom"); };
const post = async (page: Page, address: string) => { await add(page, "Web address"); await set(page, /^name$/i, "Post"); await set(page, /^address$/i, address); await store(page); };
const remove = async (page: Page, w: World, name: string) => { await press(page, "Remove", {}, "T129.box()"); if (!await until(page, () => js<boolean>(page, `!!${ASK}`), Boolean, 4000)) throw new Error("Remove asks nothing for " + name + (w ? "" : "")); };
const SCREENS: Screen[] = [
  { name: "data-connections", world: { have: EIGHT, keys: { Pine: "local-key-1357" } }, part: "root", opens: true },
  { name: "connections-add", world: { have: EIGHT }, part: "picker", opens: true, do: async page => { await hit(page, "T129.plus()", "+ Connection"); await until(page, () => js<boolean>(page, "!!T129.picker()"), Boolean, 4000); } },
  one("data-amplitude", "Pine"), one("data-facebook", "Fern"), one("data-google", "Moss"), one("data-ads", "Adler"), one("data-applovin", "Lime"), one("data-loops", "Loom"), one("data-account", "Oak"),
  { name: "data-pixel", world: PINE, part: "box", opens: true, do: page => fresh(page, "Pixel") }, { name: "data-web", world: PINE, part: "box", opens: true, do: page => fresh(page, "Web address") },
  { name: "connections-remove", world: { have: EIGHT }, part: "ask", opens: true, do: async (page, w) => { await opened(w, "Adler"); await remove(page, w, "Adler"); } },
];
const STATES: Screen[] = [
  open("amplitude", "Pine"), open("facebook", "Fern"), open("google", "Moss"), open("ads", "Adler"), open("applovin", "Lime"), open("loops", "Loom"), open("account", "Oak"), open("pixel", "Rose"), open("web", "Post"),
  { name: "state-empty", world: {}, part: "root", opens: true },
  { name: "state-typed", world: PINE, part: "root", do: async (page, w) => { await opened(w, "Pine"); await set(page, /^name$/i, "Spruce"); await done(page); } },
  { name: "state-saved", world: PINE, part: "root", do: async (page, w) => { await opened(w, "Pine"); await set(page, /^name$/i, "Spruce"); await store(page); await until(page, () => w.raw(), t => t.includes("Spruce")); await page.waitForTimeout(500); } },
  { name: "state-address-refused", world: PINE, part: "box", line: LINES.https, do: page => post(page, "http://post.example/in") }, // pair 1
  { name: "state-refused-row-open", world: PINE, part: "root", line: LINES.refused, do: async (page, w) => { await opened(w, "Pine"); await set(page, /^name$/i, "Spruce"); w.answer = { to: AREA, as: "400", times: 1 }; await store(page); } }, // pair 5
  { name: "state-answer-lost", world: PINE, part: "root", line: LINES.unsure, do: async (page, w) => { w.answer = { to: AREA, as: "lost", times: 1 }; await post(page, "https://post.example/in"); } },
  { name: "state-saving-typed", world: PINE, part: "root", do: async (page, w) => { await opened(w, "Fern"); await set(page, /^name$/i, "First"); w.hold = AREA; await store(page); await until(page, () => w.held.length, n => n > 0); w.names = ["Pine", "First"]; if (!await isOpen(page)) await opened(w, "Pine"); await set(page, /^name$/i, "Later"); w.hold = null; for (const h of w.held.splice(0)) h.go(); await page.waitForTimeout(600); } }, // pair 4
  { name: "state-endings-kept", world: PINE, part: "box", do: async (page, w) => { await opened(w, "Pine"); await set(page, /ending/i, "@test.com"); await saveField(page, /ending/i); await until(page, () => w.raw(), t => t.includes("@test.com")); await page.waitForTimeout(400); if (!await isOpen(page)) await opened(w, "Pine"); await unfold(page); } }, // pair 6
  { name: "state-remove-typed", world: PINE, part: "ask", do: async (page, w) => { await opened(w, "Pine"); await set(page, /^name$/i, "Spruce"); await remove(page, w, "Pine"); } }, // pair 7
  { name: "state-long-refused", world: { have: ["Pine", "Fern"], rename: { Pine: LONG } }, part: "root", line: LINES.unsure, do: async (page, w) => { await opened(w, LONG); await unfold(page, /^request/i); await set(page, /^name$/i, LONG.slice(1) + "M"); w.answer = { to: AREA, as: "503", times: 1 }; await store(page); w.names.push(LONG.slice(1) + "M"); } }, // pair 9
  { name: "state-older", world: { older: true }, part: "root", line: LINES.older, do: async (page, w) => { await add(page, "Amplitude"); await set(page, /^name$/i, "Pine"); await done(page); await planStart(page); await toList(page); await saveAll(page); if (!w.writes.length) throw new Error("Save writes nothing"); } }, // pair 10
  { name: "state-key-refused", world: { ...PINE, keys: { Pine: "local-key-1357" } }, part: "box", line: LINES.keyRefused, do: async (page, w) => { await opened(w, "Pine"); await press(page, "Replace", {}, "T129.box()"); await set(page, /key/i, "local-key-2468"); w.answer = { to: VAULT, as: "400", times: 1 }; await press(page, "Save key", {}, "T129.box()"); } }, // pair 11
];

const editorRule = async (page: Page) => { const t = await js<string[]>(page, "T129.q('[role=tab], button, a').map(T129.text)"), i = t.indexOf("Screens"), out: string[] = []; if (t.slice(i, i + 5).join() !== "Screens,Look,Logic,Data,Launch") out.push("tabs " + t.slice(Math.max(i, 0), i + 6).join(", "));
  const all = await js<string[]>(page, "T129.q('button, a').map(e => T129.text(e) + '/' + T129.spoken(e))"); for (const [n, re] of [["Back", /back|funnels/i], ["Preview", /(^|\/)preview$/i], ["Publish", /^Publish\//], ["Save", /^Save\//]] as const) if (!all.some(x => re.test(x))) out.push(n + " isn't there"); return out; };
const placeRule = async (page: Page, part: Part) => part === "box" ? twice((await controls(page)).map(c => c.name).filter(n => !/header|pixel$|^pixels?\b/i.test(n))).map(f => f.says) : part === "picker" ? js<string[]>(page, `${JSON.stringify(NINE)}.filter(k => T129.pressable(new RegExp("^" + k + "$"), T129.picker()).length !== 1).map(k => k + " isn't there once")`) : [];
/** What S0 wrote about an open connection and no rule of the helper measures: the last line, the columns, the ground, nothing touching. */
const boxRule = (page: Page) => js<string[]>(page, `(() => { const B = T129.box(), out = []; if (!B) return ["nothing is open"]; const b = n => T129.q("button, a", B).filter(e => T129.text(e) === n).pop(), rm = b("Remove"), c = b("Cancel"), s = b("Done"), r = e => e.getBoundingClientRect(), mid = e => r(e).top + r(e).height / 2;
  if (!c || !s) out.push("the last line lacks Cancel or Done"); else { if (Math.abs(mid(c) - mid(s)) > 3 || r(c).left > r(s).left) out.push("Cancel and Done don't stand side by side"); const end = Math.max(...T129.q("*", s.parentElement).map(e => r(e).right)); if (r(B).right - end > 30) out.push("Done isn't at the right edge");
    if (rm) { if (Math.abs(mid(rm) - mid(s)) > 3 || r(rm).left > r(c).left) out.push("Remove isn't left in the last line"); const k = getComputedStyle(rm).color.match(/\\d+/g).map(Number); if (!(k[0] > 150 && k[1] < 110 && k[2] < 110)) out.push("Remove isn't red: " + k); } }
  let g = B; while (g && /, 0\\)$/.test(getComputedStyle(g).backgroundColor)) g = g.parentElement; if (g && getComputedStyle(g).backgroundColor === "rgb(255, 255, 255)") out.push("the open box isn't pale");
  const f = T129.controls(B).filter(c => c.kind === "box" || c.kind === "list").map(c => c.e), side = f.some((x, i) => f.slice(i + 1).some(y => Math.abs(r(x).top - r(y).top) < 6 && Math.abs(r(x).left - r(y).left) > 120)); if (innerWidth > 800 && f.length > 2 && !side) out.push("one column on the computer"); if (innerWidth < 800 && f.some(x => r(x).width > 100 && f.some(y => y !== x && r(y).width > 100 && Math.abs(r(x).top - r(y).top) < 6))) out.push("two columns on the phone");
  const L = T129.controls(B).map(c => c.e); L.forEach((x, i) => L.slice(i + 1).forEach(y => { if (x.contains(y) || y.contains(x)) return; const a = r(x), d = r(y), h = Math.min(a.right, d.right) - Math.max(a.left, d.left), v = Math.max(a.top, d.top) - Math.min(a.bottom, d.bottom); if (h > 1 && v < 3) out.push("two controls touch: " + T129.nameOf(x) + " and " + T129.nameOf(y)); }));
  return out; })()`);
const put = (root: string, html: string) => `{ const R = document.querySelector('${root}'), d = document.createElement('div'); d.innerHTML = ${JSON.stringify(html)}; const e = d.firstElementChild; e.id = 't129-put'; R.append(e); }`, gone = "document.getElementById('t129-put')?.remove()";
const breaks = (root: string): [Rule, string, string][] => [
  ["Words", "a label of seven words", put(root, "<label class='form-label'>Choose here what the partner gets first</label>")], ["Controls", "a slider of the browser", put(root, "<input type='range'>")],
  ["Look", "a button in orange", put(root, "<button type='button' style='background:#ff8800;color:#fff;border-radius:7px'>Go</button>")], ["Phone and computer", "a sheet over the words", put(root, "<div style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Sheet</div>")],
];

/** What the shared measure can't know and S0 decided: exactly these findings are none. */
const right = (s: Screen, says: string): boolean => {
  if (/^(round loose choices instead of a bar: Funnel connections, Event plan|choice at 700 instead of 600: (Funnel connections|Event plan))$/.test(says)) return true; // the row of T117, not changed here
  if (/^line in #a3302a: /.test(says)) return true; // the box that was refused, as on the screens before (T117, T119)
  if (s.name === "state-older" && says.endsWith(": Save settings")) return true; // the older funnel's own bar, on every tab, not of this batch
  // T227.1: the one-table disclosure is an aria-hidden symbol.
  if (/^words in #6b7688: [▸▾]$/.test(says)) return true;
  const red = /^words in #a3302a: (.+)$/.exec(says)?.[1]; if (red && (red === "Remove" || Object.values(LINES).some(l => l.startsWith(red)))) return true; // red words: Remove and a refusal
  if (s.part === "picker" && NINE.some(k => says.endsWith("instead of 5 x 12: " + k))) return true; // tiles, no buttons
  return /^(a paragraph of \d+ words|cut off|link at 400 instead of 600): email, name, referralCode/.test(says); // Sends: one line cut with …, measured by its own row
};

interface Seen { found: Partial<Record<Rule, string[]>>; blind: string[]; line: string[] }
const worlds: World[] = [], kept = new Map<string, Promise<Seen>>();
async function look(s: Screen, width: number): Promise<Seen> {
  const w = await startWorld(width, s.world); worlds.push(w); const page = w.page, seen: Seen = { found: {}, blind: [], line: [] }, root = `[data-t129=${s.part}]`;
  const note = (rule: Rule, L: string[]) => { const into = (seen.found[rule] ??= []); for (const x of L) if (!into.includes(x)) into.push(x); };
  try {
    await enter(w); let lost = ""; try { await s.do?.(page, w); } catch (e) { lost = (e as Error).message.slice(0, 300); }
    if (s.line && !lost) seen.line = await message(page, s.line);
    await js(page, `(T129.root(), T129.box(), T129.content(${JSON.stringify(w.names)}), document.querySelector("${root}")?.scrollIntoView({ block: "nearest" }), ${s.part === "root"} && scrollTo(0, 0))`); await page.waitForTimeout(300); await picture(page, s.name);
    if (lost || !await js<boolean>(page, `!!document.querySelector("${root}")`)) { const what = lost || `${s.part} isn't there`; for (const r of RULES) note(r, [what]); seen.line = [what]; return seen; }
    const region: Region = { root, content: "[data-t129-content]" };
    const fits = async () => (await judge(page, { ...region, fits: true })).filter(f => f.rule === "Minimal").map(f => f.says).concat(await js<string[]>(page, `(() => { const h = Math.round(document.querySelector("${root}").getBoundingClientRect().height); return h > innerHeight ? [h + " px high in a window of " + innerHeight] : []; })()`));
    const own: [Rule, () => Promise<string[]>, string, string][] = [["Funnel editor", () => editorRule(page), "Publish taken away", "T129.q('button').find(e => T129.text(e) === 'Publish').style.setProperty('display', 'none', 'important')"]];
    if (s.part === "box" || s.part === "picker") own.push(["One place", () => placeRule(page, s.part), "a setting doubled", s.part === "box" ? `(() => { const c = T129.controls(T129.box())[0].e, n = c.closest("label") || c, k = n.cloneNode(true); if (n === c) k.setAttribute("aria-label", T129.nameOf(c)); T129.box().prepend(k); if (n === c) { c.removeAttribute("aria-labelledby"); c.setAttribute("aria-label", T129.nameOf(c)); } k.removeAttribute("id"); })()` : `(() => { const e = T129.pressable(/^Loops$/, T129.picker())[0]; e.after(e.cloneNode(true)); })()`]);
    if (s.part === "box") own.push(["Controls", () => boxRule(page), "a box laid over the first control", `(() => { const c = T129.controls(T129.box())[0].e, r = c.getBoundingClientRect(), n = document.createElement("input"); n.setAttribute("aria-label", "Extra box"); n.style.cssText = "position:fixed;z-index:9;left:" + r.left + "px;top:" + (r.top + 4) + "px;width:" + r.width + "px"; T129.box().append(n); })()`]);
    if (s.part === "box" && await js<number>(page, `T129.q("button", T129.box()).filter(e => T129.text(e) === "Done").length`)) own.push(["Controls", () => boxRule(page), "Done moved to the left", `T129.q("button", T129.box()).filter(e => T129.text(e) === "Done").forEach(e => { e.style.setProperty("position", "relative", "important"); e.style.setProperty("left", "-250px", "important"); })`]);
    if (s.opens) own.push(["Minimal", fits, "a block 2,000 px high", put(root, "<div style='width:20px;height:2000px'>x</div>")]);
    for (const [rule, read] of own) note(rule, await read());
    for (const f of await judge(page, region)) if (!right(s, f.says)) note((RULES as readonly string[]).includes(f.rule) ? f.rule as Rule : "Controls", [f.says]);
    for (const [rule, what, plant] of breaks(root)) { let ok = false; for (let i = 0; i < 3 && !ok; i++) ok = await breakIt(page, region, rule, `${s.name} ${width}: ${what}`, plant, gone); if (!ok) seen.blind.push(`${rule}: ${what}`); }
    // The own breaks last: they aren't taken back.
    for (const [rule, read, what, plant] of own.reverse()) { const old = await read(); let red: string | undefined; for (let i = 0; i < 3 && !red; i++) { await js(page, plant); red = (await read()).find(x => !old.includes(x)); } if (red) noteBreak(rule, `${s.name} ${width}: ${what}`, red); else seen.blind.push(`${rule}: ${what}`); }
  } finally { await w.close(); }
  return seen;
}
const seenOf = (s: Screen, width: number) => { const k = s.name + width; if (!kept.has(k)) { const p = look(s, width); p.catch(() => {}); kept.set(k, p); } return kept.get(k)!; };
afterAll(async () => { for (const w of worlds) await w.close().catch(() => {}); });

const has = (s: Screen, r: Rule) => r === "One place" ? s.part === "box" || s.part === "picker" : r === "Minimal" ? !!s.opens : true;
for (const width of [1280, 390]) for (const [group, list] of [["screens", SCREENS], ["states", STATES]] as const) describe(`${width}px-${group}`, () => {
  for (const s of list) describe(s.name, () => {
    for (const rule of RULES) if (has(s, rule)) it(`Design ${rule} ${s.name} ${width}`, { timeout: 120_000 }, async () => { clean(`${rule} on ${s.name} at ${width}`, (await seenOf(s, width)).found[rule] ?? []); });
    if (s.line) it(`State ${s.name} ${width}: its line`, { timeout: 120_000 }, async () => { clean(s.name, (await seenOf(s, width)).line); });
    it(`Design breaks ${s.name} ${width}: each fault put in is noticed`, { timeout: 120_000 }, async () => { clean("blind for", (await seenOf(s, width)).blind); });
  });
  if (group === "screens") it(`T129.2 App account, Calls ${width}: Sends is one line cut with …, whole after a press; at 390 it stands under the call`, { timeout: 60_000 }, () => inWorld(width, { have: ["Oak"] }, async (w, page) => {
    await opened(w, "Oak"); const last = SENDS.at(-1)!;
    const line = () => js<Obj | null>(page, `(() => { const S = T129.q("*", T129.box()).filter(e => T129.text(e).includes("referralCode") && ![...e.children].some(c => T129.text(c).includes("referralCode")))[0]; if (!S) return null; T129.hit(S); const g = document.createRange(); g.selectNodeContents(S); const call = T129.q("*", T129.box()).find(e => /^register$/i.test(T129.own(e))), r = S.getBoundingClientRect();
      return { lines: new Set([...g.getClientRects()].map(x => Math.round(x.top))).size, cut: S.scrollWidth > S.clientWidth + 1, dots: getComputedStyle(S).textOverflow, under: !!call && r.top >= call.getBoundingClientRect().bottom - 2, past: r.right > innerWidth, last: S.innerText.includes(${JSON.stringify(last)}), broken: getComputedStyle(S).wordBreak === "break-all" }; })()`);
    const read = async () => { const l = await line(); return !l ? ["no Sends"] : [l.lines === 1 && l.cut && l.dots === "ellipsis" ? "" : "Sends isn't one line cut with …: " + JSON.stringify(l), l.past || l.broken ? "past the edge or a word broken" : "", width < 800 !== l.under ? "it stands " + (l.under ? "under" : "beside") + " the call" : ""].filter(Boolean); };
    clean("T129.2 Calls", await read()); await page.locator("[data-t129-hit]").click(); await page.waitForTimeout(300); const whole = await line(); expect([whole?.cut, whole?.last, whole?.past], JSON.stringify(whole)).toEqual([false, true, false]); await enter(w); await opened(w, "Oak");
    await proven(`T129.2 Calls ${width}`, read, "Sends broken into lines", () => js(page, `(() => { const e = document.querySelector("[data-t129-hit]"); e.style.setProperty("white-space", "normal", "important"); })()`));
  }));
});
