// Live inputs only. A comparison run places its detailed observations beside
// P05's pictures in P05_REF_DIR. No fabricated originals or fallback pictures.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { requireNone } from "./helpers/dyn-t458-release";

type Box = { x: number; y: number; width: number; height: number };
type Move = { part: string; start: number; end: number; from: number[]; to: number[] };
type Cell = { id: string; root: string; rule: string; screen: string; remaining: boolean };
type Evidence = {
  originals: string[];
  pictures: { name: string; hash: string; originals: string[] }[];
  funnels: { id: string; screens: { id: string; button: Box | null }[]; releasedCount: number }[];
  cards: { id: string; recording: Move[]; measured: Move[]; loading: boolean }[];
  cells: Cell[];
  walk: { id: string; candidates: string[]; chosen?: string; warning?: string; cells: string[]; reported: string[] }[];
};
function read(width: number, key: keyof Evidence) {
  const dir = process.env.P05_REF_DIR;
  const name = "comparison-" + width + ".json";
  if (!dir || !existsSync(join(dir, name))) throw new Error("Read " + key + " — no " + name + " in P05_REF_DIR, expected original comparison observations");
  const data = JSON.parse(readFileSync(join(dir, name), "utf8")) as Evidence;
  if (!data[key]?.length) throw new Error("Compare " + key + " — no rows, expected complete original observations");
  return data;
}
const intersects = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
describe("piece 4", () => {
  for (const width of [390, 1280]) {
    it(`T458.3-14 S0:T105-LIVE-COUNT Continue overlap on four copies ${width}`, () => {
      const { funnels } = read(width, "funnels");
      const wrong: string[] = [];
      if (funnels.length !== 4 || new Set(funnels.map(f => f.id)).size !== 4) wrong.push(funnels.length + " copies");
      for (const { id, screens, releasedCount } of funnels) {
        if (screens.length < 2 || screens.some(s => !s.id || s.button === undefined || (s.button && !(s.button.width > 0 && s.button.height > 0)))) wrong.push(id + " missing bounds");
        const count = screens.filter(({ button }, i) => {
          const next = screens[i + 1]?.button;
          return button && next && intersects(button, next);
        }).length;
        if (count !== releasedCount) wrong.push(id + " measured " + count + " published " + releasedCount);
      }
      requireNone("Pair consecutive Continue bounds", wrong, "release note counts for four copies");
    });
    it(`T458.3-15 order:148 every picture identifies its originals ${width}`, () => {
      const { pictures, originals } = read(width, "pictures");
      const ids = new Set(originals);
      const seen = new Set(pictures.flatMap(p => p.originals));
      const wrong = pictures.filter(p => !p.name || !/^[a-f0-9]{64}$/.test(p.hash) || !p.originals?.length ||
        p.originals.some(id => !ids.has(id))).map(p => p.name);
      if (ids.size !== 86 || seen.size !== 86 || ids.has("")) wrong.push(ids.size + " originals, " + seen.size + " referenced");
      requireNone("Compare P05 pictures", wrong, "every picture traceable and all 86 originals accounted for");
    });
    it(`T458.3-16 order:198 ten cards against 17 December recording ${width}`, () => {
      const { cards } = read(width, "cards");
      const wrong: string[] = [];
      if (cards.length !== 10 || new Set(cards.map(c => c.id)).size !== 10) wrong.push(cards.length + " cards");
      for (const { id, recording, measured, loading } of cards) {
        if (!recording.length || recording.length !== measured.length) wrong.push(id + " missing movements");
        const delta = loading && measured.length && recording.length ? measured[0]!.start - recording[0]!.start : 0;
        if (loading) console.log(id, width, "absolute start NOT MEASURED (loading)");
        recording.forEach((a, i) => {
          const b = measured[i];
          const close = (x: number[], y: number[]) => x.length > 0 && x.length === y.length && x.every((n, j) => Math.abs(n - y[j]!) <= 4);
          if (!b || !a.part || a.part !== b.part || !(Math.abs(b.start - a.start - delta) <= 50) ||
            !(Math.abs(b.end - b.start - (a.end - a.start)) <= 50) || !close(a.from, b.from) || !close(a.to, b.to))
            wrong.push(id + " " + a.part + " #" + i);
        });
      }
      requireNone("Compare movement from preceding tap", wrong, "same order, duration and relative starts within 50 ms, endpoints within 4 px");
    });
    it(`T458.3-19 P01:HO-167 no unassigned original differences ${width}`, () => {
      const { cells } = read(width, "cells");
      const ids = new Set<string>();
      const wrong: string[] = [];
      for (const c of cells) {
        if (!c.id || ids.has(c.id) || !c.screen || !c.rule || !c.root || /unknown|unassigned|^\?$/i.test(c.root)) wrong.push(c.id || "missing cell");
        ids.add(c.id);
      }
      requireNone("Trace changed pixels to cells", wrong, "one known cause and source screen per cell");
    });
    it(`T458.3-20 P08:NT-17 regress all seven original clusters ${width}`, () => {
      const { cells } = read(width, "cells");
      const wrong: string[] = [];
      for (const root of ["U", "EDGE", "J", "N", "S", "G", "PANEL"]) {
        const group = cells.filter(c => c.root === root);
        if (!group.length) wrong.push(root + " missing");
        for (const c of group) if (!c.rule || !c.screen || c.rule.includes(c.screen) || c.remaining !== false) wrong.push(root + " " + c.screen);
      }
      requireNone("Replay affected screens", wrong, "shared drawing fixes and no remaining differences");
    });
    it(`T458.3-21 P08:R7-063 ambiguous or missing Walk matches warn without losing cells ${width}`, () => {
      const { walk } = read(width, "walk");
      const wrong: string[] = [];
      for (const s of walk) {
        if ((!s.chosen || s.candidates.length !== 1 || s.chosen !== s.candidates[0]) && !s.warning?.trim()) wrong.push(s.id + " silent match");
        if (!s.cells.length || [...s.cells].sort().join("\n") !== [...s.reported].sort().join("\n")) wrong.push(s.id + " lost cells");
      }
      if (!walk.some(s => !s.candidates.length) || !walk.some(s => s.candidates.length > 1)) wrong.push("unmatched or ambiguous example missing");
      requireNone("Match Walk screens", wrong, "warning on ambiguity or no match and every input cell reported");
    });
  }
});
