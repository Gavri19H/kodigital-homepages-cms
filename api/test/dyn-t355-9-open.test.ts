// OPEN, handed back to S0, red until the product changes. T355.2-7, two rows, red on the start version (44786ac7a): a logo size stored in both forms at once, and a size of the version's own; they stand here unchanged, apart from the rows of dyn-t355-2-before, so that those can be green.
// BRAND-NAME-LONG, one row: a brand name of 75 characters is cut with "…" in the header, in the preview and on the visitor's page; dyn-t355-2-design has the longest name that still fits.
import { describe, expect, it } from "vitest";
import { enter, go, inWorld, openFolds, pick, put, reads, save, scan, type World } from "./helpers/dyn-t127-page";
import { DRAWN } from "./helpers/dyn-t355-1";
import { SETTINGS, control, frameOf, look, use, visit, type Seen } from "./helpers/dyn-t355-2";
const LONG = "Which of these many and very different plans would suit your household best";
type Obj = Record<string, any>; type Key = keyof typeof SETTINGS;
const deep = (a: Obj, b: Obj): Obj => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === "object" ? deep(o[k] ?? {}, v) : v; return o; };
const HIGH: Record<string, number> = { Small: 24, Medium: 32, Large: 44 }; // measured on the page for each choice
const FORMS: [string, Key, Obj | null, Obj | null, Obj | null, string, string][] = [
  ["T355.2-7 header.logo_size", "size", { header: { logo_size: "l" } }, null, null, "Large", "Small"], ["T355.2-7 the look", "size", null, { header_logo: { "place.variant": "small" } }, null, "Small", "Large"], ["T355.2-7 both, the look wins", "size", { header: { logo_size: "l" } }, { header_logo: { "place.variant": "small" } }, null, "Small", "Large"], ["T355.2-7 the version's own", "size", null, null, { header: { logo_size: "l" } }, "Large", "Small"],
  ["T355.2-8 mobile.logo_size", "phone", { mobile: { logo_size: "s" } }, null, null, "Small", "Large"], ["T355.2-8 the look", "phone", null, { header_logo: { "place.variant@phone": "large" } }, null, "Large", "Small"],
  ["T355.2-9 header.logo_align", "align", { header: { logo_align: "right" } }, null, null, "Right", "Left"], ["T355.2-9 the look", "align", null, { header_row: { "place.content_align": "left" } }, null, "Left", "Right"],
  ["T355.2-10 header.row_height_px", "row", { header: { row_height_px: 120 } }, null, null, "120", "90"], ["T355.2-10 the look", "row", null, { header_row: { "size.row_height": 140 } }, null, "140", "90"],
  ["T355.2-11 section_slot.max_width_px", "content", { section_slot: { max_width_px: 500 } }, null, null, "500", "640"],
  ["T355.2-12 T355.2-13 progress.width", "width", { progress: { width: "full" } }, null, null, "Full width", "Content width"], ["T355.2-12 T355.2-13 the look", "width", null, { progress_row: { "size.row_width": "full" } }, null, "Full width", "Content width"],
];
const drawn = (k: Key, v: string, s: Seen, width: number): string => { const l = s.logo ?? [0, 0, 0, 0], mid = l[0] + l[2] / 2 - width / 2;
  if (k === "size" || k === "phone") return Math.abs(l[3] - HIGH[k === "phone" && width > 800 ? "Medium" : v]!) > 1 ? `the logo is ${l[3]} px high` : ""; if (k === "align") return (v === "Left" ? mid < -30 : v === "Right" ? mid > 30 : Math.abs(mid) < 2) ? "" : "the logo stands at " + l;
  if (k === "row") return Math.abs((s.header?.[3] ?? 0) - Number(v)) > 1 ? `the header is ${s.header?.[3]} px high` : ""; if (k === "content") return width > 800 && Math.abs((s.slot?.[2] ?? 0) - Number(v)) > 1.5 ? `the questions are ${s.slot?.[2]} px wide` : ""; return ((s.bar?.[2] ?? 0) > width * 0.9) === (v === "Full width") || width < 800 && v !== "Full width" && (s.bar?.[2] ?? 0) < width - 20 ? "" : `the bar is ${s.bar}`; };
