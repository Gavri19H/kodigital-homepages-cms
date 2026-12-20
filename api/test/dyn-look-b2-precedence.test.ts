// S2-B2 (spec-fix1 R-a; draw-api §3 "part > funnel's own > saved theme"): an old field draws at its own level's
// precedence where another level stores a new key for the same role and key; in memory only, nothing added otherwise.
// Class: every part- and frame-owner look row of the map files (read at run time) × one stored value of the control
// whose forward reading is a valid look; the other level stores the same keys with another value.
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { PART_LOOK_TYPES, lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { lookAttrs } from "../src/public/leadgen/look/css";
import { validateLook } from "../src/public/leadgen/look/index";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { contentJsonWithOldLooks, frameConfigWithLooks, funnelLooksWithOldFields, nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { progressColours, stepLabelColours } from "../src/public/leadgen/dynamic/l6/progress-colours";
import { resolveFrameComposition } from "../src/public/leadgen/serve";
import { frameLookEdits, writeFrameEdits } from "../src/public/leadgen/look/write-through";
import { oldFieldOf } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import type { LookValues } from "../src/public/leadgen/look/shape";

type Obj = Record<string, unknown>;
const SAMPLES: unknown[] = [12, 20, 400, "12px", "own_123456", "brand_primary"];
const setPath = (o: Obj, path: string, v: unknown) => {
  const segs = path.split(".");
  let at = o;
  for (const k of segs.slice(0, -1)) at = (at[k] ??= {}) as Obj;
  at[segs.at(-1)!] = v;
  return o;
};
const typeOf = (entry: string) => Object.keys(PART_LOOK_TYPES).find(t => !/[?:]/.test(t) && lookEntryOf(PART_LOOK_TYPES, { type: t }) === entry);
function oneValuePreset(row: MapRow): boolean {
  if (row.look_kind !== "preset") return false;
  const options = Object.values(row.options);
  return options.length > 0 && options.every(look => isDeepStrictEqual(look, options[0]));
}
/** Use different valid looks at the two levels unless the preset defines only one. */
function twoValues(row: MapRow, type: string | undefined, scope: "part" | "funnel"): [Obj, LookValues] | undefined {
  const path = (type && row.binding.typePaths?.[type]) || row.binding.path;
  const found: [Obj, LookValues][] = [];
  const single = oneValuePreset(row);
  const options = Object.keys(row.options);
  for (const v of single ? options : [...options, ...SAMPLES]) {
    const record = setPath({ type }, path, v);
    const look = oldFieldOf(row, record)?.look;
    if (!look || !Object.keys(look).length || validateLook({ [row.role]: look }, scope).length) continue;
    if (single) return [record, look];
    found.push([record, look]);
  }
  const [a] = found;
  const b = found.find(([, l]) => a && JSON.stringify(l) !== JSON.stringify(a[1]));
  return a && b ? [a[0], b[1]] : undefined;
}

const partRows = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "part" && r.binding.path);
const frameRows = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "frame" && r.binding.path);

