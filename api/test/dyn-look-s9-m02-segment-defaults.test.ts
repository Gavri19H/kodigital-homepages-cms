import { expect, it } from "vitest";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { applyPartLooksToNodes } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { lookIssues } from "../src/public/leadgen/dynamic/r6-m02/routes";

it("preserves local bars and scale presentations and gives unset parts the funnel mode and geometry", async () => {
  const funnel = { count: 12, gap_px: 3, corner_px: 2 };
  const local = { count: 7, gap_px: 1.5, corner_px: 0 };
  for (const { entry, kind, mode, key } of [
    { entry: "part-bars-chart", kind: "bars", mode: "look", key: "segments" },
    { entry: "part-scale", kind: "scale", mode: "track", key: "blocks" },
  ] as const) {
    function visual(settings: object = {}) {
      const props = defaultVisualProps(kind);
      return { type: "Visual", props: { ...props, [kind]: { ...props[kind], ...settings } } };
    }
    const modePath = `props.${kind}.${mode}`;
    const geometryPath = `props.${kind}.${key}`;
    const modeOnly = visual({ [mode]: key });
    const geometryOnly = visual({ [key]: local });
    const complete = visual({ [mode]: key, [key]: local });
    const inherited = visual({ [mode]: key, [key]: funnel });

    // The editor saves the whole geometry. A valid look can also address its count and sizes individually.
    for (const { look, keep } of [
      { look: { [modePath]: key, [geometryPath]: funnel }, keep: [modeOnly, geometryOnly, complete] },
      { look: {
        [modePath]: key, [`${geometryPath}.count`]: funnel.count,
        [`${geometryPath}.gap_px`]: funnel.gap_px, [`${geometryPath}.corner_px`]: funnel.corner_px,
      }, keep: [complete] },
    ]) {
      expect(await lookIssues(entry, look), entry).toEqual([]);
      const nodes = [...keep, visual()];
      const looks = { [entry]: look };
      const before = JSON.stringify({ nodes, looks });
      expect.soft(applyPartLooksToNodes(nodes, looks), entry).toStrictEqual([...keep, inherited]);
      expect(JSON.stringify({ nodes, looks }), entry).toBe(before);
    }
  }
});
