// T355.2: the width of Progress from the press in Templates to the visitor's page.
import { describe, expect, it } from "vitest";
import { enter, inWorld, reads, save, stored } from "./helpers/dyn-t127-page";
import { LAWS, SETTINGS, control, look, prove, same, use, visit } from "./helpers/dyn-t355-2";
const ROWS = [["T355.2-12 T355.2-13 Progress Width", "width", ["Full width", "Content width"]], ["T355.2-12 T355.2-13 Progress Desktop width", "desktop", ["300", "450"]]] as const;
for (const [name, key, choices] of ROWS) describe(name, () => { for (const width of [390, 1280]) it(`${name} ${width}: each choice drawn, stored once, the same after a reload, and back`, { timeout: 200_000 }, () => inWorld(width, {}, async w => {
  const log: string[] = [], out = await prove(w, width, SETTINGS[key], [...choices], LAWS[key]!, log); if (process.env.T355_LOOK || out.length) console.log(`${name} ${width}\n${log.join("\n")}\nWRONG ${out.join("\n")}`); expect(out).toEqual([]);
})); });
for (const width of [390, 1280]) it(`T355.2-12 T355.2-13 number emptied ${width}: a number typed for desktop is gone when a Width is picked`, { timeout: 200_000 }, () => inWorld(width, {}, async w => {
  const out: string[] = []; for (const v of ["Full width", "Content width"]) {
    await use(w, await control(w, SETTINGS.desktop), "300"); await save(w); if (!Object.entries(stored(w)).some(([k, x]) => /width/.test(k) && /^"?300(px)?"?$/.test(x))) out.push(v + ": 300 isn't stored"); await use(w, await control(w, SETTINGS.width), v);
    const box = reads(await control(w, SETTINGS.desktop)); if (box) out.push(`${v}: the box still says ${box}`); const P = await look(w, width); await save(w); if (Object.entries(stored(w)).some(([k, x]) => /width/.test(k) && /^"?300(px)?"?$/.test(x))) out.push(v + ": 300 is still stored");
    await enter(w); const c = reads(await control(w, SETTINGS.width)); if (c !== v) out.push(`${v}: after a reload the panel says ${c}`); const V = await visit(w, width); out.push(...same(P, V).map(x => v + ": " + x)); if (width > 800 && Math.abs(V.bar![2] - 300) < 61) out.push(`${v}: the bar is still ${V.bar![2]} px`);
  }
  if (out.length) console.log("WRONG " + out.join("\n")); expect(out).toEqual([]);
}));
