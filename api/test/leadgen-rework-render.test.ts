// LeadGen Rework P2 (S2.2) — server renderer fixture-driven proofs through the
// REAL renderComponent/renderSectionComponents/effectiveFrame. Contract:
// LEADGEN-REWORK-03-CONTRACT-PLAN.md §6.3 (label/helper), §6.5 (Other),
// §6.6 (✓-marker), §6.7 (columns/centering), §6.8 (slider types), §6.9
// (phone mask scaffold), §6.10 (address field-set), §10 (renderer removals),
// M5 (frames.ts effectiveFrame saved-template axis + its S2.2 follow-up round
// threading into resolver.ts's resolveEffectiveFrameOnly — the admin-layer
// call sites at frame-handlers.ts/quotes-handlers.ts resolve the DB row and
// are covered by their OWN existing suites via the follow-up gate's covering-
// suite count, not this file; this file proves the shared MECHANISM those
// call sites depend on).
//
// A-6a byte-identity sweep: the 4 named fixtures were captured from the REAL
// renderComponent BEFORE this slice's first edit landed (capture-first
// technique) — test/fixtures/p2-prerender/pre-p2-render.json. Every OTHER
// test in this file proves an ADDITIVE behavior (absent new props ⇒ no
// change) or the handful of deliberately-INTENTIONAL fixes this phase makes
// (§6.7's under-filled-grid column clamp + wrapped-last-row centering).

import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  renderComponent,
  renderSectionComponents,
  gridItemColumnEntries,
} from "../src/public/leadgen/components/presets";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { resolveTokens, validateTheme } from "../src/public/leadgen/designs/theme";
import type { ThemeJson } from "../src/public/leadgen/designs/theme";
import { effectiveFrame, FRAME_TEMPLATES, DEFAULT_FRAME_TEMPLATE_ID, parseSavedFrameTemplateDefaults } from "../src/public/leadgen/designs/frames";
import type { EffectiveFrameConfig } from "../src/public/leadgen/designs/frames";
import { resolveEffectiveFrameOnly } from "../src/public/leadgen/resolver";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import type { LgPublicConfig } from "../src/public/leadgen/runtime/state";

const DESIGN = defaultFunnelDesign;
const HERE = dirname(fileURLToPath(import.meta.url));

// The SAME effDesign/css helpers leadgen-p6a-theme.test.ts uses to exercise
// the button-style triple (Images 38-40) — resolveTokens returns the widened
// EFFECTIVE design funnelChromeCss/presets both accept.
type AnyDesign = Parameters<typeof funnelChromeCss>[0];
function effDesign(theme: ThemeJson): AnyDesign {
  return resolveTokens(DESIGN, theme).design as AnyDesign;
}
function css(design: AnyDesign): string {
  return funnelChromeCss(design, '[data-funnel-design="default-funnel"]');
}

// ---------------------------------------------------------------------------
// A-6a byte-identity sweep (capture-first fixtures)
// ---------------------------------------------------------------------------

describe("A-6a byte-identity sweep — pre-P2 fixtures render byte-identical", () => {
  const frozen = JSON.parse(
    readFileSync(join(HERE, "fixtures", "p2-prerender", "pre-p2-render.json"), "utf8"),
  ) as Record<string, string>;

  it("an un-labeled button group (4 choices, exact-fit at the default 2 columns)", () => {
    const node: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q_ubg",
      internal_field: "ubg",
      choices: [
        { label: "Red", value: "red", analytics_id: "a_red" },
        { label: "Blue", value: "blue", analytics_id: "a_blue" },
        { label: "Green", value: "green", analytics_id: "a_green" },
        { label: "Yellow", value: "yellow", analytics_id: "a_yellow" },
      ],
    } as LeadgenComponentNode;
    expect(renderComponent(node, DESIGN)).toBe(frozen["unlabeledButtonGroup"]);
  });

  it("a plain dropdown (no label/helper/default)", () => {
    const node: LeadgenComponentNode = {
      type: "DropdownQuestion",
      question_id: "q_dd",
      internal_field: "dd",
      choices: [
        { label: "One", value: "one", analytics_id: "a_one" },
        { label: "Two", value: "two", analytics_id: "a_two" },
      ],
      props: { placeholder: "Select…" },
    } as LeadgenComponentNode;
    expect(renderComponent(node, DESIGN)).toBe(frozen["plainDropdown"]);
  });

  it("a legacy address (no props.fields[] at all) — owner D3 (R2 P5): renders the 4-field default composite, re-captured off this SAME node", () => {
    const node: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q_addr",
      internal_field: "addr",
      required: true,
      props: { provider: "google" },
    } as LeadgenComponentNode;
    // B1/R1-1 re-mint: pinned bytes froze the defective nested data-lg-maps; flat shape per presets.ts flatMapsConfigJson — the fixture's data-lg-maps attr value was re-minted (see fixtures/p2-prerender/pre-p2-render.json), everything else in the byte-identity pin is unchanged.
    expect(renderComponent(node, DESIGN)).toBe(frozen["legacyAddress"]);
  });

  it("the migrated M7 slider shape (NumberRangeQuestion + slider_type:'single')", () => {
    const node: LeadgenComponentNode = {
      type: "NumberRangeQuestion",
      question_id: "q_slider",
      internal_field: "loan",
      props: { min: 10000, max: 1000000, default: 330000, slider_type: "single" },
    } as LeadgenComponentNode;
    expect(renderComponent(node, DESIGN)).toBe(frozen["migratedSlider"]);
  });
});

// ---------------------------------------------------------------------------
// §6.3 — label + helper additive extension to choice/dropdown/slider/address
// ---------------------------------------------------------------------------

describe("§6.3 — label/helper extends to choice/dropdown/slider/address renderers", () => {
  const LABEL = "Are you currently insured?";

  it("ButtonAnswerGroup: absent label ⇒ no .lg-label; authored label renders it above the group", () => {
    const base: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "f",
      choices: [{ label: "Yes", value: "yes", analytics_id: "a" }],
    } as LeadgenComponentNode;
    expect(renderComponent(base, DESIGN)).not.toContain("lg-label");
    const withLabel = { ...base, props: { label: LABEL } } as LeadgenComponentNode;
    const html = renderComponent(withLabel, DESIGN);
    expect(html).toContain(`<span class="lg-label">${LABEL}</span>`);
    expect(html.indexOf("lg-label")).toBeLessThan(html.indexOf("lg-answer-group"));
  });

  it("TwoButtonYesNo / IconCardAnswerGrid / ImageCardAnswerGrid / MultiChoiceCardGroup / DropdownQuestion / SearchableDropdownQuestion / NumberRangeQuestion all honor props.label additively", () => {
    const specs: LeadgenComponentNode[] = [
      { type: "TwoButtonYesNo", question_id: "q1", internal_field: "f1" } as LeadgenComponentNode,
      {
        type: "IconCardAnswerGrid",
        question_id: "q2",
        internal_field: "f2",
        choices: [{ label: "A", value: "a", analytics_id: "a", icon: "x" }],
      } as LeadgenComponentNode,
      {
        type: "ImageCardAnswerGrid",
        question_id: "q3",
        internal_field: "f3",
        choices: [{ label: "A", value: "a", analytics_id: "a" }],
      } as LeadgenComponentNode,
      {
        type: "MultiChoiceCardGroup",
        question_id: "q4",
        internal_field: "f4",
        choices: [{ label: "A", value: "a", analytics_id: "a" }],
      } as LeadgenComponentNode,
      {
        type: "DropdownQuestion",
        question_id: "q5",
        internal_field: "f5",
        choices: [{ label: "A", value: "a", analytics_id: "a" }],
      } as LeadgenComponentNode,
      {
        type: "SearchableDropdownQuestion",
        question_id: "q6",
        internal_field: "f6",
        choices: [{ label: "A", value: "a", analytics_id: "a" }],
      } as LeadgenComponentNode,
      {
        type: "NumberRangeQuestion",
        question_id: "q7",
        internal_field: "f7",
        props: { min: 0, max: 10, slider_type: "single" },
      } as LeadgenComponentNode,
    ];
    for (const spec of specs) {
      const bare = renderComponent(spec, DESIGN);
      expect(bare, `${spec.type} bare`).not.toContain("lg-label");
      const labeled = renderComponent({ ...spec, props: { ...spec.props, label: LABEL } } as LeadgenComponentNode, DESIGN);
      expect(labeled, `${spec.type} labeled`).toContain(`<span class="lg-label">${LABEL}</span>`);
    }
  });

  it("Address (per-field fields[] mode): ONE label above the whole field-set", () => {
    const node: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
      props: {
        label: "Your address",
        fields: [{ field: "street" }, { field: "city" }],
      },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).toContain(`<span class="lg-label">Your address</span>`);
    expect(html.match(/lg-label/g)?.length).toBe(1);
  });

  it("Address (legacy composite): absent label ⇒ no .lg-label; authored label renders it", () => {
    const bare: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
    } as LeadgenComponentNode;
    expect(renderComponent(bare, DESIGN)).not.toContain("lg-label");
    const labeled = { ...bare, props: { label: "Your address" } } as LeadgenComponentNode;
    expect(renderComponent(labeled, DESIGN)).toContain(`<span class="lg-label">Your address</span>`);
  });
});

// ---------------------------------------------------------------------------
// §6.5 — authored "Other" affordance (replaces choiceDisplay)
// ---------------------------------------------------------------------------