function put_(w: World, was: { frame: Obj; theme: Obj }, f: Obj | null, l: Obj | null, v: Obj | null) { const db = w.kit.database; db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?").run(JSON.stringify(deep(was.frame, f ?? {})), JSON.stringify(deep(was.theme ?? {}, l ? { looks: l } : {})), w.funnel); db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = ? WHERE public_id = ?").run(v && JSON.stringify(v), w.variant); }
for (const width of [390, 1280]) describe(width + "px", () => {
  it(`T355.2 BRAND-NAME-LONG ${width}: a brand name of ${LONG.length} characters is drawn whole, in the preview and on the visitor's page`, { timeout: 120_000 }, () => inWorld(width, {}, async w => {
    await go(w, "Layout Logo"); await openFolds(w.page); const named = async (n: string) => { const c = (await scan(w.page)).find(c => c.name === n); if (!c) throw new Error("no " + n); return c; };
    await pick(w, await named("Brand name"), /^Show$/); await openFolds(w.page); await put(w, await named("Own brand name"), LONG); await save(w);
    const out: string[] = [], eye = async (who: string, f: { evaluate(x: string): Promise<unknown> }) => { if (!(await f.evaluate(`document.querySelector(".lg-frame-header .lg-frame-brand-name")?.textContent.trim() === ${JSON.stringify(LONG)}`))) out.push(who + ": the brand name isn't there"); out.push(...(await f.evaluate(DRAWN) as string[]).map(x => who + ": " + x)); };
    await look(w, width); await eye("preview", await frameOf(w)); await visit(w, width, p => eye("visitor", p));
    if (out.length) console.log(`brand name ${width} WRONG ${out.join("\n")}`); expect(out).toEqual([]);
  }));
  for (const [title, sets] of [["T355.2-7 with both forms at once", ["both"]], ["T355.2-7 with a size of the version's own", ["version"]]] as const) it(`T355.2 saved before ${width}: ${title}: named as drawn, and a new choice replaces it`, { timeout: 270_000 }, () => inWorld(width, {}, async w => {
    const out: string[] = [], was = w.row() as { frame: Obj; theme: Obj };
    // Forms that don't touch each other stand in one funnel: first the frame's, then the looks, then both at once, then the version's own.
    for (const [set, of] of Object.entries({ frame: FORMS.filter(x => x[2] && !x[3]), looks: FORMS.filter(x => x[3] && !x[2]), both: FORMS.filter(x => x[2] && x[3]), version: FORMS.filter(x => x[4]) }).filter(([n]) => (sets as readonly string[]).includes(n))) try {
      const all = (i: 2 | 3 | 4) => of.some(x => x[i]) ? of.reduce<Obj>((a, x) => deep(a, x[i] ?? {}), {}) : null; put_(w, was, all(2), all(3), all(4)); await enter(w);
      for (const step of ["old", "next"] as const) {
        if (step === "next") { for (const [, k, , , , , next] of of) await use(w, await control(w, SETTINGS[k]), next); await save(w); await enter(w); }
        for (const [name, k, , , , old, next] of of) { const c = reads(await control(w, SETTINGS[k])), want = step === "old" ? old : next; if (c !== want) out.push(`${name}, ${step}: the panel says ${c || "nothing"} instead of ${want}`); }
        const V = await visit(w, width); for (const [name, k, , , , old, next] of of) { if ((k === "size" && width < 800 || k === "phone" && width > 800) && of.some(x => x[1] === (k === "size" ? "phone" : "size"))) continue; /* at 390 the phone's own size is drawn, at 1280 Logo size */ const x = drawn(k, step === "old" ? old : next, V, width); if (x) out.push(`${name}, ${step}: ${x}`); }
      }
    } catch (e) { out.push(`${set}: ${(e as Error).message.split("\n")[0]!.slice(0, 300)}`); }
    if (out.length) console.log(`before ${width} WRONG ${out.join("\n")}`); expect(out).toEqual([]);
  }));
});
