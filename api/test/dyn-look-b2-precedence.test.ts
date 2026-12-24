// S2-B2 (spec-fix1 R-a; draw-api §3 "part > funnel's own > saved theme"): an old field draws at its own level's
// precedence where another level stores a new key for the same role and key; in memory only, nothing added otherwise.
// Class: every part- and frame-owner look row of the map files (read at run time) × one stored value of the control
// whose forward reading is a valid look; the other level stores the same keys with another value.
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { lookAttrs, mergeThemeLooks } from "../src/public/leadgen/look/css";
import { validateLook } from "../src/public/leadgen/look/index";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { contentJsonWithOldLooks, frameConfigWithLooks, funnelLooksWithOldFields, nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { progressColours, stepLabelColours } from "../src/public/leadgen/dynamic/l6/progress-colours";
import { resolveFrameComposition } from "../src/public/leadgen/serve";
import { frameLookEdits, writeFrameEdits } from "../src/public/leadgen/look/write-through";
import { exclusivePartners, lookSpecOf, oldFieldOf, rowFor } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import type { Looks, LookValues } from "../src/public/leadgen/look/shape";

type Obj = Record<string, unknown>;
const COLOURS = ["own_123456", "brand_primary"];
const setPath = (o: Obj, path: string, v: unknown) => {
  const segs = path.split(".");
  let at = o;
  for (const [i, k] of segs.slice(0, -1).entries()) {
    at = (at[k] ??= /^\d+$/.test(segs[i + 1]!) ? [] : {}) as Obj;
  }
  at[segs.at(-1)!] = v;
  return o;
};
function nodeOf(entry: string) {
  for (const [key, mapped] of Object.entries(PART_ENTRIES)) {
    if (mapped !== entry) continue;
    const [base, path] = key.split("?");
    const [type, kind] = base!.split(":");
    const node: { type: string; props?: Obj } = { type: type! };
    if (kind) node.props = { kind };
    for (const clause of path?.split("&") ?? []) {
      if (clause.startsWith("!")) continue;
      const [field, value] = clause.split("=");
      setPath(node, field!, value === "false" ? false : value === "true" ? true : value ?? (field === "props.dyn.icon_list" ? {} : true));
    }
    if (lookEntryOf(PART_ENTRIES, node) === entry) return node;
  }
  throw new Error(`No matching node for ${entry}`);
}
function oneValuePreset(row: MapRow): boolean {
  if (row.look_kind !== "preset") return false;
  const options = Object.values(row.options).filter(look => Object.keys(look).length > 0);
  return options.length > 0 && options.every(look => isDeepStrictEqual(look, options[0]));
}
/** Use different valid looks at the two levels unless the preset defines only one. */
function twoValues(row: MapRow, node: Obj = {}, scope: "part" | "funnel"): [Obj, LookValues] | undefined {
  const path = (typeof node.type === "string" && row.binding.typePaths?.[node.type]) || row.binding.path;
  const found: [Obj, LookValues][] = [];
  const single = oneValuePreset(row);
  const keys = Object.keys(row.options);
  const options = keys.length ? keys : row.binding.valueMap.map(v => v.stored);
  const bounds = row.look.flatMap(key => {
    const spec = lookSpecOf(key);
    if (typeof spec !== "object") return [];
    return (spec.oneOf ?? [spec]).flatMap(s => typeof s === "object" ? s.int ?? s.num ?? s.px ?? [] : []);
  });
  const samples = bounds.map(n => n / (row.factor ?? 1));
  for (const v of single ? options : [...options, ...samples, ...COLOURS]) {
    const record = setPath(structuredClone(node), path, v);
    const look = oldFieldOf(row, record)?.look;
    if (!look || !Object.keys(look).length || validateLook({ [row.role]: look }, scope).length) continue;
    if (single) return [record, look];
    found.push([record, look]);
  }
  const [a] = found;
  const b = found.find(([, l]) => a && JSON.stringify(l) !== JSON.stringify(a[1]));
  return a && b ? [a[0], b[1]] : undefined;
}

function isMarkup(key: string) {
  const spec = lookSpecOf(key);
  return typeof spec === "object" && spec.reader === "markup";
}
function checkMarkup(row: MapRow, base: Obj, mine: LookValues, other: LookValues, drawn: Looks) {
  const lower = { [row.role]: other };
  const read = (looks: Looks) => oldFieldOf(row, markupRecord(base, looks, [row]))?.look;
  for (const key of Object.keys(other).filter(isMarkup)) {
    const winner = read(mergeThemeLooks(lower, drawn))?.[key];
    expect(read(lower)?.[key]).toEqual(other[key]);
    expect(winner).toEqual(mine[key]);
    if (!isDeepStrictEqual(mine[key], other[key])) expect(winner).not.toEqual(other[key]);
  }
}

/** The row on each element its part can draw: a Text part's kind picks the element (role_by_node), without a kind it is a heading. */
function onEachKind(mapped: MapRow, skeleton: Obj): { row: MapRow; node: Obj; kind: string }[] {
  if (!mapped.role_by_node) return [{ row: mapped, node: skeleton, kind: "" }];
  return [undefined, "body", ...Object.keys(mapped.role_by_node)].map(kind => {
    const node = kind ? setPath(structuredClone(skeleton), "props.role", kind) : skeleton;
    return { row: rowFor(mapped, node), node, kind: kind ? `, kind ${kind}` : ", no kind" };
  });
}

const partRows = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "part" && r.binding.path);
const frameRows = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "frame" && r.binding.path);

