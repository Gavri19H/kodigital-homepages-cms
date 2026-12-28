import { measureVariant as measure } from "./offer-rules-variant";
// T295: an auction's Offer rules without the second place for a rule, and the blue of its links. Own pieces only; the world, the three views and the
// design rules come from ./dyn-t290.
import type { Finding } from "./cms-design";
import { WINDOW, settle, until, type Here, type Page } from "./dyn-t249";
import { note, tell } from "./dyn-t257";
import { NAMES, SETTINGS, TOOLS, read, top, type State } from "./dyn-t290";

const N = JSON.stringify, BLUE = "rgb(42, 93, 147)", NAVY = "rgb(27, 58, 92)", WHITE = "rgb(255, 255, 255)";
const DRAWN = `const clean = t => (t || "").replace(/\\s+/g, " ").trim(), drawn = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));`;
/** HEAD: the row with the auction's name and Save, down to its line. Marked data-t295-head. */
const HEAD = `const save = [...document.querySelectorAll("button, a")].find(e => drawn(e) && clean(e.innerText) === "Save");
  let head = save && save.parentElement; while (head && !(head.innerText.includes("Leads split") && parseFloat(getComputedStyle(head).borderBottomWidth) > 0)) head = head.parentElement;
  if (head) head.setAttribute("data-t295-head", "");`;

export interface Above { head: number; quote: number; between: string[]; tabs: string[] }
export async function above(p: Page): Promise<Above> {
  await read(p, NAMES); // marks the page's own part with data-t290
  return p.evaluate(`(() => { ${DRAWN} ${HEAD}
    const root = document.querySelector("[data-t290]"), quote = [...root.querySelectorAll("*")].find(e => drawn(e) && own(e) === "Quote" && !e.matches("option, button, a"));
    if (!head || !quote) return { head: head ? head.getBoundingClientRect().bottom : -1, quote: -1, between: [], tabs: [] };
    const h = head.getBoundingClientRect(), q = quote.getBoundingClientRect(), between = [], tabs = [];
    for (const e of document.body.querySelectorAll("*")) { if (!drawn(e) || head.contains(e) || e.contains(head) || e.contains(quote) || quote.contains(e) || e.closest("option, svg, script, style")) continue;
      const r = e.getBoundingClientRect(), s = getComputedStyle(e); if (r.right <= h.left + 1 || r.left >= h.right - 1) continue;
      const words = clean(e.innerText);
      if (r.top >= h.bottom - 1 && (e.matches("[role=tab]") || e.matches("button, a") && /^(Rules|Rule)$/.test(words))) tabs.push(words);
      const paints = own(e) || e.matches("button, a, input, select, textarea, img, hr") || s.borderTopStyle !== "none" && parseFloat(s.borderTopWidth) > 0 || s.borderBottomStyle !== "none" && parseFloat(s.borderBottomWidth) > 0 || !/rgba\\(0, 0, 0, 0\\)|transparent/.test(s.backgroundColor);
      if (paints && Math.min(r.bottom, q.top) - Math.max(r.top, h.bottom) > 1) between.push(e.tagName.toLowerCase() + " " + clean(own(e) || words).slice(0, 30) + " at " + Math.round(r.top) + "-" + Math.round(r.bottom)); }
    return { head: h.bottom, quote: q.top, between, tabs }; })()`) as Promise<Above>;
}
export function aboveFaults(a: Above): string[] {
  if (a.head < 0 || a.quote < 0) return [`the test found no ${a.head < 0 ? "HEAD" : "name Quote"}`];
  const out: string[] = [], gap = Math.round((a.quote - a.head) * 10) / 10;
  if (a.between.length) out.push(`between HEAD and the name Quote stands: ${a.between.slice(0, 5).join("; ")}`);
  if (a.tabs.length) out.push(`tabs under HEAD: ${N(a.tabs)}`);
  if (Math.abs(gap - 10) > 1) out.push(`the name Quote starts ${gap} under HEAD (${Math.round(a.head)} to ${Math.round(a.quote)}) instead of 10`);
  return out;
}

