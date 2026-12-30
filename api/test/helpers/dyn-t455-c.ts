// T455, cases 7, 8 and 11: what a button shows from the press until the press is carried out, frame by frame, as a visitor
// sees it (colours, spinner, words), never by an attribute alone. Also the distance between a button and its sentence.
import type { Browser, Page } from "playwright";
import { expect } from "vitest";

export type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export async function until(what: string, done: () => unknown, ms = 10_000) {
  for (const end = Date.now() + ms; !await done(); await sleep(25)) if (Date.now() > end) throw new Error(`SET-UP: ${what} did not come`);
}
export const came = async (done: () => unknown, ms: number) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (await done()) return true; return !!await done(); };

/** One printed line for each check; a case fails only when all of its checks have run. */
export class Checks {
  readonly wrong: string[] = [];
  constructor(readonly name: string, readonly width: number) {}
  say(what: string, wanted: unknown, saw: unknown, ok: boolean) {
    const text = (x: unknown) => typeof x === "string" ? x : JSON.stringify(x);
    const line = `T455 | ${this.name} | ${what} ${this.width} | wanted ${text(wanted)} | saw ${text(saw)} | `;
    process.stdout.write(line + (ok ? "ok" : `WRONG: ${what}`) + "\n");
    if (!ok) this.wrong.push(`${what}: wanted ${text(wanted)}, saw ${text(saw)}`);
  }
  same(what: string, wanted: unknown, saw: unknown) { this.say(what, wanted, saw, JSON.stringify(wanted) === JSON.stringify(saw)); }
  done() { expect(this.wrong).toEqual([]); }
}

const SEEN = `const seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const nodes = () => { const out = [], walk = document.createTreeWalker(document.body, 4);
    while (walk.nextNode()) { const n = walk.currentNode, e = n.parentElement;
      if (n.data.trim() && !/^(SCRIPT|STYLE|TEMPLATE|OPTION|NOSCRIPT|TEXTAREA)$/.test(e.tagName) && seen(e) && e.getBoundingClientRect().width > 1) out.push(n); }
    return out; };`;
/** At rest a button may look different under the mouse, under the finger (a phone keeps that look after the tap) or with the
 *  focus: those looks are read first, without a fade between them, and are no sign. */