describe("§6.5 — authored props.other renders a trailing Other affordance", () => {
  const baseChoices = [
    { label: "Construction", value: "construction", analytics_id: "a_c" },
    { label: "Food Services", value: "food", analytics_id: "a_f" },
  ];
  const other = {
    enabled: true,
    label: "Other",
    choices: [{ label: "Agriculture", value: "agriculture", analytics_id: "a_ag" }],
  };

  it("ButtonAnswerGroup: base choices unchanged + one trailing Other trigger (chevron) + hidden native <select>", () => {
    const withOther: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "industry",
      choices: baseChoices,
      props: { other },
    } as LeadgenComponentNode;
    const html = renderComponent(withOther, DESIGN);
    // base choices intact
    expect(html).toContain('data-lg-choice="construction"');
    expect(html).toContain('data-lg-choice="food"');
    // trailing trigger: same family class, chevron, never itself a stored value
    const triggerTag = html.match(/<button[^>]*data-lg-other-trigger[^>]*>/)?.[0] ?? "";
    expect(triggerTag).toContain('class="lg-btn lg-btn-answer lg-other-trigger"');
    expect(triggerTag).not.toContain("data-value");
    expect(triggerTag).not.toContain("data-lg-choice");
    expect(html).toContain("<svg"); // the chevron
    // hidden native <select> with placeholder "Choose…" + authored values
    expect(html).toMatch(/<select[^>]*class="lg-input lg-other-select lg-other-panel"[^>]*hidden[^>]*>/);
    expect(html).toContain('<option value="" selected disabled>Choose…</option>');
    expect(html).toContain('<option value="agriculture" data-lg-choice="agriculture" data-analytics-id="a_ag">Agriculture</option>');
    // without props.other: no Other artifacts at all (byte-safe additive)
    const flat: LeadgenComponentNode = { ...withOther, props: {} } as LeadgenComponentNode;
    const flatHtml = renderComponent(flat, DESIGN);
    expect(flatHtml).not.toContain("lg-other-");
  });

  it("IconCardAnswerGrid / ImageCardAnswerGrid: the trailing Other affordance is card-styled", () => {
    for (const type of ["IconCardAnswerGrid", "ImageCardAnswerGrid"] as const) {
      const node: LeadgenComponentNode = {
        type,
        question_id: "q",
        internal_field: "biz",
        choices: baseChoices,
        props: { other },
      } as LeadgenComponentNode;
      const html = renderComponent(node, DESIGN);
      const triggerTag = html.match(/<button[^>]*data-lg-other-trigger[^>]*>/)?.[0] ?? "";
      expect(triggerTag, type).toContain('class="lg-card lg-other-trigger"');
      expect(html, type).toContain('<span class="lg-card-title">Other</span>');
      expect(html, type).toContain("lg-other-select");
    }
  });

  it("MultiChoiceCardGroup: NOT single-select ⇒ props.other is never rendered even if authored (matrix)", () => {
    const node: LeadgenComponentNode = {
      type: "MultiChoiceCardGroup",
      question_id: "q",
      internal_field: "features",
      choices: baseChoices,
      props: { other },
    } as LeadgenComponentNode;
    expect(renderComponent(node, DESIGN)).not.toContain("lg-other-");
  });

  it("selecting an Other value: the <select> carries data-lg-input so the EXISTING generic recording mechanism applies (no new engine code required)", () => {
    const node: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "industry",
      choices: baseChoices,
      props: { other },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).toMatch(/<select[^>]*data-lg-input[^>]*>/);
  });

  it("hostile props.other.label / choice content stays escaped", () => {
    const hostile: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "f",
      choices: baseChoices,
      props: {
        other: {
          enabled: true,
          label: "<script>alert(1)</script>",
          choices: [{ label: "<script>x</script>", value: "x", analytics_id: "a" }],
        },
      },
    } as LeadgenComponentNode;
    const html = renderComponent(hostile, DESIGN);
    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

// ---------------------------------------------------------------------------
// §6.6 — ✓-in-selected marker resolution (choice > node > theme)
// ---------------------------------------------------------------------------

describe("§6.6 — ✓-in-selected marker resolution order", () => {
  const choices = [
    { label: "Yes", value: true, analytics_id: "a_yes" },
    { label: "No", value: false, analytics_id: "a_no" },
  ];

  it("neither layer set ⇒ wash (no mark markup) — byte-identical to pre-§6.6", () => {
    const node: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "f",
      choices,
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).not.toContain("lg-check-badge");
    expect(html).not.toContain("lg-check-hollow");
  });

  it("node-level props.selected_marker:'mark' applies to every choice", () => {
    const node: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "f",
      choices,
      props: { selected_marker: "mark" },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect((html.match(/lg-check-badge/g) ?? []).length).toBe(2);
    expect((html.match(/lg-check-hollow/g) ?? []).length).toBe(2);
    // the theme-level data-card-select gate opens too (styles.ts consumption hook)
    expect(html).toContain('data-card-select="mark"');
  });

  it("per-choice style.selected_marker OVERRIDES the node-level value for that ONE choice", () => {
    const node: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "f",
      choices: [
        { ...choices[0]!, style: { selected_marker: "wash" } },
        { ...choices[1]!, style: { selected_marker: "mark" } },
      ],
      props: { selected_marker: "mark" },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    // exactly ONE mark rendering (the second choice's per-choice override wins
    // over the node-level 'mark' for the FIRST choice, which resolves 'wash').
    expect((html.match(/lg-check-badge/g) ?? []).length).toBe(1);
  });

  it("TwoButtonYesNo also honors the SAME resolution chain (choice via yesStyle/noStyle > node > theme)", () => {
    const node: LeadgenComponentNode = {
      type: "TwoButtonYesNo",
      question_id: "q",
      internal_field: "f",
      props: { yesStyle: { selected_marker: "mark" } },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect((html.match(/lg-check-badge/g) ?? []).length).toBe(1);
  });

  it("IconCardAnswerGrid: per-card markCheck resolves the SAME chain (extends the pre-§6.6 theme-only ternary)", () => {
    const node: LeadgenComponentNode = {
      type: "IconCardAnswerGrid",
      question_id: "q",
      internal_field: "f",
      choices: [
        { label: "A", value: "a", analytics_id: "a", icon: "x", style: { selected_marker: "mark" } },
        { label: "B", value: "b", analytics_id: "b", icon: "y" },
      ],
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect((html.match(/lg-card-check/g) ?? []).length).toBe(1);
    expect(html).toContain('data-card-select="mark"'); // gate opens for the ONE mark card
  });

  // Follow-up round (coordinator-directed): AC #4 needs the ✓ to actually
  // RENDER on buttons, not just carry markup — styles.ts now emits a
  // button-family sibling of pushButtonStyleRules' existing card-mark branch
  // (~line 159-191 there). These two tests prove (a) the CSS rule text
  // targets the button family with the SAME selector triplet/sizes the card
  // branch uses, and (b) the rendered markup carries exactly the class hooks
  // that CSS keys on — the visual pixel proof itself stays with the P6
  // journeys (Playwright), per the coordinator's scope note.
  it("CSS: a theme selecting 'mark' emits the button-family sibling rule (resting hollow + hidden badge + selected swap)", () => {
    const design = effDesign({ button_defaults: { selected: "mark" } });
    const sheet = css(design);
    // resting: the hollow circle is styled unconditionally under the gate.
    expect(sheet).toContain('.lg-answer-group[data-card-select="mark"] .lg-check-hollow');
    // the filled badge exists but starts hidden.
    expect(sheet).toMatch(/\.lg-answer-group\[data-card-select="mark"\] \.lg-check-badge\{[^}]*display:none/);
    // selected-state triplet swaps which one paints (mirrors the card branch
    // 1:1 — .lg-selected / [aria-checked="true"] / [data-selected="true"]).
    expect(sheet).toContain('.lg-answer-group[data-card-select="mark"] .lg-btn-answer.lg-selected .lg-check-hollow');
    expect(sheet).toContain('.lg-answer-group[data-card-select="mark"] .lg-btn-answer[aria-checked="true"] .lg-check-hollow');
    expect(sheet).toContain('.lg-answer-group[data-card-select="mark"] .lg-btn-answer[data-selected="true"] .lg-check-hollow');
    expect(sheet).toMatch(
      /\.lg-answer-group\[data-card-select="mark"\] \.lg-btn-answer\.lg-selected \.lg-check-badge[^{]*\{display:inline-flex\}/,
    );
    // P0 pack sizes (studio-panels.html .lg-check-badge/.lg-check-hollow):
    // 17px hollow, 19px badge — reused verbatim, not re-invented.
    expect(sheet).toMatch(/\.lg-check-hollow\{width:17px;height:17px/);
    expect(sheet).toMatch(/\.lg-check-badge\{display:none;width:19px;height:19px/);
  });

  it("CSS: 'wash' (default) theme emits NONE of the button-mark rules — byte-safe additive", () => {
    const sheet = css(effDesign({}));
    expect(sheet).not.toContain("lg-check-hollow");
    expect(sheet).not.toContain("lg-check-badge");
  });

  it("rendered-selected-button: the markup carries exactly the hooks the emitted CSS keys on (mark theme + a mark-resolved button)", () => {
    const design = effDesign({ button_defaults: { selected: "mark" } });
    const sheet = css(design);
    const node: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "f",
      choices: [
        { label: "Yes", value: "yes", analytics_id: "a_yes" },
        { label: "No", value: "no", analytics_id: "a_no" },
      ],
    } as LeadgenComponentNode;
    const html = renderComponent(node, design as never);
    // group root: the CSS gate attribute the sheet's selector requires.
    expect(html).toContain('data-card-select="mark"');
    // every choice carries BOTH spans (server can't know client selection
    // state; CSS alone decides which paints — proven by the CSS test above).
    expect((html.match(/lg-check-hollow/g) ?? []).length).toBe(2);
    expect((html.match(/lg-check-badge/g) ?? []).length).toBe(2);
    // the runtime toggles .lg-selected/[aria-checked=true] on click (engine.ts,
    // out of this slice) — simulate that ONE hop and confirm the emitted CSS
    // sheet contains a rule literally selecting this exact combination, so
    // the marker is provably visible once the engine flips the class.
    const selectedButton = html.replace(
      '<button type="button" class="lg-btn lg-btn-answer" role="radio" aria-checked="false" data-value="yes"',
      '<button type="button" class="lg-btn lg-btn-answer lg-selected" role="radio" aria-checked="true" data-value="yes"',
    );
    expect(selectedButton).toContain('class="lg-btn lg-btn-answer lg-selected" role="radio" aria-checked="true"');
    expect(sheet).toContain(".lg-btn-answer.lg-selected .lg-check-badge");
    expect(sheet).toMatch(/\.lg-check-badge[^{]*\{display:inline-flex\}$/m);
  });

  // -------------------------------------------------------------------------
  // OWNER REPORT 2026-08-18 (verbatim): "In the 'Leadgen' --> 'Sections' menu,
  // this feature doesn't work for 'multi-select card' element (it's supposed to
  // add a leading circle + ✓ inside it as marked in the screenshot)."
  //
  // Measured on his OWN stored node (production section 40 "Home Security
  // Features" — props.selected_marker:"mark", saved the moment he clicked it),
  // rendered under his OWN theme (theme_json IS NULL on all 15 funnels):
  //   1. renderMultiChoiceCardGroup was the ONE answer family that never read
  //      the prop — no data-card-select stamp, no marker span. A plain no-op.
  //   2. the card family was excluded from the demand-driven CSS hatch the
  //      button family got, so the single-select grids' <span class=
  //      "lg-card-check">✓</span> shipped with ZERO rules on an un-themed
  //      funnel: a bare inline ✓ on EVERY card, resting and selected alike.
  // -------------------------------------------------------------------------

  const multiNode = (
    props: Record<string, unknown>,
    choiceStyles: (Record<string, unknown> | undefined)[] = [],
  ): LeadgenComponentNode =>
    ({
      type: "MultiChoiceCardGroup",
      question_id: "q_msyflduv_153f",
      internal_field: "field_msyflduv_153f",
      answer_type: "array",
      choices: [
        { label: "Cameras", value: "cameras", analytics_id: "cameras", style: choiceStyles[0] },
        { label: "Motion sensors", value: "motion_sensors", analytics_id: "motion_sensors", style: choiceStyles[1] },
      ],
      props,
    }) as unknown as LeadgenComponentNode;

  it("MultiChoiceCardGroup: props.selected_marker:'mark' paints a LEADING circle + ✓ on every card", () => {
    const html = renderComponent(multiNode({ selected_marker: "mark" }), DESIGN);
    // the CSS gate attribute, on the card grid root this family stamps.
    expect(html).toContain('data-card-select="mark"');
    // both spans on both cards — the server cannot know client selection, so
    // CSS alone decides which of the pair paints (same contract as buttons).
    expect((html.match(/lg-check-hollow/g) ?? []).length).toBe(2);
    expect((html.match(/lg-check-badge/g) ?? []).length).toBe(2);
    // LEADING: the pair opens inside its own card BEFORE the title — the
    // owner's word, and what puts the marker in the grid's first column.
    expect(html).toMatch(
      /<button [^>]*data-lg-choice="cameras"[^>]*><span class="lg-check-hollow"[^>]*><\/span><span class="lg-check-badge"[^>]*>.*?<\/span><span class="lg-card-title">Cameras</,
    );
  });

  it("MultiChoiceCardGroup: per-choice style.selected_marker overrides the node value (same chain as every sibling)", () => {
    const html = renderComponent(
      multiNode({ selected_marker: "mark" }, [{ selected_marker: "wash" }, undefined]),
      DESIGN,
    );
    expect((html.match(/lg-check-badge/g) ?? []).length).toBe(1);
    expect(html).toContain('data-card-select="mark"'); // gate opens for the ONE
  });

  it("MultiChoiceCardGroup: no marker authored ⇒ no marker markup, no stamp (byte-identical to pre-fix)", () => {
    const html = renderComponent(multiNode({}), DESIGN);
    expect(html).not.toContain("lg-check-hollow");
    expect(html).not.toContain("lg-check-badge");
    expect(html).not.toContain("data-card-select");
  });

  it("the author-opted CARD ✓ is STYLED on the default design — the card family's own demand-driven rules", () => {
    const html = renderSectionComponents([multiNode({ selected_marker: "mark" })], DESIGN);
    expect(html).toContain("<style>");
    // resting ring + hidden filled disc, the P0 pack's own 17/19px sizes.
    expect(html).toMatch(/\.lg-card-multi \.lg-check-hollow\{width:17px;height:17px/);
    expect(html).toMatch(/\.lg-card-multi \.lg-check-badge\{display:none;width:19px;height:19px/);
    expect(html).toContain(`background:${DESIGN.color.primary}`); // the disc
    expect(html).toContain('stroke="#fff"'); // the ✓, reversed out of the disc
    // LEADING placement: a self-sizing ring column + a text column that takes
    // the rest. justify-content:normal is load-bearing — it defeats the base
    // rule's `center`, which would let each row center its own pair and leave
    // the rings ragged down a stack (measured 554/529/510/521px).
    expect(html).toMatch(
      /\.lg-card-multi\{display:grid;grid-template-columns:auto 1fr;justify-content:normal;column-gap:0\.5rem\}/,
    );
    expect(html).toMatch(
      /\.lg-check-hollow,[^{]*\.lg-check-badge\{grid-column:1;grid-row:1 \/ -1;align-self:center\}/,
    );
    expect(html).toMatch(/\.lg-card-title,[^{]*\.lg-card-desc\{grid-column:2\}/);
    // The ring's footprint comes out of the card's own arithmetic — NOT a
    // hand-computed gutter, which cost his live 148px cards 51px of label width
    // (112px → 61px). Nothing may override the card's padding.
    expect(html).not.toContain("padding-left:calc(");
    // the selected-state swap (3-selector list, so match the rule shape).
    expect(html).toMatch(
      /\.lg-card-grid\[data-card-select="mark"\] \.lg-card-multi\.lg-selected \.lg-check-badge[^{]*\{display:flex\}/,
    );
    expect(html).toMatch(
      /\.lg-card-grid\[data-card-select="mark"\] \.lg-card-multi\.lg-selected \.lg-check-hollow[^{]*\{display:none\}/,
    );
  });

  it("the SINGLE-select grids' corner ✓ is styled on the default design too (it shipped ruleless)", () => {
    const node: LeadgenComponentNode = {
      type: "IconCardAnswerGrid",
      question_id: "q",
      internal_field: "f",
      choices: [{ label: "A", value: "a", analytics_id: "a", icon: "x" }],
      props: { selected_marker: "mark" },
    } as unknown as LeadgenComponentNode;
    const html = renderSectionComponents([node], DESIGN);
    expect(html).toContain('class="lg-card-check"');
    // the rule that HIDES it until selected — absent before, which is exactly
    // why the bare ✓ sat on every card.
    expect(html).toMatch(/\.lg-card-grid\[data-card-select="mark"\] \.lg-card-check\{[^}]*display:none/);
    expect(html).toMatch(
      /\.lg-card-grid\[data-card-select="mark"\] \.lg-card\.lg-selected \.lg-card-check[^{]*\{display:flex\}/,
    );
  });

  it("BYTE-SAFE: a card section that never opts in adds NOTHING (no style block, no marker, no stamp)", () => {
    const html = renderSectionComponents([multiNode({})], DESIGN);
    expect(html).not.toContain("<style");
    expect(html).not.toContain("lg-check-");
    expect(html).not.toContain("data-card-select");
    // and the chrome sheet stays clean — the theme gate is untouched.
    expect(funnelChromeCss(DESIGN)).not.toContain("lg-card-multi");
  });

  it("a mark THEME ships the card rules in its own sheet and the section adds NO duplicate block", () => {
    const design = effDesign({ button_defaults: { selected: "mark" } });
    expect(css(design)).toMatch(/\.lg-card-multi \.lg-check-hollow\{width:17px/);
    const html = renderSectionComponents([multiNode({ selected_marker: "mark" })], design as never);
    expect(html).not.toContain("<style");
  });
});

// ---------------------------------------------------------------------------
// §6.7 — columns = min(authored, choiceCount); wrapped last row centered
// ---------------------------------------------------------------------------

describe("§6.7 — columns clamp + wrapped-last-row centering (L-195)", () => {
  const cardsOf = (n: number): { label: string; value: string; analytics_id: string; icon: string }[] =>
    Array.from({ length: n }, (_, i) => ({ label: `C${i}`, value: `c${i}`, analytics_id: `a${i}`, icon: "x" }));

  it("2-card component (unauthored, design default 3): renders 2 columns, no ghost cell", () => {
    const node: LeadgenComponentNode = {
      type: "IconCardAnswerGrid",
      question_id: "q",
      internal_field: "f",
      choices: cardsOf(2),
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).toContain("--lg-cols:2");
    // exact-fit (2 choices / 2 cols, remainder 0) ⇒ no centering override needed
    expect(html).not.toContain("justify-content:center");
    expect(html).not.toContain("grid-column-start");
  });

  it("F1 FIX-FIRST: 5-card component at the design default (3 cols) — wrapped last row (2 items) is TRUE centered geometry, not just a start-attribute count", () => {
    const node: LeadgenComponentNode = {
      type: "IconCardAnswerGrid",
      question_id: "q",
      internal_field: "f",
      choices: cardsOf(5),
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    // --lg-cols itself is UNCHANGED (still the logical column count, and
    // styles.ts's shared class rule text stays functionally the same shape
    // for --lg-cols — every pre-fix consumer of it keeps seeing the truth).
    expect(html).toContain("--lg-cols:3");
    // F2 fix (adversarial review, 2026-07-22): the doubled track count rides
    // an inline CUSTOM PROPERTY, --lg-tracks — NOT a literal
    // grid-template-columns override (F1's original shape out-ranked the
    // mobile collapse rule via inline-style specificity; a custom property
    // cannot out-rank anything, so the class rule — and the mobile rule that
    // beats IT normally — stay in full control). A half-track offset is what
    // lets a centered EVEN remainder be expressed at all; see
    // gridItemColumnEntries's own comment for the full pixel-equivalence
    // proof. Pre-F1 neither this property nor any override existed.
    expect(html).toContain("--lg-tracks:repeat(6, minmax(0, 1fr))");
    // L-195: an EXPLICIT track/justify rule, never margin:auto on an inline box.
    expect(html).toContain("justify-content:center");
    expect(html).not.toMatch(/margin(-left|-right)?\s*:\s*auto/);
    // EVERY card (full rows AND the trailing row alike) spans 2 of the
    // doubled half-tracks — this is what keeps a full row's rendered width
    // pixel-identical to the pre-fix single-track grid despite doubling. F2
    // FOLLOW-UP: this rides the SAME inline-custom-property shape as
    // --lg-tracks (--lg-gc-end) — a literal inline grid-column-end would
    // ALSO out-rank the mobile reset that neutralizes it once the container
    // collapses to 1 column (live-measured before this fix: 5 implicit
    // tracks, "133px 38px 38px 38px 38px", not one full-width column).
    const spans = [...html.matchAll(/--lg-gc-end:span 2/g)];
    expect(spans.length).toBe(5);
    // ONLY the trailing 2 cards (indices 3,4) carry an explicit --lg-gc-start
    // — the TRUE, half-track-precise centered offsets (2 and 4). Pre-fix,
    // Math.floor((3-2)/2)=0 gave starts [1,2] (LEFT-ALIGNED, column 3 empty)
    // — this exact assertion is what the pre-fix code FAILED (fail-before/
    // pass-after, hand-verified: reverting gridItemColumnEntries to the old
    // Math.floor formula makes this `toEqual` fail with [1,2]).
    const starts = [...html.matchAll(/--lg-gc-start:(\d+)/g)].map((m) => Number(m[1]));
    expect(starts).toEqual([2, 4]);
  });

  it("author override columns:1..5 clamped to choiceCount (min(authored, count))", () => {
    const node: LeadgenComponentNode = {
      type: "IconCardAnswerGrid",
      question_id: "q",
      internal_field: "f",
      choices: cardsOf(2),
      props: { columns: 5 },
    } as LeadgenComponentNode;
    expect(renderComponent(node, DESIGN)).toContain("--lg-cols:2");
  });

  it("F1 FIX-FIRST: ButtonAnswerGroup — the SAME doubled-track centering rule applies (unified with cards), now WITH an explicit centered grid-column-start", () => {
    const node: LeadgenComponentNode = {
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "f",
      choices: cardsOf(5).map((c) => ({ label: c.label, value: c.value, analytics_id: c.analytics_id })),
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    // 5 choices, unauthored ⇒ effective (logical) cols = min(design-default 2,
    // 5) = 2, remainder 1 ⇒ hasPartialRow true. --lg-cols itself is STILL not
    // emitted (2 already equals the CSS default — the pre-fix, byte-identical
    // emitOverride gate is completely untouched by F1/F2). F2 fix: a partial
    // row carries the doubled value (4) as the inline CUSTOM PROPERTY
    // --lg-tracks, not a literal grid-template-columns override — buttons
    // have no mobile collapse rule to out-rank (this bug never actually hit
    // them), but the same custom-property shape applies here too for
    // consistency and to future-proof against one ever being added.
    expect(html).not.toContain("--lg-cols");
    expect(html).toContain("--lg-tracks:repeat(4, minmax(0, 1fr))");
    expect(html).toContain("justify-content:center");
    // every button spans 2 half-tracks (5 total, full row + trailing alike) —
    // via --lg-gc-end, the SAME F2-follow-up custom-property shape --lg-tracks
    // uses (buttons never collapse on mobile, so this never actually broke
    // for them, but the shape is shared for consistency).
    const spans = [...html.matchAll(/--lg-gc-end:span 2/g)];
    expect(spans.length).toBe(5);
    // ONLY the 1 trailing button (index 4) carries an explicit --lg-gc-start
    // — centered at half-track line 2 (empty half-tracks = 2*(2-1)=2, split 1
    // each side ⇒ start = 1+1+0 = 2).
    const starts = [...html.matchAll(/--lg-gc-start:(\d+)/g)].map((m) => Number(m[1]));
    expect(starts).toEqual([2]);
  });

  it("mobile columns are unchanged (tokens.ts answerGrid/iconCardGrid mobile slots untouched by this slice)", () => {
    expect(DESIGN.iconCardGrid.columnsMobile).toBe(1);
  });

  // -------------------------------------------------------------------------
  // F1 FIX-FIRST (adversarial review, 2026-07-22) — gridItemColumnEntries
  // direct unit proof. The reviewer's named boundary matrix: 5-in-3 and
  // 2-in-3 (remainder 2, the EVEN case the pre-fix Math.floor formula got
  // wrong) vs. 4-in-3 and 7-in-3 (remainder 1, the ODD/single-leftover case
  // that "happened to work" pre-fix). "2-in-3" (2 TOTAL items forced into 3
  // columns) can never actually reach renderComponent's pipeline —
  // planGridColumns always clamps cols<=choiceCount, so a 2-choice grid's
  // effective cols can never exceed 2 — this is a direct call of the
  // exported pure function, proving the geometry math generalizes correctly
  // independent of the CURRENT clamp's reachability, not just at the one
  // total (5) the render pipeline can actually produce.
  // -------------------------------------------------------------------------
  describe("F1 FIX-FIRST — gridItemColumnEntries (direct unit proof, all 4 named boundary cases)", () => {
    it("5-in-3 (remainder 2): full row spans-only, trailing pair centered at half-track lines 2 and 4", () => {
      expect(gridItemColumnEntries(0, 5, 3)).toEqual({ "--lg-gc-end": "span 2" });
      expect(gridItemColumnEntries(1, 5, 3)).toEqual({ "--lg-gc-end": "span 2" });
      expect(gridItemColumnEntries(2, 5, 3)).toEqual({ "--lg-gc-end": "span 2" });
      expect(gridItemColumnEntries(3, 5, 3)).toEqual({ "--lg-gc-start": "2", "--lg-gc-end": "span 2" });
      expect(gridItemColumnEntries(4, 5, 3)).toEqual({ "--lg-gc-start": "4", "--lg-gc-end": "span 2" });
    });

    it("2-in-3 (remainder 2, the minimal boundary case — not reachable via the clamp pipeline): the SAME centered positions as 5-in-3's trailing pair", () => {
      expect(gridItemColumnEntries(0, 2, 3)).toEqual({ "--lg-gc-start": "2", "--lg-gc-end": "span 2" });
      expect(gridItemColumnEntries(1, 2, 3)).toEqual({ "--lg-gc-start": "4", "--lg-gc-end": "span 2" });
    });

    it("4-in-3 (remainder 1, single leftover — the parity that 'happened to work' pre-fix): still dead-center, now via the SAME doubled mechanism as every other remainder", () => {
      expect(gridItemColumnEntries(0, 4, 3)).toEqual({ "--lg-gc-end": "span 2" });
      expect(gridItemColumnEntries(1, 4, 3)).toEqual({ "--lg-gc-end": "span 2" });
      expect(gridItemColumnEntries(2, 4, 3)).toEqual({ "--lg-gc-end": "span 2" });
      expect(gridItemColumnEntries(3, 4, 3)).toEqual({ "--lg-gc-start": "3", "--lg-gc-end": "span 2" });
    });

    it("7-in-3 (remainder 1, a LATER wrapped row): the same single-leftover centering — index arithmetic stays correct past the first full row-of-rows", () => {
      expect(gridItemColumnEntries(6, 7, 3)).toEqual({ "--lg-gc-start": "3", "--lg-gc-end": "span 2" });
      // the 6 preceding items (two full rows of 3) are span-only, no start.
      for (let i = 0; i < 6; i++) {
        expect(gridItemColumnEntries(i, 7, 3)).toEqual({ "--lg-gc-end": "span 2" });
      }
    });

    it("exact-fit (remainder 0) emits {} — byte-identical to pre-fix for every P2a/P3a backcompat fixture", () => {
      expect(gridItemColumnEntries(0, 6, 3)).toEqual({});
      expect(gridItemColumnEntries(5, 6, 3)).toEqual({});
      expect(gridItemColumnEntries(0, 4, 2)).toEqual({});
    });

    it("guard clauses (cols<=1 or total<=0) — unchanged from the pre-fix function, always {}", () => {
      expect(gridItemColumnEntries(0, 5, 1)).toEqual({});
      expect(gridItemColumnEntries(0, 0, 3)).toEqual({});
      expect(gridItemColumnEntries(0, -1, 3)).toEqual({});
    });
  });
});

// ---------------------------------------------------------------------------
// §6.8 — slider types (5 markups, one NumberRangeQuestion catalog entry)
// ---------------------------------------------------------------------------

describe("§6.8 — slider_type dispatch (5 markups)", () => {
  const base = { type: "NumberRangeQuestion" as const, question_id: "q", internal_field: "amt" };

  it("single (default when slider_type absent): the pre-§6.8 shape, native range input + value/track/minmax", () => {
    const html = renderComponent({ ...base, props: { min: 0, max: 100, default: 50 } } as LeadgenComponentNode, DESIGN);
    expect(html).toContain('class="lg-range"');
    expect(html).toContain('type="range"');
    expect(html).toContain("lg-range-value");
    expect(html).toContain("lg-range-minmax");
    expect(html).not.toContain("data-slider-type");
  });

  it("stepper: single + −/＋ buttons (S2.3 engine contract: data-lg-step=\"dec\"/\"inc\"), step required (author-supplied)", () => {
    const html = renderComponent(
      { ...base, props: { min: 0, max: 10, default: 3, step: 1, slider_type: "stepper" } } as LeadgenComponentNode,
      DESIGN,
    );
    expect(html).toContain('data-slider-type="stepper"');
    expect(html).toContain('data-lg-step="dec"');
    expect(html).toContain('data-lg-step="inc"');
    expect(html).toMatch(/<input[^>]*type="range"[^>]*data-lg-input/);
  });

  it("from_to: two number inputs, each WRAPPED in [data-lg-field=\"{base}_min|_max\"] containing its own [data-lg-input] (S2.3 engine contract)", () => {
    const html = renderComponent(
      { ...base, props: { min: 0, max: 100000, step: 5000, slider_type: "from_to" } } as LeadgenComponentNode,
      DESIGN,
    );
    expect(html).toContain('data-slider-type="from_to"');
    expect(html).toMatch(/<span data-lg-field="amt_min"><input[^>]*type="number"[^>]*data-lg-input/);
    expect(html).toMatch(/<span data-lg-field="amt_max"><input[^>]*type="number"[^>]*data-lg-input/);
  });

  it("dual_range: two drag handles (native range inputs), each WRAPPED in [data-lg-field], SAME _min/_max data contract as from_to", () => {
    const html = renderComponent(
      { ...base, props: { min: 0, max: 100, step: 1, slider_type: "dual_range" } } as LeadgenComponentNode,
      DESIGN,
    );
    expect(html).toContain('data-slider-type="dual_range"');
    // each handle: a [data-lg-field] wrapper CONTAINING (not necessarily
    // immediately preceding) its own type=range [data-lg-input] — the track
    // div sits between the wrapper's open tag and the input.
    expect(html).toMatch(/<span data-lg-field="amt_min">(?:(?!<\/span>).)*<input[^>]*type="range"[^>]*data-lg-input(?:(?!<\/span>).)*<\/span>/);
    expect(html).toMatch(/<span data-lg-field="amt_max">(?:(?!<\/span>).)*<input[^>]*type="range"[^>]*data-lg-input(?:(?!<\/span>).)*<\/span>/);
  });

  it("radial: 'single' substrate — ONE real native range input carries role=slider; the conic-gradient arc is a PURELY presentational, aria-hidden wrapper (no competing slider landmark)", () => {
    const html = renderComponent(
      { ...base, props: { min: 0, max: 100, default: 45, slider_type: "radial" } } as LeadgenComponentNode,
      DESIGN,
    );
    expect(html).toContain('data-slider-type="radial"');
    expect(html).toContain("conic-gradient(");
    expect(html).toMatch(/<input[^>]*type="range"[^>]*data-lg-input/);
    // exactly ONE role="slider" in the whole component (the real input).
    expect((html.match(/role="slider"/g) ?? []).length).toBe(1);
    expect(html).toMatch(/<div class="lg-range-radial-outer" aria-hidden="true"/);
  });

  it("currency_affix is display-only: toggles the $ format WITHOUT touching node.type/answer_type (the Image9 fix)", () => {
    const withAffix = renderComponent({ ...base, props: { min: 0, max: 100, default: 10, currency_affix: true } } as LeadgenComponentNode, DESIGN);
    const without = renderComponent({ ...base, props: { min: 0, max: 100, default: 10, currency_affix: false } } as LeadgenComponentNode, DESIGN);
    expect(withAffix).toContain('data-format="currency"');
    expect(without).toContain('data-format="number"');
  });

  it("§10 seam: a stored node of ANY extinct type (RangeQuestion/CurrencyRangeQuestion/MultiQuestionGrid/OtherGroupSelector) renders the fail-safe box, NEVER its old widget or a 500 (L-192)", () => {
    for (const type of ["RangeQuestion", "CurrencyRangeQuestion", "MultiQuestionGrid", "OtherGroupSelector"]) {
      let html = "";
      expect(() => {
        html = renderComponent(
          { type, question_id: "q", internal_field: "amt", choices: [], props: { min: 0, max: 100, default: 50 } } as unknown as LeadgenComponentNode,
          DESIGN,
        );
      }, type).not.toThrow();
      expect(html, type).toContain('class="lg-mqg-empty"'); // the fail-safe box (hidden live, shown in preview)
      expect(html, type).not.toContain('class="lg-range"'); // no slider render for an extinct type
    }
  });
});

// ---------------------------------------------------------------------------
// §6.9 / M8 — phone mask scaffold
// ---------------------------------------------------------------------------

describe("§6.9 / M8 — phone mask scaffold render", () => {
  it("a valid mask pattern compiles to a scaffold + digit-count data hook + a fallback placeholder", () => {
    const node: LeadgenComponentNode = {
      type: "PhoneInputQuestion",
      question_id: "q",
      internal_field: "phone",
      props: { phone_format: { mask: { pattern: "(3) 3-4" } } },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).toContain('data-lg-mask-scaffold="(___) ___-____"');
    expect(html).toContain('data-lg-mask-digits="10"');
    expect(html).toContain('placeholder="(___) ___-____"');
    expect(html).toContain('type="tel"');
    expect(html).toContain("data-lg-input");
  });

  it("an authored props.placeholder always wins over the mask-scaffold fallback", () => {
    const node: LeadgenComponentNode = {
      type: "PhoneInputQuestion",
      question_id: "q",
      internal_field: "phone",
      props: { phone_format: { mask: { pattern: "(3) 3-4" } }, placeholder: "Cell number" },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).toContain('placeholder="Cell number"');
    expect(html).not.toContain('placeholder="(___) ___-____"');
  });

  it("NO mask (absent props.phone_format, or a legacy nanp/e164_intl/il preset string) ⇒ byte-identical plain <input> — no mask data hooks", () => {
    const bare: LeadgenComponentNode = { type: "PhoneInputQuestion", question_id: "q", internal_field: "phone" } as LeadgenComponentNode;
    const html = renderComponent(bare, DESIGN);
    expect(html).not.toContain("data-lg-mask-scaffold");
    expect(html).not.toContain("data-lg-mask-digits");
    const legacyPreset: LeadgenComponentNode = {
      type: "PhoneInputQuestion",
      question_id: "q",
      internal_field: "phone",
      props: { phone_format: "nanp" },
    } as LeadgenComponentNode;
    expect(renderComponent(legacyPreset, DESIGN)).not.toContain("data-lg-mask-scaffold");
  });

  it("a grammar-invalid mask pattern parses to undefined ⇒ falls back to the plain unmask render (never throws)", () => {
    const node: LeadgenComponentNode = {
      type: "PhoneInputQuestion",
      question_id: "q",
      internal_field: "phone",
      props: { phone_format: { mask: { pattern: "(3x) 3-4" } } },
    } as LeadgenComponentNode;
    expect(() => renderComponent(node, DESIGN)).not.toThrow();
    expect(renderComponent(node, DESIGN)).not.toContain("data-lg-mask-scaffold");
  });
});

// ---------------------------------------------------------------------------
// §6.10 / M9 — address field-set render
// ---------------------------------------------------------------------------

describe("§6.10 / M9 — address renders per props.fields[]", () => {
  it("4-field order (street/city/state/zip): 4 separate inputs, in author order, each self-declaring data-lg-field", () => {
    const node: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
      props: {
        fields: [
          { field: "street", mode: "autofill" },
          { field: "city", mode: "autofill" },
          { field: "state", mode: "autofill" },
          { field: "zip", mode: "autofill", validation: "zip5" },
        ],
      },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    const order = ["addr_street", "addr_city", "addr_state", "addr_zip"];
    let lastIndex = -1;
    for (const field of order) {
      const idx = html.indexOf(`data-lg-field="${field}"`);
      expect(idx, field).toBeGreaterThan(lastIndex);
      lastIndex = idx;
    }
    // default per-kind placeholders (pack pins: Street address/City/State/ZIP code)
    expect(html).toContain('placeholder="Street address"');
    expect(html).toContain('placeholder="City"');
    expect(html).toContain('placeholder="State"');
    expect(html).toContain('placeholder="ZIP code"');
    // zip5 validation renders the native numeric hint
    expect(html).toMatch(/inputmode="numeric" pattern="\\d\{5\}" maxlength="5"/);
    // exactly ONE data-lg-maps wrapper (the autocomplete-driving field — street, first autofill)
    expect((html.match(/data-lg-maps/g) ?? []).length).toBe(1);
  });

  it("a subset (street + zip only) renders exactly those 2 fields, in that order", () => {
    const node: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
      props: { fields: [{ field: "street" }, { field: "zip", validation: "zip5" }] },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).not.toContain('data-lg-field="addr_city"');
    expect(html).not.toContain('data-lg-field="addr_state"');
    expect(html.indexOf('data-lg-field="addr_street"')).toBeLessThan(html.indexOf('data-lg-field="addr_zip"'));
  });

  it("per-field custom label overrides the default placeholder", () => {
    const node: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
      props: { fields: [{ field: "street", label: "Property address" }] },
    } as LeadgenComponentNode;
    expect(renderComponent(node, DESIGN)).toContain('placeholder="Property address"');
  });

  it("full_address alone renders ONE composite input (today's exact semantics), never a per-field set", () => {
    const node: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
      props: { fields: [{ field: "full_address" }] },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).toContain("lg-address-input");
    expect(html).not.toContain("lg-address-field-wrap");
    expect((html.match(/<input/g) ?? []).length).toBe(1);
  });

  it("mode:'manual' fields never carry data-lg-maps, even when the master Maps toggle is on", () => {
    const node: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
      props: {
        maps: { enabled: true, jobs: { validate: false, auction: false, autocomplete: true } },
        fields: [{ field: "street", mode: "manual" }, { field: "zip", mode: "autofill", validation: "zip5" }],
      },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    // This test's invariant — a MANUAL field never drives the map — holds, and
    // now holds absolutely: with street manual and zip never anchorable, NOTHING
    // in this set carries data-lg-maps.
    expect(html).not.toMatch(/data-lg-field="addr_street"[^>]*data-lg-maps/);
    // UPDATED 2026-08-11 (owner: "zip is only validation and not auto complete
    // (how do you want to auto complete zip????)"). This assertion used to read
    // `toMatch(/addr_zip[^>]*data-lg-maps/)` — it pinned the ZIP box as the Places
    // anchor, which is exactly how Google's widget came to be bound to a 5-digit
    // field and, on a referrer rejection, disabled the first field of a live
    // funnel. A ZIP is a fill TARGET, never an anchor.
    expect(html).not.toMatch(/data-lg-field="addr_zip"[^>]*data-lg-maps/);
    expect(html).not.toContain("data-address-autocomplete");
  });

  it("the Places anchor is the STREET line — a zip/city/state box never drives it (owner 2026-08-11)", () => {
    const node = {
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
      props: {
        maps: { enabled: true, jobs: { validate: false, auction: false, autocomplete: true } },
        fields: [
          { field: "street", mode: "autofill" },
          { field: "city", mode: "autofill" },
          { field: "zip", mode: "autofill", validation: "zip5" },
        ],
      },
    } as unknown as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    // the street line anchors it — there IS something to complete from "12 Mai…"
    expect(html).toMatch(/data-lg-field="addr_street"[^>]*data-lg-maps/);
    // …and the parts Places FILLS never advertise a widget of their own
    expect(html).not.toMatch(/data-lg-field="addr_city"[^>]*data-lg-maps/);
    expect(html).not.toMatch(/data-lg-field="addr_zip"[^>]*data-lg-maps/);
  });

  it("a ZIP-ONLY address section binds NO Google widget at all (the insurissimo defect)", () => {
    // The owner's live "Home Insurance zip" section, verbatim from production:
    // one sub-field, zip, mode autofill, validation zip5. It used to make the ZIP
    // box the Places anchor; Google then rejected the referrer on the first
    // keystroke and DISABLED the field.
    const node = {
      type: "AddressAutocompleteQuestion",
      question_id: "q_addr",
      internal_field: "address",
      props: { fields: [{ field: "zip", mode: "autofill", validation: "zip5" }], icon: "map-pin" },
    } as unknown as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).not.toContain("data-lg-maps");
    expect(html).not.toContain("data-address-autocomplete");
    // …and with no [data-lg-maps] field on the page the engine never even loads
    // the Maps SDK (runtime/maps.ts mapsFieldsNeedSdk).
    // The 5-digit validation is OURS and is untouched:
    expect(html).toContain('pattern="\\d{5}"');
    expect(html).toContain('maxlength="5"');
    expect(html).toContain('inputmode="numeric"');
  });

  it("Maps off/keyless (existing graceful path): fields still render as plain, functional, typeable inputs — no renderer branching required", () => {
    const node: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
      props: { fields: [{ field: "street", mode: "autofill" }, { field: "zip", mode: "autofill", validation: "zip5" }] },
    } as LeadgenComponentNode;
    const html = renderComponent(node, DESIGN);
    expect(html).toContain('type="text"');
    expect(html).toContain("data-lg-input");
  });

  it("absent props.fields[] (legacy, un-migrated shape) now renders the DEFAULT 4-field composite (owner D3, R2 P5 — supersedes the pre-D3 L-192 single-input pin), verified against the SAME frozen A-6a fixture", () => {
    const legacy: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q_addr",
      internal_field: "addr",
      required: true,
      props: { provider: "google" },
    } as LeadgenComponentNode;
    const frozen = JSON.parse(
      readFileSync(join(HERE, "fixtures", "p2-prerender", "pre-p2-render.json"), "utf8"),
    ) as Record<string, string>;
    const html = renderComponent(legacy, DESIGN);
    // B1/R1-1 re-mint: pinned bytes froze the defective nested data-lg-maps; flat shape per presets.ts flatMapsConfigJson — the fixture's data-lg-maps attr value was re-minted (see fixtures/p2-prerender/pre-p2-render.json), everything else in the byte-identity pin is unchanged.
    expect(html).toBe(frozen["legacyAddress"]);
    // D3's own words: the 4 real fields, not a decorative preview.
    expect(html).toContain('data-lg-field="addr_street"');
    expect(html).toContain('data-lg-field="addr_city"');
    expect(html).toContain('data-lg-field="addr_state"');
    expect(html).toContain('data-lg-field="addr_zip"');
    expect((html.match(/data-lg-input/g) ?? []).length).toBe(4);
    // P5-F5 addition: each of the 4 visible field labels is present and for-associated with its input's id
    expect(html).toContain('<label class="lg-address-field-label" for="lg-addr-addr_street">Street address</label>');
    expect(html).toContain('<label class="lg-address-field-label" for="lg-addr-addr_city">City</label>');
    expect(html).toContain('<label class="lg-address-field-label" for="lg-addr-addr_state">State</label>');
    expect(html).toContain('<label class="lg-address-field-label" for="lg-addr-addr_zip">ZIP code</label>');
    expect(html).toContain('id="lg-addr-addr_street"');
    expect(html).toContain('id="lg-addr-addr_city"');
    expect(html).toContain('id="lg-addr-addr_state"');
    expect(html).toContain('id="lg-addr-addr_zip"');
  });

  it("a corrupt/malformed props.fields (not an array, or an unrecognized field kind) falls back to the DEFAULT 4-field composite render defensively (never throws — same D3 default as fully-absent fields[])", () => {
    const corrupt: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion",
      question_id: "q_addr",
      internal_field: "addr",
      required: true,
      props: { provider: "google", fields: "not-an-array" },
    } as LeadgenComponentNode;
    expect(() => renderComponent(corrupt, DESIGN)).not.toThrow();
    expect(renderComponent(corrupt, DESIGN)).toContain('data-lg-field="addr_street"');
  });

  // Ticket #12 — Street 2: a manual box the browser's saved-address fill can
  // fill (autocomplete="address-line2"), never anchored or filled by Google.
  const withStreet2 = (fields: unknown[], maps = true): LeadgenComponentNode =>
    ({
      type: "AddressAutocompleteQuestion",
      question_id: "q",
      internal_field: "addr",
      props: { ...(maps ? { maps: { enabled: true, jobs: { validate: false, auction: false, autocomplete: true } } } : {}), fields },
    }) as unknown as LeadgenComponentNode;
  const mapsJsonOf = (html: string): Record<string, unknown>[] =>
    [...html.matchAll(/data-lg-maps="([^"]*)"/g)].map((m) => JSON.parse(m[1]!.replace(/&quot;/g, '"')) as Record<string, unknown>);

  it("A2: a multi-box Street 2 gets the default label 'Street address 2'; an authored label wins", () => {
    const html = renderComponent(withStreet2([{ field: "street", mode: "manual" }, { field: "street2", mode: "manual" }]), DESIGN);
    expect(html).toContain('<label class="lg-address-field-label" for="lg-addr-addr_street2">Street address 2</label>');
    const authored = renderComponent(withStreet2([{ field: "street", mode: "manual" }, { field: "street2", mode: "manual", label: "Apt / Suite" }]), DESIGN);
    expect(authored).toContain('<label class="lg-address-field-label" for="lg-addr-addr_street2">Apt / Suite</label>');
    expect(authored).not.toContain(">Street address 2</label>");
  });

  it("A5: the Street 2 box posts addr_street2 with autocomplete=address-line2 and never carries data-lg-maps", () => {
    const html = renderComponent(withStreet2([
      { field: "street", mode: "autofill" },
      { field: "street2", mode: "manual" },
      { field: "city", mode: "autofill" },
      { field: "zip", mode: "autofill", validation: "zip5" },
    ]), DESIGN);
    const box = /<span class="lg-address-field-wrap" data-lg-field="addr_street2"[^>]*>.*?<\/span>/.exec(html)?.[0] ?? "";
    expect(box).toContain('autocomplete="address-line2"');
    expect(box).not.toContain("data-lg-maps");
    expect(box).not.toContain("data-address-autocomplete");
    expect(mapsJsonOf(html)).toEqual([{ enable_autocomplete: true, validate: false, fills: { city: "addr_city", zip: "addr_zip" } }]);
  });

  it("A5: the street box's Maps fill list never names Street 2, even when its row stores no mode (reads as autofill)", () => {
    const html = renderComponent(withStreet2([{ field: "street" }, { field: "street2" }, { field: "city" }, { field: "zip" }]), DESIGN);
    const maps = mapsJsonOf(html);
    expect(maps).toHaveLength(1);
    expect(maps[0]!["fills"]).toEqual({ city: "addr_city", zip: "addr_zip" });
    expect(JSON.stringify(maps)).not.toContain("street2");
    expect(html).toMatch(/data-lg-field="addr_street2"[^>]*><label[^>]*>Street address 2<\/label><input[^>]*autocomplete="address-line2"/);
  });

  // A7: the dynamic resolver records the same answer keys the renderer posts.
  // Browser code: loaded at run time (as fbc-9b-04b does) so it stays out of the worker type check.
  // questionsFor = indexQuestions(config, answerRefNames), cached per config.
  type Found = { field: string; component?: { question_id?: string } };
  const indexOf = async (node: LeadgenComponentNode) => {
    const { questionsFor } = await vi.importActual<{ questionsFor(config: LgPublicConfig): { find(name: string): Found } }>(
      "../src/public/leadgen/dynamic/l1/client/resolve",
    );
    return questionsFor({ sections: [{ components: [toPublicComponent(node)] }] } as unknown as LgPublicConfig);
  };
  const addressAt = (fields: unknown[]) =>
    ({ type: "AddressAutocompleteQuestion", question_id: "q_addr", internal_field: "address", props: { fields } }) as unknown as LeadgenComponentNode;

  it("A7: indexQuestions indexes address_street2 for an Address with [street, street2, zip]", async () => {
    const node = addressAt([{ field: "street" }, { field: "street2", mode: "manual" }, { field: "zip" }]);
    const index = await indexOf(node);
    expect(index.find("address_street2")).toMatchObject({ field: "address_street2", component: expect.objectContaining({ question_id: "q_addr" }) });
    expect(index.find("address_city").component).toBeUndefined();
  });

  it("A7: an unknown kind ([street, bogus]) still falls back to the default four", async () => {
    const index = await indexOf(addressAt([{ field: "street" }, { field: "bogus" }]));
    for (const key of ["address_street", "address_city", "address_state", "address_zip"]) {
      expect(index.find(key).component, key).toBeDefined();
    }
    expect(index.find("address_bogus").component).toBeUndefined();
    expect(index.find("address_street2").component).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// §10 removals — OtherGroupSelector fail-safe box; MultiQuestionGrid unchanged
// ---------------------------------------------------------------------------

describe("§10 — retired render legs stay non-500", () => {
  it("OtherGroupSelector renders the fail-safe extinct-type box regardless of legacy choiceDisplay content", () => {
    const node: LeadgenComponentNode = {
      type: "OtherGroupSelector",
      question_id: "q",
      internal_field: "f",
      choices: [{ label: "A", value: "a", analytics_id: "a" }],
      choiceDisplay: { mainValues: ["a"], otherGroupEnabled: true, otherGroupLabel: "Other", searchableOther: false },
    } as unknown as LeadgenComponentNode;
    expect(() => renderComponent(node, DESIGN)).not.toThrow();
    const html = renderComponent(node, DESIGN);
    expect(html).toContain('class="lg-mqg-empty"');
    expect(html).not.toContain("data-lg-choice");
  });
});

// ---------------------------------------------------------------------------
// M5 — effectiveFrame saved-template axis (frames.ts)
// ---------------------------------------------------------------------------

describe("M5 — effectiveFrame accepts a saved-template defaults override", () => {
  it("byte-identical legacy behavior when the 4th argument is omitted (every pre-M5 call site)", () => {
    const withArg = effectiveFrame("centered", null, null);
    const without = effectiveFrame("centered", null, null, undefined);
    expect(without).toEqual(withArg);
  });

  it("a provided savedTemplateDefaults becomes the base layer INSTEAD of the templateId lookup — funnel/variant layers still merge on top", () => {
    const custom: EffectiveFrameConfig = {
      ...FRAME_TEMPLATES["minimal"]!.defaults,
      header: { ...FRAME_TEMPLATES["minimal"]!.defaults.header, tagline: "CUSTOM SAVED TEMPLATE" },
    };
    // template requested is 'centered' (would normally win) — but a saved
    // template row's defaults are supplied, so THEY are the base instead.
    const result = effectiveFrame("centered", null, null, custom);
    expect(result.frame.header.tagline).toBe("CUSTOM SAVED TEMPLATE");
    // funnel-level frame_config_json still merges on top of the saved template.
    const withFunnelPatch = effectiveFrame("centered", { header: { tagline: "FUNNEL OVERRIDE" } }, null, custom);
    expect(withFunnelPatch.frame.header.tagline).toBe("FUNNEL OVERRIDE");
  });

  it("a saved-template resolution never emits the 'unknown template' warning (an ftid resolution is never unknown)", () => {
    const custom = FRAME_TEMPLATES["centered"]!.defaults;
    const result = effectiveFrame("not-a-real-template-id", null, null, custom);
    expect(result.problems).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // PRODUCT-BUG FIX (P5 sweep, 2026-07-23): frame.template (and therefore
  // designs/frame.ts's `.lg-frame--{template}` class + `data-frame-template`
  // attribute, lines ~1162/1168) derived its identity from `requested` — the
  // FUNNEL's own (pre-ftid) frame_config_json.template — even inside this
  // savedTemplateDefaults branch. Applying a saved "Minimal" template over a
  // "Centered" funnel correctly flipped every FIELD (savedTemplateDefaults
  // was ALWAYS the base layer — cloneJson(savedTemplateDefaults) never
  // changed), but the live frame's identity class/attribute stayed stuck on
  // "centered": the WRONG CSS class family for what's actually rendering.
  // Investigated before fixing: no existing CSS rule is keyed on
  // `.lg-frame--{builtinId}` itself today (only the unrelated mobile
  // modifier classes — lg-frame--m-logo-*/m-trust-*/m-progress-* — are ever
  // styled; confirmed via a full grep of styles.ts/frame.ts). The chosen
  // identity: the SAVED TEMPLATE's own recorded arrangement family
  // (savedTemplateDefaults.template) — validateFrameConfig's `template` key
  // check already guarantees any AUTHORED value there is a real
  // FrameTemplateId, and a saved template is always derived from one of the
  // 6 built-in arrangements (studio "Save template" flows customize FIELDS,
  // never invent a 7th arrangement family) — so this is the HONEST identity:
  // coherent with any future `.lg-frame--minimal` custom CSS applying
  // uniformly to the built-in Minimal AND every saved template sharing that
  // arrangement, and distinct for a genuinely different one.
  // -------------------------------------------------------------------------
  it("PRODUCT-BUG FIX: applying a saved 'Minimal' template over a 'Centered' funnel stamps the SAVED template's OWN identity — fail-before this fix, frame.template stayed stuck on the funnel's stale 'centered'", () => {
    const minimalDefaults = FRAME_TEMPLATES["minimal"]!.defaults;
    // The FUNNEL's own stored frame_config_json.template says "centered"
    // (requested, the 1st positional arg below) — but a "Minimal" SAVED
    // TEMPLATE is applied via the 4th arg (the ftid resolution).
    const result = effectiveFrame("centered", null, null, minimalDefaults);
    // The FIELDS were ALREADY correct pre-fix (savedTemplateDefaults was
    // always the base layer) — back.position/footer.enabled correctly
    // reflect Minimal's OWN patch (frames.ts's makeTemplate registry),
    // proving this was never a field-merge bug, only an identity-string one.
    expect(result.frame.back.position).toBe("under_header_left"); // Minimal's own override
    expect(result.frame.footer.enabled).toBe(false); // Minimal's own override ("no footer")
    // THE FIX: frame.template must ALSO reflect "minimal" — not stay stuck
    // on "centered" (hand-verified fail-before/pass-after: reverting
    // frames.ts's templateId line back to reading `requested` instead of
    // `savedTemplateDefaults.template` makes this exact assertion fail with
    // "centered").
    expect(result.frame.template).toBe("minimal");
  });

  it("A-6a byte-identity: OMITTED savedTemplateDefaults (no ftid at all) — the identity fix changes NOTHING for the legacy path; a 'centered' funnel keeps stamping 'centered', byte-identical to the pre-existing omitted-4th-arg proof above", () => {
    const legacy = effectiveFrame("centered", null, null);
    expect(legacy.frame.template).toBe("centered");
    expect(legacy.frame.back.position).toBe("in_card"); // centered's OWN base default, unchanged
    expect(legacy.frame.footer.enabled).toBe(true); // centered's OWN base default, unchanged
    const withUndefined = effectiveFrame("centered", null, null, undefined);
    expect(withUndefined).toEqual(legacy);
    const withNull = effectiveFrame("centered", null, null, null);
    expect(withNull).toEqual(legacy);
  });

  it("a saved template whose OWN frame_json genuinely omits `template` (a legal sparse patch, despite parseSavedFrameTemplateDefaults's EffectiveFrameConfig cast at the read boundary) falls back to DEFAULT_FRAME_TEMPLATE_ID silently — no new 'unknown template' warning path invented", () => {
    const sparseCustom = { ...FRAME_TEMPLATES["minimal"]!.defaults } as Partial<EffectiveFrameConfig>;
    delete (sparseCustom as { template?: unknown }).template;
    const result = effectiveFrame("centered", null, null, sparseCustom as EffectiveFrameConfig);
    expect(result.frame.template).toBe(DEFAULT_FRAME_TEMPLATE_ID);
    expect(result.problems).toEqual([]); // still never "unknown" — the M5 contract holds
  });
});

// ---------------------------------------------------------------------------
// M5 follow-up (S2.2, coordinator-directed 2026-07-22) — the DB-facing legs:
// parseSavedFrameTemplateDefaults (frames.ts, pure — parses a
// leadgen_frame_templates.frame_json column value) and resolveEffectiveFrameOnly
// (resolver.ts — the frame-only half serve.ts/runtime-routes.ts/attempt.ts all
// share). The actual row FETCH (SELECT ... FROM leadgen_frame_templates WHERE
// id = ?) and the variant.frame_template_id ?? funnel.frame_template_id
// precedence live in the 3 admin call sites (frame-handlers.ts's
// resolveSavedFrameTemplateDefaults, quotes-handlers.ts's
// loadSavedFrameTemplateDefaults) — those are covered by their OWN existing
// suites (leadgen-frame-obligations.test.ts, leadgen-quotes-* suites, run by
// count per the follow-up gate), not this file. This file proves the SHARED
// MECHANISM every one of those call sites depends on: a parsed row wins as
// the base layer, and whichever row a caller's `??` resolves is exactly what
// flows through — omitted stays byte-identical to the pre-M5 legacy path.
// ---------------------------------------------------------------------------

describe("M5 follow-up — parseSavedFrameTemplateDefaults (frames.ts)", () => {
  it("a valid, complete frame_json column parses to an EffectiveFrameConfig", () => {
    const stored = {
      ...FRAME_TEMPLATES["minimal"]!.defaults,
      header: { ...FRAME_TEMPLATES["minimal"]!.defaults.header, tagline: "ROW TAGLINE" },
    };
    const result = parseSavedFrameTemplateDefaults(JSON.stringify(stored));
    expect(result?.header.tagline).toBe("ROW TAGLINE");
  });

  it("malformed JSON (unparseable) degrades to null", () => {
    expect(parseSavedFrameTemplateDefaults("{not valid json")).toBeNull();
  });

  it("a JSON array (not an object) degrades to null", () => {
    expect(parseSavedFrameTemplateDefaults("[1,2,3]")).toBeNull();
  });

  it("a JSON primitive (number/string, not an object) degrades to null", () => {
    expect(parseSavedFrameTemplateDefaults("42")).toBeNull();
  });

  it("null, undefined, and an empty/blank string all degrade to null", () => {
    expect(parseSavedFrameTemplateDefaults(null)).toBeNull();
    expect(parseSavedFrameTemplateDefaults(undefined)).toBeNull();
    expect(parseSavedFrameTemplateDefaults("")).toBeNull();
    expect(parseSavedFrameTemplateDefaults("   ")).toBeNull();
  });

  it("a schema-invalid object (unknown top-level key) degrades to null — defensive re-validation on READ, not a blind trust of the write-time gate", () => {
    const badRow = { ...FRAME_TEMPLATES["minimal"]!.defaults, bogus_unknown_top_level_field: "x" };
    expect(parseSavedFrameTemplateDefaults(JSON.stringify(badRow))).toBeNull();
  });
});

describe("M5 follow-up — resolveEffectiveFrameOnly's saved_template_defaults field (resolver.ts)", () => {
  const richSource = {
    frame_config_json: JSON.stringify({ template: "header-footer", header: { tagline: "STORED TAGLINE" } }),
    theme_json: null,
    frame_overrides_json: JSON.stringify({ back: { label: "Go back" } }),
  };

  it("byte-identical when saved_template_defaults is omitted, undefined, or null — every pre-M5 caller (runtime-routes.ts x2, serve.ts, attempt.ts) is unaffected", () => {
    const omitted = resolveEffectiveFrameOnly(richSource);
    const explicitUndefined = resolveEffectiveFrameOnly({ ...richSource, saved_template_defaults: undefined });
    const explicitNull = resolveEffectiveFrameOnly({ ...richSource, saved_template_defaults: null });
    expect(explicitUndefined).toEqual(omitted);
    expect(explicitNull).toEqual(omitted);
    // and the frame/overrides merge still applies normally (this wrapper's
    // pre-existing behavior, unchanged by the new field's presence in the type).
    expect(omitted?.header.tagline).toBe("STORED TAGLINE");
    expect(omitted?.back.label).toBe("Go back");
  });

  it("a provided saved_template_defaults becomes the base layer — the funnel's stored frame_config_json and the variant's frame_overrides_json still merge on top of it", () => {
    const savedDefaults: EffectiveFrameConfig = {
      ...FRAME_TEMPLATES["minimal"]!.defaults,
      header: { ...FRAME_TEMPLATES["minimal"]!.defaults.header, tagline: "WILL BE OVERWRITTEN", secure_badge: { enabled: true, text: "Saved-template badge" } },
    };
    const result = resolveEffectiveFrameOnly({ ...richSource, saved_template_defaults: savedDefaults });
    // funnel's stored header.tagline still wins over the saved template's (a
    // higher merge layer, exactly as effectiveFrame's own A-6a test proves).
    expect(result?.header.tagline).toBe("STORED TAGLINE");
    // but a field the funnel/variant layers never touch flows through from
    // the saved template row — the distinguishing proof it was actually used
    // as the base rather than FRAME_TEMPLATES['split'].defaults.
    expect(result?.header.secure_badge.text).toBe("Saved-template badge");
    const legacy = resolveEffectiveFrameOnly(richSource);
    expect(legacy?.header.secure_badge.text).not.toBe("Saved-template badge");
  });

  it("honors whichever resolved row the CALLER passes — the mechanism frame-handlers.ts / quotes-handlers.ts's variant.frame_template_id ?? funnel.frame_template_id precedence depends on", () => {
    const funnelDefaults: EffectiveFrameConfig = {
      ...FRAME_TEMPLATES["minimal"]!.defaults,
      header: { ...FRAME_TEMPLATES["minimal"]!.defaults.header, secure_badge: { enabled: true, text: "FUNNEL-LEVEL ROW" } },
    };
    const variantDefaults: EffectiveFrameConfig = {
      ...FRAME_TEMPLATES["minimal"]!.defaults,
      header: { ...FRAME_TEMPLATES["minimal"]!.defaults.header, secure_badge: { enabled: true, text: "VARIANT-LEVEL ROW" } },
    };
    // A variant WITH its own ftid: the caller's `??` resolves to
    // variantDefaults before ever calling this function — variant wins.
    const variantWins = resolveEffectiveFrameOnly({ ...richSource, saved_template_defaults: variantDefaults });
    expect(variantWins?.header.secure_badge.text).toBe("VARIANT-LEVEL ROW");
    // A variant with NO ftid (null): the caller's `??` falls through to the
    // funnel's row instead — funnel wins (the "neither set at variant level"
    // case, distinct from "neither set at all" above).
    const funnelWins = resolveEffectiveFrameOnly({ ...richSource, saved_template_defaults: funnelDefaults });
    expect(funnelWins?.header.secure_badge.text).toBe("FUNNEL-LEVEL ROW");
  });
});

// ---------------------------------------------------------------------------
// §8.4 gap round (2026-07-23) — theme "Answer layout: Card" (Image23, P0
// pack docs/leadgen/rework/design-pack/themes.html data-pin 8.4-title-
// subtitle-card-*/8.4-mobile-title-subtitle-cards). ButtonAnswerGroup/
// TwoButtonYesNo render full-width title+subtitle cards when the theme
// resolves button_defaults.layout==="card"; every other theme (incl. no
// theme, "grid", "list") is completely unaffected.
// ---------------------------------------------------------------------------

describe("§8.4 gap round — theme Answer-layout:'card' (Image23)", () => {
  const CARD_THEME: ThemeJson = { button_defaults: { layout: "card" } };
  type CardChoice = { label: string; value: string; analytics_id: string; title?: string; subtitle?: string };
  const cardsNode = (choices: CardChoice[], props?: Record<string, unknown>): LeadgenComponentNode =>
    ({
      type: "ButtonAnswerGroup",
      question_id: "q",
      internal_field: "biz",
      choices,
      ...(props !== undefined ? { props } : {}),
    }) as LeadgenComponentNode;

  it("theme_json round-trips the save path: button_defaults.layout:'card' validates with ZERO error-severity problems", () => {
    const { theme, problems } = validateTheme({ button_defaults: { layout: "card" } });
    expect(theme).not.toBeNull();
    expect(problems.filter((p) => p.severity === "error")).toEqual([]);
    expect(theme?.button_defaults?.layout).toBe("card");
  });

  it("an unrecognized layout value is STILL rejected (the enum widened, not opened) — proves 'card' is a real, closed-set addition, not a validation bypass", () => {
    const { theme, problems } = validateTheme({ button_defaults: { layout: "not-a-real-layout" } });
    expect(theme).toBeNull();
    expect(problems.some((p) => p.severity === "error")).toBe(true);
  });

  it("rendered anatomy — rest state: full-width tscard button with title+subtitle spans, container carries data-btn-layout=\"card\"", () => {
    const design = effDesign(CARD_THEME);
    const html = renderComponent(
      cardsNode([
        {
          label: "Construction",
          value: "construction",
          analytics_id: "a1",
          title: "Construction",
          subtitle: "Contractors, Home Builders, Renovation Services",
        },
      ]),
      design as never,
    );
    expect(html).toContain('data-btn-layout="card"');
    expect(html).toContain('class="lg-btn lg-btn-answer lg-tscard"');
    expect(html).toContain('<span class="lg-tscard-title">Construction</span>');
    expect(html).toContain('<span class="lg-tscard-subtitle">Contractors, Home Builders, Renovation Services</span>');
  });

  it("fallback — a choice with NO title/subtitle authored renders title-only (label as title), never a blank/empty subtitle span", () => {
    const design = effDesign(CARD_THEME);
    const html = renderComponent(cardsNode([{ label: "Plain Label Only", value: "plain", analytics_id: "a1" }]), design as never);
    expect(html).toContain('<span class="lg-tscard-title">Plain Label Only</span>');
    expect(html).not.toContain("lg-tscard-subtitle");
  });

  it("fallback — TwoButtonYesNo (no title/subtitle fields at all on its fixed pair) ALSO renders title-only under card layout, using the yes/no labels as the title", () => {
    const design = effDesign(CARD_THEME);
    const node: LeadgenComponentNode = { type: "TwoButtonYesNo", question_id: "q_yn", internal_field: "insured" } as LeadgenComponentNode;
    const html = renderComponent(node, design as never);
    expect(html).toContain('<span class="lg-tscard-title">Yes</span>');
    expect(html).toContain('<span class="lg-tscard-title">No</span>');
    expect(html).not.toContain("lg-tscard-subtitle");
  });

  it('the "Other" trigger renders as a tscard too — title span + chevron, no subtitle span (the pack\'s own trailing-affordance anatomy)', () => {
    const design = effDesign(CARD_THEME);
    const node = cardsNode([{ label: "A", value: "a", analytics_id: "a1" }], {
      other: { enabled: true, label: "Other", choices: [{ label: "X", value: "x", analytics_id: "ox" }] },
    });
    const html = renderComponent(node, design as never);
    expect(html).toContain('class="lg-btn lg-btn-answer lg-tscard lg-other-trigger"');
    expect(html).toMatch(/lg-other-trigger"[^>]*><span class="lg-tscard-title">Other<\/span><svg/);
    expect(html).not.toContain("lg-tscard-subtitle");
  });

  it("CSS: the card layout emits the pack's rest/hover/error rules + mobile-375 shrink, and the container forces a single-column stack", () => {
    const sheet = css(effDesign(CARD_THEME));
    expect(sheet).toContain('.lg-answer-group[data-btn-layout="card"]{grid-template-columns:1fr');
    expect(sheet).toContain(
      '.lg-tscard{display:block;width:100%;text-align:left;border-radius:14px;padding:18px 20px',
    );
    expect(sheet).toMatch(/\.lg-tscard:hover\{border-color:[^;]+;background:[^}]+\}/);
    // R2 P8 M2 / S3.10 — was `.lg-tscard[data-error="true"]`: a selector the
    // product can never satisfy (no producer writes `data-error` anywhere).
    // Same assertion, same strictness, re-pointed at the state
    // runtime/render.ts:228 setFieldError really produces — ERROR_CLASS
    // ("lg-error") on the [data-lg-field] answer-group root that CONTAINS the
    // chips. The full declaration is asserted (selector AND the error colour),
    // which is stricter than the bare selector substring it replaces.
    expect(sheet).toContain(`.lg-error .lg-tscard{border-color:${DESIGN.color.error}}`);
    expect(sheet).not.toContain("data-error");
    expect(sheet).toContain(".lg-tscard.lg-other-trigger{display:flex");
    // mobile-375 shrink (P0 pack data-pin 8.4-mobile-title-subtitle-cards) —
    // fail-before this gap round: this block did not exist at all.
    expect(sheet).toMatch(/@media \(max-width: 480px\)\{[\s\S]*\.lg-tscard\{padding:14px 16px\}/);
    expect(sheet).toContain(".lg-tscard-title{font-size:14.5px}");
    expect(sheet).toContain(".lg-tscard-subtitle{font-size:11px}");
  });

  it("§6.6 marker interplay — a card+mark theme renders the SAME .lg-check-hollow/.lg-check-badge pair every other layout uses (NOT a second marker mechanism), repositioned to the corner by a dedicated CSS rule", () => {
    const design = effDesign({ button_defaults: { layout: "card", selected: "mark" } });
    const html = renderComponent(
      cardsNode([{ label: "Sedan", value: "sedan", analytics_id: "a1", title: "Sedan", subtitle: "4-door" }]),
      design as never,
    );
    expect(html).toContain('data-card-select="mark"');
    expect(html).toContain('<span class="lg-check-hollow" aria-hidden="true"></span>');
    expect(html).toContain('<span class="lg-check-badge" aria-hidden="true">');
    // the marker renders BEFORE the title span, inside the SAME tscard button.
    expect(html).toMatch(/lg-check-badge"[^>]*>.*?<\/span><span class="lg-tscard-title">Sedan<\/span>/);
    const sheet = css(design);
    // repositioned to the pack's corner-badge placement, scoped to .lg-tscard
    // — orthogonal to (never overrides) the existing show/hide toggle rules.
    expect(sheet).toMatch(/\.lg-tscard \.lg-check-hollow, [^{]*\.lg-tscard \.lg-check-badge\{position:absolute;top:14px;right:16px\}/);
  });

  it("§6.6 marker interplay — wash-selected (default, no mark) subtitle darkens for readability; the CSS scopes this to a card WITHOUT a mark badge present, so it never fires on a mark-resolved card", () => {
    const sheet = css(effDesign(CARD_THEME)); // no selected:'mark' authored -> wash is the resolved axis
    expect(sheet).toMatch(/\.lg-tscard\.lg-selected:not\(:has\(\.lg-check-badge\)\) \.lg-tscard-subtitle/);
    expect(sheet).toMatch(/:not\(:has\(\.lg-check-badge\)\) \.lg-tscard-subtitle[^{]*\{color:[^}]+\}$/m);
  });

  it("byte-identity — a theme WITHOUT layout:'card' (unauthored, 'grid', or 'list') never emits ANY tscard class/span/rule; the SAME node renders byte-identically to pre-gap-round output", () => {
    const node = cardsNode([
      {
        label: "Construction",
        value: "construction",
        analytics_id: "a1",
        title: "Construction",
        subtitle: "Contractors, Home Builders, Renovation Services",
      },
    ]);
    const unthemed = renderComponent(node, DESIGN);
    const gridThemed = renderComponent(node, effDesign({ button_defaults: { layout: "grid" } }) as never);
    const listThemed = renderComponent(node, effDesign({ button_defaults: { layout: "list" } }) as never);
    for (const html of [unthemed, gridThemed, listThemed]) {
      expect(html).not.toContain("lg-tscard");
      expect(html).not.toContain('data-btn-layout="card"');
      // the title/subtitle DATA is present on the choice but never rendered
      // outside card layout — the choice's OWN label still renders bare,
      // proving the fallback-to-label path never leaks a title/subtitle span.
      expect(html).toContain(">Construction<");
      expect(html).not.toContain("Contractors, Home Builders");
    }
    expect(gridThemed).toBe(unthemed); // 'grid' IS the pre-existing default -> byte-identical
    const sheetUnthemed = css(DESIGN);
    const sheetGrid = css(effDesign({ button_defaults: { layout: "grid" } }));
    expect(sheetUnthemed).not.toContain("tscard");
    expect(sheetGrid).not.toContain("tscard");
  });
});
