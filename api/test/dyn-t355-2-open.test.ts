// T355.2, the first run: every control the page names is found at both widths (Logo, Background, Progress).
import { describe, expect, it } from "vitest";
import { find, inWorld } from "./helpers/dyn-t127-page";
import { SETTINGS, control } from "./helpers/dyn-t355-2";
const NAMED: [string, RegExp, RegExp, string[]][] = [
  ["Layout Logo", /^Logo size$/, /choice|list/, ["Small", "Medium", "Large"]], ["Layout Logo", /^Phone size$/, /choice|list/, ["Same", "Small", "Medium", "Large"]], ["Layout Logo", /^Alignment$/, /choice|list/, ["Left", "Centre", "Right"]], ["Layout Logo", /^Row height$/, /number/, []],
  ["Layout Background", /^Content width$/, /number/, []], ];
];
for (const width of [390, 1280]) describe(width + "px", () => it("T355.2 opens: every control of Logo, Background and Progress", { timeout: 200_000 }, () => inWorld(width, {}, async w => {
  const out: string[] = []; for (const [at, name, kind, opts] of NAMED) { const c = await find(w, [at], name, kind).catch(e => { out.push((e as Error).message); return null; }); if (c && JSON.stringify(c.opts) !== JSON.stringify(opts)) out.push(`${at} ${name}: ${c.opts.join("/")}`); }
  for (const [name, s, opts] of [["Width", SETTINGS.width, "Content width/Full width"], ["Desktop width", SETTINGS.desktop, ""]] as const) { const c = await control(w, s).catch(e => { out.push((e as Error).message); return null; }); if (c && c.opts.join("/") !== opts) out.push(`Progress ${name}: ${c.opts.join("/")}`); }
  expect(out).toEqual([]);
})));
