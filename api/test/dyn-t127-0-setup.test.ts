// T127, the set-up alone: every element, the first panel and the groups of Settings really stand there, at both widths, with a picture each.
import { describe, expect, it } from "vitest";
import { picture } from "./helpers/cms-design";
import { LAYOUT, SETTINGS, SLOW, go, inWorld, scan, walk } from "./helpers/dyn-t127-page";
for (const width of [1280, 390]) describe(`${width}px`, () => {
  it(`set-up ${width}`, SLOW, () => inWorld(width, {}, async (w, page) => { const seen: string[] = [];
    for (const p of [...LAYOUT, ...SETTINGS]) { const there = await go(w, p); seen.push(`${p}: ${there ? (await scan(page)).length : "not there"}`); if (/Background$|Logo$|Header$/.test(p)) await picture(page, "setup-" + p.toLowerCase().replace(/[^a-z]+/g, "-")); }
    process.stdout.write("[places] " + seen.join(" | ") + "\n"); expect(seen.filter(s => /: 0$/.test(s))).toEqual([]);
  }));
});
/** Only on the version before: what each place stores, as the list of dyn-t127-page.ts was made. */
if (process.env.HAND_PICTURES) describe("walk", () => { for (const p of [...LAYOUT, ...SETTINGS]) it(`walk ${p}`, SLOW, () => inWorld(1280, {}, async w => { const f = await walk(w, p); process.stdout.write(`[walk] ${p}\n` + f.map(x => { const v = Object.entries(x.paths), m = Math.max(0, ...v.map(([, y]) => y.length)); return `[w] ${x.open ? "o" : "f"} ${x.kind} | ${x.name.slice(0, 32)} | ${x.opts.length || ""} | ${v.filter(([, y]) => y.length === m).slice(0, 3).map(([k, y]) => k + "=" + y.length).join(" ")} ${x.refused ? "R:" + x.refused.slice(0, 150) : ""} ${x.error ? "E:" + x.error.slice(0, 70) : ""}`; }).join("\n") + "\n"); expect(f.length).toBeGreaterThan(0); })); });
