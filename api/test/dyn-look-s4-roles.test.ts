// S4 session test (CONTRACT §10.5 name; not a rule test). Each S4 role declares its element on every part type that
// draws it (S4's M1 role table, scout notes state/S4/scout-m0.md, re-checked at 8f862743), and a role with nothing
// stored draws exactly today's page (empty look sheet, no part attribute, same part bytes; draw-api v1 §3).
// Interface: draw-api v1 (DRAFT 2026-12-17). Every draft assumption sits in one helper marked `// DRAFT:` below.
import { beforeAll, describe, expect, it } from "vitest";
import { sampleForType } from "../src/admin/leadgen/inspector/conformance";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";

type Declared = { role: string; selector: string }[];
type RoleDef = { id: string; owner: string; elements: { part: string; selector: string }[] };
type Looks = Record<string, Record<string, unknown>>;
type LookCss = (scope: string, looks: Looks, breakpoints: { desktopMin: string }) => string;
type LookAttrs = (node: { look?: Looks }) => Record<string, string>;

// DRAFT: look module = api/src/public/leadgen/look/index.ts with the draw-api §4 exports. A variable specifier keeps
// tsc from resolving a module that does not exist yet; a missing module fails each test with this message.
const LOOK_INDEX = "../src/public/leadgen/look/index";
async function lookModule(): Promise<{ declareElements(part: string): Declared; lookCss: LookCss; lookAttrs: LookAttrs }> {
  try { return await import(/* @vite-ignore */ LOOK_INDEX); }
  catch (e) { throw new Error(`look module missing: api/src/public/leadgen/look/index.ts (${String(e).split("\n")[0]})`); }
}

// DRAFT: one role file per role, look/roles/<role>.ts, exporting `role: RoleDef` (draw-api §5); parts are catalogue ids.
async function roleFile(role: string): Promise<RoleDef> {
  const path = `../src/public/leadgen/look/roles/${role}`;
  try { return (await import(/* @vite-ignore */ path)).role; }
  catch (e) { throw new Error(`role file missing: api/src/public/leadgen/look/roles/${role}.ts (${String(e).split("\n")[0]})`); }
}

// DRAFT: breakpoint passed to lookCss (design.breakpoints.desktopMin).
const BREAKPOINTS = { desktopMin: "640px" };

/** S4's M1 table: role → part types (catalogue ids) that draw its element. */
export const DRAWN_BY: Record<string, string[]> = {
  answer_tick: ["part-choice", "part-multi-select", "part-picture-answers", "part-yes-no", "part-tick-box", "part-plan-cards"],
  // plan badge `[data-l9-badge]`; the kicker chip `lg-category` is drawn by part-text (S3's part)
  chip: ["part-plan-cards", "part-text"],
  // add-on add button `.lg-btn[data-l9-add]`; store badge `.lg-get-app-badge`
  button: ["part-button", "part-addon-offer", "part-get-app"],
  button_text: ["part-button"],
  input: ["part-dropdown", "part-number", "part-email", "part-date", "part-free-text", "part-phone", "part-name", "part-address",
    "part-zip", "part-amount", "part-car"],
  unit_switch: ["part-number"],
  slider: ["part-slider"],
  info_card: ["part-card"],
  info_card_text: ["part-card"],
  // part-group = S5's part entry (lg-stack); part-question-group = lg-qgrid
  group_box: ["part-group", "part-question-group", "part-contact"],
  review_card: ["part-reviews"],
  review_text: ["part-reviews"],
};
const ROLES = Object.keys(DRAWN_BY);
const TABLE_PARTS = [...new Set(Object.values(DRAWN_BY).flat())];

/** 6. Every (role, part) of the table is declared by declareElements and by the role's own file. */
export function elementProblems(table: Record<string, string[]>, declare: (part: string) => Declared,
  roles: Record<string, RoleDef | undefined>): string[] {
  const out: string[] = [];
  for (const [role, parts] of Object.entries(table)) {
    const def = roles[role];
    if (!def) out.push(`no role file for ${role}`);
    else {
      if (def.id !== role) out.push(`role file ${role} has id ${def.id}`);
      if (def.owner !== "S4") out.push(`role file ${role} has owner ${def.owner}`);
    }
    for (const part of parts) {
      if (!declare(part).some(d => d.role === role && d.selector.trim() !== "")) out.push(`${role} not declared on ${part}`);
      if (def && !def.elements.some(e => e.part === part && e.selector.trim() !== "")) out.push(`${role} file has no selector for ${part}`);
    }
  }
  return out;
}

/** 7a. With nothing stored, a role writes no CSS and a node gets no attribute. */
export function defaultLookProblems(roles: string[], lookCss: LookCss, lookAttrs: LookAttrs): string[] {
  const out: string[] = [];
  for (const role of roles) {
    const css = lookCss("#lg-funnel-root", { [role]: {} }, BREAKPOINTS);
    if (css !== "") out.push(`${role}: empty look writes ${JSON.stringify(css)}`);
  }
  for (const node of [{}, { look: {} }]) {
    const attrs = lookAttrs(node);
    if (Object.keys(attrs).length) out.push(`lookAttrs(${JSON.stringify(node)}) gives ${JSON.stringify(attrs)}`);
  }
  return out;
}

