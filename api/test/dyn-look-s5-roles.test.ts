// S5 slice S5-0 — S5's six roles (header_row, pinned_bar, picture, popup, footer_row, divider): the elements each role
// draws (state/S5/scout-elements.md, verified at 8f862743) and "nothing stored = byte-identical page" (I1).
// Pattern: pure checkers; real-data tests are red until S2's look core and S5's role files exist; "planted: …" tests
// prove each checker on a synthetic fixture.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(TEST_DIR, "..");
const LOOK_DIR = path.join(API_ROOT, "src/public/leadgen/look");
const SCOPE = "#lg-funnel-root";
const BREAKPOINTS = { desktopMin: "768px" };
const S5_ROLES = ["header_row", "pinned_bar", "picture", "popup", "footer_row", "divider"] as const;

// ---------- types ----------
/** One element entry of a role file: `{ part, selector }`, or per CR-S5-2 `{ frame: "<region>" | "page", selector }`. */
interface RoleElement { part?: string | null; frame?: string | boolean; selector: string }
interface RoleDef { id: string; label?: string; owner?: string; elements?: RoleElement[]; states?: Record<string, string>; frame?: boolean; [k: string]: unknown }
interface Declared { role: string; selector: string; part?: string | null; frame?: string | boolean }
type Looks = Record<string, Record<string, unknown>>;
type LookCssFn = (scope: string, looks: Looks, bp: { desktopMin: string }, opts?: { partScope?: string }) => string;
type LookAttrsFn = (node: { look?: Looks }) => Record<string, string>;
interface LookCore { declareElements: (partType: string) => Declared[]; lookCss: LookCssFn; lookAttrs: LookAttrsFn }

// ---------- loaders ----------
const rel = (p: string): string => path.relative(API_ROOT, p);

async function importOrFail(file: string): Promise<Record<string, unknown>> {
  if (!existsSync(file)) throw new Error(`look core missing: ${rel(file)}`);
  try {
    return (await import(/* @vite-ignore */ file)) as Record<string, unknown>;
  } catch (e) {
    throw new Error(`look core missing: ${rel(file)} failed to load: ${(e as Error).message}`);
  }
}

async function loadCore(): Promise<LookCore> {
  const file = path.join(LOOK_DIR, "index.ts");
  const mod = await importOrFail(file);
  for (const fn of ["declareElements", "lookCss", "lookAttrs"]) {
    if (typeof mod[fn] !== "function") throw new Error(`look core missing: ${rel(file)} does not export ${fn}()`);
  }
  return mod as unknown as LookCore;
}

async function loadRole(id: string): Promise<RoleDef> {
  const file = path.join(LOOK_DIR, "roles", `${id}.ts`);
  const mod = await importOrFail(file);
  if (!mod.role || typeof mod.role !== "object") throw new Error(`look core missing: ${rel(file)} does not export role`);
  return mod.role as RoleDef;
}

// ---------- expected elements (state/S5/scout-elements.md) ----------
interface Expect {
  /** part = catalogue part id; frame = frame region name (data-frame-region) or "page". */
  where: { part: string } | { frame: string };
  desc: string;
  /** a selector that satisfies `match` (used to build the planted fixture). */
  sample: string;
  match: (selector: string) => boolean;
}
const has = (...subs: string[]) => (s: string): boolean => subs.every((x) => s.includes(x));

const EXPECTED: Record<(typeof S5_ROLES)[number], Expect[]> = {
  header_row: [
    { where: { frame: "header" }, desc: "band .lg-frame-header", sample: ".lg-frame-region.lg-frame-header",
      match: (s) => s.includes(".lg-frame-header") && !s.includes(".lg-header-inner") },
    { where: { frame: "header" }, desc: "row .lg-header-inner", sample: ".lg-frame-header > .lg-header > .lg-header-inner", match: has(".lg-header-inner") },
  ],
  pinned_bar: [
    { where: { part: "part-sticky" }, desc: "[data-lg-stick] group", sample: ".lg-stack[data-lg-stick]", match: has("[data-lg-stick") },
    { where: { part: "part-button" }, desc: ".lg-continue with [data-lg-stick]", sample: ".lg-continue[data-lg-stick]", match: has(".lg-continue", "[data-lg-stick") },
    { where: { frame: "progress" }, desc: "sticky progress .lg-frame-progress--sticky", sample: ".lg-frame-progress.lg-frame-progress--sticky", match: has(".lg-frame-progress--sticky") },
  ],
  picture: [
    { where: { part: "part-picture" }, desc: ".lg-image-block", sample: ".lg-image-block", match: has(".lg-image-block") },
    { where: { part: "part-beforeafter" }, desc: "[data-lg-compare] or .lg-image-block", sample: "[data-lg-compare]",
      match: (s) => s.includes("[data-lg-compare") || s.includes(".lg-image-block") },
    { where: { part: "part-story" }, desc: "[data-lg-story-slide] img", sample: "[data-lg-story-slide] img", match: has("[data-lg-story-slide", "img") },
  ],
  popup: [
    { where: { frame: "page" }, desc: "pop-up host .lg-dyn-popup-host", sample: ".lg-dyn-popup-host", match: has(".lg-dyn-popup-host") },
    { where: { frame: "page" }, desc: "answer toast [data-l2-toast]", sample: "[data-l2-toast]", match: has("[data-l2-toast") },
  ],
  // renderFooterRegion (designs/frame.ts:958): class "lg-frame-footer lg-frame-footer--show-…", region "footer".
  footer_row: [
    { where: { frame: "footer" }, desc: "footer band .lg-frame-footer", sample: ".lg-frame-region.lg-frame-footer", match: has(".lg-frame-footer") },
  ],
  divider: [
    { where: { part: "part-divider" }, desc: ".lg-spacer-line", sample: ".lg-spacer.lg-spacer-line", match: has(".lg-spacer-line") },
  ],
};

