import { expect, it } from "vitest";
import { js, world, type Obj } from "./helpers/dyn-t226-page";
import { picture, visitor } from "./helpers/t41-stage";

it("T317 columns", { timeout: 600000 }, async () => {
  const w = await world(["part-grid"]);
  try {
    const one = w.parts.get("part-grid")!, db = w.s.db as any;
    const rows = (db.prepare("SELECT public_id, content_json FROM leadgen_sections").all() as Obj[]).filter(r => r.content_json.includes(`"${one.q}"`));
    expect(rows.length).toBe(1);
    const tile = (id: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: "Tile" } });
    const got: Obj = {};
    for (const [name, keys, sizing] of [["key", true, "equal"], ["key-auto", true, "auto"], ["none", false, "equal"]] as const) {
      const c = JSON.parse(rows[0]!.content_json), g = c.components.find((x: Obj) => x.question_id === one.q);
      g.children = Array.from({ length: 8 }, (_, i) => tile("q_t317_" + i));
      g.props = { columnsDesktop: 4, columnsMobile: 2, columnsTablet: 2, gap: "s", sizing, dyn: keys ? { tablet_columns: 3 } : {} };
      const other = { type: "GridContainer", question_id: "q_t317_other", children: Array.from({ length: 4 }, (_, i) => tile("q_t317_o" + i)),
        props: { columnsDesktop: 4, columnsMobile: 2, sizing: sizing === "auto" ? "equal" : "auto", dyn: keys ? { tablet_columns: 3 } : {} } };
      c.components.splice(c.components.indexOf(g) + 1, 0, other);
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(c), rows[0]!.public_id);
      for (const width of [390, 768, 820, 1023, 1024, 1280]) {
        const p = await visitor(w.s, one.slug, width);
        const seen = await js<Obj[]>(p, `[...document.querySelectorAll(".lg-grid-container")].map(e=>({n:getComputedStyle(e).gridTemplateColumns.split(" ").length,cols:getComputedStyle(e).gridTemplateColumns,attr:e.getAttribute("data-lg-tablet-cols"),s:e.dataset.sizing}))`);
        console.log("T317", name, width, JSON.stringify(seen));
        (got[name] ??= []).push(seen.map(x => x.n).join("/"));
        if (width === 820) await picture(p, "t317-" + name + "-820");
        await p.context().close();
      }
    }
    console.log("T317 all", JSON.stringify(got));
    expect(got.key).toEqual(["2/2", "3/3", "3/3", "3/3", "4/4", "4/4"]);
    expect(got["key-auto"]).toEqual(got.key);
    expect(got.none).toEqual(["2/2", "4/4", "4/4", "4/4", "4/4", "4/4"]);
  } finally { await w.close(); }
});