/** 7b. A part draws the same bytes with no look and with an empty look. */
export function renderProblems(parts: string[], nodeOf: (part: string) => Record<string, unknown>,
  render: (node: Record<string, unknown>) => string): string[] {
  return parts.flatMap(part => {
    const node = nodeOf(part);
    return render(node) === render({ ...node, look: {} }) ? [] : [`${part}: look: {} changes the markup`];
  });
}

/** A stored part of the type the Add part palette inserts (add-part.ts ADD_PART_TYPES), with the required fields. */
function sampleNode(part: string): Record<string, unknown> {
  const tile = ADD_PART_TYPES[part];
  if (!tile) throw new Error(`add-part.ts stores no part type for ${part}`);
  const { node } = sampleForType(tile.type, tile.type, part, tile.defaultProps);
  const children = tile.childTypes?.map((type, i) => ({ ...sampleForType(type, type, part).node, question_id: `s4_child_${i}` }));
  return children ? { ...node, children } : node;
}
const renderNode = (node: Record<string, unknown>): string => renderComponent(node as never, getFunnelDesign("default"));

describe("dyn-look-s4-roles", () => {
  describe("each role declares its element on every part type in the M1 table", () => {
    const fullDeclare = (table: Record<string, string[]>) => (part: string): Declared =>
      Object.entries(table).filter(([, ps]) => ps.includes(part)).map(([role]) => ({ role, selector: ".x" }));
    const fullFiles = (table: Record<string, string[]>): Record<string, RoleDef> => Object.fromEntries(Object.entries(table)
      .map(([role, ps]) => [role, { id: role, owner: "S4", elements: ps.map(part => ({ part, selector: ".x" })) }]));
    it("planted: the table minus one element is caught", () => {
      expect(elementProblems(DRAWN_BY, fullDeclare(DRAWN_BY), fullFiles(DRAWN_BY))).toEqual([]);
      const less = { ...DRAWN_BY, answer_tick: DRAWN_BY.answer_tick!.filter(p => p !== "part-tick-box") };
      expect(elementProblems(DRAWN_BY, fullDeclare(less), fullFiles(less)))
        .toEqual(["answer_tick not declared on part-tick-box", "answer_tick file has no selector for part-tick-box"]);
    });
    it("planted: a role file with another owner or no file at all is caught", () => {
      const files = fullFiles(DRAWN_BY);
      expect(elementProblems({ slider: ["part-slider"] }, fullDeclare(DRAWN_BY), { slider: { ...files.slider!, owner: "S2" } }))
        .toEqual(["role file slider has owner S2"]);
      expect(elementProblems({ slider: ["part-slider"] }, fullDeclare(DRAWN_BY), {})).toEqual(["no role file for slider"]);
    });
    it.each(ROLES)("%s", async role => {
      const def = await roleFile(role);
      const { declareElements } = await lookModule();
      expect(elementProblems({ [role]: DRAWN_BY[role]! }, declareElements, { [role]: def })).toEqual([]);
    });
  });

  describe("default theme look draws byte-identical to today", () => {
    it("planted: a role whose default writes one CSS value is caught", () => {
      const css: LookCss = (scope, looks) => ("slider" in looks ? `${scope} .lg-range{accent-color:red}` : "");
      expect(defaultLookProblems(["button", "slider"], css, () => ({}))).toEqual(["slider: empty look writes \"#lg-funnel-root .lg-range{accent-color:red}\""]);
      expect(defaultLookProblems(["button"], () => "", (n): Record<string, string> => (n.look ? { "data-lg-look": "x" } : {}))).toEqual(["lookAttrs({\"look\":{}}) gives {\"data-lg-look\":\"x\"}"]);
    });
    it("planted: a renderer that marks an empty look is caught", () => {
      const marks = (node: Record<string, unknown>) => ("look" in node ? "<div data-lg-look=\"x\"></div>" : "<div></div>");
      expect(renderProblems(["part-slider"], () => ({ type: "NumberRangeQuestion" }), marks)).toEqual(["part-slider: look: {} changes the markup"]);
    });
    it.each(ROLES)("%s: empty look sheet and no attribute", async role => {
      const { lookCss, lookAttrs } = await lookModule();
      expect(defaultLookProblems([role], lookCss, lookAttrs)).toEqual([]);
    });
    describe("parts the server renders keep their bytes with look: {}", () => {
      beforeAll(() => ensureDynamicRegistered());
      it.each(TABLE_PARTS)("%s", part => {
        expect(renderNode(sampleNode(part))).not.toBe("");
        expect(renderProblems([part], sampleNode, renderNode)).toEqual([]);
      });
    });
  });
});
