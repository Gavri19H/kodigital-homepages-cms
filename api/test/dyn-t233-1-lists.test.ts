// T233.1: Offers, Sections, Funnels, Auction and Product offers open alike: one loop over the table LISTS.
// Each case makes its own stage. Pick with -t "row 1 offers 1280" (keys: funnels offers sections auction products).
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { DATES_ROOM, LISTS, drawn, labelsAndCards, n, opened, outline, paint, see, until, urlOf, world, type Any, type List } from "./helpers/dyn-t233-page";

type Page = Parameters<typeof see>[0];
const note = (file: string, line: string) => { const dir = process.env.DESIGN_PICS; if (!dir) return; mkdirSync(dir, { recursive: true }); const at = join(dir, file); if (!existsSync(at) || !readFileSync(at, "utf8").includes(line)) appendFileSync(at, line + "\n"); };

/** One fault for each row, planted where the row was right: the row must see it. */
const FAULT: Record<1 | 2 | 3, [string, (s: Any, list: List) => string]> = {
  1: ["+ New … 40 px lower", () => `document.querySelector("[data-t222-create]").style.cssText += ";position:relative !important;top:40px !important"`],
  2: ["the first card's name in red", () => `document.querySelector('[data-t233="name"]').style.setProperty("color", "rgb(255, 0, 0)", "important")`],
  3: ["bar and list at once", (s: Any, list: List) => {
    const i = list.boxes.findIndex(b => b.bar), all = list.boxes[i]!.all, html = s.boxes[i].bar.length ? `<select data-t233-fault><option>${all}</option></select>` : `<span data-t233-fault><a href="#">${all}</a> <a href="#">Another</a></span>`;
    return `if (!document.querySelector("[data-t233-fault]")) document.querySelector('[data-t233="search"]').insertAdjacentHTML("afterend", ${JSON.stringify(html)})`;
  }],
};

const read = async (p: Page, row: 1 | 2 | 3, list: List): Promise<[string[], Any]> => {
  const bad: string[] = [], s = await see(p, list);
  if (row === 2) paint(bad, s, await labelsAndCards(p), list); else opened(bad, s, list);
  return [bad, s];
};

function row(no: 1 | 2 | 3, list: List, width: number, what: string, page = 1) {
  it(`T233.1 row ${no} ${list.key} ${width}${page > 1 ? " page " + page : ""}: ${what}`, async () => {
    const w = await world(width, list, undefined, no === 1), file = `LOOP-${list.key}.md`;
    let bad: string[];
    try {
      const { p } = w;
      if (page > 1) {
        const first = (await see(p, list)).names;
        await p.goto(`${urlOf(list)}?page=${page}`); await until(p, list, `page ${page} of ${list.tab}`, s => s.names.length && s.names.join() !== first.join());
      }
      const [found, s] = await read(p, no, list); bad = found;
      const boxes = s.boxes.map((b: Any) => `${b.name} ${b.bar.length ? "bar " + b.bar.map((x: Any) => x.text).join("/") : b.list ? "list" : "missing"} ${n(drawn(b)?.w ?? 0)}`).join(", ");
      note(file, `row ${no} | ${width}${page > 1 ? ", page " + page : ""} | inside ROW ${n(s.inner?.w ?? 0)}, FROM ${list.from}, dates from ${list.dates ? list.from + DATES_ROOM : "-"} | search ${n(s.search?.w ?? 0)}, ${boxes}, dates ${n(s.dates?.w ?? 0)} | ${s.count?.text}, ${s.cards.length} cards, first ${s.names[0]} | ${bad.length ? "RED " + bad.length : "right"}`);
      if (no === 1 && process.env.DESIGN_PICS) { await p.screenshot({ path: join(process.env.DESIGN_PICS, `loop-${list.key}-${width}.png`) }); if (width === 1280) note(file, await outline(p)); }
      if (no === 2) note(file, "LABELS " + [...new Set((await labelsAndCards(p)).marks.map((m: Any) => `${m.text} ${m.colour} on ${m.over}`))].join("; ") + "\nBUTTONS " + [...new Set(s.buttons.map((b: Any) => b.text))].join("; ") + "\nPAINTED HEADS " + s.painted.join("; "));
      if (!bad.length) {
        const [name, put] = FAULT[no]; let red: string | undefined;
        for (let i = 0; i < 3 && !red; i++) { await p.evaluate(put(s, list)); red = (await read(p, no, list))[0][0]; }
        if (red) note("BROKEN.md", `T233.1 row ${no} | ${list.key} ${width}${page > 1 ? " page " + page : ""}: ${name} | red: ${red}`); else bad.push(`row ${no} didn't notice the planted fault: ${name}`);
      }
    } finally { await w.close(); }
    expect(bad, bad.join("\n")).toEqual([]);
  });
}

for (const list of LISTS) {
  for (const width of [1280, 390]) {
    row(1, list, width, "tabs, title row and filters in their rows (S0:OTHER-LISTS-DESIGN)");
    row(2, list, width, "fonts, colours, corners and insides of what is painted (S0:OTHER-LISTS-DESIGN)");
    if (list.key === "sections") row(2, list, width, "the same on the fourth page (S0:OTHER-LISTS-DESIGN)", 4);
  }
  for (const width of [1200, 1024, 900, 800, 760, 700, 600, 500]) row(3, list, width, "bars from FROM on, else lists; the dates beside or below (S0:FUNNEL-LIST-BETWEEN)");
}
