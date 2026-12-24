// Does the canvas, the Preview and Play draw a setting that the visitor's page draws?
//
// THE QUESTION. Not whether a place looks like the page: it never does. The four places are drawn in frames of other widths, with marks of the
// editor in them, and nearly every element differs in size, origin or language there. Asked is what the SETTING does: the page is drawn with it
// and without it, and so is the place. What changes on the page has to change there too. A difference between two places that has nothing to do
// with the setting stands on both sides and never comes up.
//
// WHAT IS NOISE, and why it is left out:
//  1. DERIVED: sizes, origins and positions the browser works out from everything else. A space or a text size moves them as well, by another
//     number in a frame of another width. The property that was set is asked, not what follows from it.
//  2. The canvas and the Preview stand still: a setting that only plays (its last picture and its styles are alike with and without it), or that
//     waits for something the visitor does, is asked of Play alone.
//  3. Elements are compared one to one. Where the place has other elements than the page (its own marks), only the whole part is asked.
import { existsSync, readFileSync } from "node:fs";

export const DERIVED = /^(::(before|after))?(-webkit-)?((min-|max-)?(width|height|inline-size|block-size)|perspective-origin|transform-origin|top|right|bottom|left|inset.*|grid-template-(columns|rows)|locale)$/;
type Css = Record<string, string>;
/** One place, drawn without the setting and with it: how many elements the part has, and the styles of the elements asked for. */
export interface Pair { count: [number, number]; css: [Css, Css][]; same: boolean }

const changed = ([before, after]: [Css, Css]) => Object.keys(after).filter(p => p !== "" && !DERIVED.test(p) && before[p] !== after[p]);
/** What the page changes and the place doesn't. [] = the place draws the setting. `css` of both: the same elements, in the same order. */
export function missingIn(page: Pair, place: Pair): string[] {
  if (page.same) return [];
  if (place.same) return ["nothing changes"];
  if (page.count[0] !== page.count[1]) return place.count[0] === place.count[1] ? ["an element does not come or go"] : [];
  if (place.count[0] !== place.count[1] || place.count[1] !== page.count[1]) return []; // 3.
  return page.css.flatMap((pair, i) => { const there = new Set(changed(place.css[i]!)); return changed(pair).filter(p => !there.has(p)).map(p => `${p} stays on ${pair[1][""] ?? "it"}`); });
}

/** Today's known ones: control → the places that don't draw it. Written from a run (scripts/dyn-look/own-places.ts), never by hand, and it may only shrink. */
export const KNOWN_FILE = new URL("../../fixtures/dyn-look-own-places.json", import.meta.url);
export const knownPlaces = (): Record<string, string[]> => existsSync(KNOWN_FILE) ? JSON.parse(readFileSync(KNOWN_FILE, "utf8")) : {};
/** `found`: what the control's results name, "canvas 390: nothing changes". Red: a place that isn't on the list, and one on it that draws now. */
export function placeFaults(control: string, found: readonly string[], known: Record<string, string[]>): string[] {
  const placeOf = (f: string) => f.split(":")[0]!, list = known[control] ?? [], now = new Set(found.map(placeOf));
  return [...[...now].filter(p => !list.includes(p)).map(p => `${p} does not draw what the page draws: ${found.filter(f => placeOf(f) === p).map(f => f.slice(p.length + 2)).slice(0, 4).join("; ")}`),
    ...list.filter(p => !now.has(p)).map(p => `${p} draws it now: take it off fixtures/dyn-look-own-places.json`)];
}