// G1: align with RoleDef once CR-S5-2 is answered. Accepted here: an entry is a frame/page element when it has a
// `frame` field (a region-name string must equal the expected region; `true` matches any), or when it has no part
// (`part` missing/null) in a role marked `frame: true`.
function frameOf(entry: RoleElement, role: Pick<RoleDef, "frame">): string | true | null {
  if (typeof entry.frame === "string") return entry.frame;
  if (entry.frame === true) return true;
  if ((entry.part === undefined || entry.part === null) && role.frame === true) return true;
  return null;
}

function satisfies(e: Expect, entry: RoleElement, role: Pick<RoleDef, "frame">): boolean {
  if (typeof entry.selector !== "string" || !e.match(entry.selector)) return false;
  if ("part" in e.where) return entry.part === e.where.part;
  const f = frameOf(entry, role);
  return f === true || f === e.where.frame;
}

const whereText = (e: Expect): string => ("part" in e.where ? e.where.part : `frame ${e.where.frame}`);

/** Role file check: every expected element is in role.elements. */
function roleElementProblems(roleId: string, expected: Expect[], role: RoleDef): string[] {
  const problems: string[] = [];
  if (role.id !== roleId) problems.push(`roles/${roleId}.ts: role.id is "${String(role.id)}"`);
  const elements = Array.isArray(role.elements) ? role.elements : [];
  if (!Array.isArray(role.elements)) problems.push(`roles/${roleId}.ts: role.elements is not an array`);
  for (const e of expected) {
    if (!elements.some((el) => satisfies(e, el, role))) problems.push(`roles/${roleId}.ts: no element for ${whereText(e)} — ${e.desc}`);
  }
  return problems;
}

/** declareElements(partType) check for the part entries of the table. */
function declaredProblems(roleId: string, expected: Expect[], declare: (partType: string) => Declared[]): string[] {
  const problems: string[] = [];
  for (const e of expected) {
    if (!("part" in e.where)) continue;
    const list = declare(e.where.part) ?? [];
    if (!list.some((d) => d.role === roleId && typeof d.selector === "string" && e.match(d.selector))) {
      problems.push(`declareElements("${e.where.part}") has no ${roleId} element — ${e.desc}`);
    }
  }
  return problems;
}

// ---------- checker 6: nothing stored draws nothing ----------
function emptyDrawProblems(cases: { label: string; css: string }[], attrs: Record<string, string>): string[] {
  const problems: string[] = [];
  for (const c of cases) if (c.css !== "") problems.push(`lookCss(${c.label}) is not empty: ${JSON.stringify(c.css.slice(0, 120))}`);
  if (JSON.stringify(attrs) !== "{}") problems.push(`lookAttrs({}) is not {}: ${JSON.stringify(attrs)}`);
  return problems;
}

function emptyCases(lookCss: LookCssFn): { label: string; css: string }[] {
  const emptyRoles: Looks = Object.fromEntries(S5_ROLES.map((r) => [r, {}]));
  return [
    { label: "{}", css: lookCss(SCOPE, {}, BREAKPOINTS) },
    { label: "each S5 role empty", css: lookCss(SCOPE, emptyRoles, BREAKPOINTS) },
    ...S5_ROLES.map((r) => ({ label: `{ ${r}: {} }`, css: lookCss(SCOPE, { [r]: {} }, BREAKPOINTS) })),
  ];
}

