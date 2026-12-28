// T355.2: every choice of Logo from the press in Templates to the visitor's page. Templates has no Undo, Redo or Reset: back is the first choice, or the number emptied.
import { describe, expect, it } from "vitest";
import { inWorld } from "./helpers/dyn-t127-page";
import { LAWS, SETTINGS, prove } from "./helpers/dyn-t355-2";
const ROWS = [["T355.2-7 Logo size", "size", ["Small", "Large", "Medium"]], ["T355.2-8 Phone size", "phone", ["Small", "Medium", "Large", "Same"]], ["T355.2-9 Alignment", "align", ["Left", "Right", "Centre"]], ["T355.2-10 Row height", "row", ["40", "120", "200"]]] as const;
for (const [name, key, choices] of ROWS) describe(name, () => { for (const width of [390, 1280]) it(`${name} ${width}: each choice drawn, stored once, the same after a reload, and back`, { timeout: 200_000 }, () => inWorld(width, {}, async w => {
  const log: string[] = [], out = await prove(w, width, SETTINGS[key], [...choices], LAWS[key]!, log); if (process.env.T355_LOOK || out.length) console.log(`${name} ${width}\n${log.join("\n")}\nWRONG ${out.join("\n")}`); expect(out).toEqual([]);
})); });
