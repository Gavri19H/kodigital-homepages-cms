import type { Page } from "playwright";
import { look, where } from "./dyn-t253";
import { AT_TOP, KEY, SENTENCE } from "./dyn-t271";

const N = JSON.stringify;
// T303 repair 1: display:contents can separate a painted status from its painted ancestors.
// Check all descendants, so the header never counts as a second occurrence.
/* ---------- the sentence ---------- */
export interface Said { words: string; side: string; px: number }
/** Every place where the sentence can be read now: in the tab of Reading the reply, or outside of it (Save on top). Marked data-t271 for measuring. */
export async function sentences(p: Page): Promise<{ top: Said[]; reply: Said[] }> {
  const l = await look(p), all = await p.evaluate(`(() => { const S = ${N(SENTENCE)}, tidy = t => (t || "").replace(/\\s+/g, " ").trim(), pane = document.querySelector(${N(KEY)})?.closest("[data-insp-tab]");
    document.querySelectorAll("[data-t271]").forEach(e => e.removeAttribute("data-t271"));
    const has = e => !e.closest("script,style,template") && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && tidy(e.innerText).includes(S);
    return [...document.querySelectorAll("body *")].filter(e => has(e) && ![...e.querySelectorAll("*")].some(has)).map(e => { const place = pane && pane.contains(e) ? "reply" : "top";
      if (tidy(e.innerText) === S && place === "top" && tidy(e.parentElement.innerText) === "Could not save: " + S) e = e.parentElement;
      e.setAttribute("data-t271", place); const r = e.getBoundingClientRect(); return { place, words: tidy(e.innerText), box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }; }); })()`) as { place: "top" | "reply"; words: string; box: NonNullable<typeof l.line> }[];
  const of = (place: string) => all.filter(a => a.place === place).map(a => { const at = where({ ...l, line: a.box }, "a"); return { words: a.words, side: at.side, px: at.px }; });
  return { top: of("top"), reply: of("reply") };
}
/** What is wrong with the sentence at one place; [] = once, in its words, at Save on top or in Reading the reply. */
export async function sentenceSays(p: Page, place: "top" | "reply"): Promise<string[]> {
  const all = (await sentences(p))[place], one = all[0]; if (all.length !== 1) return [`the sentence stands ${all.length} times ${place === "top" ? "at Save on top" : "in Reading the reply"}`];
  const bad: string[] = [], want = place === "top" ? AT_TOP : SENTENCE; if (one!.words !== want) bad.push(`its words: ${one!.words}`);
  if (place === "top" && (one!.side === "elsewhere" || one!.px > 60)) bad.push(`it isn't at Save on top: ${one!.side} ${one!.px} px`);
  return bad;
}
