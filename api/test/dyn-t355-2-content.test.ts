// T355.2: the content width from the press in Templates to the visitor's page.
import { describe, expect, it } from "vitest";
import { inWorld } from "./helpers/dyn-t127-page";
import { LAWS, SETTINGS, prove } from "./helpers/dyn-t355-2";
const ROWS = [["T355.2-11 Content width", "content", ["320", "500", "700"]]] as const;
for (const [name, key, choices] of ROWS) describe(name, () => { for (const width of [390, 1280]) it(`${name} ${width}: each choice drawn, stored once, the same after a reload, and back`, { timeout: 200_000 }, () => inWorld(width, {}, async w => {
  const log: string[] = [], out = await prove(w, width, SETTINGS[key], [...choices], LAWS[key]!, log); if (process.env.T355_LOOK || out.length) console.log(`${name} ${width}\n${log.join("\n")}\nWRONG ${out.join("\n")}`); expect(out).toEqual([]);
})); });
