// S2-3.5b (draw-api v1 §4 lookAttrs, §8 "Places"): a part's look reaches every drawing place, and the editor canvas
// draws looks. Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design
// language" — a part stores only its sparse "different here" look; nothing changes when it stores none.
// A. Public config: a part's `look` is copied onto its projected component (the page's part look sheet reads it there);
//    without one the projection is byte-identical; the engine decision strips it again (a look never picks the engine).
// B. withServerAttrs (through renderComponent): a drawable part look puts data-lg-look="<id>" on the part root only,
//    with or without props.dyn; no look → byte-identical markup.
// C. Canvas (studioCanvasDocument): CanvasTheme.looks (already merged) and the section's part looks are appended to the
//    newer-engine canvas sheet under the shared scope root; no looks → byte-identical; classic / older engine → nothing.
// Planted: a withServerAttrs copy that keeps today's early return (no props.dyn → no tag) is caught by the B checker.
import { describe, expect, it } from "vitest";
import { studioCanvasDocument, type CanvasTheme } from "../src/admin/leadgen/ui-section-studio";
import { projectSectionComponents, toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { LOOK_SCOPE, decideEngine, lookAttrs, mergeThemeLooks, partLookSheet, themeLookSheet, type Looks } from "../src/public/leadgen/look/index";

const SCOPE = ":is(#lg-funnel-root,.lg-preview)";
const design = getFunnelDesign(null);
const bp = design.breakpoints;
const tokens = resolveTokens(design);

const PART_LOOK: Looks = { headline: { "text.colour": "#7B3F61", "text.letter_spacing": 1.3 } };
const SAVED: Looks = { headline: { "text.colour": "#13579B", "text.size": 19, "text.size@desktop": 23 } };
const FUNNEL: Looks = { headline: { "text.colour": "#2A6B4C" } };

type Node = LeadgenComponentNode & Record<string, unknown>;
const headline = (extra: Partial<Node> = {}): Node =>
  ({ type: "QuestionHeadline", question_id: "h", props: { text: "Your quote" }, ...extra }) as Node;
const text = (extra: Partial<Node> = {}): Node =>
  ({ type: "TextBlock", question_id: "t", props: { text: "Body" }, ...extra }) as Node;
const lookId = (look: Looks) => lookAttrs({ look })["data-lg-look"]!;

// ---------------------------------------------------------------------------------------------------------------------
// A. Public config
// ---------------------------------------------------------------------------------------------------------------------

describe("public config carries a part's look", () => {
  it("a part with a look projects it unchanged; without one the projection is byte-identical", () => {
    const withLook = toPublicComponent(headline({ look: PART_LOOK }));
    expect(withLook.look).toEqual(PART_LOOK);
    const bare = toPublicComponent(headline());
    expect(Object.hasOwn(bare, "look")).toBe(false);
    const { look: _look, ...rest } = withLook;
    expect(JSON.stringify(rest)).toBe(JSON.stringify(bare));
  });

  it("the section projection (layouts flattened, question grids kept) carries it on the projected part", () => {
    const nodes = [{ type: "Stack", question_id: "s", props: {}, children: [headline({ look: PART_LOOK }), text()] }] as Node[];
    const projected = projectSectionComponents(nodes);
    expect(projected.map(c => c.look)).toEqual([PART_LOOK, undefined]);
    const bare = projectSectionComponents([{ ...nodes[0]!, children: [headline(), text()] }] as Node[]);
    expect(JSON.stringify(projected.map(({ look: _l, ...c }) => c))).toBe(JSON.stringify(bare));
    expect(partLookSheet(SCOPE, projected, bp)).toContain(`[data-lg-look="${lookId(PART_LOOK)}"]`);
  });

  it("a registered dynamic part (Timer) carries its look into the projection too", () => {
    const timer = { type: "Timer", props: {}, look: PART_LOOK } as unknown as Node;
    expect(projectSectionComponents([timer]).map(c => c.look)).toEqual([PART_LOOK]);
    expect(projectSectionComponents([{ ...timer, look: undefined } as unknown as Node]).map(c => c.look)).toEqual([undefined]);
  });

  it("the engine decision strips the projected look (a look never picks the engine)", () => {
    const cfg = (c: unknown[]) => ({ sections: [{ components: c }] }) as unknown as LeadgenPublicConfig;
    expect(decideEngine({ config: cfg(projectSectionComponents([headline({ look: PART_LOOK }), text()])) })).toBe("classic");
    expect(decideEngine({ config: cfg(projectSectionComponents([headline({ look: PART_LOOK }), text({ props: { text: "B", dyn: {} } })])) }))
      .toBe(decideEngine({ config: cfg(projectSectionComponents([headline(), text({ props: { text: "B", dyn: {} } })])) }));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// B. withServerAttrs: the part root's tag
// ---------------------------------------------------------------------------------------------------------------------

type Render = (node: Node) => string;
const render: Render = node => renderComponent(node, design);
const ROOT = /<[a-z][^<>]* data-(?:component-type|lg-dyn)="[^"]+"[^<>]*>/;

/** What is wrong with `draw`'s part-root tag, for a headline with and without props.dyn. [] = right. */
function lookTagProblems(draw: Render): string[] {
  const problems: string[] = [];
  const id = lookId(PART_LOOK);
  const cases: [string, Partial<Node>][] = [
    ["no props.dyn", {}],
    ["empty props.dyn", { props: { text: "Your quote", dyn: {} } }],
  ];
  for (const [name, extra] of cases) {
    const bare = draw(headline(extra));
    const tagged = draw(headline({ ...extra, look: PART_LOOK }));
    if (bare.includes("data-lg-look")) problems.push(`${name}: a part without a look is tagged`);
    if (bare !== render(headline(extra))) problems.push(`${name}: no look but the markup changed`);
    const root = ROOT.exec(tagged)?.[0] ?? "";
    if (!root.includes(` data-lg-look="${id}"`)) problems.push(`${name}: the part root has no data-lg-look="${id}"`);
    if (tagged.split("data-lg-look=").length - 1 !== (root.includes("data-lg-look=") ? 1 : 0)) {
      problems.push(`${name}: data-lg-look is on an element other than the part root`);
    }
    if (tagged.replace(` data-lg-look="${id}"`, "") !== bare) problems.push(`${name}: the look changed more than the root tag`);
  }
  return problems;
}

describe("withServerAttrs tags the part root", () => {
  it("data-lg-look on the root only, with and without props.dyn; no look → byte-identical", () => {
    expect(lookTagProblems(render)).toEqual([]);
  });

  it("a look with nothing drawable (empty role) adds no tag; the same look gives the same id", () => {
    expect(render(headline({ look: { headline: {} } }))).toBe(render(headline()));
    expect(lookId({ headline: { "text.letter_spacing": 1.3, "text.colour": "#7B3F61" } })).toBe(lookId(PART_LOOK));
  });

  it("sits beside a part's existing server data-* attributes on the same root", () => {
    const dyn = { props: { text: "B", dyn: { motion: { enter: "fade" } } } };
    const bare = render(text(dyn));
    const html = render(text({ ...dyn, look: PART_LOOK }));
    const root = ROOT.exec(html)?.[0] ?? "";
    expect(ROOT.exec(bare)?.[0]).toContain('data-lg-motion="pending"');
    expect(root).toContain('data-component-type="TextBlock"');
    expect(root).toContain('data-lg-motion="pending"');
    expect(root).toContain(`data-lg-look="${lookId(PART_LOOK)}"`);
    expect(html.replace(` data-lg-look="${lookId(PART_LOOK)}"`, "")).toBe(bare);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// C. Canvas
// ---------------------------------------------------------------------------------------------------------------------

const content = (nodes: Node[]) => ({ components: nodes }) as LeadgenSectionContent;
/** A newer-engine section (its Text part stores a dyn option); `look` on the headline when given. */
const dynSection = (look?: Looks) => content([headline(look ? { look } : {}), text({ props: { text: "B", dyn: {} } })]);
/** An older-engine section: no part stores a dyn option. */
const plainSection = (look?: Looks) => content([headline(look ? { look } : {}), text()]);
const theme = (looks?: Looks): CanvasTheme => ({ design: tokens.design, roles: tokens.roles, ...(looks && { looks }) });
const sheet = (doc: string) => /^<style>([\s\S]*?)<\/style>/.exec(doc)?.[1] ?? "";

describe("studioCanvasDocument draws looks", () => {
  it("no looks → byte-identical canvas (newer and older engine, with and without a theme)", () => {
    for (const section of [dynSection(), plainSection()]) {
      expect(studioCanvasDocument(section, design, undefined, theme({}))).toBe(studioCanvasDocument(section, design, undefined, theme()));
      expect(studioCanvasDocument(section, design, undefined, theme({ headline: {} }))).toBe(studioCanvasDocument(section, design, undefined, theme()));
    }
    expect(sheet(studioCanvasDocument(dynSection(), design, undefined, theme()))).not.toContain(SCOPE);
  });

  it("theme looks: the newer-engine canvas sheet ends with the theme look sheet under the shared scope root", () => {
    const merged = mergeThemeLooks(SAVED, FUNNEL);
    const without = sheet(studioCanvasDocument(dynSection(), design, undefined, theme()));
    const css = sheet(studioCanvasDocument(dynSection(), design, undefined, theme(merged)));
    const added = themeLookSheet(LOOK_SCOPE, { saved: merged }, bp);
    expect(added).toContain(`${SCOPE} h1.lg-headline{`);
    expect(added).toContain("color:#2A6B4C!important");
    expect(added).toContain("@container lg-page (min-width: 640px)");
    expect(css).toBe(without + added);
  });

  it("part looks: a part-scope rule in the sheet and the matching tag on the part root in the canvas", () => {
    const id = lookId(PART_LOOK);
    const doc = studioCanvasDocument(dynSection(PART_LOOK), design, undefined, theme(SAVED));
    const parts = partLookSheet(LOOK_SCOPE, dynSection(PART_LOOK).components, bp);
    expect(parts).toContain(`[data-lg-look="${id}"]`);
    expect(parts).toContain("letter-spacing:1.3px!important");
    expect(sheet(doc)).toBe(sheet(studioCanvasDocument(dynSection(), design, undefined, theme())) +
      themeLookSheet(LOOK_SCOPE, { saved: SAVED }, bp) + parts);
    expect(doc).toMatch(new RegExp(`<h1 [^>]*data-lg-look="${id}"`));
    // Part looks are drawn without any theme looks too.
    expect(sheet(studioCanvasDocument(dynSection(PART_LOOK), design))).toBe(sheet(studioCanvasDocument(dynSection(), design)) + parts);
  });

  it("classic canvas and older-engine canvas: no look sheet added", () => {
    for (const [section, bare] of [[dynSection(PART_LOOK), dynSection()], [plainSection(PART_LOOK), plainSection()]] as const) {
      expect(studioCanvasDocument(bare, design, undefined, theme(SAVED), true)).toBe(studioCanvasDocument(bare, design, undefined, theme(), true));
      expect(sheet(studioCanvasDocument(section, design, undefined, theme(SAVED), true))).toBe(sheet(studioCanvasDocument(bare, design, undefined, theme(), true)));
    }
    expect(studioCanvasDocument(plainSection(), design, undefined, theme(SAVED))).toBe(studioCanvasDocument(plainSection(), design, undefined, theme()));
    expect(sheet(studioCanvasDocument(plainSection(PART_LOOK), design, undefined, theme(SAVED)))).not.toContain("data-lg-look");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Planted (green = the checker catches the violation)
// ---------------------------------------------------------------------------------------------------------------------

describe("planted", () => {
  it("a withServerAttrs copy that keeps the early return (no props.dyn → no tag) is caught by the no-props.dyn case", () => {
    const hasDyn = (n: Node) => typeof n.props?.dyn === "object" && n.props.dyn !== null && !Array.isArray(n.props.dyn);
    // The old early return: a part without a props.dyn object came back untouched, so its look never reached the root.
    const earlyReturn: Render = node => {
      if (hasDyn(node)) return render(node);
      const { look: _look, ...bare } = node;
      return render(bare as Node);
    };
    const found = lookTagProblems(earlyReturn);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(p => p.startsWith("no props.dyn:"))).toBe(true);
    expect(found).toContain(`no props.dyn: the part root has no data-lg-look="${lookId(PART_LOOK)}"`);
  });
});