/* ---------- the window ---------- */
export const BASIC = ["Rule name", "Rule type", "Priority", "Lowest first", "Status", "Match all", "Match any", "Conditions"], REDIRECT = ["When to redirect", "Redirect to offer", "Redirect %"];
export async function windowLacks(p: Page, names: string[]): Promise<string[]> {
  // T289 moves Status into More, and puts the Priority hint under the input.
  const more = p.locator("#lg-frr-modal [data-lg-frr-more]:not([open]) > summary");
  if (await more.isVisible()) await more.click();
  const words = await p.evaluate(`(() => { ${DRAWN} return [...document.querySelectorAll(${N(WINDOW + " *")})].filter(e => drawn(e) && !e.matches("option")).map(own).filter(Boolean); })()`) as string[];
  return names.filter(n => !words.includes(n)).map(n => `the window has no ${n}; it says ${N(words.slice(0, 40))}`);
}
export async function markHead(p: Page) { await p.evaluate(`(() => { ${DRAWN} ${HEAD} })()`); return p.locator("[data-t295-head]"); }
export const picks = (p: Page) => p.evaluate(`["#lg-frr-quote","#lg-frr-funnel","#lg-frr-variant"].map(c => { const e = document.querySelector(c); return e && e.selectedOptions[0] ? e.selectedOptions[0].text.trim() : ""; })`) as Promise<string[]>;

/* ---------- the colour of the links ---------- */
export const linkOf = (p: Page, words: string) => p.locator("[data-t290]").getByRole("link", { name: words, exact: true }).filter({ visible: true });
interface Ink { colours: string[]; size: string; weight: string; underlined: boolean; focused: boolean; outline: string; cut: string[] }
const ink = (it: ReturnType<typeof linkOf>) => it.evaluate((a: any) => {
  const w = globalThis as any, css = (e: any) => w.getComputedStyle(e), all = [a, ...a.querySelectorAll("*")];
  const letters = all.filter((e: any) => [...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim()));
  const s = css(a), r = a.getBoundingClientRect(), reach = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset), cut: string[] = [];
  const ring = { left: r.left - reach, top: r.top - reach, right: r.right + reach, bottom: r.bottom + reach };
  const sides = (v: any, by: string) => { for (const [side, over] of [["left", v.left - ring.left], ["top", v.top - ring.top], ["right", ring.right - v.right], ["bottom", ring.bottom - v.bottom]] as [string, number][]) if (over > 0.5) cut.push(`${side} by ${by} (${Math.round(over * 10) / 10})`); };
  sides({ left: 0, top: 0, right: w.innerWidth, bottom: w.innerHeight }, "the window");
  for (let e = a.parentElement; e && e !== w.document.body && e !== w.document.documentElement; e = e.parentElement) { const c = css(e); if (c.overflowX === "visible" && c.overflowY === "visible" && !/paint|strict|content/.test(c.contain)) continue;
    const b = e.getBoundingClientRect(), v = { left: b.left + e.clientLeft, top: b.top + e.clientTop, right: b.left + e.clientLeft + e.clientWidth, bottom: b.top + e.clientTop + e.clientHeight };
    sides(v, e.tagName.toLowerCase() + "." + String(e.className).slice(0, 30)); }
  return { colours: [...new Set(letters.map((e: any) => css(e).color))], size: [...new Set(letters.map((e: any) => css(e).fontSize))].join(), weight: [...new Set(letters.map((e: any) => css(e).fontWeight))].join(),
    underlined: letters.every((e: any) => { for (let x = e; x && x !== a.parentElement; x = x.parentElement) if (css(x).textDecorationLine.includes("underline")) return true; return false; }),
    focused: w.document.activeElement === a, outline: [s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset].join(" "), cut };
}) as Promise<Ink>;
export type How = "untouched" | "pointed at" | "reached by Tab";
export function inkFaults(words: string, how: How, i: Ink): string[] {
  const out: string[] = [], at = `${words.slice(0, 24)} ${how}`;
  if (i.colours.join() !== BLUE || i.size !== "12px" || i.weight !== "600") out.push(`${at}: letters ${i.colours.join()} ${i.size}/${i.weight} instead of #2A5D93 12px/600`);
  if (how === "pointed at" && !i.underlined) out.push(`${at}: not underlined`);
  if (how === "reached by Tab") { if (i.outline !== `solid 2px ${BLUE} 1px`) out.push(`${at}: the ring is ${i.outline} instead of solid 2px ${BLUE} 1px`);
    else if (i.cut.length) out.push(`${at}: the ring is cut at ${i.cut.join(", ")}`); }
  return out;
}
/** One link in its three states. */
export async function linkStates(p: Page, words: string): Promise<string[]> {
  const it = linkOf(p, words); if (await it.count() !== 1) return [`the link ${words} stands there ${await it.count()} times`];
  await top(p); const out = inkFaults(words, "untouched", await ink(it));
  await it.hover(); await settle(p); out.push(...inkFaults(words, "pointed at", await ink(it)));
  await top(p); let there = false; for (let i = 0; i < 90 && !there; i++) { await p.keyboard.press("Tab"); there = await it.evaluate((a: any) => (globalThis as any).document.activeElement === a); }
  if (!there) out.push(`${words}: not reached by Tab`); else { await settle(p); const seen = await ink(it); tell(`T295 | ring | ${words.slice(0, 24)} | ${seen.outline} | cut ${N(seen.cut)}`); out.push(...inkFaults(words, "reached by Tab", seen)); }
  await top(p); return out;
}
/** Letters of every drawn link or button with these words, the pointer on nothing. */
export async function colourOf(p: Page, words: string, want: "blue" | "navy" | "white"): Promise<string[]> {
  const rgb = want === "blue" ? BLUE : want === "navy" ? NAVY : WHITE;
  const all = p.locator("a, button").filter({ hasText: new RegExp(`^\\s*${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`), visible: true });
  if (!await until(p, () => all.count(), n => n > 0, 5000)) return [`no ${words} stands there`];
  const got = await all.evaluateAll((es: any[]) => [...new Set(es.map(e => (globalThis as any).getComputedStyle([...e.querySelectorAll("*")].find((x: any) => [...x.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim())) ?? e).color))]) as string[];
  tell(`T295 | colour | ${words.slice(0, 30)} | ${await all.count()} | ${got.join()}`);
  return got.join() === rgb ? [] : [`${words}: letters ${got.join()} instead of ${want} ${rgb}`];
}