describe("S2-B2 draw precedence: an old field draws at its level where another level stores the key", () => {
  it("the class is not empty", () => {
    console.log(`b2_part_rows=${partRows.length} b2_frame_rows=${frameRows.length}`);
    expect(partRows.length + frameRows.length).toBeGreaterThan(0);
  });

  for (const row of partRows) {
    it(`part ${row.control}${oneValuePreset(row) ? " (one preset value: stored and drawn unchanged)" : ""}`, () => {
      const type = typeOf(row.entry);
      const pair = twoValues(row, type, "part");
      expect(pair, `two valid stored values of ${row.control}`).toBeDefined();
      const [record, other] = pair!;
      const node = { ...record, question_id: "q1" };
      const mine = oldFieldOf(row, node)!.look;
      const nodes = [node];
      // No other level stores a key: the same nodes (bytes unchanged).
      expect(nodesWithOldLooks(nodes, {})).toBe(nodes);
      expect(nodesWithOldLooks(nodes, { saved: { unrelated_role: { "box.radius": "4px" } } })).toBe(nodes);
      for (const levels of [{ saved: { [row.role]: other } }, { funnel: { [row.role]: other } }]) {
        const [drawn] = nodesWithOldLooks(nodes, levels) as Obj[];
        expect(drawn).not.toBe(node);
        const look = (drawn!.look as Record<string, Obj>)[row.role]!;
        for (const key of Object.keys(other)) if (key in mine) expect(look[key]).toEqual(mine[key]);
        for (const key of Object.keys(look)) expect(key in other).toBe(true);
        expect(Object.keys(lookAttrs(drawn as { look?: never }))).toEqual(["data-lg-look"]);
        expect(node).not.toHaveProperty("look");
      }
      // The part's own new key wins: nothing lifted over it.
      const owned = [{ ...node, look: { [row.role]: other } }];
      expect(nodesWithOldLooks(owned, { saved: { [row.role]: other } })).toBe(owned);
      // Through a stored content_json (the page) and children.
      const json = JSON.stringify({ components: [{ type: "Group", children: [node] }] });
      const out = contentJsonWithOldLooks(json, { saved: { [row.role]: other } }) as string;
      expect(JSON.parse(out).components[0].children[0].look[row.role]).toBeDefined();
      expect(contentJsonWithOldLooks(json, {})).toBe(json);
    });
  }

  for (const row of frameRows) {
    it(`frame ${row.control}${oneValuePreset(row) ? " (one preset value: stored and drawn unchanged)" : ""}`, () => {
      const pair = twoValues(row, undefined, "funnel");
      expect(pair, `two valid stored values of ${row.control}`).toBeDefined();
      const [frame, other] = pair!;
      delete frame.type;
      const mine = oldFieldOf(row, frame)!.look;
      const saved = { [row.role]: other };
      expect(funnelLooksWithOldFields(undefined, undefined, "{}", JSON.stringify(frame))).toBeUndefined();
      const own = { other_role: { "box.radius": "4px" } };
      expect(funnelLooksWithOldFields(own, { unrelated_role: other }, "{}", JSON.stringify(frame))).toBe(own);
      const drawn = funnelLooksWithOldFields(undefined, saved, "{}", JSON.stringify(frame))!;
      for (const key of Object.keys(other)) if (key in mine) expect(drawn[row.role]![key]).toEqual(mine[key]);
      // The funnel's own new key wins.
      const stored = { [row.role]: other };
      expect(funnelLooksWithOldFields(stored, saved, "{}", JSON.stringify(frame))).toBe(stored);
    });
  }

  // S2 item 5, planted: a progress label colour stored only as a look (the old field empty, as a frame save on a
  // newer-engine funnel leaves it) still reaches the "dyn_sections" label drawer, which reads only the old field.
  // The upcoming-steps colour is unmapped (X20, theme-progress.json "upcoming-steps"), so it stays in its old field.
  it("planted: progress label colours stored as looks still colour the dyn_sections step labels", () => {
    const authored = { version: 1, template: "header-footer", progress: { style: "dyn_sections", label_active: "own_0f1f3d",
      label_upcoming: "own_7a90ab" } };
    const through = writeFrameEdits("lgf_x", {}, authored, frameLookEdits({ progress: { style: authored.progress.style } }, authored, undefined))!;
    expect(through.frame).toEqual({ version: 1, template: "header-footer", progress: { style: "dyn_sections",
      label_upcoming: "own_7a90ab" } });
    const stored = JSON.stringify(through.frame);
    expect(frameConfigWithLooks(stored, {})).toBe(stored);
    const drawn = (frame: unknown) => {
      const design = getFunnelDesign(null);
      const composition = resolveFrameComposition({ frame_config_json: frame as string, theme_json: null,
        frame_overrides_json: null, saved_template_defaults: null }, design, null)!;
      const html = renderQuoteFrame({ effectiveTokens: composition.effectiveTokens, frame: composition.frame, sectionsHtml: "",
        bannersMountHtml: "", sectionCount: 3, designId: design.id, funnelId: "lgf_x", funnelVariantId: "lgn_x", quoteId: "lgq_x",
        root: { funnelId: "lgf_x", funnelVariantId: "lgn_x", quoteId: "lgq_x", contentVersion: 1 } } as Parameters<typeof renderQuoteFrame>[0]);
      const colours = progressColours(/class="([^"]*\blg-frame-progress--[^"]*)"/.exec(html)?.[1] ?? "", "line");
      return [stepLabelColours(true, "currentColor", colours).color, stepLabelColours(false, "currentColor", colours)];
    };
    expect(drawn(stored)).toEqual(["currentColor", { color: "#7a90ab", opacity: "1" }]);
    const filled = frameConfigWithLooks(stored, { funnel: through.theme.looks as never });
    expect(drawn(filled)).toEqual(["#0f1f3d", { color: "#7a90ab", opacity: "1" }]);
    expect(stored).toBe(JSON.stringify(through.frame));
  });

  it("planted: progress label colours survive migrating the named steps style in the same save", () => {
    const authored = { version: 1, template: "header-footer", progress: { style: "dyn_sections", label_active: "own_0f1f3d",
      label_upcoming: "own_7a90ab" } };
    // CR-S2-41/E: c2d191f1 theme-progress.json:2 stands in only until all four /F rows land.
    const fixtureLine = '{"control":"theme-progress/style/style","entry":"theme-progress","binding":{"kind":"scalar","owner":"frame","path":"progress.style","valueMap":[{"option":"Off","stored":"hidden"},{"option":"Thin bar","stored":"bar"},{"option":"Counter + bar","stored":"dyn_counter"},{"option":"Named steps","stored":"dyn_sections"},{"option":"Numbered","stored":"numbered"},{"option":"Dots","stored":"dots"},{"option":"Percent","stored":"percent"},{"option":"Icon on track","stored":"icon_on_track"}]},"kind":"look","look_kind":"preset","role":"progress_row","look":["place.variant"],"options":{"hidden":{"place.variant":"hidden"},"bar":{"place.variant":"bar"},"dyn_counter":{"place.variant":"dyn_counter"},"dyn_sections":{"place.variant":"dyn_sections"},"numbered":{"place.variant":"numbered"},"dots":{"place.variant":"dots"},"percent":{"place.variant":"percent"},"icon_on_track":{"place.variant":"icon_on_track"}},"desktop":false,"why":"","owner":"S5"},';
    const fixture: MapRow = JSON.parse(fixtureLine.slice(0, -1));
    const controls = [fixture.control, "theme-progress/look/show-the-label-e-g-step-2-of-5",
      "theme-progress/look/position", "theme-progress/look/position-on-phones"];
    const progressRows = MAP_ROWS.filter(r => controls.includes(r.control));
    expect(progressRows.map(r => r.control).sort()).toEqual(controls.sort());
    const beforeF = progressRows.every(r => r.kind === "" && r.look_kind === "" && !r.look.length && r.owner === "S2");
    if (!beforeF) {
      for (const row of progressRows) expect(row).toMatchObject({ kind: "look", look_kind: "preset", owner: "S5" });
      expect(MAP_ROWS.filter(r => r.control === "theme-progress/style/style")).toStrictEqual([fixture]);
      expect(JSON.stringify(MAP_ROWS.find(r => r.control === "theme-progress/style/style")) + ",").toBe(fixtureLine);
    }
    const rows = beforeF ? [...frameRows, fixture] : frameRows;
    const unchanged = frameLookEdits({ progress: { style: authored.progress.style } }, authored, undefined, rows);
    expect(unchanged.map(e => e.row.binding.path)).toEqual(["progress.label_active"]);
    const edits = beforeF ? frameLookEdits({}, authored, undefined, rows) : frameLookEdits({}, authored, undefined);
    const through = writeFrameEdits("lgf_x", {}, authored, edits, rows)!;
    const looks = through.theme.looks as Record<string, LookValues>;
    expect(looks.progress_row!["place.variant"]).toBe(authored.progress.style);
    expect(looks.progress_label!["state.picked.text_colour"]).toBe("#0f1f3d");
    expect(through.frame).toStrictEqual({ version: 1, template: "header-footer", progress: { label_upcoming: "own_7a90ab" } });

    const stored = JSON.stringify(through.frame);
    const filled = frameConfigWithLooks(stored, { funnel: looks }, rows);
    const view = markupRecord(JSON.parse(filled as string), looks, rows);
    expect(view).toEqual(authored);
    const design = getFunnelDesign(null);
    const composition = resolveFrameComposition({ frame_config_json: JSON.stringify(view), theme_json: null,
      frame_overrides_json: null, saved_template_defaults: null }, design, null)!;
    const html = renderQuoteFrame({ effectiveTokens: composition.effectiveTokens, frame: composition.frame, sectionsHtml: "",
      bannersMountHtml: "", sectionCount: 3, designId: design.id, funnelId: "lgf_x", funnelVariantId: "lgn_x", quoteId: "lgq_x",
      root: { funnelId: "lgf_x", funnelVariantId: "lgn_x", quoteId: "lgq_x", contentVersion: 1 } } as Parameters<typeof renderQuoteFrame>[0]);
    const classes = /class="([^"]*\blg-frame-progress--dyn_sections\b[^"]*)"/.exec(html)?.[1] ?? "";
    const colours = progressColours(classes, "line");
    expect([stepLabelColours(true, "currentColor", colours).color, stepLabelColours(false, "currentColor", colours)])
      .toEqual(["#0f1f3d", { color: "#7a90ab", opacity: "1" }]);
    expect(stored).toBe(JSON.stringify(through.frame));
  });
});
