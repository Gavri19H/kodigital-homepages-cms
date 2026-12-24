// Throwaway measurement, not for joining: Edge to edge with an exact desktop width, and in a question group with 2 per row.
import { expect, it } from "vitest";
import * as D from "./helpers/dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";

const OUT = process.env.EDGE_OUT ?? "edge-out";
const read = ({ css }: { css: string }) => {
  const doc = (globalThis as any).document, st = doc.createElement("style");
  st.id = "edge-trial"; st.textContent = css; doc.getElementById("edge-trial")?.remove(); doc.head.appendChild(st);
  const at = (s: string) => [...doc.querySelectorAll(s)].map((e: any) => { const r = e.getBoundingClientRect(); return [String(e.className?.baseVal ?? e.className).slice(0, 28), r.left, r.right, r.top, r.bottom].map(v => typeof v === "number" ? Math.round(v) : v); }).filter((x: any[]) => x[2] - x[1] > 0);
  return { wide: doc.documentElement.scrollWidth, slot: at(".lg-frame-slot"), button: at(".lg-btn.lg-continue"), group: at(".lg-qgrid"), looks: [...doc.querySelectorAll("[data-l1-group-look]")].map((e: any) => e.getAttribute("data-l1-group-look")), q: at(".lg-qgrid .lg-qgrid-q"), label: at(".lg-qgrid .lg-label"), answers: at(".lg-qgrid :is(.lg-input,.lg-answer-group,[data-lg-choice])") };
};
function page() {
  ensureDynamicRegistered();
  const design = getFunnelDesign("default"), sheet = (role: string, v: unknown) => lookCss(LOOK_SCOPE, { [role]: v } as never, design.breakpoints, { design } as never);
  const group = (serial: number, look: string) => { const g = D.part("part-question-group", serial) as any; g.props = { ...g.props, dyn: { ...g.props?.dyn, group_look: { look } } };
    g.children = [1, 2, 3, 4].map(i => ({ ...(D.part(i < 3 ? "part-email" : "part-yes-no", serial * 10 + i) as any) })).map((n, i) => ({ ...n, question_id: `edge_${serial}_${i}`, internal_field: `edge_${serial}_${i}`, props: { ...n.props, label: `Question ${i + 1}` } })); return g; };
  const nodes: any[] = [D.part("part-headline", 1), group(3, "two_per_row"), group(5, "label_left_right"), D.part("part-button", 2)];
  return { nodes, sheet };
}
it("the page has both groups, the button and four questions each", async () => {
  const html = (await drawFourPlaces(lookFixture({ parts: page().nodes }), 390)).page;
  for (const text of ["lg-qgrid", "two_per_row", "label_left_right", "lg-continue"]) expect(html).toContain(text);
  expect(html.match(/data-question-id="edge_/g)?.length).toBeGreaterThanOrEqual(8);
});
it("measures", async () => {
  const { nodes, sheet } = page(), wrong: string[] = [];
  const YES = { "place.bleed": true }, W = { "size.width@desktop": "200px" };
  const cases: [string, string][] = [["none", ""], ["button-width", sheet("button", W)], ["button-yes-width", sheet("button", { ...YES, ...W })], ["button-yes", sheet("button", YES)],
    ["label-yes", sheet("field_label", YES)], ["input-yes", sheet("input", YES)]];
  for (const width of [390, 1280] as const) await D.onPage([D.ROOT(nodes[0].question_id)], lookFixture({ parts: nodes }), width, async page => {
    for (const dir of ["ltr", "rtl"]) {
      await page.evaluate(d => { (globalThis as any).document.documentElement.dir = d; }, dir);
      const seen: Record<string, any> = {};
      for (const [name, css] of cases) {
        const now = await page.evaluate(read, { css });
        console.log("EE", width, dir, name, JSON.stringify(now));
        seen[name] = now;
        expect(now.looks, "the page's script has put the looks on the groups").toEqual(["two_per_row", "label_left_right"]);
        if (dir === "ltr") await page.screenshot({ path: `${OUT}/edge-${width}-${name}.png`, fullPage: true });
      }
      const side = (list: any[]) => JSON.stringify(list.map(x => [x[1], x[2]]));
      if (width === 1280 && side(seen["button-yes-width"].button) !== side(seen["button-width"].button)) {
        wrong.push(`${dir}: an exact desktop width stands at ${side(seen["button-width"].button)}, with Yes at ${side(seen["button-yes-width"].button)}`);
      }
      // Narrower, "2 per row" stands in one column, so there Yes may act: only printed.
      if (width === 1280) for (const name of ["label-yes", "input-yes"]) for (const kind of ["label", "answers"]) if (side(seen[name][kind]) !== side(seen.none[kind])) {
        wrong.push(`${width} ${dir} ${name}, ${kind} of the question groups: ${side(seen.none[kind])}, with Yes ${side(seen[name][kind])}`);
      }
      for (const [name] of cases) if (seen[name].wide > width) wrong.push(`${width} ${dir} ${name}: the page is ${seen[name].wide} wide`);
    }
  });
  await D.closePages();
  expect(wrong).toEqual([]);
}, 200_000);