function roleDefaultProblems(roleId: string, role: RoleDef): string[] {
  const problems: string[] = [];
  for (const field of ["defaults", "look", "looks", "values"]) {
    const v = role[field];
    const filled = Array.isArray(v) ? v.length > 0 : v !== null && typeof v === "object" ? Object.keys(v).length > 0 : v !== undefined;
    if (filled) problems.push(`roles/${roleId}.ts declares default look values in "${field}"`);
  }
  return problems;
}

/** Perfect synthetic role/declare fixtures built from the expected table (planted tests only). */
function syntheticRole(roleId: (typeof S5_ROLES)[number]): RoleDef {
  return {
    id: roleId, label: roleId, owner: "S5",
    elements: EXPECTED[roleId].map((e) => ("part" in e.where ? { part: e.where.part, selector: e.sample } : { frame: e.where.frame, selector: e.sample })),
  };
}
function syntheticDeclare(roleId: (typeof S5_ROLES)[number], drop?: number): (partType: string) => Declared[] {
  const all = EXPECTED[roleId]
    .flatMap((e, i) => ("part" in e.where && i !== drop ? [{ part: e.where.part, role: roleId as string, selector: e.sample }] : []));
  return (partType) => all.filter((d) => d.part === partType);
}
const stubLookCss: LookCssFn = (scope, looks) =>
  Object.entries(looks).some(([, v]) => Object.keys(v).length > 0) ? `${scope} .stub{color:#000}` : "";

// =====================================================================
describe("dyn-look-s5-roles", () => {
  describe("each role declares its element on every part type / frame region", () => {
    for (const roleId of S5_ROLES) {
      it(roleId, async () => {
        const role = await loadRole(roleId);
        const core = await loadCore();
        const problems = [
          ...roleElementProblems(roleId, EXPECTED[roleId], role),
          ...declaredProblems(roleId, EXPECTED[roleId], core.declareElements),
        ];
        expect(problems, problems.join("\n")).toEqual([]);
      });
    }

    it("planted: the synthetic role files and declare lists have no problems (sanity)", () => {
      for (const r of S5_ROLES) {
        for (const e of EXPECTED[r]) expect(e.match(e.sample), `${r} ${e.desc}`).toBe(true);
        expect(roleElementProblems(r, EXPECTED[r], syntheticRole(r))).toEqual([]);
        expect(declaredProblems(r, EXPECTED[r], syntheticDeclare(r))).toEqual([]);
      }
    });
    it("planted: a role file missing one expected element is reported", () => {
      for (const r of S5_ROLES) {
        const role = syntheticRole(r);
        role.elements = role.elements!.slice(1);
        expect(roleElementProblems(r, EXPECTED[r], role).length, r).toBeGreaterThan(0);
      }
    });
    it("planted: a declareElements list missing one expected part element is reported", () => {
      for (const r of S5_ROLES) {
        const i = EXPECTED[r].findIndex((e) => "part" in e.where);
        if (i < 0) continue;
        expect(declaredProblems(r, EXPECTED[r], syntheticDeclare(r, i)).length, r).toBeGreaterThan(0);
      }
    });
    it("planted: the band selector alone does not satisfy the header row element", () => {
      const role = syntheticRole("header_row");
      role.elements = [{ frame: "header", selector: ".lg-frame-region.lg-frame-header" }];
      expect(roleElementProblems("header_row", EXPECTED.header_row, role).length).toBeGreaterThan(0);
    });
  });

  describe("default theme look draws byte-identical to today, older engine untouched", () => {
    it("default theme look draws byte-identical to today, older engine untouched", async () => {
      const core = await loadCore();
      const problems = emptyDrawProblems(emptyCases(core.lookCss), core.lookAttrs({}));
      for (const r of S5_ROLES) problems.push(...roleDefaultProblems(r, await loadRole(r)));
      expect(problems, problems.join("\n")).toEqual([]);
    });

    it("planted: empty looks through the stub pass (sanity)", () => {
      expect(emptyDrawProblems(emptyCases(stubLookCss), {})).toEqual([]);
    });
    it("planted: one stored value makes lookCss non-empty and is reported", () => {
      const css = stubLookCss(SCOPE, { header_row: { "box.fill.colour": "#000000" } }, BREAKPOINTS);
      expect(emptyDrawProblems([{ label: "header_row fill", css }], {}).length).toBeGreaterThan(0);
    });
    it("planted: lookAttrs returning an attribute for a node without look is reported", () => {
      expect(emptyDrawProblems([], { "data-lg-look": "x1" }).length).toBeGreaterThan(0);
    });
    it("planted: a role file with default values is reported", () => {
      const role = { ...syntheticRole("divider"), defaults: { "box.border.width": 1 } };
      expect(roleDefaultProblems("divider", role).length).toBeGreaterThan(0);
    });
  });
});