describe("S2-B2 draw precedence: an old field draws at its level where another level stores the key", () => {
  it("the class is not empty", () => {
    console.log(`b2_part_rows=${partRows.length} b2_frame_rows=${frameRows.length}`);
    expect(partRows.length + frameRows.length).toBeGreaterThan(0);
  });

  for (const { row, node: skeleton, kind } of partRows.flatMap(r => onEachKind(r, nodeOf(r.entry)))) {
    it(`part ${row.control}${kind}${oneValuePreset(row) ? " (one preset value: stored and drawn unchanged)" : ""}`, () => {
      const pair = twoValues(row, skeleton, "part");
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
        // REQUESTS 2319 (S0): a value and its rivals (exclusive_pairs) are one choice, so the whole nearer side is carried.
        for (const key of Object.keys(look)) expect([key, ...exclusivePartners(key)].some(k => k in other)).toBe(true);
        checkMarkup(row, skeleton!, mine, other, drawn!.look as Looks);
        if (!Object.keys(other).every(isMarkup)) expect(Object.keys(lookAttrs(drawn as { look?: never }))).toEqual(["data-lg-look"]);
        expect(node).not.toHaveProperty("look");
      }
      // The part's own new key wins: nothing lifted over it.
      const owned = [{ ...node, look: { [row.role]: other } }];
      const beside = nodesWithOldLooks(owned, { saved: { [row.role]: other } }) as Obj[];
      // S0-0129: Columns on desktop keeps its own save, and its own value counts before a look, one of the part's own too.
      if (row.control === "part-plan-cards/style/columns-on-desktop") {
        // "One under another" is stored as one value for every width: it also stands where the look has one for computers.
        const own = Object.fromEntries(Object.keys(other).map(key => [key, mine[key as keyof typeof mine] ?? mine[key.split("@")[0] as keyof typeof mine]]));
        expect(own, "the look says something else").not.toEqual(other);
        expect((beside[0]!.look as Record<string, Obj>)[row.role]).toEqual(own);
      } else expect(beside).toBe(owned);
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
      checkMarkup(row, {}, mine, other, drawn);
      for (const key of Object.keys(other)) if (key in mine) expect(drawn[row.role]![key]).toEqual(mine[key]);
      // The funnel's own new key wins.
      const stored = { [row.role]: other };
      expect(funnelLooksWithOldFields(stored, saved, "{}", JSON.stringify(frame))).toBe(stored);
    });
  }

  // S2 item 5, planted: the active and upcoming step colours are both mapped and saved only as looks.
  // Both must reach the "dyn_sections" label drawer, which reads the old fields.
  it("planted: progress label colours stored as looks still colour the dyn_sections step labels", () => {
    const authored = { version: 1, template: "header-footer", progress: { style: "dyn_sections", label_active: "own_0f1f3d",
      label_upcoming: "own_7a90ab" } };
    const through = writeFrameEdits("lgf_x", {}, authored, frameLookEdits({ progress: { style: authored.progress.style } }, authored, undefined))!;
    expect(through.frame).toEqual({ version: 1, template: "header-footer", progress: { style: "dyn_sections" } });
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
    expect(drawn(stored)).toEqual(["currentColor", { color: "currentColor", opacity: "0.6" }]);
    const filled = frameConfigWithLooks(stored, { funnel: through.theme.looks as never });
    expect(drawn(filled)).toEqual(["#0f1f3d", { color: "#7a90ab", opacity: "1" }]);
    expect(stored).toBe(JSON.stringify(through.frame));
  });

  it("only the label colours become looks; style stays behaviour (X65)", () => {
    const authored = { version: 1, template: "header-footer", progress: { style: "dyn_sections", label_active: "own_0f1f3d",
      label_upcoming: "own_7a90ab" } };
    const fixtureLine = '{"control":"theme-progress/style/style","entry":"theme-progress","binding":{"kind":"scalar","owner":"frame","path":"progress.style","valueMap":[{"option":"Off","stored":"hidden"},{"option":"Thin bar","stored":"bar"},{"option":"Counter + bar","stored":"dyn_counter"},{"option":"Named steps","stored":"dyn_sections"},{"option":"Numbered","stored":"numbered"},{"option":"Dots","stored":"dots"},{"option":"Percent","stored":"percent"},{"option":"Icon on track","stored":"icon_on_track"}]},"kind":"behaviour","look_kind":"","role":"","look":[],"options":{},"desktop":false,"why":"§6 rule 4: picks the frame progress packs, an engine input; never a look (X65)","owner":"S5"},';
    const fixture: MapRow = JSON.parse(fixtureLine.slice(0, -1));
    const controls = [fixture.control, "theme-progress/look/show-the-label-e-g-step-2-of-5",
      "theme-progress/look/position", "theme-progress/look/position-on-phones"];
    const progressRows = MAP_ROWS.filter(r => controls.includes(r.control));
    expect(progressRows.map(r => r.control).sort()).toEqual(controls.sort());
    for (const row of progressRows) {
      if (row.control !== fixture.control) expect(row).toMatchObject({ kind: "look", look_kind: "preset", owner: "S5" });
    }
    expect(MAP_ROWS.filter(r => r.control === "theme-progress/style/style")).toStrictEqual([fixture]);
    expect(JSON.stringify(MAP_ROWS.find(r => r.control === "theme-progress/style/style")) + ",").toBe(fixtureLine);
    const rows = MAP_ROWS;
    const styleOnly = { progress: { style: authored.progress.style } };
    expect(frameLookEdits({}, styleOnly, undefined)).toEqual([]);
    const unchanged = frameLookEdits(styleOnly, authored, undefined, rows);
    expect(unchanged.map(e => e.row.binding.path)).toEqual(["progress.label_active", "progress.label_upcoming"]);
    const edits = frameLookEdits({}, authored, undefined);
    const through = writeFrameEdits("lgf_x", {}, authored, edits, rows)!;
    const looks = through.theme.looks as Record<string, LookValues>;
    expect(looks).not.toHaveProperty("progress_row");
    expect(looks.progress_label!["state.picked.text_colour"]).toBe("#0f1f3d");
    expect(looks.progress_label!["state.upcoming.text_colour"]).toBe("#7a90ab");
    expect(through.frame).toStrictEqual({ version: 1, template: "header-footer", progress: { style: "dyn_sections" } });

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

// Review of 6c5fef12: a width look takes the place of the frame's number only. A part's exact width and its "at most"
// width live side by side, whatever another level stores.
it("a part keeps its own old width beside another level's other width", () => {
  const card = (props: Obj, look?: LookValues) => ({ type: "CardPanel", props, ...(look && { look: { info_card: look } }) });
  const saved = (values: LookValues) => ({ saved: { info_card: values } as Looks });
  const exact = { dyn: { card_detail: { width_px: 280 } } };
  const old = [card(exact)], small = [card({ width: "s" })];
  expect(nodesWithOldLooks(old, saved({ "size.max_width": 500 }))).toBe(old);
  expect(nodesWithOldLooks([card(exact, { "size.max_width": 320 })], saved({ "size.width": 400 })))
    .toEqual([card(exact, { "size.max_width": 320, "size.width": "280px" })]);
  expect(nodesWithOldLooks(small, saved({ "size.width": 400 }))).toBe(small);
});