const SETUP = (label: string) => `(() => { ${SEEN}
  const button = [...document.querySelectorAll("button,a,[role=button]")].find(e => seen(e) && e.textContent.trim() === ${JSON.stringify(label)});
  if (!button) throw Error("SET-UP: no button " + ${JSON.stringify(label)});
  button.setAttribute("data-t455", "");
  document.head.append(Object.assign(document.createElement("style"), { textContent: ["", "::before", "::after"].flatMap(p => ["[data-t455]" + p, "[data-t455] *" + p]).join() + "{transition:none!important}" }));
  const look = () => !button.isConnected || !seen(button) ? "gone" : JSON.stringify([button.textContent.trim(), ...[button, ...button.querySelectorAll("*")].flatMap(e =>
    [null, "::before", "::after"].map(p => { const c = getComputedStyle(e, p); if (p && (c.content === "none" || c.content === "normal")) return 0;
      return [c.display, c.visibility, c.opacity, c.color, c.backgroundColor, c.backgroundImage, c.borderColor, c.animationName, ...(p ? [c.content, c.width, c.height] : [])].join(); }))]);
  window.__t455 = { button, look, nodes, log: [], taps: [], rests: [], base: nodes().map(n => n.data.trim()) };
})()`;
const STATES = [[], ["hover"], ["hover", "active"], ["active"]].flatMap(one => [one, [...one, "focus"], [...one, "focus", "focus-visible"]]);
const WATCH = `(() => { const W = window.__t455, { button, look, nodes } = W;
  addEventListener("click", e => { if (e.isTrusted && button.contains(e.target)) W.taps.push(Date.now()); }, true);
  let was = "";
  const frame = () => { requestAnimationFrame(frame);
    const l = look(), r = button.getBoundingClientRect();
    const one = { on: l !== "gone" && !W.rests.includes(l), gone: l === "gone", words: nodes().map(n => n.data.trim()), marks: (button.getAttribute("aria-busy") ?? "") + "/" + (button.dataset.loading ?? ""), box: [r.x + scrollX, r.y + scrollY, r.width, r.height].map(Math.round) };
    const now = JSON.stringify(one); if (now !== was) { was = now; W.log.push({ t: Date.now(), ...one }); } };
  frame();
})()`;
export interface Frame { t: number; on: boolean; gone: boolean; words: string[]; marks: string; box: number[] }
export interface Seen { log: Frame[]; taps: number[]; base: string[] }
export class Eye {
  constructor(readonly page: Page, readonly phone: boolean) {}
  static async on(page: Page, label: string, phone: boolean) {
    await page.evaluate(SETUP(label));
    const tools = await page.context().newCDPSession(page);
    await tools.send("DOM.enable"); await tools.send("CSS.enable");
    const { root } = await tools.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await tools.send("DOM.querySelector", { nodeId: root.nodeId, selector: "[data-t455]" });
    for (const forcedPseudoClasses of STATES) {
      await tools.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses });
      await page.evaluate("void window.__t455.rests.push(window.__t455.look())");
    }
    await tools.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
    await tools.detach();
    await page.evaluate(WATCH);
    return new Eye(page, phone);
  }
  read = async () => JSON.parse(await this.page.evaluate("(({log,taps,base})=>JSON.stringify({log,taps,base}))(window.__t455)") as string) as Seen;
  look = () => this.page.evaluate("window.__t455.look()") as Promise<string>;
  /** A finger or the mouse on the place where the button is, whatever it says or shows by now. */
  async press() {
    const at = await this.page.evaluate(`(b => { const y = b.getBoundingClientRect(); if (y.top < 0 || y.bottom > innerHeight) b.scrollIntoView({ block: "center", behavior: "instant" });
      const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })(window.__t455.button)`) as [number, number];
    if (this.phone) await this.page.touchscreen.tap(...at); else await this.page.mouse.click(...at);
  }
}
export const fresh = (seen: Seen, frame: Frame | undefined, not: string[] = []) => (frame?.words ?? []).filter(w => !seen.base.includes(w) && !not.includes(w));
/** The state on the screen at a time. */
export const at = (seen: Seen, t: number) => seen.log.filter(f => f.t <= t).at(-1);
/** From the press to the end: when something first shows that it runs, and for how long in all nothing did. */
export function sign(seen: Seen, from: number, to: number, not: string[] = []) {
  let first: number | undefined, without = 0;
  seen.log.forEach((f, i) => {
    const start = Math.max(f.t, from), end = Math.min(seen.log[i + 1]?.t ?? to, to), shows = f.on || fresh(seen, f, not).length > 0;
    if (end <= start) return;
    if (shows) first ??= start - from; else without += Math.max(0, end - Math.max(start, from + AT_ONCE));
  });
  return { first: first ?? -1, without };
}
/** A press is answered at once: within 0.2 s, one tenth for the visitor and one for this busy computer. */
export const AT_ONCE = 200;
export function stands(c: Checks, what: string, seen: Seen, from: number, to: number, not: string[] = []) {
  const s = sign(seen, from, to, not), marks = [...new Set(seen.log.filter(f => f.t >= from && f.t <= to).map(f => f.marks))];
  c.say(`${what}: a sign comes at once`, `within ${AT_ONCE} ms of the press`, s.first < 0 ? `none in ${to - from} ms` : `after ${s.first} ms (aria-busy/data-loading ${marks.join(" ")})`, s.first >= 0 && s.first <= AT_ONCE);
  c.say(`${what}: it stands until the end`, "0 ms without it (50 allowed)", `${s.without} of ${to - from} ms without it`, s.without <= 50);
}

