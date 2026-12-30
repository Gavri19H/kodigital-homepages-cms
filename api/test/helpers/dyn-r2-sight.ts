// The four finds on release 2: which sentences a person sees now, where they stand, and the faults planted in the loaded page.
// Made for what no proven piece does: a sentence that may run over several elements, counted and measured in the same look.
import type { Page } from "playwright";

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Sight { seen: { text: string; box: Box }[]; not: { text: string; why: string }[]; near: Box | null }
export const WIDTHS = [["390px", 390], ["1280px", 1280]] as const;
/** The very words, whatever breaks the line between them. */
export const exactly = (words: string) => new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));

/** A judge says "" when all is right, else what it saw; asked again until it is right or the time is over. */
export async function until(judge: () => Promise<string>, ms = 10_000): Promise<string> {
  let saw = await judge();
  for (const end = Date.now() + ms; saw && Date.now() < end;) { await new Promise(r => setTimeout(r, 100)); saw = await judge(); }
  return saw;
}

/** Every place where `words` are drawn. `bring` scrolls the first one into view, as a reader does; without it nothing is scrolled. */
export const sight = (p: Page, words: RegExp, o: { near?: string; bring?: boolean } = {}): Promise<Sight> => p.evaluate(([source, near, bring]) => {
  const w = globalThis as any, d = w.document, walker = d.createTreeWalker(d.body, 4), nodes: { node: any; at: number }[] = [];
  let all = ""; for (let n; (n = walker.nextNode());) { if (n.parentElement.closest("script, style, option, textarea, noscript, template")) continue; nodes.push({ node: n, at: all.length }); all += n.data; }
  const place = (i: number) => { const k = nodes.findLast((x: any) => x.at <= i)!; return { node: k.node, offset: i - k.at }; };
  const seen: any[] = [], not: any[] = [], hits = [...all.matchAll(new RegExp(source as string, "g"))];
  hits.forEach((hit, i) => {
    const a = place(hit.index!), b = place(hit.index! + hit[0].length - 1), text = hit[0].replace(/\s+/g, " "), up = a.node.parentElement, range = d.createRange();
    range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset + 1);
    if (!up.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return not.push({ text, why: "not drawn" });
    if (bring && !i) up.scrollIntoView({ block: "center", behavior: "instant" });
    const rects = [...range.getClientRects()].filter((r: any) => r.width > 0 && r.height > 0) as any[];
    if (!rects.length) return not.push({ text, why: "no place on the page" });
    const box = { left: Math.min(...rects.map(r => r.left)), top: Math.min(...rects.map(r => r.top)), right: Math.max(...rects.map(r => r.right)), bottom: Math.max(...rects.map(r => r.bottom)) };
    let left = 0, top = 0, right = w.innerWidth, bottom = w.innerHeight;
    for (let e = up; e && e !== d.body && e !== d.documentElement; e = e.parentElement) {
      const c = w.getComputedStyle(e), v = e.getBoundingClientRect(); if (c.display === "contents" || c.display === "inline") continue;
      if (c.overflowX !== "visible") { left = Math.max(left, v.left); right = Math.min(right, v.right); }
      if (c.overflowY !== "visible") { top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom); }
      if (c.position === "fixed") break;
    }
    if (box.left < left - 1 || box.top < top - 1 || box.right > right + 1 || box.bottom > bottom + 1) return not.push({ text, why: "cut: " + JSON.stringify({ box, room: { left, top, right, bottom } }) });
    for (const r of rects) { const on = d.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!on || !on.contains(up) && !up.contains(on) && !range.intersectsNode(on)) return not.push({ text, why: "covered by " + (on?.outerHTML.slice(0, 100) ?? "nothing") }); }
    seen.push({ text, box });
  });
  const by = near ? [...d.querySelectorAll(near)].find((e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) as any : null, r = by?.getBoundingClientRect();
  return { seen, not, near: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null };
}, [words.source, o.near ?? "", !!o.bring] as const) as Promise<Sight>;

/** "" when the words stand in sight exactly once. */
export async function once(p: Page, words: RegExp, bring = false): Promise<string> {
  const got = await sight(p, words, { bring });
  return got.seen.length === 1 ? "" : `in sight ${got.seen.length} times, wanted once: ${words.source} ${JSON.stringify(got)}`;
}

/** Plants a fault where the words stand: takes them away, or puts another word in the place of their last one. */
export const spoil = (p: Page, words: RegExp, fault: "hidden" | "one word") => p.evaluate(([source, fault]) => {
  const d = (globalThis as any).document, re = new RegExp(source!), own = [...d.querySelectorAll("body *")].filter((e: any) => !/^(SCRIPT|STYLE|OPTION|TEXTAREA)$/.test(e.tagName)
    && re.test(e.textContent) && ![...e.children].some((c: any) => re.test(c.textContent)) && e.checkVisibility()) as any[];
  if (!own.length) throw new Error("no place for the planted fault");
  for (const e of own) if (fault === "hidden") e.style.setProperty("display", "none", "important"); else e.textContent = e.textContent.replace(re, (all: string) => all.replace(/\w+(?=\W*$)/, "otherwise"));
}, [words.source, fault] as const);
/** Plants a line of its own over the page. */
export const leave = (p: Page, words: string) => p.evaluate(words => {
  const d = (globalThis as any).document, e = d.createElement("div"); e.textContent = words;
  e.style.cssText = "position:fixed;left:0;top:0;width:360px;background:#fff;z-index:2147483647"; (d.querySelector("dialog[open]") ?? d.body).append(e);
}, words);
