// T127, the set-up alone: the elements, the first panel and the groups of Settings really stand there, at both widths, with a picture each.
import { describe, expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { picture } from "./helpers/cms-design";
import { LAYOUT, SETTINGS, SLOW, go, inWorld, js, openFolds, scan, walk } from "./helpers/dyn-t127-page";
for (const width of [1280, 390]) describe(`${width}px`, () => {
  it(`set-up ${width}`, SLOW, () => inWorld(width, {}, async (w, page) => { const seen: string[] = [];
    for (const [i, p] of [...LAYOUT, ...SETTINGS].entries()) { const there = await go(w, p), all = there ? await scan(page) : []; seen.push(`${p}: ${there ? all.length : "not there"}`); await picture(page, "setup-" + p.toLowerCase().replace(/[^a-z]+/g, "-")); await openFolds(page); if (width === 1280 && process.env.DESIGN_PICS) { mkdirSync(process.env.DESIGN_PICS, { recursive: true }); writeFileSync(`${process.env.DESIGN_PICS}/dom-${i}.html`, await js<string>(page, "T127.root()?.outerHTML ?? ''")); } }
    process.stdout.write("[places] " + seen.join(" | ") + "\n"); expect(seen.filter(s => /: 0$/.test(s))).toEqual([]);
  }));
});
describe("walk", () => { for (const p of [...LAYOUT, ...SETTINGS]) it(`walk ${p}`, SLOW, () => inWorld(1280, {}, async w => { const f = await walk(w, p); process.stdout.write(`[walk] ${p}: ${f.length} controls, ${f.filter(x => Object.keys(x.paths).length).length} store\n`); expect(f.length).toBeGreaterThan(0); })); });