/** The words that are new on the page against the button: distance in px, whether anything is cut, also with a long sentence. */
export const space = (page: Page, sentences: string[], long?: string) => page.evaluate(`(() => { ${SEEN}
  const b = window.__t455.button, all = nodes().filter(n => !b.contains(n) && ${JSON.stringify(sentences)}.includes(n.data.trim()));
  if (!all.length) return null;
  const was = all[0].data; ${long ? `all[0].data = ${JSON.stringify(long)};` : ""}
  const rects = all.flatMap(n => { const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects()]; }), B = b.getBoundingClientRect();
  const box = { l: Math.min(...rects.map(r => r.left)), r: Math.max(...rects.map(r => r.right)), t: Math.min(...rects.map(r => r.top)), b: Math.max(...rects.map(r => r.bottom)) };
  const gap = Math.max(box.t - B.bottom, B.top - box.b, box.l - B.right, B.left - box.r), cut = [];
  if (box.l < 0 || box.r > innerWidth + .5) cut.push("outside the window");
  if (document.documentElement.scrollWidth > innerWidth) cut.push("page wider than the window");
  for (const n of all) for (let e = n.parentElement; e && e !== document.body; e = e.parentElement) { const c = getComputedStyle(e), r = e.getBoundingClientRect();
    if (c.overflowX !== "visible" && (box.l < r.left - 1 || box.r > r.right + 1) || c.overflowY !== "visible" && (box.t < r.top - 1 || box.b > r.bottom + 1)) cut.push("cut by " + e.tagName + "." + e.className); }
  for (const n of nodes()) if (!all.includes(n) && !b.contains(n)) { const r = document.createRange(); r.selectNodeContents(n);
    if ([...r.getClientRects()].some(o => rects.some(i => o.left < i.right - 1 && i.left < o.right - 1 && o.top < i.bottom - 1 && i.top < o.bottom - 1))) cut.push("lies on '" + n.data.trim().slice(0, 40) + "'"); }
  // The neighbours on this screen: box to box, and the last box to the button.
  const boxes = [...document.querySelectorAll("input:not([type=hidden])")].filter(seen).map(e => e.getBoundingClientRect()).concat(B).sort((a, z) => a.top - z.top);
  const next = boxes.slice(1).map((r, i) => Math.round(r.top - boxes[i].bottom)), lines = new Set(rects.map(r => Math.round(r.top))).size;
  all[0].data = was;
  return { gap: Math.round(gap * 10) / 10, cut, lines, neighbours: next };
})()`) as Promise<{ gap: number; cut: string[]; lines: number; neighbours: number[] } | null>;

/** How a sentence is written: colour and letters as the browser computes them; without a sentence, the place around the button. */
export interface Ink { color: string; size: string; weight: string; line: string }
const INK = `const ink = e => { const c = getComputedStyle(e); return { color: c.color, size: c.fontSize, weight: c.fontWeight, line: c.lineHeight }; };`;
export const ink = (page: Page, sentence: string) => page.evaluate(`(() => { ${SEEN} ${INK}
  const n = nodes().find(n => !n.parentElement.closest("button") && n.data.trim() === ${JSON.stringify(sentence)}); return n ? ink(n.parentElement) : null; })()`) as Promise<Ink | null>;
export const inkAround = (page: Page) => page.evaluate(`(() => { ${INK} return ink(window.__t455.button.parentElement); })()`) as Promise<Ink>;
/** From now on, frame by frame: every visible text with its colour. */
export const watchInks = (page: Page) => page.evaluate(`(() => { ${SEEN} const log = window.__t455.inks = []; let was = "";
  const frame = () => { requestAnimationFrame(frame); const inks = nodes().map(n => [n.data.trim(), getComputedStyle(n.parentElement).color]), now = JSON.stringify(inks); if (now !== was) { was = now; log.push({ t: Date.now(), inks }); } };
  frame(); })()`);
/** The texts that stood in one of these colours at any moment between two times. */
export async function inColour(page: Page, colours: string[], from: number, to: number) {
  const log = JSON.parse(await page.evaluate("JSON.stringify(window.__t455.inks)") as string) as { t: number; inks: [string, string][] }[];
  return [...new Set(log.filter((f, i) => f.t <= to && (log[i + 1]?.t ?? Infinity) > from).flatMap(f => f.inks.filter(([, colour]) => colours.includes(colour)).map(([word]) => word)))];
}

/** The page at rest: no finger, mouse or cursor on it. */
export async function settled(page: Page, phone: boolean) {
  await page.evaluate("document.activeElement?.blur?.()");
  if (phone) await page.touchscreen.tap(3, 840); else await page.mouse.move(2, 2);
  await sleep(700);
  return page.screenshot({ animations: "disabled", caret: "hide" });
}
/** How many pixels of two pictures a person could tell apart. */
export async function pixels(browser: Browser, a: Buffer, b: Buffer) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(`(async () => { const read = async s => { const i = new Image(); i.src = "data:image/png;base64," + s; await i.decode();
      const c = Object.assign(document.createElement("canvas"), { width: i.width, height: i.height }).getContext("2d"); c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height); };
      const a = await read("${a.toString("base64")}"), b = await read("${b.toString("base64")}"); if (a.width !== b.width || a.height !== b.height) return -1;
      let n = 0; for (let i = 0; i < a.data.length; i += 4) if ([0, 1, 2].some(k => Math.abs(a.data[i + k] - b.data[i + k]) > 16)) n++; return n; })()`) as number;
  } finally { await page.close(); }
}
