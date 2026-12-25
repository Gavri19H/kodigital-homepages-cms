// S0, 24 December: a part with a Width of its own (Small 300 px, Medium 384, Large 480) ran past the edge of a phone. A width
// never makes a part wider than its place, but for two older ones (asLive below). Every part that has Style > Width (spec/std/M05.ts WIDTH_ENTRIES, and Yes or no), taken from
// the test funnel with all parts, one after the other on a screen; at 320, 390 and 1280; on the page, in the canvas, in
// Preview and in the drawing of another screen. Nothing may pass its place, nothing scrolls sideways; and where there is room the width stays what it is.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WIDTH_ENTRIES } from "../src/admin/leadgen/inspector/spec/std/M05";
import { next, startBoth, type Both, type Obj, type Where, type Width } from "./helpers/dyn-look-editor-page";

const PRESETS = { s: 300, m: 384, l: 480 } as const, SCREENS: readonly Width[] = [320, 390, 1280];
const PLACES: readonly Where[] = ["page", "canvas", "preview", "other screen"];
const ENTRIES = [...WIDTH_ENTRIES, "part-yes-no"], idOf = (entry: string) => "q_" + entry.replaceAll("-", "_");
const screens = (JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Obj).screens as Obj[];
/** The part as the test funnel has it, without its nudge, its place in a row and the newer options, which can put another box in its place. */
const part = (entry: string, width: string): Obj => {
  const { layout: _layout, look: _look, internal_field, ...node } = structuredClone(screens.find(s => s.entry === entry)!.section.content_json.components[1]) as Obj;
  if (node.props) delete node.props.dyn;
  return { ...node, question_id: idOf(entry), ...(internal_field && { internal_field: idOf(entry) + "_value" }), design_overrides: { size: { width } } };
};
/** How far each part, or anything drawn in it, passes the place the screen gives its parts; and how far the screen scrolls sideways. */
const read = (ids: string[]) => {
  const w = globalThis as any, d = w.document, shown = (e: any) => e.getClientRects().length > 0;
  const of = (id: string) => ([...d.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)] as any[]).find(shown);
  const parts = ids.map(of), end = of("q_next");
  if (!end || !parts.some(Boolean)) return null;
  let place = end;
  while (place && !parts.every(p => !p || place.contains(p))) place = place.parentElement;
  const css = w.getComputedStyle(place), box = place.getBoundingClientRect(), left = box.left + parseFloat(css.paddingLeft), right = box.right - parseFloat(css.paddingRight);
  const cut = (e: any, top: any) => { for (let p = e.parentElement; p && p !== top.parentElement; p = p.parentElement) if (w.getComputedStyle(p).overflowX !== "visible") return true; return false; };
  const seen: Record<string, { out: number; what: string; widths: number[] } | null> = {};
  ids.forEach((id, i) => {
    const root = parts[i];
    if (!root) { seen[id] = null; return; }
    let out = 0, what = "";
    const widths = new Set<number>();
    for (const e of [root, ...root.querySelectorAll("*")]) {
      // Meant to stick out: the editor's x on an answer, and the slider's track, half a handle on each side.
      if (e.matches(".studio-choice-x,.lg-range-input")) continue;
      const r = e.getBoundingClientRect();
      if (!shown(e) || r.width < 2 || r.height < 2 || cut(e, root)) continue;
      widths.add(Math.round(r.width));
      const past = Math.round(Math.max(r.right - right, left - r.left));
      if (past > out) { out = past; what = `${e.tagName} ${e.getAttribute("class") ?? ""} ${Math.round(r.width)} px`; }
    }
    seen[id] = { out, what, widths: [...widths].sort((a, b) => b - a).slice(0, 6) };
  });
  return { place: Math.round(right - left), sideways: d.documentElement.scrollWidth - d.documentElement.clientWidth, seen };
};

describe("a part's own width and its place", () => {
  let both: Both;
  beforeAll(async () => { both = await startBoth(); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  describe.each(Object.entries(PRESETS))("Width %s, %s px", (preset, px) => {
    beforeAll(async () => { await both.show([...ENTRIES.map(entry => part(entry, preset)), next()]); });
    // Preview's phone is 390 px wide, never 320.
    for (const width of SCREENS) for (const where of PLACES.filter(p => p !== "preview" || width !== 320)) it(`${where}, ${width}: nothing passes its place but Small on a 320 px phone`, async () => {
      const { place, sideways, seen } = await both.measure(where, width, read, ENTRIES.map(idOf));
      // Contract X115 and X116: Medium and Large end with the place, Choice and Number with the older stored width included. Small (300 px) keeps
      // its live drawing on a 320 px phone: 1 px sideways, stored on three live screens.
      const asLive = px === 300 && px > place ? ["q_part_choice", "q_part_number"] : [];
      const past = Object.entries(seen).flatMap(([id, s]) => s && s.out > 1 ? [`${id}: ${s.out} px past, ${s.what}`] : []), gone = Object.entries(seen).flatMap(([id, s]) => s ? [] : [id]);
      console.log("B3 width", preset, where, width, JSON.stringify({ place, sideways, past, gone, without: place >= px ? Object.entries(seen).flatMap(([id, s]) => s && !s.widths.some(v => Math.abs(v - px) <= 1) ? [`${id} ${s.widths.join("/")}`] : []) : "no room" }));
      expect(gone, "every part is drawn, or this case says nothing").toEqual([]);
      expect.soft(past.map(line => line.split(":")[0]).sort()).toEqual(asLive);
      // The editor's canvas is 390 or 1280 wide, never 320: there only its own marks scroll it (55 px on Linux), no part passes its place.
      if (!asLive.length && !(where === "canvas" && width === 320)) expect.soft(sideways).toBeLessThanOrEqual(0);
    }, 120_000);
  });
});
