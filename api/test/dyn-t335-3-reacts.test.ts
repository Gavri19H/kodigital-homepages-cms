// T335.3. Picking or dragging the Height shows, on the canvas and to the visitor: Car, Yes / No, Tick box, Icon list, Sticky bar.
import { describe, expect, it } from "vitest";
import { leaveAlone, FORMS, line1, line2, line3, line4, walk } from "./helpers/dyn-t335-reacts";
const LIMIT = 190_000, WIDTHS = [390, 1280] as const;
describe.each(FORMS)("$name", f => {
  it(`T335.3 leave alone ${f.name} 390 and 1280 stored before: small, large, exact, drawn as at the start`, async () => { expect(await leaveAlone(f)).toEqual([]); }, LIMIT);
});
describe.each(FORMS)("$name", f => {
  for (const width of WIDTHS) {
    const row = (n: number, says: string) => `T335.3 line ${n} ${f.name} ${width} ${says}`;
    if (!["icon-list", "sticky-bar"].includes(f.name)) it(row(1, "each larger size is higher, the canvas as the visitor's page"), async () => { expect(line1(await walk(f), width)).toEqual([]); }, LIMIT);
    if (f.name === "icon-list") it(row(2, "no larger size is lower, Row width untouched"), async () => { expect(line2(await walk(f), width)).toEqual([]); }, LIMIT);
    it(row(3, "Custom and a drag make it higher and stay after Save"), async () => { expect(line3(await walk(f), width)).toEqual([]); }, LIMIT);
    it(row(4, "after a reload the same choice, drawn as before"), async () => { expect(line4(await walk(f), width)).toEqual([]); }, LIMIT);
  }
});