/* ---------- the design ---------- */
/** dyn-t290's measurement, the colour of the links counted now, and what stands above the name Quote. */
export async function rules(p: Page, state: State): Promise<Finding[]> {
  const out = (await measure(p, state)).map(f => ({ rule: f.rule, says: f.says.replace(/^OLDER /, "") }));
  return [...out, ...aboveFaults(await above(p)).map(says => ({ rule: "Layout", says }))];
}
/** This order's own checks, each with its fault put into the loaded page. */
export async function plantOwn(p: Page, width: number): Promise<string[]> {
  const missed: string[] = [], link = linkOf(p, SETTINGS);
  const plant = async (rule: string, what: string, put: () => Promise<unknown>, see: () => Promise<string[]>, back: () => Promise<unknown>) => {
    const old = await see(); await put(); await settle(p); const red = (await see()).find(s => !old.includes(s)); await back(); await settle(p);
    tell(`T295 | planted | offer-rules ${width} | ${rule}: ${what} | ${red ? "red: " + red : "NOT NOTICED"}`);
    if (red) note(rule, `offer-rules ${width}: ${what}`, red); else missed.push(`${rule} did not notice: ${what}`);
  };
  await plant("Layout", "a line of words between HEAD and Quote", () => p.evaluate(`(() => { const root = document.querySelector("[data-t290]"), d = document.createElement("div"); d.id = "t295-plant"; d.textContent = "Planted row"; d.style.cssText = "height:30px"; root.before(d); })()`),
    async () => aboveFaults(await above(p)).filter(s => s.includes("Planted")), () => p.evaluate(`document.querySelector("#t295-plant").remove()`));
  let was: string | null = null; const style = (css: string) => link.evaluate((e: any, c) => { const was = e.getAttribute("style"); for (const [k, v] of c.split(";").map(x => x.split(":"))) e.style.setProperty(k, v, "important"); return was; }, css).then(w => { was = w; });
  const restore = () => link.evaluate((e: any, w) => { if (w === null) e.removeAttribute("style"); else e.setAttribute("style", w); }, was);
  await plant("Look", "the first link in magenta", () => style("transition:none;color:#ff00ff"), async () => inkFaults(SETTINGS, "untouched", await ink(link)), restore);
  let slot: string | null = null;
  await plant("Phone and computer", "a box that cuts the ring of the first link", async () => { await link.focus(); slot = await link.evaluate((e: any) => { const was = e.getAttribute("style"); for (const [k, v] of [["outline", "2px solid rgb(42, 93, 147)"], ["outline-offset", "1px"]]) e.style.setProperty(k, v, "important"); return was; }); was = slot;
      await link.evaluate((e: any) => { const d = e.ownerDocument.createElement("span"); d.id = "t295-slot"; d.style.cssText = "display:inline-block;overflow:hidden;vertical-align:top"; e.before(d); d.append(e); }); },
    async () => (await ink(link)).cut, async () => { await p.evaluate(`(() => { const d = document.querySelector("#t295-slot"); d.replaceWith(...d.childNodes); })()`); await restore(); });
  return missed;
}
export { SETTINGS, TOOLS, type Here };
