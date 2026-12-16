// R2 F-2 — THE DEAD-CONTROL CLASS GUARD.
//
// THE CLASS. A control that renders in the admin, validates, persists and
// hydrates — but that no consumer ever reads, so the operator changes it and
// nothing happens. It has now shipped four times on this product:
//   • theme.controls.corners      (closed by F-1: record corners -> radius scale)
//   • theme.controls.button_size  (closed by F-2: -> primaryButton.minHeight)
//   • theme.controls.field_height (closed by F-2: -> input.minHeight)
//   • the element-F per-logo Size (closed by F-2: -> the strip size modifier)
// Fixing four instances is worthless if the fifth can land tomorrow. This file
// is the guard that makes the CLASS non-recurring.
//
// HOW IT IS STRUCTURAL, NOT A HAND-LISTED SET. The control names are never
// typed here. They are PARSED out of the declaring TypeScript interfaces
// (`ThemeRecordControls` in designs/theme.ts, `FrameBrandLogoItem` in
// designs/frames.ts), and each control's value vocabulary is resolved from the
// REAL exported enum constant. Add a key to either interface and this suite
// immediately demands that the key move a painted pixel — or carry a written,
// visible exemption.
//
// HOW IT AVOIDS THE HAND-BUILT-BOTH-SIDES FALSE GREEN (E10/E11). Nothing here
// hand-builds an "expected" output. Each probe runs the REAL producer/consumer
// chain end to end and compares the chain's own two outputs to each other:
//   theme control -> real ThemeRecord -> resolveTokens() -> the real
//   funnelChromeCss() stylesheet + the real renderSectionComponents() markup;
//   logo prop -> real effectiveFrame() config -> the real renderQuoteFrame().
// A control is ALIVE iff flipping it (and nothing else) changes those bytes.
//
// R2 F-3 — THE SECOND HALF OF THE CLASS: A CONTROL THAT PAINTS, THEN IS LOST.
//
// The probes above prove "this control has a consumer". That is NOT the whole
// class, and the hole let two more instances ship: `field_height` and
// `button_size` painted correctly under a {theme_id} preset and were then
// DISCARDED the instant the operator's first Themes-rail edit forked
// theme_json into inline values (measured on the live page: field min-height
// 60px -> 44px, button 60px -> 52px, after editing one colour). From the
// operator's chair a control whose effect evaporates on the next unrelated edit
// is as dead as one that never painted.
//
// So every theme control is ALSO driven through the REAL fork — the shipped
// island source themePresetResolveSnippet() evaluated and called, then its
// output through the REAL validateTheme + resolveTokens + the same painted
// surfaces — and must paint the SAME bytes on both sides. Nothing is hand-built
// on either side of that boundary (E11): the preset side is a real record, the
// inline side is whatever the shipped island actually produced from it.
//
// SELF-TEST. The last describe block feeds the very same probes a SYNTHETIC new
// dead control — a key the renderers have never heard of — and asserts the
// probe reports it dead; and a SYNTHETIC control that paints but is dropped by
// the fork resolver, asserting the fork probe reports it LOST. A guard nobody
// has seen fail is not a guard.
//
// ===========================================================================
// R2 P8 M2 part B (root cause R3) — WHAT THE BLOCKS ABOVE COULD NOT SEE, AND
// THE SWEEP THAT NOW DOES. (Read §4 "THE SWEEP" near the bottom of this file.)
// ===========================================================================
//
// Everything above enumerates exactly TWO interfaces — `ThemeRecordControls`
// (3 keys) and `FrameBrandLogoItem` (4) — and its predicate is "flipping the
// key changes the stylesheet/markup BYTES". Both halves were wrong:
//   • BLIND. All 34 inline `theme_json` keys, the other 22 `ThemeRecord` keys
//     and every FrameConfig group key were outside the enumeration — and that
//     is exactly where the four dead controls R3 measured lived.
//   • WRONG PREDICATE. A byte diff is not a visitor seeing something.
//     `card_defaults.border_role` DID change bytes at HEAD — on `.lg-card-panel`,
//     which no driven funnel page renders. `card_defaults.radius` changed bytes
//     on `.lg-frame-disclosure--modal .lg-disclosure-panel`, measured 0x0.
//     `scales.shadow` changed bytes on that same hidden panel. All three would
//     have passed the byte predicate even after the key list was extended.
//
// The sweep at the bottom of this file adds — never replaces (every assertion
// above stands) — a second predicate over a source-derived enumeration of the
// WHOLE authorable design-key universe: a key is alive only when flipping it
// changes a value the cascade computes for an element the REAL markup contains
// and that is not switched off. The machinery is
// test/helpers/leadgen-visible-paint.ts; read its limitations banner before
// citing any of this as evidence — it is a static resolver, not a browser.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

import { Hono } from "hono";
import { parse as parseCss } from "postcss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  classifyDiffByTarget,
  declaredFields as declaredFieldsOf,
  describeCoord,
  specIfMatches,
  visibleDiffCoords,
  visibleDiffAnyViewport,
  visibleFingerprint,
  visiblePage,
  typeAliasRhs,
  vocabularyOf,
  type DeclaredField as HelperDeclaredField,
  type DiffCoord,
  type PaintedEl,
} from "./helpers/leadgen-visible-paint";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

import type { Env } from "../src/env";
import type { PublicSiteVariables } from "../src/public/middleware";
import { ROLE_META } from "../src/admin/leadgen/quotes-tabs/shared";
import { themePresetResolveSnippet } from "../src/admin/leadgen/quotes-tabs/theme-preset-resolve";

import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { dynFrameCss } from "../src/public/leadgen/designs/dyn-frame";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { withDynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import * as colourModule from "../src/public/leadgen/designs/colour";
import * as framesModule from "../src/public/leadgen/designs/frames";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import type { FrameConfig } from "../src/public/leadgen/designs/frames";
import * as themeModule from "../src/public/leadgen/designs/theme";
import { resolveTokens, validateTheme } from "../src/public/leadgen/designs/theme";
import type { ThemeJson, ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { NUMBER_LOOK_OPTIONS, TOAST_OPTIONS } from "../src/public/leadgen/dynamic/l5/looks";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, dynThemeGroups } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { serveFunnelShell } from "../src/public/leadgen/serve";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, "..", "src", "public", "leadgen", "designs");

// ---------------------------------------------------------------------------
// The structural enumerator: read an interface's field names + field TYPE TEXT
// straight out of the declaring source file.
// ---------------------------------------------------------------------------

type DeclaredField = HelperDeclaredField;

// ONE implementation of "read an interface's fields out of its declaring
// source" now lives in test/helpers/leadgen-visible-paint.ts (the sweep at the
// bottom of this file needs the same parse). This wrapper keeps the original
// call sites and their assertion messages byte-for-byte: a missing/unclosed
// interface still fails the suite, now by throw rather than by expect().
function declaredFields(fileAbsPath: string, interfaceName: string): DeclaredField[] {
  const fields = declaredFieldsOf(fileAbsPath, interfaceName);
  expect(fields.length, `interface ${interfaceName} declares fields in ${fileAbsPath}`).toBeGreaterThan(0);
  return fields;
}

// A field typed `(typeof SOME_CONST)[number]` names its own vocabulary — read
// the REAL exported array out of the REAL module. Returns null for a plain
// string field (no closed vocabulary to enumerate).
function vocabularyFromTypeText(typeText: string, mod: Record<string, unknown>): readonly string[] | null {
  const m = /\(typeof\s+([A-Za-z_][A-Za-z0-9_]*)\)\[number\]/.exec(typeText);
  if (m === null || m[1] === undefined) return null;
  const value = mod[m[1]];
  expect(Array.isArray(value), `${m[1]} is an exported array on its own module`).toBe(true);
  return value as readonly string[];
}

// designs/theme.ts spells ThemeRecordControls' fields with NAMED aliases
// (`field_height: ThemeRecordFieldHeight`), so the vocabulary is derived from
// the FIELD NAME by that module's own THEME_RECORD_<NAME>S convention. A new
// control whose vocabulary cannot be found this way FAILS here — it can never
// be quietly skipped.
function themeControlVocabulary(field: string): readonly string[] {
  const upper = field.toUpperCase();
  for (const candidate of [`THEME_RECORD_${upper}S`, `THEME_RECORD_${upper}`]) {
    const value = (themeModule as unknown as Record<string, unknown>)[candidate];
    if (Array.isArray(value) && value.length >= 2) return value as readonly string[];
  }
  throw new Error(
    `theme control "${field}" has no exported vocabulary constant ` +
      `(looked for THEME_RECORD_${upper}S / THEME_RECORD_${upper} in designs/theme.ts). ` +
      `Every control must expose its closed value list so this guard can drive it.`,
  );
}

// ---------------------------------------------------------------------------
// PROBE 1 — a theme control's painted output.
//
// The full real chain: ThemeRecord -> resolveTokens -> (a) the served
// stylesheet funnelChromeCss builds from the resolved design, (b) the real
// section markup renderSectionComponents builds from the resolved
// theme_controls. Both painted surfaces, both produced by production code.
// ---------------------------------------------------------------------------

const PROBE_NODES: LeadgenComponentNode[] = [
  { type: "FreeTextQuestion", question_id: "probe_text", question_key: "probe", internal_field: "probe", props: { label: "Name" } },
  { type: "ContinueButton", question_id: "probe_continue" },
  {
    type: "TwoButtonYesNo",
    question_id: "probe_yesno",
    question_key: "yn",
    internal_field: "yn",
    answer_type: "boolean",
  },
];

function themeRecordWith(controls: Record<string, string>): ThemeRecord {
  return {
    id: "thm_probe",
    name: "Probe",
    roles: {
      brand_primary: "#0B5FFF",
      accent: "#AA3300",
      page_bg: "#F4F6F9",
      card: "#F9FAFC",
      text: "#101828",
      success: "#127A3B",
      error: "#B42318",
    },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: controls as unknown as ThemeRecord["controls"],
  };
}

function paintedForThemeControls(controls: Record<string, string>): string {
  const record = themeRecordWith(controls);
  const tokens = resolveTokens(defaultFunnelDesign, { theme_id: record.id }, null, record);
  const css = funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
  const html = renderSectionComponents(PROBE_NODES, tokens.design as typeof defaultFunnelDesign, {
    headline_text: "",
    subheadline_text: null,
    theme_controls: tokens.theme_controls,
  });
  return `${css}\n${html}`;
}

// Each probe mutates one control on a complete saved record.
const BASE_CONTROLS: Record<string, string> = {
  field_height: "medium", button_size: "m", corners: "rounded",
  field_look: "outline", field_label: "above_field", field_focus_role: "brand_primary",
};

// ---------------------------------------------------------------------------
// PROBE 2 — an element-F brand-logo prop's painted output, through the real
// effectiveFrame() -> renderQuoteFrame() composition.
// ---------------------------------------------------------------------------

const FRAME_TOKENS = resolveTokens(defaultFunnelDesign);

// A prop that is only reachable when a SIBLING prop is absent needs that
// sibling omitted from its probe base — declared here, with the reason, so the
// exemption is visible rather than buried in a helper.
const LOGO_PROBE_OMITS: ReadonlyArray<{ prop: string; omit: string; reason: string }> = [
  {
    prop: "url",
    omit: "media_id",
    reason:
      "frame.ts renderBrandLogos resolves media_id FIRST and only falls back to url — a probe that sets both could never observe url move the paint.",
  },
];

const BASE_LOGO_ITEM: Record<string, unknown> = {
  media_id: "probe-logo-key",
  url: "/media/probe-logo-url",
  alt: "Probe logo",
  size: "m",
};

function paintedForLogoItem(item: Record<string, unknown>): string {
  const patch = {
    brand_logos: { enabled: true, layout: "row", slot: "below_section", items: [item] },
  } as unknown as FrameConfig;
  const { frame, problems } = effectiveFrame("centered", patch);
  expect(problems, `probe frame config validates: ${JSON.stringify(problems)}`).toEqual([]);
  return renderQuoteFrame({
    effectiveTokens: FRAME_TOKENS,
    frame,
    siteBranding: null,
    sectionsHtml: "",
    bannersMountHtml: LG_BANNERS_MOUNT_HTML,
    sectionCount: 2,
    root: {
      funnelId: "lgf_0000000000000000000GUARD01",
      funnelVariantId: "lgn_0000000000000000000GUARD02",
      quoteId: "lgq_0000000000000000000GUARD03",
      contentVersion: 1,
    },
  });
}

// Two DISTINCT probe values for a field: its real enum's first two members, or
// two distinct strings for a free string field.
function probeValues(typeText: string, mod: Record<string, unknown>): [unknown, unknown] {
  const vocab = vocabularyFromTypeText(typeText, mod);
  if (vocab !== null) {
    expect(vocab.length, `vocabulary for ${typeText} has at least 2 members`).toBeGreaterThanOrEqual(2);
    return [vocab[0], vocab[1]];
  }
  return ["probe-alpha-value", "probe-beta-value"];
}

// ---------------------------------------------------------------------------
// THE ALLOWLIST — a control that deliberately paints nothing.
//
// EMPTY BY DESIGN. An entry needs a written `reason` (enforced below), so an
// exemption can never be a silent one-word skip. "It is not wired yet" is not
// a reason: the rule this file enforces is that a control the operator can
// change either governs something measurable or is not offered at all.
// ---------------------------------------------------------------------------
const NON_PAINTING_ALLOWLIST: ReadonlyArray<{ control: string; reason: string }> = [];

// ---------------------------------------------------------------------------
// The reusable probes (exercised by the real suites AND by the self-test).
// ---------------------------------------------------------------------------

function deadThemeControls(controls: ReadonlyArray<{ name: string; vocabulary: readonly string[] }>): string[] {
  const dead: string[] = [];
  for (const control of controls) {
    const painted = new Set(
      control.vocabulary.map((value) => paintedForThemeControls({ ...BASE_CONTROLS, [control.name]: value })),
    );
    if (painted.size === 1) dead.push(control.name);
  }
  return dead;
}

// ---------------------------------------------------------------------------
// PROBE 1b (R2 F-3) — the SAME painted surfaces, on the far side of the
// preset -> inline FORK.
//
// The fork is performed by the REAL shipped island: theme-preset-resolve.ts
// exports the ES5 source text both admin islands interpolate verbatim, so
// evaluating it and calling inlineThemeFromPreset runs the same bytes the
// operator's browser runs. Its product then goes through the REAL validateTheme
// (the PUT that follows it in the island is gated by exactly this function) and
// the REAL resolveTokens with `record` NULL — because after the fork the record
// is out of resolution entirely, which is precisely why an uncarried value was
// lost.
// ---------------------------------------------------------------------------

type InlineFromPreset = (rec: unknown) => Record<string, unknown>;

function loadPresetResolveIsland(): InlineFromPreset {
  // Statement text meant to be inlined into an IIFE: it only DECLARES (its one
  // fetch lives inside a function body), so evaluating it in a fresh isolated
  // context and handing back the declared function is what the browser does.
  const sandbox = createContext({});
  return runInContext(`${themePresetResolveSnippet()}\ninlineThemeFromPreset;`, sandbox, {
    filename: "theme-preset-resolve.island.js",
  }) as InlineFromPreset;
}

const inlineThemeFromPreset = loadPresetResolveIsland();

// Every leaf of the resolved design, as `path -> value`. Comparing WHOLE
// painted pages across the fork would be meaningless — a preset and an inline
// theme legitimately differ elsewhere (typography.base_px has no inline
// counterpart at all) — so the probe below compares only the tokens the control
// under test actually moves.
function flattenTokens(value: unknown, prefix = "", out: Map<string, string> = new Map()): Map<string, string> {
  if (value === null || typeof value !== "object") {
    out.set(prefix, String(value));
    return out;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    flattenTokens(child, prefix === "" ? key : `${prefix}.${key}`, out);
  }
  return out;
}

function tokensForRecordControls(controls: Record<string, string>): Map<string, string> {
  const record = themeRecordWith(controls);
  return flattenTokens(resolveTokens(defaultFunnelDesign, { theme_id: record.id }, null, record).design);
}

// The forked product of a record, through the REAL island + the REAL validator
// + the REAL resolver with `record` null (after the fork the record is out of
// resolution entirely — which is exactly why an uncarried value was lost).
function tokensAfterFork(
  controls: Record<string, string>,
  fork: InlineFromPreset = inlineThemeFromPreset,
): Map<string, string> {
  const inline = fork(themeRecordWith(controls));
  const validation = validateTheme(inline);
  expect(
    validation.problems.filter((p) => p.severity === "error"),
    `the fork's product is a LEGAL inline theme (the island PUTs it): ${JSON.stringify(inline)}`,
  ).toEqual([]);
  return flattenTokens(resolveTokens(defaultFunnelDesign, validation.theme, null, null).design);
}

// A control is LOST-ACROSS-THE-FORK iff some value of it moves design tokens
// under the preset and those SAME tokens do not land on the SAME values after
// the fork. Deriving the watched token set from the control's own effect keeps
// this structural (no hand-listed "field_height owns input.minHeight" table)
// while still catching a carry that is dropped, collapsed OR mis-mapped.
function lostAcrossFork(
  controls: ReadonlyArray<{ name: string; vocabulary: readonly string[] }>,
  fork: InlineFromPreset = inlineThemeFromPreset,
): string[] {
  const lost: string[] = [];
  const baseTokens = tokensForRecordControls(BASE_CONTROLS);
  for (const control of controls) {
    for (const value of control.vocabulary) {
      const withValue = { ...BASE_CONTROLS, [control.name]: value };
      const presetTokens = tokensForRecordControls(withValue);
      const moved = [...presetTokens.keys()].filter((k) => presetTokens.get(k) !== baseTokens.get(k));
      if (moved.length === 0) continue; // this value IS the base value (or the control is dead — probe 1's job)
      const forked = tokensAfterFork(withValue, fork);
      if (moved.some((k) => forked.get(k) !== presetTokens.get(k))) {
        lost.push(control.name);
        break;
      }
    }
  }
  return lost;
}

function deadLogoProps(props: ReadonlyArray<{ name: string; values: readonly [unknown, unknown] }>): string[] {
  const dead: string[] = [];
  for (const prop of props) {
    const omit = LOGO_PROBE_OMITS.find((o) => o.prop === prop.name)?.omit;
    const base: Record<string, unknown> = { ...BASE_LOGO_ITEM };
    if (omit !== undefined) delete base[omit];
    const painted = new Set(prop.values.map((value) => paintedForLogoItem({ ...base, [prop.name]: value })));
    if (painted.size === 1) dead.push(prop.name);
  }
  return dead;
}

// ---------------------------------------------------------------------------
// 1. Every theme control governs a painted output.
// ---------------------------------------------------------------------------

describe("R2 F-2 dead-control guard — theme.controls", () => {
  const fields = declaredFields(path.join(SRC, "theme.ts"), "ThemeRecordControls");

  it("enumerates the controls STRUCTURALLY from the ThemeRecordControls interface (never a hand-listed set)", () => {
    expect(fields.length).toBeGreaterThanOrEqual(3);
    // contract dead-controls guard, L8a-42
    expect(fields.map((f) => f.name).sort()).toEqual([
      "button_size", "corners", "field_focus_role", "field_height", "field_label", "field_look",
    ]);
    // The base every probe mutates one key of must itself be complete — a new
    // control with no base value would silently probe a malformed record.
    for (const field of fields) {
      expect(Object.keys(BASE_CONTROLS), `BASE_CONTROLS covers ${field.name}`).toContain(field.name);
    }
  });

  it("every allowlisted exemption carries a written reason (an exemption is never a bare skip)", () => {
    for (const entry of NON_PAINTING_ALLOWLIST) {
      expect(entry.reason.trim().length, `allowlist entry ${entry.control} states why`).toBeGreaterThan(20);
    }
  });

  it("EVERY declared control changes the painted stylesheet+markup when the operator changes it", () => {
    const allowlisted = new Set(NON_PAINTING_ALLOWLIST.map((a) => a.control));
    const probed = fields
      .filter((f) => !allowlisted.has(f.name))
      .map((f) => ({ name: f.name, vocabulary: themeControlVocabulary(f.name) }));
    expect(probed.length).toBeGreaterThanOrEqual(3);
    expect(deadThemeControls(probed)).toEqual([]);
  });

  // Per-control named legs, so a regression names the guilty knob in its title
  // rather than hiding inside a set comparison.
  it("field_height moves the painted field box (44 / 52 / 60 — the §10.4 shared size language)", () => {
    const heights = themeControlVocabulary("field_height").map((value) => {
      const painted = paintedForThemeControls({ ...BASE_CONTROLS, field_height: value });
      const m = /\.lg-input\{[^}]*min-height:([0-9]+px)/.exec(painted);
      return m?.[1];
    });
    expect(heights).toEqual(["44px", "52px", "60px"]);
  });

  it("button_size moves the painted primary/continue pill (44 / 52 / 60, the same ladder)", () => {
    const heights = themeControlVocabulary("button_size").map((value) => {
      const painted = paintedForThemeControls({ ...BASE_CONTROLS, button_size: value });
      const m = /\.lg-btn\{[^}]*min-height:([0-9]+px)/.exec(painted);
      return m?.[1];
    });
    expect(heights).toEqual(["44px", "52px", "60px"]);
  });

  it("corners still moves the painted radius (the F-1 fix stays closed)", () => {
    const radii = themeControlVocabulary("corners").map((value) => {
      const painted = paintedForThemeControls({ ...BASE_CONTROLS, corners: value });
      const m = /\.lg-question-card\{[^}]*border-radius:([0-9]+px)/.exec(painted);
      return m?.[1];
    });
    expect(new Set(radii).size).toBe(radii.length);
  });

  it("the two size ladders are ONE table — the theme tier and the per-node override tier cannot drift", () => {
    expect(Object.values(themeModule.THEME_RECORD_FIELD_HEIGHT_TO_MIN_HEIGHT)).toEqual(
      Object.values(themeModule.THEME_RECORD_BUTTON_SIZE_TO_MIN_HEIGHT),
    );
  });

  it("no theme at all (an unthemed funnel) is byte-identical — every applier is opt-in", () => {
    const withoutRecord = resolveTokens(defaultFunnelDesign);
    expect(withoutRecord.design.input.minHeight).toBe(defaultFunnelDesign.input.minHeight);
    expect(withoutRecord.design.input.padding).toBe(defaultFunnelDesign.input.padding);
    expect(withoutRecord.design.primaryButton.minHeight).toBe(defaultFunnelDesign.primaryButton.minHeight);
    expect(withoutRecord.theme_controls).toBeUndefined();
    // …and an inline theme that authors NEITHER size axis is equally untouched.
    const colourOnly = resolveTokens(defaultFunnelDesign, { palette: { brand_primary: "#123456" } }, null, null);
    expect(colourOnly.design.input.minHeight).toBe(defaultFunnelDesign.input.minHeight);
    expect(colourOnly.design.input.padding).toBe(defaultFunnelDesign.input.padding);
    expect(colourOnly.design.primaryButton.minHeight).toBe(defaultFunnelDesign.primaryButton.minHeight);
    expect(colourOnly.theme_controls).toBeUndefined();
  });

  // R2 F-3 — the ladder must be VISIBLE, not merely declared. A floor under the
  // field's own intrinsic box paints nothing (measured 54/54/60 for
  // small/medium/large at HEAD), so each rung carries the padding that puts the
  // intrinsic box ON the rung. Asserted as the arithmetic the browser performs:
  // 2*padding + the 22px non-padding chrome == the floor.
  it("field_height's three rungs are VISIBLY distinct — padding tracks the floor (not just a declared min-height)", () => {
    const seen = themeControlVocabulary("field_height").map((value) => {
      const painted = paintedForThemeControls({ ...BASE_CONTROLS, field_height: value });
      const rule = /\.lg-input\{([^}]*)\}/.exec(painted)?.[1] ?? "";
      const minHeight = /min-height:([0-9]+)px/.exec(rule)?.[1];
      const padding = /padding:([0-9]+)px ([0-9]+)px/.exec(rule);
      return {
        value,
        minHeight: Number(minHeight),
        padBlock: Number(padding?.[1]),
        padInline: padding?.[2],
      };
    });
    for (const step of seen) {
      expect(2 * step.padBlock + 22, `field_height=${step.value} paints its own floor`).toBe(step.minHeight);
      // The horizontal padding is the design's own, never rewritten.
      expect(step.padInline, `field_height=${step.value} keeps the design's side padding`).toBe("18");
    }
    expect(seen.map((s) => s.minHeight)).toEqual([44, 52, 60]);
    expect(new Set(seen.map((s) => s.padBlock)).size, "three distinct paddings").toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 1b. R2 F-3 — every theme control SURVIVES the preset -> inline fork.
// ---------------------------------------------------------------------------

describe("R2 F-3 dead-control guard — theme.controls survive the preset -> inline fork", () => {
  const fields = declaredFields(path.join(SRC, "theme.ts"), "ThemeRecordControls");

  it("EVERY declared control paints the SAME bytes before and after the operator's first rail edit", () => {
    const allowlisted = new Set(NON_PAINTING_ALLOWLIST.map((a) => a.control));
    const probed = fields
      .filter((f) => !allowlisted.has(f.name))
      .map((f) => ({ name: f.name, vocabulary: themeControlVocabulary(f.name) }));
    expect(probed.length).toBeGreaterThanOrEqual(3);
    expect(lostAcrossFork(probed)).toEqual([]);
  });

  // Per-control named legs, so a regression names the guilty knob.
  for (const control of ["field_height", "button_size", "corners"]) {
    it(`${control} survives the fork at every value in its vocabulary`, () => {
      expect(lostAcrossFork([{ name: control, vocabulary: themeControlVocabulary(control) }])).toEqual([]);
    });
  }

  it("the fork's product carries an inline counterpart for every control (never a partial rescue)", () => {
    const inline = inlineThemeFromPreset(
      themeRecordWith({ field_height: "large", button_size: "l", corners: "pill" }),
    );
    expect(inline["field_defaults"]).toEqual({ min_height: "large" });
    expect((inline["button_defaults"] as Record<string, unknown>)["min_height"]).toBe("l");
    expect(inline["scales"]).toEqual({ radius: "round" });
  });

  it("the node tier's inherit-default survives too (theme_controls is published on the forked funnel)", () => {
    const controls = { field_height: "large", button_size: "l", corners: "pill" };
    const before = resolveTokens(defaultFunnelDesign, { theme_id: "thm_probe" }, null, themeRecordWith(controls));
    const inline = validateTheme(inlineThemeFromPreset(themeRecordWith(controls))).theme;
    const after = resolveTokens(defaultFunnelDesign, inline, null, null);
    expect(after.theme_controls?.field_height).toBe(before.theme_controls?.field_height);
    expect(after.theme_controls?.button_size).toBe(before.theme_controls?.button_size);
  });

  it("a record with NO recognisable controls forks to a theme with no size keys (byte-identical to pre-carry)", () => {
    const inline = inlineThemeFromPreset({ ...themeRecordWith({}), controls: {} });
    expect(inline["field_defaults"]).toBeUndefined();
    expect(inline["scales"]).toBeUndefined();
    expect((inline["button_defaults"] as Record<string, unknown> | undefined)?.["min_height"]).toBeUndefined();
    const offTable = inlineThemeFromPreset(
      themeRecordWith({ field_height: "gigantic", button_size: "xxl", corners: "wobbly" }),
    );
    expect(offTable["field_defaults"]).toBeUndefined();
    expect(offTable["scales"]).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 2. Every element-F per-logo prop governs a painted output.
// ---------------------------------------------------------------------------

describe("R2 F-2 dead-control guard — element F per-logo props", () => {
  const fields = declaredFields(path.join(SRC, "frames.ts"), "FrameBrandLogoItem");

  it("enumerates the logo props STRUCTURALLY from the FrameBrandLogoItem interface", () => {
    expect(fields.map((f) => f.name).sort()).toEqual(["alt", "media_id", "size", "url"]);
    for (const field of fields) {
      expect(Object.keys(BASE_LOGO_ITEM), `BASE_LOGO_ITEM covers ${field.name}`).toContain(field.name);
    }
  });

  it("every probe-omission carries a written reason", () => {
    for (const entry of LOGO_PROBE_OMITS) {
      expect(entry.reason.trim().length, `omission ${entry.prop} states why`).toBeGreaterThan(20);
    }
  });

  it("EVERY declared per-logo prop changes the rendered frame when the operator changes it", () => {
    const probed = fields.map((f) => ({
      name: f.name,
      values: probeValues(f.typeText, framesModule as unknown as Record<string, unknown>),
    }));
    expect(deadLogoProps(probed)).toEqual([]);
  });

  it("per-logo Size reaches the strip as its own modifier class (it used to be dropped by renderBrandLogos)", () => {
    const sizes = framesModule.FRAME_SIZES;
    for (const size of sizes) {
      expect(paintedForLogoItem({ ...BASE_LOGO_ITEM, size })).toContain(
        `lg-logo-strip-img lg-logo-strip-img--${size}`,
      );
    }
    // …and the stylesheet actually gives each class a distinct height.
    const css = funnelChromeCss(defaultFunnelDesign, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
    const heights = sizes.map((size) => {
      const m = new RegExp(
        `\\.lg-frame-brand-logos \\.lg-logo-strip-img--${size}\\{max-height:([0-9]+px)\\}`,
      ).exec(css);
      return m?.[1];
    });
    expect(new Set(heights).size, `distinct heights, got ${JSON.stringify(heights)}`).toBe(sizes.length);
    // Each ladder rule must MATCH the specificity of the sibling that would
    // otherwise out-rank it, and follow it in source order.
    const base = css.indexOf(".lg-frame-brand-logos .lg-logo-strip-img{");
    expect(base, "the descendant brand-logos rule is present").toBeGreaterThanOrEqual(0);
    for (const size of sizes) {
      const at = css.indexOf(`.lg-frame-brand-logos .lg-logo-strip-img--${size}{`);
      expect(at, `ladder rule for ${size} follows the base rule`).toBeGreaterThan(base);
    }
  });

  it("a logo with NO size emits no modifier class (every pre-F-2 strip is byte-identical)", () => {
    const noSize = { ...BASE_LOGO_ITEM };
    delete noSize["size"];
    const html = paintedForLogoItem(noSize);
    expect(html).toContain('class="lg-logo-strip-img"');
    expect(html).not.toContain("lg-logo-strip-img--");
  });
});

// ---------------------------------------------------------------------------
// 3. THE GUARD'S OWN PROOF — it fails on a synthetic NEW dead control.
//
// Each leg feeds the SAME probe a control the renderers have never heard of
// (the exact shape a future dead knob would have: a real vocabulary, a real
// write into the record/config, and no consumer). A green here means the guard
// above is load-bearing rather than decorative.
// ---------------------------------------------------------------------------

describe("R2 F-2 dead-control guard — the guard itself fails on a NEW dead control", () => {
  it("a synthetic theme control that no consumer reads is reported DEAD", () => {
    const synthetic = { name: "shadow_depth", vocabulary: ["sharp", "rounded", "pill"] };
    expect(deadThemeControls([synthetic])).toEqual(["shadow_depth"]);
    // …and the same probe still calls the three REAL controls alive, so the
    // detector is discriminating, not universally negative.
    expect(
      deadThemeControls([
        { name: "field_height", vocabulary: themeControlVocabulary("field_height") },
        { name: "button_size", vocabulary: themeControlVocabulary("button_size") },
        { name: "corners", vocabulary: themeControlVocabulary("corners") },
      ]),
    ).toEqual([]);
  });

  it("a synthetic per-logo prop that renderBrandLogos drops is reported DEAD", () => {
    expect(deadLogoProps([{ name: "shadow_size", values: ["s", "l"] }])).toEqual(["shadow_size"]);
    expect(deadLogoProps([{ name: "size", values: ["s", "l"] }])).toEqual([]);
  });

  it("a NEW theme control with no exported vocabulary constant fails loudly (never silently skipped)", () => {
    expect(() => themeControlVocabulary("shadow_depth")).toThrow(/no exported vocabulary constant/);
  });

  // R2 F-3 — the fork probe's OWN proof. A control that paints perfectly under
  // the preset but that the fork resolver forgets is the exact shape
  // field_height and button_size had at HEAD; the probe must report it LOST.
  // The synthetic defect is injected where the real one lived: a fork resolver
  // that drops one carry. Everything else — the record, the validator, the
  // renderers — stays the real thing.
  it("a control that PAINTS but is dropped by the fork resolver is reported LOST", () => {
    const forkThatForgetsFieldHeight: InlineFromPreset = (rec) => {
      const inline = inlineThemeFromPreset(rec);
      delete inline["field_defaults"];
      return inline;
    };
    expect(
      lostAcrossFork(
        [{ name: "field_height", vocabulary: themeControlVocabulary("field_height") }],
        forkThatForgetsFieldHeight,
      ),
      "the probe catches a carry the fork resolver dropped",
    ).toEqual(["field_height"]);

    // …and the SAME probe still calls all three real controls survivors, so the
    // detector is discriminating rather than universally negative.
    expect(
      lostAcrossFork([
        { name: "field_height", vocabulary: themeControlVocabulary("field_height") },
        { name: "button_size", vocabulary: themeControlVocabulary("button_size") },
        { name: "corners", vocabulary: themeControlVocabulary("corners") },
      ]),
    ).toEqual([]);
  });

  it("a control the fork carries to the WRONG value is reported LOST (not just an absent key)", () => {
    const forkThatMisMaps: InlineFromPreset = (rec) => {
      const inline = inlineThemeFromPreset(rec);
      inline["field_defaults"] = { min_height: "small" };
      return inline;
    };
    expect(
      lostAcrossFork([{ name: "field_height", vocabulary: themeControlVocabulary("field_height") }], forkThatMisMaps),
    ).toEqual(["field_height"]);
  });
});

// ===========================================================================
// 4. THE SWEEP (R2 P8 M2 part B / root cause R3) — EVERY AUTHORABLE DESIGN KEY,
//    AGAINST A VISIBLE-COMPUTED-VALUE PREDICATE.
// ===========================================================================
//
// THE OWNER'S WORDS this serves: "theme is only design language!!!! colors,
// fonts, sizes" (docs/leadgen/source-of-truth/SOURCE-OF-TRUTH.md). A design-
// language key the operator can change must move something the visitor sees,
// or not be offered at all — R3's corollary, verbatim: "A control that cannot
// be honoured must not be offered."
//
// ---------------------------------------------------------------------------
// THE UNIVERSE, AND WHY IT IS THE WHOLE ONE.
//
// Four times on this programme an enumeration was declared closed over a
// universe nobody had named, and each time the defect lived in the unnamed
// part. So the universe is named here, in full, and its size is ASSERTED
// (ENUMERATED_TOTAL below) — a key added to any of these interfaces tomorrow
// changes the count and fails this file before it can ship unguarded.
//
//   A. INLINE `theme_json` — `ThemeJson`'s members, each expanded through its
//      declaring sub-interface: `palette` (the FUNNEL_TOKEN_ROLES role set),
//      `typography` (ThemeTypography), `scales` (ThemeScales),
//      `button_defaults` (ThemeButtonDefaults), `card_defaults`
//      (ThemeCardDefaults), `field_defaults` (ThemeFieldDefaults).
//      NOT a key: `version?: 1` — a schema discriminator with exactly one
//      legal value and no operator control; asserted below to stay that way.
//   B. THEME RECORDS — `ThemeRecord`'s members: `roles`
//      (THEME_RECORD_ROLE_KEYS), `typography` (ThemeRecordTypography),
//      `controls` (ThemeRecordControls — also covered by the byte probes
//      above), `spacing`, `extra_roles` (THEME_RECORD_EXTRA_ROLE_KEYS) and
//      `button_style` (ThemeRecordButtonStyle), and `dyn` (one key per registered theme group).
//      NOT keys: `id` / `name` — record identity, not design language.
//   C. FRAME CONFIG — `EffectiveFrameConfig`'s `template` plus every member
//      whose declared type is a `Frame…Config` group interface, expanded
//      through that interface and one level into any nested `Frame…` object
//      field (header.secure_badge, header.cta, footer.palette_scope,
//      footer.typography_scope).
//   D. ELEMENT-F PER-LOGO PROPS — `FrameBrandLogoItem`, already enumerated and
//      driven by describe block 2 above; counted here, not re-driven.
//
// WHAT THIS UNIVERSE DELIBERATELY EXCLUDES, so no reader infers coverage that
// is not here (each exclusion is asserted as a NAMED, non-empty set below, so
// it cannot silently grow):
//   • ARRAY-VALUED frame fields — `disclosure.entries`, `footer.links`,
//     `footer.blocks`, `trust_strip.logos`, `benefit_bar.items`. Their element
//     shapes are separate interfaces whose per-item keys are their own
//     universe. This file claims exactly ONE of them, FrameBrandLogoItem (D).
//   • The Round-4 P5a optional ELEMENT members of EffectiveFrameConfig —
//     `free_text`, `brand_logos`, `cta_slots`, `trust_rows`, `images`.
//   • Single-member vocabularies (`section_slot.align`,
//     `section_slot.continue_style_role`): an operator cannot change a control
//     with one legal value, so there is no flip to measure. Asserted to be
//     single-membered rather than probed — if a second member is ever added,
//     that assertion fails and the key must join the sweep.
//   • VariantThemeOverrides (layer 3) — a palette-only re-application of the
//     SAME role keys already swept in A.
//
// ---------------------------------------------------------------------------
// THE PREDICATE, AND WHAT IT DOES NOT PROVE.
//
// A key is ALIVE iff, over the REAL producer chain, flipping ONLY that key
// changes visibleDiffAnyViewport(...) — see test/helpers/leadgen-visible-paint.ts
// and READ ITS LIMITATIONS BANNER. In one line: the change must land in a
// declaration that WINS the cascade on an element the real markup actually
// contains and that is not switched off by display/visibility, on itself or on
// any ancestor; or in that element's own visible text / a visitor-perceivable
// attribute. Custom properties are inherited and substituted into the `var()`s
// that read them, then dropped — publishing `--lg-role-x` that nothing reads is
// not paint.
//
// IT IS NOT A BROWSER. It measures no box, so it cannot see layout collapse,
// a 0px-wide panel, overflow clipping or stacking order; it treats every
// pseudo-CLASS (`:hover`, `:focus-visible`, `:has()`, …) as non-matching, so a
// key alive ONLY in a hover state reads dead here; it sees only server-rendered
// output, never the runtime island. GENERATED CONTENT is NOT excluded — a
// `::before`/`::after` box is painted at rest and a reviewer photographed one
// (R2 P8-4 F-8) — so each visible element carries its resolved pseudo-ELEMENT
// layers too, with the STATE pseudo-elements (`::selection`, …) excluded by
// name. The live-browser half of every claim here is the conductor's driven
// re-measurement (E6/E10), not this lane.
// ---------------------------------------------------------------------------

const THEME_FILE = path.join(SRC, "theme.ts");
const FRAMES_FILE = path.join(SRC, "frames.ts");
const VOCAB_SOURCES = [
  { path: path.join(SRC, "colour.ts"), mod: colourModule as unknown as Record<string, unknown> },
  { path: THEME_FILE, mod: themeModule as unknown as Record<string, unknown> },
  { path: FRAMES_FILE, mod: framesModule as unknown as Record<string, unknown> },
];

// Two distinct probe values for an OPEN (free-string) field. Distinct enough
// that a renderer which escapes, truncates or slugifies them still differs.
const PROBE_TEXTS: readonly string[] = ["Probe alpha", "Probe beta"];
const PROBE_FONT_MEDIA = "fonts/brand.woff2";
// Two distinct colours for a palette/role value.
const PROBE_COLOURS: readonly string[] = ["#112233", "#AA5566"];

interface KeySpec {
  /** The authoring path the operator's control writes, e.g. "card_defaults.radius". */
  key: string;
  group: string;
  values: readonly unknown[];
}

/** The fields of `name` if it is an interface in `file`, else null (a type alias/scalar). */
function interfaceFieldsOrNull(file: string, name: string): DeclaredField[] | null {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return null;
  try {
    return declaredFieldsOf(file, name);
  } catch {
    // FULL-X3 ruling 3b: a named alias that narrows an interface
    // (`ThemeRecordButtonDefaults = Omit<ThemeButtonDefaults, "fill" | …>`) is
    // that interface's own fields minus the omitted ones — every remaining
    // field is a control and is swept; nothing is skipped by the alias.
    const rhs = typeAliasRhs(file, name)?.replace(/\s+/g, " ").trim() ?? null;
    const narrowed = rhs?.match(/^Omit<([A-Za-z_][A-Za-z0-9_]*), ((?:"[^"]+"(?: \| )?)+)>$/);
    if (!narrowed) return null;
    const omitted = new Set([...(narrowed[2] as string).matchAll(/"([^"]+)"/g)].map(m => m[1]));
    const base = interfaceFieldsOrNull(file, narrowed[1] as string);
    return base === null ? null : base.filter(field => !omitted.has(field.name));
  }
}

function vocabularyFor(field: DeclaredField, owner: string, allowFreeText: boolean): readonly unknown[] {
  // Role picks keep the complete closed vocabulary. Drive two literals on the open colour axis too.
  if (field.typeText === "FunnelColour" || field.typeText === "FunnelColour | null") {
    return [...colourModule.FUNNEL_TOKEN_ROLES, ...PROBE_COLOURS.map(hex => "own_" + hex.slice(1))];
  }
  const vocab = vocabularyOf(field.typeText, VOCAB_SOURCES);
  if (vocab !== null) return vocab;
  // A UNION of closed vocabularies (FULL-FB P15 H2 "No logo":
  // `(typeof FRAME_LOGO_SOURCES)[number] | "none"`) is closed too: every member
  // is driven, so the added literal has to paint like the exported list does.
  const members = field.typeText.split(/\s*\|\s*/);
  if (members.length > 1 && members.every(m => !/[()]/.test(m) || /^\(typeof [A-Za-z_][A-Za-z0-9_]*\)\[number\]$/.test(m))) {
    const parts = members.map(m => vocabularyOf(m, VOCAB_SOURCES));
    if (parts.every(part => part !== null)) return [...new Set(parts.flatMap(part => [...part!]))];
  }
  // An OPEN type — free author text — possibly reached through one named alias
  // (`ThemeRecordSpacing = string`). Driven with two distinct strings: an open
  // field still has to reach the page.
  const resolved = /^[A-Za-z_][A-Za-z0-9_]*$/.test(field.typeText)
    ? (typeAliasRhs(THEME_FILE, field.typeText) ?? typeAliasRhs(FRAMES_FILE, field.typeText) ?? field.typeText)
    : field.typeText;
  if (allowFreeText && /^(string|string \| null)$/.test(resolved)) return PROBE_TEXTS;
  throw new Error(
    `"${owner}.${field.name}" is declared \`${field.typeText}\`, which names no closed vocabulary this guard ` +
      `can drive. Give the field a \`(typeof CONST)[number]\` type (or a named alias of one) so every control ` +
      `exposes its value list — a key this guard cannot drive is a key it cannot prove alive.`,
  );
}

// A role MAP member (`Partial<Record<FunnelTokenRole, …>>`, possibly reached
// through one named alias such as `ThemeRecordRoles`) expands into ONE key per
// role — the operator edits roles individually, so the guard must too.
function expandRoleMap(typeTextRaw: string): readonly string[] | null {
  let typeText = typeTextRaw;
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(typeText)) {
    typeText = typeAliasRhs(THEME_FILE, typeText) ?? typeAliasRhs(FRAMES_FILE, typeText) ?? typeText;
  }
  const m = typeText.match(/^(?:Partial<)?Record<([A-Za-z_][A-Za-z0-9_]*),/);
  if (m === null) return null;
  const roles = vocabularyOf(m[1] as string, VOCAB_SOURCES);
  if (roles === null) throw new Error(`role map key type "${m[1]}" resolves to no exported vocabulary`);
  return roles as readonly string[];
}

// --- A. inline theme_json -------------------------------------------------

const THEME_JSON_NON_KEYS: ReadonlyArray<{ member: string; reason: string }> = [
  {
    member: "version",
    reason:
      "`version?: 1` is the schema discriminator: exactly one legal value, so there is nothing an operator can flip and no control offers it.",
  },
];

// OWNER 2026-08-23 — the theme sweep's DECLARED-VALUES table, the exact
// counterpart of FRAME_PROBE_CONTEXT's own `values` (see its comment: "a probe
// context can also declare WHICH two values put the key in use, for a key whose
// generic vocabulary cannot"). It is NOT a shortcut to a green: the key must
// still move the visible fingerprint between the two values named here, and the
// reason has to say why the generic pair could not measure anything.
//
// WHY IT IS NEEDED HERE: vocabularyOf's generic pair for a `number` field is
// [14, 20] (leadgen-visible-paint.ts), and the px axes each declare a RANGE
// (THEME_PX_RANGES) that a save error enforces. For three of them the generic
// pair falls outside that range, so BOTH arms are refused by the renderer's own
// defense-in-depth and the key measures identical-to-itself — a property of the
// probe, not the key. Widening the product's ranges to admit a test fixture
// would be the tail wagging the dog: a 14px-tall tappable control and a 20px
// border are not values this product should accept.
const THEME_PX_PROBE_VALUES: ReadonlyArray<{ key: string; values: readonly number[]; reason: string }> = [
  {
    key: "button_defaults.min_height_px",
    values: [44, 96],
    reason:
      "THEME_PX_RANGES.min_height_px is 24..160, so the generic [14, 20] pair is BELOW the floor and both arms resolve to undefined. 44 is this design's own .lg-input floor and 96 is a little over double it — the flip the owner is actually making (his live answer buttons measured 52px and he wants the competitor's much taller ones).",
  },
  {
    key: "button_defaults.border_width_px",
    values: [0, 6],
    reason:
      "THEME_PX_RANGES.border_width_px is 0..12, so the generic [14, 20] pair is ABOVE the ceiling and both arms resolve to undefined. 0 (borderless) and 6 (heavy) are the two ends an operator actually reaches for.",
  },
  {
    key: "card_defaults.border_width_px",
    values: [0, 6],
    reason:
      "Same range and same reason as its button sibling above: [14, 20] is outside 0..12, so the generic pair could not put the key in use at all.",
  },
];

function themeJsonKeys(): KeySpec[] {
  const skipped = new Set(THEME_JSON_NON_KEYS.map((n) => n.member));
  const out: KeySpec[] = [];
  for (const member of declaredFields(THEME_FILE, "ThemeJson")) {
    if (skipped.has(member.name)) continue;
    // C-34: the funnel's OWN dyn group (theme_json.dyn) — the saved theme's dyn
    // vocabulary, one key per registered theme group plus the declared `shape`,
    // each with the same closed probe values as its ThemeRecord twin. They are
    // proven on a DYN-engine page and, per C-37, proven NOT to touch a classic
    // page (section "the funnel's own dyn group" below), never in the classic sweep.
    if (member.name === "dyn" && /^Record<string,\s*Record<string,\s*unknown>>/.test(member.typeText)) {
      out.push(...dynamicRecordKeys(member));
      continue;
    }
    const roles = expandRoleMap(member.typeText);
    if (roles !== null) {
      for (const role of roles) out.push({ group: member.name, key: `${member.name}.${role}`, values: PROBE_COLOURS });
      continue;
    }
    for (const leaf of declaredFields(THEME_FILE, member.typeText)) {
      const dotted = `${member.name}.${leaf.name}`;
      const declared = THEME_PX_PROBE_VALUES.find((v) => v.key === dotted)?.values;
      out.push({
        group: member.name,
        key: dotted,
        values: declared ?? vocabularyFor(leaf, member.typeText, false),
      });
    }
  }
  return out;
}

// --- B. theme records -----------------------------------------------------

const THEME_RECORD_NON_KEYS: ReadonlyArray<{ member: string; reason: string }> = [
  { member: "id", reason: "the KV record's identity, written by the store, never a design value the operator paints with." },
  { member: "name", reason: "the preset's label in the picker; it names the record, it does not style the funnel." },
];

// This legacy file normally runs with the dynamic lanes disabled. Discover the
// same groups as the visitor, then restore that isolation for the classic probes.
const originalLanesOff = globalThis.__LG_DYN_LANES_OFF__;
function enableThemeGroups(): void {
  globalThis.__LG_DYN_LANES_OFF__ = false;
  ensureDynamicRegistered();
}

function restoreLanes(): void {
  __resetDynamicRegistryForTests();
  globalThis.__LG_DYN_LANES_OFF__ = originalLanesOff;
}

function dynamicRecordKeys(member: DeclaredField): KeySpec[] {
  try {
    enableThemeGroups();
    const keys = new Set(dynThemeGroups().map(group => group.key));
    // The intersection also declares named members (currently shape). Keep
    // them in the sweep even if a registration disappears.
    for (const match of member.typeText.matchAll(/\b(\w+)\??\s*:/g)) {
      keys.add(match[1]!);
    }
    return [...keys].map(key => ({
      group: member.name, key: `${member.name}.${key}`, values: DYN_THEME_PROBES[key]?.values ?? [],
    }));
  } finally {
    restoreLanes();
  }
}

function themeRecordKeys(): KeySpec[] {
  const skipped = new Set(THEME_RECORD_NON_KEYS.map((n) => n.member));
  const out: KeySpec[] = [];
  for (const member of declaredFields(THEME_FILE, "ThemeRecord")) {
    if (skipped.has(member.name)) continue;
    if (member.name === "dyn" && /^Record<string,\s*Record<string,\s*unknown>>/.test(member.typeText)) {
      out.push(...dynamicRecordKeys(member));
      continue;
    }
    const roles = expandRoleMap(member.typeText);
    if (roles !== null) {
      for (const role of roles) out.push({ group: member.name, key: `${member.name}.${role}`, values: PROBE_COLOURS });
      continue;
    }
    const leaves = interfaceFieldsOrNull(THEME_FILE, member.typeText);
    if (leaves === null) {
      // A scalar member of the record itself (e.g. `spacing`).
      out.push({ group: member.name, key: member.name, values: vocabularyFor(member, "ThemeRecord", true) });
      continue;
    }
    for (const leaf of leaves) {
      const key = `${member.name}.${leaf.name}`;
      out.push({
        group: member.name,
        key,
        // Both generic text probes are refused as media IDs. Pick a font from an unassigned state.
        // A px axis takes the same in-range declared pair as its inline twin (FULL-X3: the record's
        // button_defaults is the inline group's own keys and validator).
        values: key === "typography.font_media" ? [undefined, PROBE_FONT_MEDIA]
          : THEME_PX_PROBE_VALUES.find((v) => v.key === key)?.values ?? vocabularyFor(leaf, member.typeText, true),
      });
    }
  }
  return out;
}

// --- C. frame config ------------------------------------------------------

// EXCLUDED, by name, with the reason. Each list is asserted NON-EMPTY and
// EXACT below, so it cannot quietly absorb a new member.
const FRAME_NON_KEYS: ReadonlyArray<{ member: string; reason: string }> = [
  { member: "version", reason: "`version: 1` is the schema discriminator — one legal value, no control." },
  {
    member: "compat",
    reason:
      "FrameCompatConfig is swept as a group like every other; listed here only so this table stays exhaustive over EffectiveFrameConfig.",
  },
];
// F11: `redirect` (element "L · Redirect") paints the RESULTS page through
// redirect/screen.ts, never the question page this sweep renders; its own
// liveness probe — every key changes the rendered redirect screen — is
// test/leadgen-f11-look.test.ts.
const FRAME_ELEMENT_MEMBERS: readonly string[] = ["free_text", "brand_logos", "cta_slots", "trust_rows", "images", "redirect"];
const FRAME_ARRAY_FIELDS: readonly string[] = [
  "disclosure.entries",
  "footer.links",
  "footer.blocks",
  "trust_strip.logos",
  "benefit_bar.items",
];
const FRAME_SINGLE_VALUE_FIELDS: readonly string[] = ["section_slot.align", "section_slot.continue_style_role"];

/** The `Frame…Config` group members of EffectiveFrameConfig, source-derived. */
function frameGroupMembers(): DeclaredField[] {
  return declaredFields(FRAMES_FILE, "EffectiveFrameConfig").filter(
    (m) => !FRAME_ELEMENT_MEMBERS.includes(m.name) && /^Frame[A-Za-z]+Config$/.test(m.typeText),
  );
}

function frameConfigKeys(): { keys: KeySpec[]; arrays: string[]; singles: string[] } {
  const keys: KeySpec[] = [
    { group: "template", key: "template", values: vocabularyFor(
      { name: "template", typeText: "FrameTemplateId", optional: false }, "EffectiveFrameConfig", false) },
  ];
  const arrays: string[] = [];
  const singles: string[] = [];
  for (const group of frameGroupMembers()) {
    for (const field of declaredFields(FRAMES_FILE, group.typeText)) {
      const dotted = `${group.name}.${field.name}`;
      if (/\[\]$/.test(field.typeText)) {
        arrays.push(dotted);
        continue;
      }
      const nested = interfaceFieldsOrNull(FRAMES_FILE, field.typeText);
      if (nested !== null) {
        for (const leaf of nested) {
          keys.push({
            group: group.name,
            key: `${dotted}.${leaf.name}`,
            values: vocabularyFor(leaf, field.typeText, true),
          });
        }
        continue;
      }
      // A DECLARED probe-values override (FRAME_PROBE_CONTEXT `values`, with its
      // written reason) wins over the generic vocabulary — for keys whose
      // generic pair cannot put the key in use at all. This function runs after
      // that table is initialised (see its call site below).
      const declared = FRAME_PROBE_CONTEXT.find((c) => c.key === dotted)?.values;
      const values = declared ?? vocabularyFor(field, group.typeText, true);
      if (values.length < 2) {
        singles.push(dotted);
        continue;
      }
      keys.push({ group: group.name, key: dotted, values });
    }
  }
  return { keys, arrays, singles };
}

// ---------------------------------------------------------------------------
// THE PROBE PAGES. Both are the REAL composition a visitor is served:
// resolveTokens -> funnelChromeCss for the sheet, renderSectionComponents
// wrapped by renderQuoteFrame for the markup. Nothing is hand-built.
// ---------------------------------------------------------------------------

// The section an authored funnel page actually has: a bound headline and
// subheadline, a text field, the Continue control and an answer pair — the
// exact surfaces R3's live measurements were read from. It deliberately does
// NOT place a CardPanel or a DisclosureLink panel: those are the components
// `card_defaults` used to steer ALONE, and a probe page that rendered them
// would credit the very mis-target this predicate exists to catch. Asserted
// below.
const SWEEP_NODES: LeadgenComponentNode[] = [
  { type: "QuestionHeadline", question_id: "sweep_h", bind: "section_headline" },
  { type: "Subheadline", question_id: "sweep_s", bind: "section_subheadline" },
  { type: "FreeTextQuestion", question_id: "sweep_text", question_key: "sw", internal_field: "sw" },
  { type: "ContinueButton", question_id: "sweep_continue" },
  {
    type: "TwoButtonYesNo",
    question_id: "sweep_yesno",
    question_key: "swyn",
    internal_field: "swyn",
    answer_type: "boolean",
  },
] as unknown as LeadgenComponentNode[];

interface SweepPage {
  css: string;
  html: string;
}

function sweepPage(opts: {
  theme?: ThemeJson | { theme_id: string };
  record?: ThemeRecord | null;
  template?: string;
  frame?: Record<string, unknown>;
  dynamicFrame?: boolean;
  /** A section containing the surface under test, such as a labelled field. */
  nodes?: LeadgenComponentNode[];
  focusedInput?: boolean;
  hoveredButton?: boolean;
}): SweepPage {
  const tokens = resolveTokens(
    defaultFunnelDesign,
    (opts.theme ?? {}) as ThemeJson,
    null,
    opts.record ?? null,
  );
  let css = funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
  // Resolve the real field's focus rule at its original specificity in the static harness.
  // Give the Continue button the authored hover state at the same specificity as the interactive rule.
  if (opts.hoveredButton) css = css.replaceAll(".lg-btn:is(:hover,:active){", ".lg-btn.lg-continue{");
  if (opts.focusedInput) css = css.replaceAll(".lg-input:focus{", ".lg-input[data-lg-input]{");
  const { frame, problems } = effectiveFrame(
    (opts.template ?? "centered") as never,
    (opts.frame ?? {}) as unknown as FrameConfig,
  );
  expect(
    problems.filter((p) => p.severity === "error"),
    `the probe frame config validates: ${JSON.stringify(problems)}`,
  ).toEqual([]);
  if (opts.dynamicFrame) {
    // serve.ts places the dynamic sheet before the chrome. The row rules apply at
    // every width. Give the sweep one base rule per line, outside the mobile block.
    const sheet = parseCss(dynFrameCss(frame, defaultFunnelDesign.breakpoints, tokens.design));
    css = sheet.nodes.filter(node => node.type === "rule").join("\n") + "\n" + css;
  }
  const sections = renderSectionComponents(opts.nodes ?? SWEEP_NODES, tokens.design as typeof defaultFunnelDesign, {
    headline_text: "Probe headline",
    subheadline_text: "Probe subheadline",
    theme_controls: tokens.theme_controls,
    // serve.ts:712 wires the frame's slot placement into the section render
    // context; the probe mirrors that so `section_slot.continue_placement` is
    // measured on the same seam the live route uses.
    continue_placement: frame.section_slot.continue_placement,
  } as never);
  const html = renderQuoteFrame({
    effectiveTokens: tokens,
    frame,
    siteBranding: null,
    sectionsHtml: sections,
    bannersMountHtml: LG_BANNERS_MOUNT_HTML,
    sectionCount: 3,
    root: {
      funnelId: "lgf_0000000000000000000GUARD01",
      funnelVariantId: "lgn_0000000000000000000GUARD02",
      quoteId: "lgq_0000000000000000000GUARD03",
      contentVersion: 1,
    },
  });
  return { css, html };
}

// The record every ThemeRecord probe mutates ONE key of.
const SWEEP_RECORD_BASE = (): ThemeRecord => themeRecordWith(BASE_CONTROLS);

// ---------------------------------------------------------------------------
// DECLARED PROBE CONTEXTS — the LOGO_PROBE_OMITS idiom, generalised.
//
// A key whose surface only exists when a SIBLING setting selects it cannot be
// measured on a page where that sibling is at its default. That is a property
// of the probe, not of the key, so the context is declared HERE with its
// reason rather than buried in a helper — and the key is still required to
// paint.
// ---------------------------------------------------------------------------

const THEME_PROBE_CONTEXT: ReadonlyArray<{ match: RegExp; reason: string }> = [
  {
    match: /^(palette|roles|extra_roles)\./,
    reason:
      "A colour ROLE is a value the operator points controls at; it paints wherever it is selected. The probe selects the role under test on the frame's own Progress colour control (its vocabulary IS FunnelTokenRole) so the role is IN USE on a region the default template renders. What this proves: the role's value reaches paint. What it does not prove: that every surface the role's LABEL promises consumes it.",
  },
];

// A frame key cannot paint out of a group the operator has not switched on:
// `disclosure.location` moves nothing while the disclosure is disabled, and a
// trust strip with no logos renders no strip. So the frame sweep runs against a
// base that turns every group ON with a minimal real payload — the state an
// operator reaches by using the Templates tab — and then flips ONE key of it.
// This base is NOT used for the theme sweep: that one deliberately runs on the
// bare `centered` default, which renders no card-panel/disclosure-panel for a
// mis-targeted theme key to hide behind.
const FRAME_PROBE_BASE: Record<string, unknown> = {
  compat: { allow_section_chrome: true },
  header: {
    enabled: true,
    logo_source: "manual",
    logo_media_id: "probe-logo-a",
    logo_size: "m",
    logo_align: "left",
    tagline: "Probe tagline",
    secure_badge: { enabled: true, text: "Secure" },
    cta: { enabled: true, label: "Call now", href: "/probe", tel: null },
    disclosure_link: true,
    sticky: true,
  },
  progress: { style: "bar", position: "under_header", thickness: "m", width: "content", color_role: "brand_primary", show_label: true, align: "center" },
  back: { style: "text", position: "in_card", label: "Back", history_fallback: true },
  disclosure: { enabled: true, location: "footer", link_label: "Disclosure", text: "Probe disclosure copy" },
  footer: {
    enabled: true,
    show_on: "all",
    links_source: "manual",
    links: [{ label: "Terms", href: "/terms" }],
    trust_text: "Probe trust",
    description: "Probe description",
    show_logo: true,
    hide_on_mobile: false,
  },
  trust_strip: { enabled: true, source: "manual", logos: [{ media_id: "probe-trust", alt: "Trust" }], placement: "below_unit", mobile: "wrap" },
  benefit_bar: { enabled: true, items: [{ icon: "check", text: "Fast" }], placement: "below_unit" },
  background: { role: "page_background", image_media_id: null, style: "flat" },
  section_slot: { max_width: "m", align: "center", card: "card", padding: "m", offset_y: "none", allow_section_card: true, transition: "fade", continue_placement: "inside_unit", continue_style_role: "button_primary" },
  mobile: { hide_footer: false, progress_position: "top", logo_size: "m", trust_strip_mobile: "wrap" },
};

const FOOTER_LINK_ROW_BLOCKS = {
  footer: {
    blocks: [
      {
        type: "link_row",
        links_source: "manual",
        links: [
          { label: "Terms", href: "/terms" },
          { label: "Privacy", href: "/privacy" },
        ],
      },
    ],
  },
};

// OWNER 2026-08-23 — block_gap is the spacing BETWEEN blocks, so measuring it
// needs at least TWO of them (one block has no gap to move). Same shape as
// FOOTER_LINK_ROW_BLOCKS above: the probe authors what the operator's own Blocks
// list authors.
const FOOTER_TWO_BLOCKS = {
  footer: {
    blocks: [
      { type: "about_paragraph", text: "Probe block one" },
      { type: "divider" },
      { type: "about_paragraph", text: "Probe block two" },
    ],
  },
};

// Use heights above the bar's intrinsic height and check zero as well as nonzero spacing.
const STICKY_ROW_PROBES = [
  { key: "progress.row_height_px", property: "min-height", values: [64, 96] },
  { key: "progress.row_margin_top_px", property: "margin-top", values: [0, 16] },
  { key: "progress.row_padding_px", property: "padding-block", values: [0, 12] },
] as const;

// `values` (R2 P8 F1) is the second half of the SAME idea: a probe context can
// also declare WHICH two values put the key in use, for a key whose generic
// vocabulary cannot. It is never a shortcut to a green — the key must still
// move the visible fingerprint between the two values named here, and the
// reason must say why the generic pair could not have measured anything.
//
// `omit` (R2 P8-4 F-8) is the third: LOGO_PROBE_OMITS, verbatim, for the frame
// base — "a prop that is only reachable when a SIBLING prop is absent needs
// that sibling omitted from its probe base". FRAME_PROBE_BASE pins every group
// ON so no key can be dead merely for being switched off; for two keys that
// pinning is itself what makes the key unmeasurable, and the omission is
// declared here with the measurement that proves it. It is NOT an exemption:
// the key still has to move the visible fingerprint, and it does.
const FRAME_PROBE_CONTEXT: ReadonlyArray<{
  key: string;
  patch?: Record<string, unknown>;
  dynamicFrame?: boolean;
  /** Dotted paths deleted from FRAME_PROBE_BASE before this key is probed. */
  omit?: readonly string[];
  reason: string;
  values?: readonly unknown[];
}> = [
  {
    key: "header.row_height_px",
    values: [48, 72],
    reason: "Header row height is a whole pixel count. Probe the compact walk-fit row and a taller row to measure the change in minimum height independently of the logo size.",
  },
  {
    key: "template",
    omit: [
      "header",
      "progress",
      "back",
      "disclosure",
      "footer",
      "trust_strip",
      "benefit_bar",
      "background",
      "section_slot",
      "mobile",
    ],
    reason:
      "`template` IS the group-DEFAULTS selector: effectiveFrame(template, patch) takes each group from the template and lets the patch override it. FRAME_PROBE_BASE pins every one of those groups, so two different templates resolve to configs that differ in the id string and nothing else — measured: all five sibling templates fingerprint-IDENTICAL to `centered` under the pinned base, 0 coordinates each. That is a property of the probe, not of the key. Omitting the pinned groups leaves `compat.allow_section_chrome` (not a template default) and measures the flip the operator actually performs on a funnel whose groups they have not overridden: measured centered -> header-footer = 42 visible coordinates, including a `.lg-secure-badge` element that appears. The omit list is asserted below to cover every EffectiveFrameConfig group, so a group added later cannot slip out of the template's reach unnoticed.",
  },
  {
    key: "trust_strip.mobile",
    omit: ["mobile.trust_strip_mobile"],
    reason:
      "A SIBLING control that out-ranks it in the cascade, the same precedence shape as LOGO_PROBE_OMITS' media_id-over-url. This key emits `.lg-frame-trust--{wrap|scroll}` (frame.ts:600) and its only rule is `.lg-frame-trust--scroll .lg-logo-strip` (specificity 0,2,0) inside the sole @media block; styles.ts ALSO ships `.lg-frame--m-trust-{wrap|scroll} .lg-frame-trust .lg-logo-strip` (0,3,0, later in source), emitted by frame.ts:252 whenever mobile.trust_strip_mobile is set — which FRAME_PROBE_BASE pins. Measured with the sibling pinned: 0 coordinates; with it omitted (the state of any funnel whose operator has not opened the Mobile panel): 4 coordinates — @mobile .lg-logo-strip flex-wrap wrap->nowrap, overflow-x visible->auto, justify-content center->flex-start. The SHADOWING is a real defect in a file this slice does not own and is REPORTED as one, not exempted here: two offered controls for one surface, the Mobile one silently winning.",
  },
  ...STICKY_ROW_PROBES.map(({ key, property, values }) => ({
    key, values, patch: { progress: { sticky: true } }, dynamicFrame: true,
    reason: `Only the dynamic frame stylesheet sets ${property} for a visible sticky progress row. Keep the bar sticky at both pixel values so switching stickiness cannot count as paint.`,
  })),
  ...["progress.label_active", "progress.label_upcoming"].map(key => ({
    key, patch: { progress: { style: "dyn_sections" } },
    reason: "Step labels are present on the named sections style. Draw three steps on the second screen so that a completed, active and upcoming label are all visible in the probe.",
  })),
  {
    key: "progress.icon",
    patch: { progress: { style: "icon_on_track" } },
    reason:
      "frame.ts:485 reads progress.icon ONLY under style==='icon_on_track'; on any other style there is no mark to move. The probe selects that style, exactly as the operator must.",
  },
  {
    key: "progress.icon_media_id",
    patch: { progress: { style: "icon_on_track", icon: "custom" } },
    values: [null, "probe-progress-mark"],
    reason:
      "The operator's OWN image for the icon_on_track mark (M1/R7 — 'how do I define it????'), read by frame.ts only when the chosen mark IS 'custom', which is why the patch selects both. The GENERIC free-text pair could not measure it: PROBE_TEXTS are 'Probe alpha'/'Probe beta', and a media ref containing a space fails the CSS-url safety gate frame.ts puts every mark URL through, so BOTH values would fall back to the same plain dot. The declared pair is therefore the flip the operator actually performs — no image chosen vs a real media key — and what moves is what moves for every other mark id: the region's own mark class (…--icon-dot vs …--icon-custom), which is the class the painting rule selects on. The mark itself is a generated box, outside this predicate's frame by declaration (see the limitations banner); the driven re-measurement is the conductor's.",
  },
  {
    key: "footer.link_underline",
    patch: FOOTER_LINK_ROW_BLOCKS,
    reason:
      "link_underline styles the footer v2 BLOCK model's links (.lg-frame-footer2-link); with no `blocks` authored the legacy footer bar renders and there is no such link. The probe authors one link_row block, which is what the operator's own Blocks list does.",
  },
  {
    key: "footer.block_gap",
    patch: FOOTER_TWO_BLOCKS,
    reason:
      "OWNER 2026-08-23 (\"the user should be able to increase / decrease the spacing between blocks\"). The axis is the gap between footer v2 BLOCKS, and FRAME_PROBE_BASE authors none — with no blocks the legacy footer bar renders and owns its own spacing, so every step of the picker fingerprints identically. That is a property of the probe, not of the key. The probe authors three blocks (the minimum that HAS gaps), exactly what the operator's own Blocks list authors; measured across the five steps the gap moves every block's y-coordinate at both viewports.",
  },
  {
    key: "footer.link_separator",
    patch: FOOTER_LINK_ROW_BLOCKS,
    reason:
      "The separator is rendered BETWEEN the anchors of a footer v2 link_row, so it needs a block with at least two links; the legacy footer bar has no separator seam at all.",
  },
  {
    key: "header.cta.tel",
    patch: { header: { cta: { href: null } } },
    reason:
      "frame.ts resolves the header CTA's href FIRST and only falls back to tel — the same precedence FrameBrandLogoItem.url has behind media_id (LOGO_PROBE_OMITS above). A probe that set both could never observe tel move the paint, so the probe clears href, exactly as the operator must to use a phone CTA.",
  },
  {
    key: "footer.palette_scope.link",
    patch: FOOTER_LINK_ROW_BLOCKS,
    reason:
      "The footer's own link colour scopes the footer v2 block model's anchors (.lg-frame-footer2-link); the legacy footer bar renders no anchor for it to colour. The probe authors the same link_row block the operator's Blocks list creates.",
  },
];

// ---------------------------------------------------------------------------
// "…OR IS REMOVED FROM THE UI" — the other half of R3's rule, mechanised.
//
// R3: "Every one of the 80 keys either governs a measurable painted value on a
// visible element, or is REMOVED FROM THE UI. A control that cannot be honoured
// must not be offered." So a key that paints nothing is only acceptable when it
// is genuinely not offered — and that is not a claim to take on trust: the
// admin's own source is scanned for the key's authoring path, which is how every
// control in these panels is declared (`themeSelect(label, "card_defaults.radius")`,
// `frameCheck(label, "footer.link_underline")`, `data-tplbox-list="footer.blocks"`).
// If someone later adds the control, the scan finds it and this file goes red.
// ---------------------------------------------------------------------------

const ADMIN_LEADGEN_DIR = path.join(HERE, "..", "src", "admin", "leadgen");

// "Offered" means RENDERED AS A CONTROL, which is what R3's rule is about. The
// admin's UI-emitting modules are `quotes-tabs/**` (the Themes / Templates /
// Funnel rail panels) and the top-level `ui-*.ts` surfaces. The `*-handlers.ts`
// modules are the HTTP + store plane: one of them VALIDATING a stored field is
// persistence, not a control an operator can turn — `themes-handlers.ts` reads
// and round-trips `spacing`. The funnel's Spacing picker writes `scales.spacing`.
function adminUiFiles(dir: string = ADMIN_LEADGEN_DIR, inUiDir = false): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...adminUiFiles(full, entry.name === "quotes-tabs" || inUiDir));
    else if (entry.name.endsWith(".ts") && (inUiDir || entry.name.startsWith("ui-"))) out.push(full);
  }
  return out;
}

function readAdminSource(file: string) {
  return { file, text: readFileSync(file, "utf8") };
}

const ADMIN_UI_SOURCES = adminUiFiles().map(readAdminSource);
// Saved-theme controls can also be authored in inspector bindings and Studio widgets.
const RECORD_UI_SOURCES = [
  ...ADMIN_UI_SOURCES,
  ...["inspector", "studio", "dynamic"].flatMap(dir =>
    adminUiFiles(path.join(ADMIN_LEADGEN_DIR, dir), true).map(readAdminSource)),
];

function directlyOffersRecordSpacing(file: string, source: string): boolean {
  if (path.dirname(file) === path.join(ADMIN_LEADGEN_DIR, "inspector", "spec", "pending")) {
    // These imports name the pending-reason sentence used by part spacing controls.
    // Continue scanning the rest of each file for an actual saved-theme field.
    source = source.replace(/^\s*import\s*\{[^}]*\}\s*from\s*["']\.\/reasons["'];?\s*$/gm, "");
  }
  if (file === path.join(ADMIN_LEADGEN_DIR, "quotes-tabs", "themes.ts")) {
    // L8b-14 copies this one inline value when saving a funnel as a library theme.
    source = source.replace(/var spacing = take\('scales', 'spacing'\);\s*if \(spacing\) \{\s*record\.spacing = spacing;/, "");
  }
  if (file === path.join(ADMIN_LEADGEN_DIR, "quotes-tabs", "theme-preset-resolve.ts")) {
    // L8a-44 names the field in the list of settings dropped on conversion to inline.
    source = source.replace(/(var labels = \{[^{}]*?)spacing: 'Spacing label'/, "$1");
  }
  if (file === path.join(ADMIN_LEADGEN_DIR, "inspector", "spec", "screens-theme.ts")) {
    // INT-M19 gate fix (L8b-19 f3e5b882 x L8a-INT6-1 512e23f5): the Part defaults Shapes "spacing"
    // control id binds the funnel's INLINE scales.spacing (owner funnel-theme), not the record
    // field. Only that exact id+inline binding is stripped; any record-spacing binding still counts.
    source = source.replace(/\[shapes \+ "spacing"\]: inlineField\("scales\.spacing"/, "");
  }
  // A quoted binding (including bracket access), a property assignment, or a key in a save patch.
  return /["'](?:record\.)?spacing["']/.test(source)
    || /\.\s*spacing\s*=(?!=)/.test(source)
    || /(?:^|[,{])\s*spacing\s*[:,}]/m.test(source);
}

// R2 P8-4 FIX ROUND F12 — offeredIn was blind to a control authored
// single-quoted. The double-quote-only scan matched every EMISSION SHAPE
// pinned below (all of them TS template-literal HTML: `data-frame-key="${…}"`,
// `frameSelect("Logo size", "header.logo_size", …)`, shared.ts/templates.ts's
// own idiom) — but that is not the ONLY quoting idiom this admin plane uses.
// quotes-tabs/funnel.ts is a DIFFERENT surface (an ES5 inline <script>, the
// repo's own inline-script convention) and single-quotes its key literals:
// `writeConfigValue('header.logo_source', …)` (:2035), and the
// `NOT_NULLABLE_TEXT_KEYS` / `LIST_FIELDS` lookup tables (:2016, :2039) whose
// OWN existence proves a `data-frame-key` bound to those paths is read at
// runtime (`controlValueOf` is called from exactly one call site, gated on
// `el.getAttribute('data-frame-key')`, so a single-quoted-key entry in that
// table is dead weight unless some element really carries that key). A key
// authored ONLY this way — including one carrying a `notOffered` exemption —
// was invisible to the old scan: MEASURED, a fresh-context reviewer proved the
// live consequence by adding a `data-frame-key='section_slot.padding'` control
// to the real B · Logo inspector — it rendered, saved, served, and painted
// nothing, while this file's `section_slot.padding` exemption and its 63/0
// guard stayed green throughout.
//
// Backticks were checked and are DELIBERATELY not matched: every bare,
// non-`${`-interpolated, dotted backtick string under src/admin/leadgen (37
// occurrences, measured) sits inside a `//` comment — prose naming a key for a
// human reader, e.g. `` `header.logo_media_id` `` — never a real string-literal
// argument. Matching backticks would turn a comment's MENTION of a key into a
// false "offered".
function offeredInSources(keyPath: string, sources: ReadonlyArray<{ file: string; text: string }>): string[] {
  return sources
    .filter((s) => keyPath === "spacing"
      ? directlyOffersRecordSpacing(s.file, s.text)
      : s.text.includes(`"${keyPath}"`) || s.text.includes(`'${keyPath}'`))
    .map((s) => path.basename(s.file));
}

/** Every admin UI module that renders a control writing this authoring path. */
function offeredIn(keyPath: string): string[] {
  return offeredInSources(keyPath, keyPath === "spacing" ? RECORD_UI_SOURCES : ADMIN_UI_SOURCES);
}

// ---------------------------------------------------------------------------
// Keys outside the static paint comparison. The admin scan checks which
// controls are offered. First-screen Back has a separate runtime visibility
// and navigation test because the visitor's referrer is only known at runtime.
//
// Not one entry is of the shape "offered, but this harness cannot prove it":
// that shape would be a dead control wearing an exemption. The list is pinned
// by an exact-set assertion below, so it cannot grow by accident.
// ---------------------------------------------------------------------------

interface Exemption {
  key: string;
  /** True when no operator control directly authors this key. */
  notOffered: boolean;
  reason: string;
}

const SWEEP_EXEMPTIONS: readonly Exemption[] = [
  {
    key: "compat.allow_section_chrome",
    notOffered: true,
    reason:
      "Honoured, but in the ADMIN validation plane, not in paint: quotes-handlers.ts:6103 reads it into state.allowSectionChrome to decide a save-time WARNING about section chrome. No operator control writes it (the frame Templates tab offers no compat group), so R3's 'or is removed from the UI' holds. What would prove it: an admin save of a section carrying chrome under compat.allow_section_chrome=false returning the warning.",
  },
  {
    key: "back.history_fallback",
    // contract theme-frame#N5/#A6, L8b-11
    notOffered: false,
    reason:
      "The Templates Back switch controls first-screen navigation. fbc-8b-11-size-back checks the saved value in the rendered frame. leadgen-frame-engine-sim drives Back with a same-origin referrer and observes visibility and history.back().",
  },
  {
    key: "spacing",
    notOffered: true,
    reason:
      "Saving a funnel as a library theme copies its inline Spacing choice (scales.spacing) into the reserved ThemeRecordSpacing field. The inline choice paints the funnel. Saved themes display base spacing for every copied choice. A control editing the record field directly invalidates this exemption.",
  },
  {
    key: "section_slot.allow_section_card",
    notOffered: true,
    reason:
      "The Templates rail offers Card around the questions through section_slot.card. The separate allow_section_card flag has a stored default and validator. A rail control for that flag would require its own visible effect.",
  },
  // R2 P8-4 FIX ROUND F9 — the two keys F8 wrote product CSS for, on the wrong
  // premise that §4 R3 required them honoured. R3's rule has TWO branches
  // ("…governs a measurable painted value on a visible element, OR is removed
  // from the UI"). The Templates rail offers neither slot padding nor transition.
  // F8's rules were reverted in
  // designs/default-funnel/styles.ts; the transition one also shipped a 300ms
  // fade to every framed page (baseFrameDefaults.transition:"fade") that no
  // operator could switch off.
  //
  // R2 P8-4 FIX ROUND F10 — the claim above is re-measured on every run by the
  // `notOffered` loop in "every exemption carries a written reason…" below,
  // through `offeredIn`, which resolves a control in EVERY shape the panels
  // emit (helper call or literal `data-frame-key` attribute). F9's own safety
  // net scanned for the literal attribute only and was blind to 24 of the 25
  // offered frame keys — see the measured breakdown at that assertion.
  {
    key: "section_slot.padding",
    notOffered: true,
    reason:
      "Slot padding has no control in the Templates rail. The frame renderer honours the stored none choice by removing question-card padding. Adding a rail control for section_slot.padding must bring its choices into the visible sweep.",
  },
  {
    key: "section_slot.transition",
    notOffered: true,
    reason:
      "The Templates rail has no section_slot.transition control. F8's reverted fade ran on the initial mount. Offering this path requires a visible transition when the visitor changes sections.",
  },
];

// ---------------------------------------------------------------------------
// THE PROBE RUNNERS.
// ---------------------------------------------------------------------------

const RECORD_ROLE_TO_TOKEN = themeModule.THEME_RECORD_ROLE_TO_TOKEN_ROLE as Record<string, string>;
const RECORD_EXTRA_ROLE_TO_TOKEN = themeModule.THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE as Record<string, string>;

/** The frame patch that puts a colour ROLE in use (see THEME_PROBE_CONTEXT). */
function roleInUseFrame(key: string): Record<string, unknown> | undefined {
  const [group, name] = key.split(".");
  if (name === undefined) return undefined;
  if (group === "palette") return { progress: { color_role: name } };
  if (group === "roles") return { progress: { color_role: RECORD_ROLE_TO_TOKEN[name] } };
  if (group === "extra_roles") return { progress: { color_role: RECORD_EXTRA_ROLE_TO_TOKEN[name] } };
  return undefined;
}

function setDotted(target: Record<string, unknown>, key: string, value: unknown): Record<string, unknown> {
  const parts = key.split(".");
  let node = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i] as string;
    const child = node[part];
    const next = typeof child === "object" && child !== null ? { ...(child as Record<string, unknown>) } : {};
    node[part] = next;
    node = next;
  }
  node[parts[parts.length - 1] as string] = value;
  return target;
}

function paintedForInlineKey(spec: KeySpec, value: unknown): SweepPage {
  return sweepPage({
    theme: setDotted({}, spec.key, value) as ThemeJson,
    frame: roleInUseFrame(spec.key),
    nodes: spec.key === "field_defaults.label" ? PROBE_NODES : undefined,
    hoveredButton: spec.key === "button_defaults.hover",
    focusedInput: spec.key === "field_defaults.focus_role",
  });
}

function paintedForRecordKey(spec: KeySpec, value: unknown): SweepPage {
  const record = setDotted(SWEEP_RECORD_BASE() as unknown as Record<string, unknown>, spec.key, value);
  // Two Inter defaults would hide the effect of linking the two styles.
  if (spec.key === "typography.body_follows_heading") setDotted(record, "typography.headline_font", "Roboto");
  let nodes: LeadgenComponentNode[] | undefined;
  if (spec.key === "controls.field_label") nodes = PROBE_NODES;
  // contract theme-fonts#N4, L8a-10
  if (spec.key === "typography.small_labels") nodes = [CATEGORY_NODE as LeadgenComponentNode];
  return sweepPage({
    theme: { theme_id: (record["id"] as string) },
    record: record as unknown as ThemeRecord,
    frame: roleInUseFrame(spec.key),
    nodes,
    hoveredButton: spec.key === "button_defaults.hover",
    focusedInput: spec.key === "controls.field_focus_role",
  });
}

function deepMerge(into: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  for (const [k, v] of Object.entries(patch)) {
    const cur = into[k];
    if (v !== null && typeof v === "object" && !Array.isArray(v) && cur !== null && typeof cur === "object" && !Array.isArray(cur)) {
      into[k] = deepMerge({ ...(cur as Record<string, unknown>) }, v as Record<string, unknown>);
    } else {
      into[k] = v;
    }
  }
  return into;
}

/** Remove one dotted path from a probe base (the `omit` half of a context). */
function deleteDotted(target: Record<string, unknown>, key: string): void {
  const parts = key.split(".");
  let node: Record<string, unknown> | undefined = target;
  for (let i = 0; i < parts.length - 1 && node !== undefined; i++) {
    const child: unknown = node[parts[i] as string];
    node = typeof child === "object" && child !== null ? (child as Record<string, unknown>) : undefined;
  }
  if (node !== undefined) delete node[parts[parts.length - 1] as string];
}

function paintedForFrameKey(spec: KeySpec, value: unknown): SweepPage {
  const ctx = FRAME_PROBE_CONTEXT.find((c) => c.key === spec.key);
  let base = structuredClone(FRAME_PROBE_BASE);
  for (const path of ctx?.omit ?? []) deleteDotted(base, path);
  if (ctx?.patch !== undefined) base = deepMerge(base, structuredClone(ctx.patch));
  if (spec.key === "template") return sweepPage({ template: value as string, frame: base });
  if (spec.key === "progress.label_active" || spec.key === "progress.label_upcoming") {
    enableThemeGroups();
    try {
      const page = sweepPage({ frame: setDotted(base, spec.key, value) });
      const screens = ["start", "details", "plan"];
      const segments = screens.map(id => ({ label: id, screens: [id] }));
      const html = withDynProgressPreview(page.html, { sections: { segments, hide_on: [], hide_unmapped: true } }, screens, "details");
      expect(html).toContain("data-lg-dyn-seg");
      return { ...page, html };
    } finally {
      restoreLanes();
    }
  }
  return sweepPage({ frame: setDotted(base, spec.key, value), dynamicFrame: ctx?.dynamicFrame });
}

/**
 * The keys whose flip moves NOTHING a visitor could see.
 *
 * Each render is resolved to its BOTH-VIEWPORT fingerprint once and the
 * fingerprints are compared — identical to asking visibleDiffAnyViewport for an
 * empty diff (that is how visibleFingerprint is defined), without re-resolving
 * the first render for every subsequent value.
 */
function deadUnderVisiblePaint(
  specs: readonly KeySpec[],
  paint: (spec: KeySpec, value: unknown) => SweepPage,
): string[] {
  const dead: string[] = [];
  for (const spec of specs) {
    const first = visibleFingerprint(paint(spec, spec.values[0]));
    let alive = false;
    for (let i = 1; i < spec.values.length && !alive; i++) {
      alive = visibleFingerprint(paint(spec, spec.values[i])) !== first;
    }
    if (!alive) dead.push(spec.key);
  }
  return dead;
}

interface DynThemeProbe {
  values: readonly Record<string, unknown>[];
  target: string;
  property: string;
  parts?: Record<string, unknown>[];
  frame?: Record<string, unknown>;
  packs?: string[] | "all";
}

const numberQuestion = { type: "NumberInputQuestion", question_id: "number", question_key: "number", internal_field: "number" };
const answerPair = { type: "TwoButtonYesNo", question_id: "answer", question_key: "answer", internal_field: "answer",
  answer_type: "boolean" };

const probeOffer: OfferAnswer = {
  offer: { id: "lgpo_" + "0".repeat(26), name: "Probe", mode: "test", provider: "stripe",
    wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
  products: [{ id: "basic", key: "basic", name: "Basic", kind: "subscription", addon: false,
    regular_cents: 100, interval: { unit: "month", count: 1 } }],
  price_lists: [], applied: {}, arm: "fixed", ticket: "probe",
};

// Inputs and surfaces for the groups discovered by dynamicRecordKeys. A new
// registration without a fixture gets its own failing test. Every pair changes
// a single setting and must reach the indicated property on a visible element.
// The saved editor palette has a separate byte-identity check on the visitor page.
const DYN_THEME_PROBES: Readonly<Record<string, DynThemeProbe>> = {
  exact_frame: {
    values: [13, 27].map(padding => ({ "theme-frame": { card: { padding } } })),
    target: ".lg-question-card", property: "padding", parts: [answerPair],
  },
  swatches: { values: PROBE_COLOURS.map(hex => ({ colours: [hex] })), target: "[data-insp-saved-colours]", property: "background-color", parts: [answerPair] },
  button_defaults: {
    values: [{ radius: "sm" }, { radius: "full" }], target: ".lg-btn-answer", property: "border-radius", parts: [answerPair],
  },
  motion: {
    values: [{ enter: "none" }, { enter: "fade_up" }], target: '[data-question-id="answer"]', property: "opacity",
    parts: [{ ...answerPair, props: { dyn: { motion: { loop: "pulse" } } } }],
  },
  card_look: {
    values: [{ picture: "square" }, { picture: "rounded" }], target: ".lg-card-img", property: "border-radius",
    parts: [{ type: "ImageCardAnswerGrid", question_id: "photo", internal_field: "photo",
      choices: [{ label: "Lake", value: "lake", analytics_id: "lake", imageMediaId: "lake.png" }] }],
  },
  toast: {
    values: TOAST_OPTIONS.corner.map(corner => ({ corner })), target: "[data-l2-toast]", property: "border-radius", packs: ["l2"],
    parts: [{ ...answerPair, props: { dyn: { after_answer: { then: "message_stay", messages: { true: { text: "Thank you" } } } } } }],
  },
  number_look: {
    values: NUMBER_LOOK_OPTIONS.look.map(look => ({ look })), target: 'input[data-question-id="number"]', property: "font-size",
    parts: [numberQuestion], packs: "all",
  },
  visuals: {
    values: PROBE_COLOURS.map(line => ({ line })), target: "[data-lg-dyn-progress] div", property: "background-color",
    frame: { progress: { style: "dyn_counter" } }, packs: ["l6-progress"],
  },
  popups: {
    values: [{ backdrop: 20 }, { backdrop: 80 }], target: ".lg-dyn-popup-backdrop", property: "background-color", packs: ["l7"],
  },
  checkout: {
    values: [{ badge: "success" }, { badge: "error" }], target: "[data-l9-badge]", property: "background",
    parts: [{ type: "Checkout", id: "plans", props: { source: { offer: probeOffer.offer.id },
      show: { plans: true, payment: false, summary: false, guarantee: false }, items: { basic: { badge: "Monthly" } } } }],
    packs: ["l9-layout", "l9-payment", "l9"],
  },
  shape: {
    values: [{ radius_px: 4 }, { radius_px: 24 }], target: ".lg-input", property: "border-radius", parts: [numberQuestion],
  },
  links: {
    values: PROBE_COLOURS.map(colour => ({ colour })), target: ".lg-frame-freetext a", property: "color",
    frame: { free_text: [{ id: "details", slot: "above_section",
      blocks: [{ type: "paragraph", html: '<a href="/details">Read more</a>' }] }] },
  },
};

// Where a dyn style value is stored: a saved theme record (theme_json = {theme_id}), or — C-34 — the funnel's own
// inline theme_json.dyn with no saved theme. "classic" is the inline value on a page nothing else makes dynamic.
type DynThemeSource = "record" | "inline" | "classic";

// C-37: the funnel's own dyn group never switches a page to the dyn engine. An inline value is therefore measured on a
// page the dyn engine ALREADY draws: one whose quote carries its own (real, stored-shape) dyn settings. The same value
// is identical in both arms of every comparison, so it moves nothing by itself.
const DYN_ENGINE_QUOTE = { quote: { progress: { counter: { hide_on: [] } } } };

// Serve the same composed funnel twice, including the stylesheet, projected
// config and pack URLs the real route chooses for each saved record.
async function dynThemeDocument(key: string, probe: DynThemeProbe, value: unknown, source: DynThemeSource = "record") {
  return miniDocument(await dynThemeHtml(key, probe, value, source));
}

async function dynThemeHtml(key: string, probe: DynThemeProbe, value: unknown, source: DynThemeSource): Promise<string> {
  const theme = setDotted(SWEEP_RECORD_BASE() as unknown as Record<string, unknown>, key, value) as unknown as ThemeRecord;
  const id = "0".repeat(26);
  const classic = source === "classic";
  const popup = key === "dyn.popups" && !classic;
  const resolved = makeResolved((popup ? [id, "1".repeat(26)] : [id]).map(s => ({ public_id: "lgs_" + s, content_version: 1 })));
  resolved.funnel.public_id = "lgf_" + id;
  resolved.variant.public_id = "lgn_" + id;
  resolved.quote.public_id = "lgq_" + id;
  resolved.funnel.theme_json = source === "record" ? JSON.stringify({ theme_id: theme.id })
    : value === undefined ? null : JSON.stringify(setDotted({}, key, value));
  resolved.funnel.frame_config_json = JSON.stringify({ template: "centered", ...(classic ? {} : probe.frame) });
  for (const { section } of resolved.sections) {
    section.headline_text = "Probe";
    section.content_json = JSON.stringify({ components: probe.parts ?? [answerPair] });
  }
  if (popup) {
    resolved.popups = resolved.sections.splice(1);
    resolved.popups[0]!.section.display_mode = "popup";
  }
  if (((key === "dyn.visuals" || key === "dyn.exact_frame") && !classic) || source === "inline") resolved.dyn = structuredClone(DYN_ENGINE_QUOTE);
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "probe.example", status: "active",
      vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serveFunnelShell(c, null, { resolved, shell: { themeRecord: source === "record" ? theme : null,
      answerMapVersions: {}, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
  expect(response.status).toBe(200);
  return response.text();
}

// Give the shipped pack hooks the DOM operations they use. The record is
// never supplied to a hook: its only source of theme values is the served CSS.
async function mountThemeConsumer(doc: ReturnType<typeof miniDocument>, key: string, packs: NonNullable<DynThemeProbe["packs"]>) {
  const vars = new Map<string, string>();
  parseCss(doc.getElementById("lg-dyn-theme")!.textContent).walkRules(":root", rule => {
    if (rule.parent?.type === "root") rule.walkDecls(decl => { vars.set(decl.prop, decl.value); });
  });
  const wire = (node: MiniNode) => {
    const dataAttr = (name: string) => "data-" + name.replace(/[A-Z]/g, ch => "-" + ch.toLowerCase());
    Object.defineProperty(node, "id", { get: () => node.getAttribute("id") ?? "", set: (v: string) => node.setAttribute("id", v) });
    return Object.assign(node, {
      dataset: new Proxy({}, {
        get: (_, name: string) => node.getAttribute(dataAttr(name)) ?? undefined,
        set: (_, name: string, value: string) => { node.setAttribute(dataAttr(name), value); return true; },
      }),
      append: (child: MiniNode) => node.appendChild(child),
      after(child: MiniNode) {
        const parent = node.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(node) + 1, 0, child);
        child.parentNode = parent;
      },
      replaceChild(child: MiniNode, old: MiniNode) {
        node.childNodes.splice(node.childNodes.indexOf(old), 1, child);
        old.parentNode = null;
        child.parentNode = node;
      },
      querySelectorAll(selector: string): MiniNode[] {
        // MiniNode handles simple attributes; the number pack also excludes hidden proxy fields.
        const not = /^([^,:]+):not\(\[([\w-]+)\]\)$/.exec(selector);
        const matches = MiniNode.prototype.querySelectorAll.call(node, not?.[1] ?? selector);
        return not ? matches.filter(el => !el.hasAttribute(not[2]!)) : matches;
      },
    });
  };
  doc.root.all().forEach(wire);
  doc.createElement = tag => wire(new MiniNode(tag));
  Object.assign(doc, { createComment: () => new MiniNode("#comment", 8) });
  doc.readyState = "loading";
  const location = new URL("https://probe.example/lg");
  const window = Object.assign(new EventTarget(), { location, crypto });
  const sandbox = createContext({
    document: doc, window, location, crypto, URL, URLSearchParams, CustomEvent, CSS: { escape: String },
    navigator: { language: "en" }, queueMicrotask,
    HTMLElement: MiniNode, Element: MiniNode, matchMedia: () => ({ matches: false }),
    dispatchEvent: window.dispatchEvent.bind(window), setTimeout: () => 1, clearTimeout() {},
    console: { warn(...args: unknown[]) { throw new Error(args.join(" ")); } },
    getComputedStyle: () => ({ getPropertyValue: (name: string) => vars.get(name) ?? "" }),
    // Only the checkout price-list read has a response. Payment is off in this fixture.
    fetch: async (url: string) => {
      expect(url).toBe("/lg/dyn/l8/offer");
      return Response.json(probeOffer);
    },
  });
  const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  for (const script of doc.querySelectorAll("head script[src]")) {
    const src = script.getAttribute("src");
    const served = Object.entries(LG_DYN_PACKS).find(([, pack]) => src === "/lg/runtime/dyn/" + pack.file);
    if (served && (packs === "all" || packs.includes(served[0]))) runInContext(served[1].js, sandbox);
  }
  const config = JSON.parse(doc.getElementById("lg-config")!.textContent);
  runtime.c("boot", { config, answers: () => ({}), current: () => 0,
    sectionEl: (i: number) => doc.querySelector(`[data-lg-index="${i}"]`) } as unknown as LgDynEngineApi);
  if (key === "dyn.toast") runtime.c("answer", "answer", true);
  if (key === "dyn.popups") runtime.actions[ACTION_OPEN_POPUP]?.({ section: config.sections[1].section_public_id });
  if (key === "dyn.checkout") await new Promise<void>(resolve => setImmediate(resolve));
  // MiniNode keeps JS style writes separate from its style attribute. Reflect
  // those writes before passing the hydrated markup to the static cascade.
  for (const node of doc.body!.all()) {
    const writes = Object.entries(node.style).map(([name, v]) => name.replace(/[A-Z]/g, ch => "-" + ch.toLowerCase()) + ":" + v);
    if (writes.length) node.setAttribute("style", [node.getAttribute("style"), ...writes].filter(Boolean).join(";"));
  }
}

// The visible-paint resolver accepts one flat rule per line. Preserve source
// order, including the pack styles after the chrome, at each measured width.
function dynPaintPage(doc: ReturnType<typeof miniDocument>, width: number): SweepPage {
  const rules: string[] = [];
  for (const sheet of doc.querySelectorAll("style")) {
    parseCss(sheet.textContent).walkRules(rule => {
      // The theme layer is active at both widths. Its important declarations
      // participate in the cascade alongside the unlayered pack styles.
      const parent = rule.parent?.type === "atrule" && rule.parent.name === "layer" && rule.parent.params === "lg-theme"
        ? rule.parent.parent : rule.parent;
      if (parent?.type !== "root") {
        if (parent?.type !== "atrule" || parent.name !== "media") return;
        const limit = /^\((min|max)-width:\s*(\d+)px\)$/.exec(parent.params);
        if (limit) {
          const pixels = Number(limit[2]);
          if ((limit[1] === "max" && width > pixels) || (limit[1] === "min" && width < pixels)) return;
        } else if (!parent.params.split(/\s+and\s+/).every(condition =>
          /^\((?:scripting:\s*enabled|prefers-reduced-motion:\s*no-preference)\)$/.test(condition))) return;
      }
      // The sweep models the visitor document. Resolve the visitor arm of
      // the shared visitor/preview selector for its simple selector parser.
      const selector = rule.selector.replaceAll(":is(#lg-funnel-root,.lg-preview)", "#lg-funnel-root").replace(/:root\b/g, "html").replace(/=([\w-]+)\]/g, '="$1"]').replace(/\s+/g, " ");
      const declarations = rule.nodes.filter(node => node.type === "decl").map(decl => decl.toString().trim());
      rules.push(selector + "{" + declarations.join(";").replace(/\s*\n\s*/g, " ") + "}");
    });
  }
  // Only visitor markup enters the fingerprint. Styles and the embedded
  // config contain the authored value even if nothing on the page reads it.
  const html = doc.root.innerHTML.replace(/<head>[\s\S]*?<\/head>/i, "").replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  return { css: rules.join("\n"), html };
}

// Count the original registration set independently on both paths. A new
// group must appear exactly once on each and still pass the full paint sweep.
const originalKeys = <T extends { key: string }>(keys: T[]) => keys.filter(k => k.key !== "dyn.exact_frame");
const INLINE_KEYS = themeJsonKeys();
const RECORD_KEYS = themeRecordKeys();
const baseInline = originalKeys(INLINE_KEYS);
const baseRecord = originalKeys(RECORD_KEYS);
// P15 theme dyn groups: Buttons › Corners (paint) and Short messages › Stays for (a toast timer, no paint).
const P15_TIMER_KEY = "dyn.answer_messages";
const p15ButtonRadiusKeys = RECORD_KEYS.filter(item => item.key === "dyn.button_defaults" || item.key === P15_TIMER_KEY);

const FRAME_KEYS = frameConfigKeys();
const LOGO_KEYS = declaredFields(FRAMES_FILE, "FrameBrandLogoItem");
const ENUMERATED_TOTAL = INLINE_KEYS.length + RECORD_KEYS.length + FRAME_KEYS.keys.length + LOGO_KEYS.length;

describe("R2 P8 M2/R3 sweep — the enumerated universe is source-derived and CLOSED", () => {
  function originalInline(INLINE_KEYS: ReturnType<typeof themeJsonKeys>) {
    const perGroup = new Map<string, number>();
    for (const k of INLINE_KEYS) perGroup.set(k.group, (perGroup.get(k.group) ?? 0) + 1);
    expect(Object.fromEntries([...perGroup].sort())).toEqual({
      // OWNER 2026-08-23: button_defaults 8 -> 13 and card_defaults 4 -> 8, the
      // nine px axes ("Margins (in px) / Padding (in px) / Borders (Size &
      // Radius) / Component's Height" on the component and layout scopes).
      button_defaults: 14, // K1 hover and press
      card_defaults: 8,
      // FULL-Y3 (C-34): the funnel's own dyn group — one key per registered theme
      // group (10, incl. P15 button_defaults + answer_messages) plus the declared
      // `shape`; the same 11 keys as the ThemeRecord twin (dyn 9 + the 2 P15 keys).
      dyn: 12, // K1 editor swatches
      field_defaults: 4, // contract dead-controls guard, L8a-INT6-1
      palette: 14,
      scales: 3,
      typography: 5,
    });
    // FULL-Y3: 46 -> 57 with the 11 C-34 inline dyn keys.
    expect(INLINE_KEYS.length, "all declared inline theme keys").toBe(60); // contract dead-controls guard, L8a-INT6-1
  }

  it("the inline theme_json universe expands ThemeJson's own sub-interfaces", () => {
    expect(INLINE_KEYS.filter(k => k.key === "dyn.exact_frame")).toHaveLength(1);
    originalInline(baseInline);
    const perGroup = new Map<string, number>();
    for (const k of INLINE_KEYS) perGroup.set(k.group, (perGroup.get(k.group) ?? 0) + 1);
    expect(Object.fromEntries([...perGroup].sort())).toEqual({
      // OWNER 2026-08-23: button_defaults 8 -> 13 and card_defaults 4 -> 8, the
      // nine px axes ("Margins (in px) / Padding (in px) / Borders (Size &
      // Radius) / Component's Height" on the component and layout scopes).
      button_defaults: 14, // K1 hover and press
      card_defaults: 8,
      // FULL-Y3 (C-34): the funnel's own dyn group — one key per registered theme
      // group (10, incl. P15 button_defaults + answer_messages) plus the declared
      // `shape`; the same 11 keys as the ThemeRecord twin (dyn 9 + the 2 P15 keys).
      dyn: 13, // K1 editor swatches and R7 exact_frame
      field_defaults: 4, // contract dead-controls guard, L8a-INT6-1
      palette: 14,
      scales: 3,
      typography: 5,
    });
    // FULL-Y3: 46 -> 57 with the 11 C-34 inline dyn keys.
    expect(INLINE_KEYS.length, "all declared inline theme keys").toBe(61); // contract dead-controls guard, L8a-INT6-1
    // The one member deliberately not a key is still DECLARED and still has
    // exactly one legal value — if `version` ever widens, this fails.
    expect(THEME_JSON_NON_KEYS.map((n) => n.member)).toEqual(["version"]);
    const version = declaredFields(THEME_FILE, "ThemeJson").find((f) => f.name === "version");
    expect(version?.typeText, "version is a single-valued discriminator").toBe("1");
  });

  function originalRecord(RECORD_KEYS: ReturnType<typeof themeRecordKeys>) {
    const perGroup = new Map<string, number>();
    // The historical counts still cover the entire original universe. The new
    // registration must exist exactly once and pass its own served-button paint probe.
    expect(p15ButtonRadiusKeys.map(item => item.key).sort()).toEqual(["dyn.answer_messages", "dyn.button_defaults"]);
    for (const k of RECORD_KEYS) {
      if (!p15ButtonRadiusKeys.includes(k)) perGroup.set(k.group, (perGroup.get(k.group) ?? 0) + 1);
    }
    expect(Object.fromEntries([...perGroup].sort())).toEqual({
      // FULL-Y3 (FULL-X3 ruling 3b): the saved theme's own button_defaults group —
      // ThemeButtonDefaults minus fill/layout/selected (those stay in button_style): 10 keys.
      button_defaults: 11, // K1 hover and press
      button_style: 3,
      // FULL-Z2 (ruling C-35): the saved theme's own Part defaults › Cards — ThemeCardDefaults' 8 keys.
      card_defaults: 8,
      controls: 6, // contract dead-controls guard, L8a-42
      dyn: 10, // K1 editor swatches, contract dead-controls guard, L8a-42
      extra_roles: 7,
      roles: 7,
      // FULL-Z2 (ruling C-35): Shapes › Shadows / Spacing (radius stays controls.corners).
      scales: 2,
      spacing: 1,
      // Gap-fix G row 3: 4 -> 6 with typography.headline_px / headline_weight.
      // FULL-Z2 (ruling C-35): 9 -> 10 with typography.size (Fonts › Body text size).
      typography: 11, // contract theme-fonts#A4, L8a-10
    });
    // FULL-Y3: 42 -> 52 with the 10 record button_defaults keys.
    // FULL-Z2: 52 -> 63 with the 11 record card_defaults / scales / typography.size keys.
    expect(RECORD_KEYS.length).toBe(66 + p15ButtonRadiusKeys.length); // contract theme-fonts#A4, L8a-10
  }

  it("the ThemeRecord universe expands the declared members and registered dynamic theme groups", () => {
    expect(RECORD_KEYS.filter(k => k.key === "dyn.exact_frame")).toHaveLength(1);
    originalRecord(baseRecord);
    const perGroup = new Map<string, number>();
    // The historical counts still cover the entire original universe. The new
    // registration must exist exactly once and pass its own served-button paint probe.
    for (const k of RECORD_KEYS) {
      if (!p15ButtonRadiusKeys.includes(k)) perGroup.set(k.group, (perGroup.get(k.group) ?? 0) + 1);
    }
    expect(Object.fromEntries([...perGroup].sort())).toEqual({
      // FULL-Y3 (FULL-X3 ruling 3b): the saved theme's own button_defaults group —
      // ThemeButtonDefaults minus fill/layout/selected (those stay in button_style): 10 keys.
      button_defaults: 11, // K1 hover and press
      button_style: 3,
      // FULL-Z2 (ruling C-35): the saved theme's own Part defaults › Cards — ThemeCardDefaults' 8 keys.
      card_defaults: 8,
      controls: 6, // contract dead-controls guard, L8a-42
      dyn: 11, // K1 editor swatches and R7 exact_frame, contract dead-controls guard, L8a-42
      extra_roles: 7,
      roles: 7,
      // FULL-Z2 (ruling C-35): Shapes › Shadows / Spacing (radius stays controls.corners).
      scales: 2,
      spacing: 1,
      // Gap-fix G row 3: 4 -> 6 with typography.headline_px / headline_weight.
      // FULL-Z2 (ruling C-35): 9 -> 10 with typography.size (Fonts › Body text size).
      typography: 11, // contract theme-fonts#A4, L8a-10
    });
    // FULL-Y3: 42 -> 52 with the 10 record button_defaults keys.
    // FULL-Z2: 52 -> 63 with the 11 record card_defaults / scales / typography.size keys.
    expect(RECORD_KEYS.length).toBe(67 + p15ButtonRadiusKeys.length); // contract theme-fonts#A4, L8a-10
    // FULL-Z2: each new key is in the swept record universe (never exempt), with at least two probe values, so the
    // "THEME RECORDS — the classic record fields paint a visible element" leg proves it moves a visible paint.
    const z2Keys = [
      ...["background_role", "border_role", "radius", "shadow", "margin_px", "padding_px", "border_width_px", "radius_px"]
        .map(key => "card_defaults." + key),
      "scales.shadow", "scales.spacing", "typography.size",
    ];
    const exempted = new Set(SWEEP_EXEMPTIONS.map(e => e.key));
    for (const key of z2Keys) {
      const spec = RECORD_KEYS.find(k => k.key === key);
      expect(spec, key).toBeDefined();
      expect(spec!.values.length, key).toBeGreaterThanOrEqual(2);
      expect(exempted.has(key), key).toBe(false);
    }
    expect(THEME_RECORD_NON_KEYS.map((n) => n.member).sort()).toEqual(["id", "name"]);
    expect(() => expandRoleMap("Record<string, string>")).toThrow('role map key type "string" resolves to no exported vocabulary');
  });

  it("pins the combined inline and saved theme universe and the declared record control count", () => {
    // OWNER 2026-08-23: 59 -> 68 with the nine px axes.
    // Gap-fix G row 3: 68 -> 70 with the two record headline keys.
    // FULL-Y3: 88 -> 109 = +11 inline dyn (C-34) +10 record button_defaults (FULL-X3 3b).
    // FULL-Z2: 109 -> 120 = +11 record card_defaults (8) / scales (2) / typography.size (1), ruling C-35.
    for (const keys of [INLINE_KEYS, RECORD_KEYS]) {
      expect(new Set(keys.find(k => k.key === "typography.body_follows_heading")?.values)).toEqual(new Set([false, true]));
    }
    function original(INLINE_KEYS: typeof baseInline, RECORD_KEYS: typeof baseRecord) {
      expect(INLINE_KEYS.length + RECORD_KEYS.length).toBe(126 + p15ButtonRadiusKeys.length); // contract dead-controls guard, L8a-INT6-1
    }
    original(baseInline, baseRecord);
    expect(INLINE_KEYS.length + RECORD_KEYS.length).toBe(128 + p15ButtonRadiusKeys.length); // contract dead-controls guard, L8a-INT6-1
    expect(declaredFields(THEME_FILE, "ThemeRecordControls").length).toBe(6); // contract dead-controls guard, L8a-42
  });

  it("the FrameConfig universe is derived from EffectiveFrameConfig's own group members", () => {
    expect(frameGroupMembers().map((m) => m.name)).toEqual([
      "compat",
      "header",
      "progress",
      "back",
      "disclosure",
      "footer",
      "trust_strip",
      "benefit_bar",
      "background",
      "section_slot",
      "mobile",
    ]);
    // Every EffectiveFrameConfig member is accounted for: a swept group, a
    // named non-key, or a named P5a element member. Nothing falls between.
    const members = declaredFields(FRAMES_FILE, "EffectiveFrameConfig").map((m) => m.name);
    const swept = new Set([...frameGroupMembers().map((m) => m.name), "template"]);
    const unaccounted = members.filter(
      (m) => !swept.has(m) && !FRAME_ELEMENT_MEMBERS.includes(m) && !FRAME_NON_KEYS.some((n) => n.member === m),
    );
    expect(unaccounted, "every EffectiveFrameConfig member is swept or named as excluded").toEqual([]);
    expect(FRAME_ELEMENT_MEMBERS.length).toBeGreaterThan(0);
    expect(FRAME_KEYS.arrays.sort()).toEqual([...FRAME_ARRAY_FIELDS].sort());
    expect(FRAME_KEYS.singles.sort()).toEqual([...FRAME_SINGLE_VALUE_FIELDS].sort());
  });

  it("prints and pins the total — a key added to ANY of these interfaces fails here first", () => {
    // eslint-disable-next-line no-console
    console.log(
      `[R3 sweep] enumerated keys: inline theme_json=${INLINE_KEYS.length} ThemeRecord=${RECORD_KEYS.length} ` +
        `frame groups=${FRAME_KEYS.keys.length} element-F logo props=${LOGO_KEYS.length} TOTAL=${ENUMERATED_TOTAL} ` +
        `(excluded by name: frame arrays=${FRAME_KEYS.arrays.length}, single-valued=${FRAME_KEYS.singles.length}, ` +
        `P5a element members=${FRAME_ELEMENT_MEMBERS.length})`,
    );
    // R2 P8 FIX ROUND F1: 129 -> 130. The one added key is
    // `progress.icon_media_id` (frames.ts FrameProgressConfig), the media ref
    // behind the new `custom` mark id — enumerated, probed and required to move
    // the visible fingerprint like every other key in this universe.
    // OWNER 2026-08-23: 130 -> 131. The one added key is `footer.block_gap`
    // (frames.ts FrameFooterConfig), the spacing between element-J footer
    // blocks — offered in the J panel, probed with FOOTER_TWO_BLOCKS and
    // required to move the visible fingerprint like every other key here.
    // OWNER 2026-08-23: 131 -> 140. The nine added keys are the px axes on
    // ThemeButtonDefaults (min_height_px / padding_px / border_width_px /
    // radius_px / gap_px) and ThemeCardDefaults (margin_px / padding_px /
    // border_width_px / radius_px) — enumerated, probed with in-range declared
    // values (THEME_PX_PROBE_VALUES) and required to move the visible
    // fingerprint like every other key in this universe.
    // Gap-fix G row 3: 140 -> 142. The two added keys are the ThemeRecord
    // typography.headline_px / headline_weight picks (Theme manager > Type),
    // probed with their own closed lists and required to move the visible
    // fingerprint like every other key here.
    // Gap-fix G2 row 2: 142 -> 143. The one added key is `progress.sticky`
    // (frames.ts FrameProgressConfig, Templates > I - Progress "Stick progress
    // row"), probed and required to move the visible fingerprint like every
    // other key here.
    // contract theme-header#N6, L8a-12 — header.background_role adds one design key.
    // contract theme-header#N2, L8a-13
    // contract theme-header#N8, L8a-14 — header.tagline_source adds one design key
    // FULL-Y3: 166 -> 188 = +11 inline theme_json dyn.* (C-34, proven on a dyn-engine page
    // and proven byte-inert on a classic one per C-37), +10 ThemeRecord button_defaults.*
    // (FULL-X3 3b, swept by the classic record leg), +1 frame `header.logo_alt`
    // (FULL-FB P15 H3 logo description, swept by the frame leg).
    // FULL-Z2: 188 -> 199 = +11 ThemeRecord card_defaults.* / scales.* / typography.size (ruling C-35, swept by the
    // classic record leg).
    // K1 adds hover and swatches on both theme paths, plus two progress label controls.
    // R7 K5 adds header.brand_name_mode and header.row_height_px.
    // R7 LIVEFIX-6 adds progress.row_height_px, progress.row_margin_top_px and progress.row_padding_px.
    // Exact frame styles are independently stored on both saved and inline themes.
    function original(ENUMERATED_TOTAL: number) {
      expect(ENUMERATED_TOTAL).toBe(212 + p15ButtonRadiusKeys.length); // contract dead-controls guard, L8a-INT6-1
    }
    original(baseInline.length + baseRecord.length + FRAME_KEYS.keys.length + LOGO_KEYS.length);
    expect(ENUMERATED_TOTAL).toBe(214 + p15ButtonRadiusKeys.length); // contract dead-controls guard, L8a-INT6-1
  });

  it("the probe page is a REAL funnel page — and renders none of the surfaces the mis-targeted keys hid behind", () => {
    const { html, css } = sweepPage({});
    expect(html.match(/class="lg-question-card"/g)).toHaveLength(1);
    expect(html).not.toContain("lg-card-panel");
    expect(html).not.toContain("lg-disclosure-panel");
    const page = visiblePage(css, html);
    expect(page.visible.length, "the probe page has visible elements to measure").toBeGreaterThan(20);
    expect(page.hiddenPaths.length, "…and hidden ones the predicate drops").toBeGreaterThan(0);
    for (const cls of ["lg-question-card", "lg-input", "lg-continue", "lg-btn-answer", "lg-headline"]) {
      expect(
        page.visible.some((v) => v.classes.includes(cls)),
        `the visitor can see .${cls}`,
      ).toBe(true);
    }
  });
});

describe("R3 sweep — saved dynamic groups paint their visitor surfaces", () => {
  beforeAll(enableThemeGroups);
  afterAll(restoreLanes);

  async function proveDynPaint(spec: KeySpec, probe: DynThemeProbe, source: "record" | "inline" = "record") {
    const group = dynThemeGroups().find(group => "dyn." + group.key === spec.key);
    expect(group, `registered validator for ${spec.key}`).toBeDefined();
    expect(probe, `supply a visitor surface for ${spec.key}`).toBeDefined();
    expect(spec.values.length, `supply distinct legal choices for ${spec.key}`).toBeGreaterThanOrEqual(2);
    if (spec.key === "dyn.swatches") {
      // The editor draws the saved palette. Saving a swatch must leave visitor output byte-identical.
      expect(group!.editorOnly).toBe(true);
      const original = await dynThemeHtml(spec.key, probe, undefined, source);
      for (const value of spec.values) {
        expect(group!.validate(value)).toEqual([]);
        if (source === "inline") expect(validateTheme(setDotted({}, spec.key, value)).theme).not.toBeNull();
        expect(await dynThemeHtml(spec.key, probe, value, source)).toBe(original);
      }
      return;
    }
    const pages = [];
    for (const value of spec.values) {
      expect(group!.validate(value), `${spec.key} probe ${JSON.stringify(value)}`).toEqual([]);
      // An inline value must also survive the funnel's own theme save (validateTheme accepts the dyn group).
      if (source === "inline") expect(validateTheme(setDotted({}, spec.key, value)).theme, `${spec.key} saves inline`).not.toBeNull();
      const doc = await dynThemeDocument(spec.key, probe, value, source);
      if (probe.packs) await mountThemeConsumer(doc, spec.key, probe.packs);
      pages.push({ desktop: dynPaintPage(doc, 1280), mobile: dynPaintPage(doc, 375),
        scripts: doc.querySelectorAll("head script[src]").map(s => s.getAttribute("src")) });
    }
    const first = pages[0]!;
    for (const page of pages.slice(1)) {
      for (const viewport of ["desktop", "mobile"] as const) {
        const diff = visibleDiffCoords(first[viewport], page[viewport], viewport);
        if (diff.some(c => c.prop === probe.property && specIfMatches(probe.target, c.el, c.els))) return;
      }
    }
    expect.fail(`${spec.key} did not change ${probe.property} on visible ${probe.target}. Served scripts: ${first.scripts.join(", ")}`);
  }

  it.each(RECORD_KEYS.filter(k => k.group === "dyn" && k.key !== P15_TIMER_KEY))("$key changes its visible paint", async spec => {
    await proveDynPaint(spec, DYN_THEME_PROBES[spec.key.slice(4)]!);
  });

  // Stays for changes how long an answer message stays, not paint: the served page must carry the
  // stored seconds on the funnel root's custom property read by the answer-message timer.
  it("dyn.answer_messages reaches the served page as the answer-message timer value", async () => {
    const group = dynThemeGroups().find(def => def.key === "answer_messages");
    expect(group).toBeDefined();
    const served = async (value: unknown) => (await dynThemeDocument(P15_TIMER_KEY, { values: [], target: "", property: "", parts: [answerPair] }, value))
      .querySelectorAll("style").map(style => style.textContent).join("\n");
    expect(await served({ seconds: 7 })).toContain("--lg-dyn-answer-message-seconds:7");
    expect(await served({ seconds: 3 })).toContain("--lg-dyn-answer-message-seconds:3");
  });

  it("measures the inherited number look on a plain field when a sibling already loads the number pack", async () => {
    const spec = RECORD_KEYS.find(k => k.key === "dyn.number_look")!;
    await proveDynPaint(spec, { ...DYN_THEME_PROBES.number_look!, parts: [numberQuestion,
      { type: "CurrencyInputQuestion", question_id: "price", internal_field: "price", props: { dyn: { number_look: { look: "big" } } } }] });
  });

  // C-34: the funnel's OWN dyn group (inline theme_json.dyn, no saved theme). Same groups, same closed values, same
  // visitor surface and property as the saved-theme twin above — measured on a page the dyn engine already draws.
  it.each(INLINE_KEYS.filter(k => k.group === "dyn" && k.key !== P15_TIMER_KEY))(
    "inline $key changes its visible paint on a dyn-engine page", async spec => {
      await proveDynPaint(spec, DYN_THEME_PROBES[spec.key.slice(4)]!, "inline");
    });

  it("inline dyn.answer_messages reaches a dyn-engine page as the answer-message timer value", async () => {
    const spec = INLINE_KEYS.find(k => k.key === P15_TIMER_KEY);
    expect(spec, "the inline timer key is enumerated").toBeDefined();
    const served = async (value: unknown) => (await dynThemeDocument(P15_TIMER_KEY,
      { values: [], target: "", property: "", parts: [answerPair] }, value, "inline"))
      .querySelectorAll("style").map(style => style.textContent).join("\n");
    expect(await served({ seconds: 7 })).toContain("--lg-dyn-answer-message-seconds:7");
    expect(await served({ seconds: 3 })).toContain("--lg-dyn-answer-message-seconds:3");
  });

  it("inline dyn.number_look reaches a plain field when a sibling already loads the number pack", async () => {
    const spec = INLINE_KEYS.find(k => k.key === "dyn.number_look")!;
    await proveDynPaint(spec, { ...DYN_THEME_PROBES.number_look!, parts: [numberQuestion,
      { type: "CurrencyInputQuestion", question_id: "price", internal_field: "price", props: { dyn: { number_look: { look: "big" } } } }] },
    "inline");
  });

  // C-37: the funnel's own dyn group never switches a classic page to the dyn engine. Every original inline key, at every one
  // of its probe values, serves the SAME bytes as the funnel without it, on the classic runtime. The page carries the
  // key's own surface (the probe's parts, minus any part-level dyn setting that would itself make the page dynamic).
  // The Checkout part is drawn only by the dyn engine (a page carrying it is dynamic by itself), so dyn.checkout's
  // C-37 check runs on the plain answer page.
  const DYN_ONLY_SURFACES = new Set(["dyn.checkout"]);
  const classicProbe = (key: string, probe: DynThemeProbe | undefined): DynThemeProbe => ({ values: [], target: "", property: "",
    parts: (DYN_ONLY_SURFACES.has(key) ? [answerPair] : probe?.parts ?? [answerPair]).map((part: Record<string, unknown>) => {
      const props = { ...(part["props"] as Record<string, unknown> | undefined) };
      delete props["dyn"];
      const { props: _drop, ...rest } = part;
      return Object.keys(props).length > 0 ? { ...rest, props } : rest;
    }) });

  it("inline dyn.exact_frame paints the classic card without switching engines (C-37)", async () => {
    const key = "dyn.exact_frame";
    const probe = classicProbe(key, DYN_THEME_PROBES.exact_frame);
    const group = dynThemeGroups().find(group => group.key === "exact_frame");
    const spec = INLINE_KEYS.find(k => k.key === key)!;
    expect(spec.values.length).toBeGreaterThanOrEqual(2);
    for (const value of spec.values) {
      expect(group?.validate(value)).toEqual([]);
      const html = await dynThemeHtml(key, probe, value, "classic");
      expect(html).not.toContain("/lg/runtime/dyn/");
      const doc = miniDocument(html);
      expect(doc.querySelectorAll("script[src]").map(s => s.getAttribute("src"))).toContain("/lg/runtime/23.js");
      const padding = (value as { "theme-frame": { card: { padding: number } } })["theme-frame"].card.padding;
      for (const width of [375, 1280]) {
        const page = dynPaintPage(doc, width);
        const card = visiblePage(page.css, page.html, width === 375 ? "mobile" : "desktop").visible
          .find(el => el.classes.includes("lg-question-card"));
        expect(card?.style.get("padding")?.value).toBe(padding + "px");
      }
    }
  });

  it.each(INLINE_KEYS.filter(k => k.group === "dyn" && k.key !== "dyn.exact_frame"))("inline $key leaves a classic-engine page byte-identical (C-37)", async spec => {
    const probe = classicProbe(spec.key, DYN_THEME_PROBES[spec.key.slice(4)]);
    const without = await dynThemeHtml(spec.key, probe, undefined, "classic");
    expect(without, `${spec.key}: the comparison page is a classic-engine page`).toMatch(/\/lg\/runtime\/23\.js/);
    expect(without).not.toContain("lg-dyn-theme");
    // The timer group has no paint probe; it is driven with the two seconds values its own test serves.
    const values = spec.key === P15_TIMER_KEY ? [{ seconds: 7 }, { seconds: 3 }] : spec.values;
    const group = dynThemeGroups().find(group => "dyn." + group.key === spec.key);
    expect(values.length, `${spec.key} has values to store`).toBeGreaterThanOrEqual(2);
    for (const value of values) {
      expect(group?.validate(value), `${spec.key} probe ${JSON.stringify(value)} is a legal stored value`).toEqual([]);
      expect(await dynThemeHtml(spec.key, probe, value, "classic"), `${spec.key} = ${JSON.stringify(value)}`).toBe(without);
    }
  });
});

describe("R2 P8 M2/R3 sweep — EVERY authorable design key moves a value a visitor can see", () => {
  const exempt = new Set(SWEEP_EXEMPTIONS.map((e) => e.key));

  it("the admin scan is CALIBRATED — it finds the controls that ARE offered (else every 'not offered' claim is vacuous)", () => {
    expect(ADMIN_UI_SOURCES.length, "the admin UI modules were found").toBeGreaterThan(5);
    for (const offered of [
      "card_defaults.radius",
      "button_defaults.casing",
      "scales.shadow",
      "footer.link_underline",
      "progress.style",
    ]) {
      expect(offeredIn(offered), `${offered} is a control the operator really has`).not.toEqual([]);
    }
  });

  it("every exemption carries a written reason AND is falsifiable by the admin scan", () => {
    for (const e of SWEEP_EXEMPTIONS) {
      expect(e.reason.trim().length, `exemption ${e.key} states why + what would prove it`).toBeGreaterThan(120);
      if (e.notOffered) {
        expect(
          offeredIn(e.key),
          `exemption ${e.key} claims no operator control writes it directly`,
        ).toEqual([]);
      }
    }
    // The exemption list is PINNED. Adding one is a deliberate, reviewable
    // edit here, never a quiet append that makes a red sweep go green.
    expect(SWEEP_EXEMPTIONS.map((e) => e.key).sort()).toEqual([
      "back.history_fallback",
      "compat.allow_section_chrome",
      "section_slot.allow_section_card",
      "section_slot.padding",
      "section_slot.transition",
      "spacing",
    ]);
    // R2 P8-4 FIX ROUND F10 — HOW the `notOffered` loop above is kept HONEST,
    // and why F9's own safety net could not do it.
    //
    // F9 re-measured "no section_slot control exists" with a literal
    // /data-frame-key="([^"]+)"/ scan over this corpus, on the premise that
    // `offeredIn`'s quoted-path scan "cannot see a data-frame-key attribute".
    // BOTH halves were false, MEASURED on this branch:
    //   * that regex returns NINE strings, of which FIVE are the
    //     un-interpolated `${escapeHtml(key)}` inside the HELPERS themselves
    //     (quotes-tabs/shared.ts:1115/1120/1125 = frameCheck/frameSelect/
    //     frameInput, templates.ts:743/760 = segmentedControl/toggleControl),
    //     TWO are island querySelector literals (templates.ts:1955/2009), and
    //     only TWO are a real emission (`progress.style`, templates.ts:716/725).
    //     So its sanity guard `anyFrameControls.length > 5` — the leg meant to
    //     prove the empty result was a measurement — passed ONLY by counting
    //     the five non-keys;
    //   * 24 of the 25 offered frame keys are NOT written as a literal
    //     `data-frame-key` attribute at all — they are helper calls
    //     (`frameSelect("Logo size", "header.logo_size", …)`), role strips or
    //     `data-tplbox-*` lists — so it could not see them.
    //     `frameSelect(…, "section_slot.padding", …)` added tomorrow would have
    //     shipped a live dead control under a green assertion: DRIVEN, that
    //     sabotage left F9's `sectionSlotControls` at [] and its sanity guard at
    //     9 > 5, both green, while the loop above went red naming the key.
    // `offeredIn` sees BOTH shapes, because the quoted path is present in the
    // helper call site AND inside `data-frame-key="progress.style"`. It is what
    // the notOffered loop above already uses, so THAT loop is the enforcement;
    // what is pinned below is that it really resolves frame controls, per
    // emission shape — a measurement, not a dead scan.
    //
    // `template` is the one non-dotted frame member and it is excluded on a
    // measurement, not on taste: `offeredIn("template")` answers ["ab.ts"] from
    // `key === "template"` (ab.ts:28, a diff-loop comparison) and
    // `parts.push("template")` (ab.ts:46, a chip label) — neither is a control.
    // A bare word collides with ordinary string literals, so the scan is only
    // used here for dotted frame paths. The reserved record spacing has its own scan.
    const frameMemberPaths = [...FRAME_KEYS.keys.map((k) => k.key), ...FRAME_KEYS.arrays, ...FRAME_KEYS.singles].filter(
      (k) => k.includes("."),
    );
    // OWNER 2026-08-23: 73 -> 74 with `footer.block_gap`.
    // Gap-fix G2 row 2: 74 -> 75 with `progress.sticky`.
    // contract theme-header#A7, L8a-12 — header.background_role adds one dotted frame member.
    // contract theme-header#N2, L8a-13
    // FULL-Y3: 80 -> 81 with `header.logo_alt` (FULL-FB P15 H3 logo description).
    // K1 adds the active/completed and upcoming label colours to the V2 progress panel.
    // R7 K5 adds header.brand_name_mode and header.row_height_px.
    // R7 LIVEFIX-6 adds progress.row_height_px, progress.row_margin_top_px and progress.row_padding_px.
    expect(frameMemberPaths.length, "every dotted frame member is scanned, not a subset").toBe(88); // contract theme-frame#N1/#N2, L8a-11a
    const offeredFrameControls = frameMemberPaths.filter((k) => offeredIn(k).length > 0).sort();
    // The MEASURED set, pinned WHOLE rather than as a floor somebody chose: a
    // control added, renamed or deleted moves this list. Every entry was read
    // back to its emitting call site (frameSelect/frameCheck/frameInput/
    // segmentedControl/toggleControl/mediaPickerControl/renderRoleStrip/
    // data-tplbox-list) — not one is a comment or a querySelector echo.
    //
    // R2 P8-4 FIX ROUND F12 — 25 -> 32. offeredIn was blind to a TENTH
    // emission shape: funnel.ts's own ES5-inline-script idiom, which authors a
    // control's key single-quoted as a plain JS object key
    // (`NOT_NULLABLE_TEXT_KEYS = { 'back.label': 1, 'disclosure.link_label':
    // 1, 'disclosure.text': 1, 'header.cta.label': 1 }` :2016, `LIST_FIELDS =
    // { 'footer.links': …, 'trust_strip.logos': …, 'benefit_bar.items': … }`
    // :2039) that a `data-frame-key`-bound control is read through
    // (`controlValueOf`'s single call site is gated on
    // `el.getAttribute('data-frame-key')`, so an entry in either table is
    // provably read against a REAL control's key at runtime, never dead
    // weight). The seven added keys were exactly as offered before this round
    // — this is `offeredIn` seeing them for the first time, not a product
    // change.
    // contract dead-controls guard, L8a-INT6-1
    expect(offeredFrameControls, `offeredIn over ${frameMemberPaths.length} dotted frame members`).toEqual([
      "back.history_fallback",
      "back.label",
      // Gap-fix G row 1: the new "H - Back button" card offers style + position.
      "back.position",
      "back.style",
      "background.image_media_id",
      "background.role",
      "background.style",
      "benefit_bar.enabled",
      "benefit_bar.items",
      // OWNER 2026-08-23 — panel D gained the legacy disclosure's own controls.
      // It offered ONLY the v2 entries list before, so the link his funnel
      // actually paints (the legacy top-bar one) had no on/off switch and no
      // text field anywhere in the admin — which is why it opened empty.
      "disclosure.enabled",
      "disclosure.entries",
      "disclosure.link_label",
      "disclosure.location",
      "disclosure.text",
      "footer.block_gap",
      "footer.blocks",
      "footer.enabled",
      "footer.hide_on_mobile",
      "footer.link_separator",
      "footer.link_underline",
      "footer.links",
      "footer.palette_scope.background",
      "footer.palette_scope.link",
      "footer.palette_scope.text",
      "footer.typography_scope.font_family",
      "footer.typography_scope.size",
      "header.cta.enabled",
      "header.cta.href",
      "header.cta.label",
      "header.cta.tel",
      "header.disclosure_link",
      // Gap-fix G row 2: "Show header" in B - Logo.
      "header.enabled",
      "header.logo_align",
      "header.logo_media_id",
      "header.logo_size",
      "header.logo_source",
      "header.secure_badge.enabled",
      "header.secure_badge.text",
      "header.sticky",
      "header.tagline",
      "header.tagline_source",
      "mobile.hide_footer",
      "mobile.logo_size",
      "mobile.progress_position",
      "progress.align",
      "progress.color_role",
      "progress.icon",
      "progress.icon_media_id",
      "progress.position",
      "progress.show_label",
      // Gap-fix G2 row 2: "Stick progress row" (toggleControl).
      "progress.sticky",
      "progress.style",
      "progress.thickness",
      "progress.width",
      "section_slot.card",
      "trust_strip.logos",
    ]);
    // …and it sees a control HOWEVER the panel emits it. One key per emission
    // shape the product really uses, each proved to be emitted by that shape on
    // a real line before `offeredIn` is asked about it. THIS is the leg F9
    // lacked: eight of these nine shapes are invisible to a literal-attribute
    // regex, and they carry 24 of the 25 helper/attribute-authored keys above
    // (the tenth shape — funnel.ts's single-quoted JS object keys, F12's find —
    // carries the other 7 and is proved separately by the F12 sabotage below,
    // since none of those 7 controls is emitted via frameSelect/frameCheck/
    // frameInput/segmentedControl/toggleControl/mediaPickerControl/
    // renderRoleStrip/data-tplbox-list/data-frame-key=" at all).
    for (const [shape, key] of [
      ["frameSelect(", "header.logo_size"],
      ["frameCheck(", "footer.enabled"],
      ["frameInput(", "footer.link_separator"],
      ["segmentedControl(", "progress.thickness"],
      ["toggleControl(", "progress.show_label"],
      ["mediaPickerControl(", "background.image_media_id"],
      ["renderRoleStrip(", "footer.palette_scope.link"],
      ["data-tplbox-list=", "footer.blocks"],
      ['data-frame-key="', "progress.style"],
    ] as ReadonlyArray<readonly [string, string]>) {
      const emitted = ADMIN_UI_SOURCES.flatMap((s) =>
        s.text
          .split("\n")
          .flatMap((line, i) => (line.includes(shape) && line.includes(`"${key}"`) ? [`${path.basename(s.file)}:${i + 1}`] : [])),
      );
      expect(emitted.length, `the admin UI really emits ${key} via ${shape}`).toBeGreaterThan(0);
      expect(offeredIn(key), `…and offeredIn SEES the ${shape} shape (${emitted.join(", ")})`).not.toEqual([]);
      expect(offeredFrameControls, `…so ${key} lands in the offered set`).toContain(key);
    }
    // Scan every declared slot member. Templates offers one, and the frame sweep paints it.
    const sectionSlotMembers = frameMemberPaths.filter((k) => k.startsWith("section_slot."));
    expect(sectionSlotMembers.length, "the slot group's members are really being scanned").toBe(10); // contract theme-frame#N1, L8a-11a
    expect(
      sectionSlotMembers.filter((k) => offeredIn(k).length > 0),
      "slot controls offered by the Templates rail",
    ).toEqual(["section_slot.card"]); // contract dead-controls guard, L8a-INT6-1
    expect(SWEEP_EXEMPTIONS.filter((e) => !e.notOffered).map((e) => e.key)).toEqual(["back.history_fallback"]);
    expect(offeredIn("back.history_fallback")).toContain("templates.ts");
    // The saved record carries the inline Spacing choice at library save time.
    expect(SWEEP_EXEMPTIONS.filter((e) => !e.key.includes(".")).map((e) => e.key)).toEqual(["spacing"]);
    expect(offeredIn("scales.spacing")).toContain("themes.ts");
    const storedSpacing = RECORD_KEYS.find(k => k.key === "spacing")!;
    const recordPaints = themeModule.THEME_SPACING_SCALES.map(value =>
      visibleFingerprint(paintedForRecordKey(storedSpacing, value)));
    expect(new Set(recordPaints).size, "saved themes display base spacing for every copied choice").toBe(1);

    const savePanel = ADMIN_UI_SOURCES.find(s => s.file === path.join(ADMIN_LEADGEN_DIR, "quotes-tabs", "themes.ts"))!;
    const reasonsFile = path.join(ADMIN_LEADGEN_DIR, "inspector", "spec", "pending", "part-button.ts");
    const reasonImport = 'import { appearance, spacing } from "./reasons";';
    expect(directlyOffersRecordSpacing(reasonsFile, reasonImport)).toBe(false);
    for (const write of [
      '<select data-theme-key="spacing"></select>',
      "record.spacing = spacing;",
      "patchTheme(id, { spacing: input.value });",
    ]) {
      const editedPanel = { ...savePanel, text: savePanel.text + "\n" + write };
      expect(offeredInSources("spacing", [editedPanel]), `direct record spacing control: ${write}`).toEqual(["themes.ts"]);
      expect(directlyOffersRecordSpacing(reasonsFile, reasonImport + "\n" + write)).toBe(true);
    }
  });

  // R2 P8-4 FIX ROUND F12 — MINOR-4: two narrow checks a previous rewrite
  // dropped, restored. `sectionSlotMembers` above can only ask about the
  // members FrameSectionSlotConfig ALREADY declares (it is a member-driven
  // enumeration); it cannot see a leaf that is neither declared there NOR one
  // of those members — a typo, a leaf added to a panel ahead of the interface, or a
  // renamed field the interface forgot to drop. This leg is a RAW scan of the
  // quoted text itself, independent of the interface: it can never miss an
  // undeclared section_slot leaf because it never consults the interface at
  // all. And neither leg can see the BARE group key (no leaf) — a control
  // authored as `"section_slot"` on its own, which `offeredIn` deliberately
  // does not check for ordinary keys (a bare word collides with unrelated
  // string literals; see the `template` note above) but which is narrow and
  // safe to check for THIS one exact literal.
  it("no admin source authors an UNDECLARED section_slot leaf (a raw scan, independent of the interface)", () => {
    const found = new Set<string>();
    for (const s of ADMIN_UI_SOURCES) {
      for (const m of s.text.matchAll(/(["'])(section_slot\.[^'"\s]+)\1/g)) found.add(m[2]!);
    }
    expect(
      [...found].sort(),
      "only the swept card control may appear as a quoted slot path",
    ).toEqual(["section_slot.card"]); // contract dead-controls guard, L8a-INT6-1
  });

  it("no admin source authors the BARE section_slot group key (no leaf)", () => {
    const hits = ADMIN_UI_SOURCES.filter((s) => /["']section_slot["']/.test(s.text)).map((s) => path.basename(s.file));
    expect(hits, "no admin source authors the bare group key with no leaf").toEqual([]);
  });

  // R2 P8-4 FIX ROUND F12 — MAJOR: offeredIn was blind to a control authored
  // single-quoted (see the comment on offeredInSources above for the full
  // finding). Proven here by SABOTAGE, in BOTH quote styles the admin plane
  // actually uses, against a REAL exempted key — never a synthetic name, so
  // this is the exact "no operator control offers this key" claim the
  // `notOffered` loop above rests on. The sabotage APPENDS one synthetic
  // source entry to the REAL ADMIN_UI_SOURCES (every real file stays exactly
  // as it is); nothing on the "clean" side is hand-built or altered.
  describe("R2 P8-4 F12 — offeredIn sees a control however the source quotes its key", () => {
    const EXEMPT_KEY = "section_slot.padding";
    const SABOTAGE_FILE = "sabotage-inline.ts";
    const sabotagedWith = (quotedKey: string): ReadonlyArray<{ file: string; text: string }> => [
      ...ADMIN_UI_SOURCES,
      { file: SABOTAGE_FILE, text: `<input data-frame-key=${quotedKey} />` },
    ];

    it("clean (no sabotage): the real admin plane offers nothing for the exempted key", () => {
      const result = offeredInSources(EXEMPT_KEY, ADMIN_UI_SOURCES);
      // eslint-disable-next-line no-console
      console.log("[F12 sabotage] clean ·", EXEMPT_KEY, "->", JSON.stringify(result));
      expect(result, "green").toEqual([]);
    });

    it("SABOTAGE, single-quoted (funnel.ts's own idiom): the injected control is SEEN, naming the file — RED", () => {
      const result = offeredInSources(EXEMPT_KEY, sabotagedWith(`'${EXEMPT_KEY}'`));
      // eslint-disable-next-line no-console
      console.log("[F12 sabotage] single-quoted ·", EXEMPT_KEY, "->", JSON.stringify(result));
      expect(
        result,
        "a single-quoted control for an exempted key must flip the claim red and name the file",
      ).toEqual([SABOTAGE_FILE]);
    });

    it("SABOTAGE, double-quoted (shared.ts/templates.ts's idiom): the injected control is SEEN, naming the file — RED", () => {
      const result = offeredInSources(EXEMPT_KEY, sabotagedWith(`"${EXEMPT_KEY}"`));
      // eslint-disable-next-line no-console
      console.log("[F12 sabotage] double-quoted ·", EXEMPT_KEY, "->", JSON.stringify(result));
      expect(
        result,
        "a double-quoted control for an exempted key must flip the claim red and name the file",
      ).toEqual([SABOTAGE_FILE]);
    });

    it("remove both sabotages: back to green", () => {
      const result = offeredInSources(EXEMPT_KEY, ADMIN_UI_SOURCES);
      // eslint-disable-next-line no-console
      console.log("[F12 sabotage] removed ·", EXEMPT_KEY, "->", JSON.stringify(result));
      expect(result, "green").toEqual([]);
    });
  });

  // R2 P8-4 F-8. A probe context is NOT an exemption — the key it names is
  // still driven and still required to paint by the FRAME CONFIG leg below.
  // What is pinned here is that the list cannot grow silently, that every entry
  // states its measurement, and that `template`'s omission really does cover
  // the whole group set (a group added tomorrow must not fall outside it).
  it("every declared PROBE CONTEXT is reasoned, PINNED, and never an exemption in disguise", () => {
    for (const c of FRAME_PROBE_CONTEXT) {
      // The same floor SWEEP_EXEMPTIONS carries: a reason, never a word.
      expect(c.reason.trim().length, `probe context ${c.key} states why + what it measured`).toBeGreaterThan(120);
      // An `omit` REMOVES a sibling from the base, so it must additionally
      // state the measurement on BOTH sides of the omission.
      if (c.omit !== undefined) {
        expect(c.reason.trim().length, `omission ${c.key} states what it measured with and without`).toBeGreaterThan(
          400,
        );
      }
      expect(
        c.patch !== undefined || c.omit !== undefined || c.values !== undefined,
        `probe context ${c.key} declares something`,
      ).toBe(true);
      // Every key with a context is a key the sweep really enumerates, and it
      // is NEVER also exempt — a key cannot be both "measured this way" and
      // "not measured".
      expect(
        [...FRAME_KEYS.keys.map((k) => k.key), "template"],
        `probe context ${c.key} names an enumerated key`,
      ).toContain(c.key);
      expect(SWEEP_EXEMPTIONS.map((e) => e.key)).not.toContain(c.key);
    }
    expect(FRAME_PROBE_CONTEXT.map((c) => c.key).sort()).toEqual([
      "footer.block_gap",
      "footer.link_separator",
      "footer.link_underline",
      "footer.palette_scope.link",
      "header.cta.tel",
      "header.row_height_px",
      "progress.icon",
      "progress.icon_media_id",
      "progress.label_active",
      "progress.label_upcoming",
      "progress.row_height_px",
      "progress.row_margin_top_px",
      "progress.row_padding_px",
      "template",
      "trust_strip.mobile",
    ]);
    // `template` supplies the DEFAULTS of every group, so its omission must
    // cover every group — otherwise a group added later stays pinned by the
    // base and quietly shrinks what the template is measured on.
    const templateOmits = FRAME_PROBE_CONTEXT.find((c) => c.key === "template")?.omit ?? [];
    expect([...templateOmits].sort()).toEqual(frameGroupMembers().map((m) => m.name).filter((n) => n !== "compat").sort());
    // …and the ONE group it keeps really is not a template default: compat is
    // the save-time chrome switch, identical across every FrameTemplateDef.
    const compatPerTemplate = new Set(
      (vocabularyFor({ name: "template", typeText: "FrameTemplateId", optional: false }, "EffectiveFrameConfig", false) as string[]).map(
        (id) => JSON.stringify(effectiveFrame(id as never, {} as unknown as FrameConfig).frame.compat),
      ),
    );
    expect(compatPerTemplate.size, "compat is identical across every template, so keeping it pins nothing").toBe(1);
  });

  // Renders + cascade-resolves one page per key per value; the vitest default
  // 5s budget is a wall-clock coin flip for this leg, so it is stated.
  it("INLINE theme_json — every swept key paints a visible element", { timeout: 120_000 }, () => {
    const dead = deadUnderVisiblePaint(
      // C-34 inline dyn.* keys paint only on a dyn-engine page (C-37); proven in their own section above.
      INLINE_KEYS.filter((k) => k.group !== "dyn" && !exempt.has(k.key)),
      paintedForInlineKey,
    );
    expect(dead, "inline theme_json keys that move nothing a visitor can see").toEqual([]);
  });

  // Renders + cascade-resolves one page per key per value; the vitest default
  // 5s budget is a wall-clock coin flip for this leg, so it is stated.
  it("THEME RECORDS — the classic record fields paint a visible element", { timeout: 120_000 }, () => {
    const dead = deadUnderVisiblePaint(
      RECORD_KEYS.filter((k) => k.group !== "dyn" && !exempt.has(k.key)),
      paintedForRecordKey,
    );
    expect(dead, "ThemeRecord keys that move nothing a visitor can see").toEqual([]);

    const fontMedia = RECORD_KEYS.find(k => k.key === "typography.font_media")!;
    expect(themeModule.validateThemeTypographyExtras({ font_media: PROBE_FONT_MEDIA })).toEqual({
      value: { font_media: PROBE_FONT_MEDIA }, errors: {},
    });
    const family = themeModule.THEME_OWN_FONT_FAMILY;
    const face = `@font-face{font-family:${family};src:url(/media/${PROBE_FONT_MEDIA})`;
    const pages = fontMedia.values.map(value => paintedForRecordKey(fontMedia, value));
    expect(pages.map(page => page.css.includes(face))).toEqual([false, true]);
    const headlineFonts = pages.map(({ css, html }) => visiblePage(css, html).visible
      .find(el => el.classes.includes("lg-headline"))?.style.get("font-family")?.value.split(",")[0]);
    expect(headlineFonts, "the visible question headline uses the selected face").toEqual(["'Inter'", family]);
  });

  // Renders + cascade-resolves one page per key per value; the vitest default
  // 5s budget is a wall-clock coin flip for this leg, so it is stated.
  it("FRAME CONFIG — every swept group key paints a visible element", { timeout: 120_000 }, () => {
    const dead = deadUnderVisiblePaint(
      FRAME_KEYS.keys.filter((k) => !exempt.has(k.key)),
      paintedForFrameKey,
    );
    expect(dead, "frame group keys that move nothing a visitor can see").toEqual([]);

    for (const { key, property, values } of STICKY_ROW_PROBES) {
      const spec = FRAME_KEYS.keys.find(k => k.key === key)!;
      for (const value of values) {
        const { css, html } = paintedForFrameKey(spec, value);
        const row = visiblePage(css, html).visible.find(el => el.classes.includes("lg-frame-progress--sticky"));
        expect(row?.style.get(property)?.value, `${key} sets the visible row's ${property}`).toBe(`${value}px`);
      }
    }

    const card = FRAME_KEYS.keys.find(k => k.key === "section_slot.card")!;
    const changes = visibleDiffCoords(paintedForFrameKey(card, "bare"), paintedForFrameKey(card, "card"));
    expect(changes.filter(c => c.classes.includes("lg-question-card")).map(c => c.prop),
      "Card around the questions changes the visible question card").toContain("background");
  });

  // The four keys R3 measured DEAD/MIS-TARGETED, each named so a regression
  // says which knob died rather than hiding inside a set comparison.
  for (const [key, values] of [
    ["card_defaults.background_role", ["error", "success"]],
    ["card_defaults.border_role", ["error", "success"]],
    ["card_defaults.radius", ["sm", "full"]],
    ["card_defaults.shadow", ["none", "xl"]],
    ["button_defaults.casing", ["none", "upper"]],
    ["scales.shadow", ["none", "high"]],
  ] as ReadonlyArray<[string, string[]]>) {
    it(`${key} (R3-measured) moves a value on a VISIBLE element, not just bytes`, () => {
      const spec: KeySpec = { group: key.split(".")[0] as string, key, values };
      const diff = visibleDiffAnyViewport(paintedForInlineKey(spec, values[0]), paintedForInlineKey(spec, values[1]));
      expect(diff.length, `${key}: ${JSON.stringify(diff)}`).toBeGreaterThan(0);
    });
  }
});

// ---------------------------------------------------------------------------
// 5. THE SWEEP'S OWN PROOF — the visible-paint predicate can go RED, and it
//    goes red for the RIGHT reason.
//
// A predicate nobody has seen fail is not known to work. These legs drive the
// SAME runner used above and assert it names a key as dead in each of the three
// shapes the class actually takes:
//   (a) no consumer at all — a key the renderers have never heard of;
//   (b) MIS-TARGETED — a real declaration change, on a selector the rendered
//       page contains NO element for. This is the exact shape that passed the
//       old byte predicate (card_defaults.border_role -> .lg-card-panel);
//   (c) HIDDEN — a real declaration change, on a real rendered element that is
//       switched off. This is the other shape that passed (card_defaults.radius
//       -> the 0x0 disclosure modal panel).
// (b) and (c) inject the defect the way the real ones existed: in the SHEET,
// against the REAL rendered page. Nothing is hand-built on the markup side.
// ---------------------------------------------------------------------------

// An injected rule must land in the BASE cascade, not after the trailing
// `@media` block, or the viewport splitter would never see it.
function withExtraRule(css: string, rule: string): string {
  const at = css.indexOf("\n@media");
  return at < 0 ? `${css}\n${rule}` : `${css.slice(0, at)}\n${rule}${css.slice(at)}`;
}

// 30 s: each leg renders and sweeps a whole page; under the full-suite CPU load one leg
// took >5 s (gate 259206c4, 2026-10-18) while it runs in <1 s alone.
describe("R2 P8 M2/R3 sweep — the predicate itself fails on a dead, a MIS-TARGETED and a HIDDEN key", { timeout: 30_000 }, () => {
  it("(a) a synthetic key no renderer reads is reported DEAD, while the real keys stay alive", () => {
    const synthetic: KeySpec = { group: "card_defaults", key: "card_defaults.halo_depth", values: ["sharp", "pill"] };
    expect(deadUnderVisiblePaint([synthetic], paintedForInlineKey)).toEqual(["card_defaults.halo_depth"]);
    // …and the SAME runner still calls the four R3 keys alive, so it is
    // discriminating rather than universally negative.
    expect(
      deadUnderVisiblePaint(
        INLINE_KEYS.filter((k) => k.group === "card_defaults"),
        paintedForInlineKey,
      ),
    ).toEqual([]);
  });

  it("(b) a MIS-TARGETED key — real CSS change, selector the page renders no element for — is reported DEAD", () => {
    const { css, html } = sweepPage({});
    const misTargeted = (value: string): SweepPage => ({
      // A rule for .lg-card-panel: a REAL selector this sheet really ships, and
      // a real declaration change. The page renders no such element.
      css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-card-panel{border:1px solid ${value}}`),
      html,
    });
    expect(html).not.toContain("lg-card-panel");
    expect(visibleDiffAnyViewport(misTargeted("#D32F2F"), misTargeted("#0E7C3A"))).toEqual([]);
    // The byte predicate the old guard used would have called this ALIVE:
    expect(misTargeted("#D32F2F").css).not.toBe(misTargeted("#0E7C3A").css);
  });

  it("(c) a HIDDEN key — real CSS change on a real element that is switched off — is reported DEAD", () => {
    const { css, html } = sweepPage({});
    const page = visiblePage(css, html);
    // `.lg-error-auto` is a REAL element of the REAL rendered page that the
    // renderer ships with the `hidden` attribute — the terminal
    // `${scope} [hidden]{display:none}` rule resolves it to display:none.
    expect(html).toContain("lg-error-auto");
    expect(page.visible.some((v) => v.classes.includes("lg-error-auto"))).toBe(false);
    const onHidden = (value: string): SweepPage => ({
      css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-error-auto{border:1px solid ${value}}`),
      html,
    });
    expect(visibleDiffAnyViewport(onHidden("#D32F2F"), onHidden("#0E7C3A"))).toEqual([]);
    // …and the SAME injection on a VISIBLE element of the same page IS caught,
    // so the leg above proves hiddenness, not a blind resolver.
    const onVisible = (value: string): SweepPage => ({
      css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-question-card{border:1px solid ${value}}`),
      html,
    });
    expect(visibleDiffAnyViewport(onVisible("#D32F2F"), onVisible("#0E7C3A")).length).toBeGreaterThan(0);
  });

  it("a custom property nothing reads is NOT paint (the --lg-role-* false green)", () => {
    const { css, html } = sweepPage({});
    const onlyAVariable = (value: string): SweepPage => ({
      css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE}{--lg-probe-unread:${value}}`),
      html,
    });
    expect(visibleDiffAnyViewport(onlyAVariable("#D32F2F"), onlyAVariable("#0E7C3A"))).toEqual([]);
    // …but the moment a real rule READS it on a visible element, it is paint.
    const readByARule = (value: string): SweepPage => ({
      css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE}{--lg-probe-read:${value}}\n${DEFAULT_FUNNEL_SCOPE} .lg-question-card{outline-color:var(--lg-probe-read)}`),
      html,
    });
    expect(visibleDiffAnyViewport(readByARule("#D32F2F"), readByARule("#0E7C3A")).length).toBeGreaterThan(0);
  });

  // =========================================================================
  // R2 P8-4 — THE CLASS-CHANGE INVARIANT, PROVEN IN BOTH DIRECTIONS.
  //
  //   A class change counts as paint IF AND ONLY IF the changed class actually
  //   SELECTS A RULE that alters a computed value on a visible element.
  //
  // F-7 proved only the first direction (class alone = nothing) and, by ALSO
  // discarding generated content, broke the second: it named
  // `progress.icon_media_id` dead while a fresh-context reviewer PHOTOGRAPHED
  // its custom marker on a live visitor page
  // (docs/leadgen/r2/evidence/p8/review-p8-4/d-visitor-icon-custom-zoom.png).
  // Both cannot be true. So the three legs below pin BOTH directions
  // permanently — a bare class is nothing (1), a class with a rule behind it is
  // paint (2), and DELETING that rule while keeping the class makes the SWEEP
  // RUNNER itself go red and NAME the key (3).
  // =========================================================================
  it("F-7: a class-only flip (no rule behind it) is DEAD; the SAME flip WITH a real rule behind it is ALIVE", () => {
    const { css, html } = sweepPage({});
    expect(html.match(/class="lg-question-card"/g)).toHaveLength(1);
    // An ADDED modifier class (never a rename) — the element keeps every
    // existing `.lg-question-card` declaration untouched, so the ONLY
    // candidate difference between the two renders is the extra class token.
    const flipped = html.replace('class="lg-question-card"', 'class="lg-question-card lg-question-card--flag"');
    // SABOTAGE: delete the rule that would have painted the flag class — here,
    // simply never add one. The class list differs; nothing else does.
    const classOnly = { css, html: flipped };
    const base = { css, html };
    expect(
      visibleDiffAnyViewport(base, classOnly),
      "a bare class-list change must not, by itself, be credited as a visitor-visible change",
    ).toEqual([]);
    // RESTORE the paint: the SAME class flip, now with a REAL rule behind the
    // added class (the shape a correctly-wired control has).
    const withRule = {
      css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-question-card--flag{outline:2px solid #123456}`),
      html: flipped,
    };
    expect(
      visibleDiffAnyViewport(base, withRule).length,
      "the identical class flip IS credited once a real declaration backs it",
    ).toBeGreaterThan(0);
  });

  // (2) at the REAL key, not a synthetic: the class flip `progress.icon_media_id`
  // performs carries rules, so it must be ALIVE — and the rule + the value it
  // moves are asserted by name, so "alive" can never be a bare boolean again.
  it("F-8 (2): progress.icon_media_id's class flip IS paint — the RULE and the moved value, named", () => {
    const spec = FRAME_KEYS.keys.find((k) => k.key === "progress.icon_media_id") as KeySpec;
    expect(spec.values, "the declared operator flip: no image chosen vs a real media key").toEqual([
      null,
      "probe-progress-mark",
    ]);
    expect(deadUnderVisiblePaint([spec], paintedForFrameKey)).toEqual([]);
    // The marker is a GENERATED box on `.lg-progress-fill`, which is exactly
    // what the reviewer photographed. Name the layer, the declaration and the
    // value — the operator's own media key, resolved through the inline
    // `--lg-progress-icon-url` the region carries.
    const fill = (value: unknown): PaintedEl => {
      const page = paintedForFrameKey(spec, value);
      const el = visiblePage(page.css, page.html).visible.find((v) => v.classes.includes("lg-progress-fill"));
      expect(el, "the progress fill is a VISIBLE element of the probe page").toBeTruthy();
      return el as PaintedEl;
    };
    const custom = fill("probe-progress-mark").pseudos.get("::before");
    expect(custom?.get("background-image")?.value, "the operator's own image lands on the marker").toBe(
      'url("/media/probe-progress-mark")',
    );
    expect(custom?.get("background-image")?.selector).toContain("lg-frame-progress--icon-custom");
    expect(custom?.get("background-image")?.selector).toContain(".lg-progress-fill::before");
    // …and with no image chosen the same layer carries no such declaration.
    expect(fill(null).pseudos.get("::before")?.get("background-image")).toBeUndefined();
  });

  // (3) The other direction, at the RUNNER level. Keep the class flip exactly
  // as the product emits it and delete every rule the changed classes select:
  // the sweep must go red and NAME the key. This is the leg that would have
  // caught F-7's regression from the other side.
  it("F-8 (3): DELETE the rules a live class flip selects, keep the class — the sweep NAMES the key", () => {
    const spec = FRAME_KEYS.keys.find((k) => k.key === "progress.icon_media_id") as KeySpec;
    expect(deadUnderVisiblePaint([spec], paintedForFrameKey), "alive at HEAD").toEqual([]);
    // The tokens the flip really moves, read off the REAL renders — never typed.
    const classesOf = (value: unknown): string[] => {
      const page = paintedForFrameKey(spec, value);
      return (visiblePage(page.css, page.html).visible.find((v) =>
        v.classes.some((c) => c.startsWith("lg-frame-progress--icon-")),
      )?.classes ?? []).filter((c) => c.startsWith("lg-frame-progress--icon-"));
    };
    const before = classesOf(spec.values[0]);
    const after = classesOf(spec.values[1]);
    const moved = [...before.filter((c) => !after.includes(c)), ...after.filter((c) => !before.includes(c))];
    expect(moved.sort(), "the flip really is a class flip").toEqual([
      "lg-frame-progress--icon-custom",
      "lg-frame-progress--icon-dot",
    ]);
    const sabotaged = (s: KeySpec, value: unknown): SweepPage => {
      const real = paintedForFrameKey(s, value);
      const css = real.css
        .split("\n")
        .filter((line) => !moved.some((token) => line.slice(0, line.indexOf("{")).includes(token)))
        .join("\n");
      expect(css.length, "rules really were removed from the REAL sheet").toBeLessThan(real.css.length);
      return { css, html: real.html };
    };
    // The class flip SURVIVES the sabotage — only the paint behind it is gone.
    expect(
      classesOf(spec.values[1]).includes("lg-frame-progress--icon-custom"),
      "the markup is untouched: the class is still flipped",
    ).toBe(true);
    expect(
      deadUnderVisiblePaint([spec], sabotaged),
      "with every rule its class selects deleted, the key must read DEAD and be NAMED",
    ).toEqual(["progress.icon_media_id"]);
  });

  // The widening in F-8 is to GENERATED CONTENT only. STATE is still excluded,
  // and this leg is what stops the next round from quietly letting a hover-only
  // control count as paint.
  it("F-8: a pseudo-CLASS (state) rule is still NOT paint, while a pseudo-ELEMENT rule is", () => {
    const { css, html } = sweepPage({});
    const base = { css, html };
    const onHover = (value: string): SweepPage => ({
      css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-question-card:hover{outline:2px solid ${value}}`),
      html,
    });
    expect(
      visibleDiffAnyViewport(base, onHover("#D32F2F")),
      "a rule that only paints while the visitor hovers is not paint at rest",
    ).toEqual([]);
    for (const state of [":focus-visible", ":disabled", ":checked", ":has(.lg-input)"]) {
      expect(
        visibleDiffAnyViewport(base, {
          css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-question-card${state}{outline:2px solid #D32F2F}`),
          html,
        }),
        `${state} is STATE, never at-rest paint`,
      ).toEqual([]);
    }
    // …and the generated box on the SAME element, at rest, IS.
    expect(
      visibleDiffAnyViewport(base, {
        css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-question-card::after{content:"";background:#D32F2F}`),
        html,
      }).length,
      "a `::after` a visitor really sees at rest IS paint",
    ).toBeGreaterThan(0);
    // A state PSEUDO-ELEMENT is excluded by name for the same reason `:hover`
    // is — it paints only while the visitor is doing something.
    expect(
      visibleDiffAnyViewport(base, {
        css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-question-card::selection{background:#D32F2F}`),
        html,
      }),
      "::selection paints only during a selection",
    ).toEqual([]);
    // A generated box that is switched off paints nothing either.
    expect(
      visibleDiffAnyViewport(base, {
        css: withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-question-card::after{content:"";display:none;background:#D32F2F}`),
        html,
      }),
      "a `display:none` generated box is as dead as a hidden element",
    ).toEqual([]);
  });
});


// ===========================================================================
// 6. THE LABEL→TARGET INVARIANT (P8-3 fix round F6, review MINOR-2 + MINOR-3).
// ===========================================================================
//
// WHAT §4's PREDICATE PROVED, AND WHAT IT DID NOT. The sweep above asks "does
// flipping this key move a value on SOME visible element?". That closes R3's
// DEAD branch. It does NOT close R3's MIS-TARGETED branch, and the P8-3 review
// falsified the difference live: `card_defaults.background_role` — a control
// labelled "Card background" — passed §4 green while it was flooding the whole
// 1280x900 frame background and making every text input unreadable. It moved a
// visible value; it moved the WRONG one. §4's own red-proof leg (b) injects a
// selector the page renders NO element for, so it only ever demonstrates the
// dead case.
//
// THE INVARIANT THIS SECTION ADDS: a control must move the element its OWN
// OPERATOR-FACING LABEL names, and must not move an element that label does
// not name.
//   ON-TARGET  empty  => the control does not reach the surface it advertises
//                        (review MINOR-3: every colour role used to be proven
//                        through ONE universal consumer, the progress bar, so
//                        `palette.accent`'s category-label consumer could have
//                        been deleted with the guard still green. The role
//                        pages below switch the progress bar OFF — `progress.
//                        style: "hidden"` — precisely so no role can borrow it.)
//   OFF-TARGET non-empty => the control reaches a surface it does not
//                        advertise (review MINOR-2: the MAJOR-1 shape).
//
// WHERE THE TWO SIDES COME FROM (neither is hand-built — E10/E11):
//   • the LABEL side is read at run time out of the REAL admin source: the
//     `themeSelect(...)`/`themeSelectRaw(...)`/`frameControl(..., renderRoleStrip
//     ("theme:KEY"))` call sites in quotes-tabs/themes.ts, each carrying the
//     panel heading it is rendered under, plus the LIVE `ROLE_META` import
//     (label + "Used by:" line) that quotes-tabs/themes.ts renders verbatim for
//     every colour role. Relabel a control and this file re-derives; relabel it
//     to name a different element and the target set moves with it.
//   • the PAINT side is the same REAL producer chain §4 uses (resolveTokens ->
//     funnelChromeCss + renderSectionComponents -> renderQuoteFrame), resolved
//     by the same cascade helper.
// The NOUN GLOSSARY below is the translation between them, and it is the only
// hand-authored part: matching is by WORD, never by exact label string, so a
// sibling's rewording does not silently invalidate a target — and a label whose
// words name no element at all yields NO targets and the key is listed, by
// name, as OUT OF COVERAGE rather than being quietly credited.
//
// WHAT THIS SECTION STILL DOES NOT PROVE. Everything the helper's limitations
// banner says (no layout, no box, no pseudo-state, no runtime), plus: it cannot
// tell whether the LABEL is the right label — only whether paint and label
// agree. And "names" is judged at the granularity of the noun glossary, not of
// English: "Card background" naming `.lg-question-card` is checked; whether the
// operator pictured THAT card is not something a static resolver can know.
// ---------------------------------------------------------------------------

const THEMES_TAB_FILE = path.join(ADMIN_LEADGEN_DIR, "quotes-tabs", "themes.ts");

/**
 * Every theme authoring key the Themes rail offers a control for, with the
 * operator text that control is rendered under: its own label plus the nearest
 * preceding panel heading (an operator reads "Buttons > Button style > Fill",
 * not "Fill"). Source-derived — never a typed roster.
 */
function railControlLabels(): Map<string, string> {
  const src = readFileSync(THEMES_TAB_FILE, "utf8");
  const out = new Map<string, string>();
  const headingAt = (index: number): string => {
    const before = src.slice(0, index);
    const heads = [...before.matchAll(/<(h[1-6])[^>]*>([^<]+)<\/\1>/g)];
    return heads.length === 0 ? "" : `${(heads[heads.length - 1] as RegExpMatchArray)[2] as string} `;
  };
  for (const m of src.matchAll(/themeSelect(?:Raw)?\(\s*"([^"]+)"\s*,\s*"([^"]+)"/g)) {
    out.set(m[2] as string, `${headingAt(m.index ?? 0)}${m[1] as string}`);
  }
  for (const m of src.matchAll(/frameControl\(\s*"([^"]+)"\s*,\s*renderRoleStrip\("theme:([^"]+)"\)/g)) {
    out.set(m[2] as string, `${headingAt(m.index ?? 0)}${m[1] as string}`);
  }
  // OWNER 2026-08-23 — the px axes are authored with the rail's THIRD control
  // helper (themePx, a number input). This scraper is what makes "the label
  // side covers every rail control" true, so a new helper has to be read here or
  // its controls are invisible to the whole label->target leg — which is exactly
  // how they first showed up: operatorTextFor returned null for all nine.
  for (const m of src.matchAll(/themePx\(\s*"([^"]+)"\s*,\s*"([^"]+)"/g)) {
    out.set(m[2] as string, `${headingAt(m.index ?? 0)}${m[1] as string}`);
  }
  return out;
}

const RAIL_LABELS = railControlLabels();

/** The LIVE operator text for a colour role: its label + its "Used by:" line. */
function roleOperatorText(role: string): string | null {
  const meta = ROLE_META.find((r) => r.role === role);
  return meta === undefined ? null : `${meta.label} ${meta.used_by}`;
}

// ---------------------------------------------------------------------------
// THE NOUN GLOSSARY — operator noun -> the elements that noun names.
//
// Ordered longest-phrase-first so "category label" is not swallowed by "label".
// A selector here must be pseudo-free (the helper treats any `:` selector as
// non-matching), and `X *` means "and everything inside X" — a control that
// names a component names the component's own innards too (the check badge
// inside an answer button is part of "Selected style").
// ---------------------------------------------------------------------------
const NOUN_TARGETS: ReadonlyArray<{ noun: RegExp; selectors: readonly string[] }> = [
  { noun: /\b(frame|page) background\b/i, selectors: [".lg-frame", ".lg-frame-background"] },
  // PAGE-WIDE (see PAGE_WIDE_NOUNS): "body text" is not one element, it is the
  // page's whole text layer — the frame and everything inside it.
  { noun: /\bbody text\b/i, selectors: [".lg-frame", ".lg-frame *"] },
  { noun: /\bcategory label\b/i, selectors: [".lg-category", ".lg-category *"] },
  { noun: /\bbenefit bar\b/i, selectors: [".lg-frame-benefit", ".lg-frame-benefit *"] },
  { noun: /\bgradient/i, selectors: [".lg-frame-background"] },
  { noun: /\bsecondary emphasis\b/i, selectors: [".lg-frame-background"] },
  { noun: /\bhighlight/i, selectors: [".lg-logo-accent", ".lg-banner", ".lg-banner *"] },
  { noun: /\brecommended\b/i, selectors: [".lg-banner", ".lg-banner *"] },
  { noun: /\breassurance\b/i, selectors: [".lg-badge", ".lg-badge *"] },
  { noun: /\bvalid states\b/i, selectors: [".lg-success", ".lg-success *"] },
  { noun: /\bdisclosure\b/i, selectors: [".lg-frame-disclosure", ".lg-frame-disclosure *", ".lg-frame-disc2--full", ".lg-frame-disc2--full *"] },
  { noun: /\bprogress\b/i, selectors: [".lg-frame-progress", ".lg-frame-progress *"] },
  { noun: /\bcards?\b/i, selectors: [".lg-question-card", ".lg-card", ".lg-tscard", ".lg-btn-answer"] },
  { noun: /\banswers?\b/i, selectors: [".lg-btn-answer", ".lg-btn-answer *", ".lg-answer-group"] },
  // "buttons" in an operator's language is every pressable pill on the page:
  // the Continue/CTA and the answer buttons share `.lg-btn`; the range
  // stepper's +/- are buttons that carry their own class.
  { noun: /\bbuttons?\b|\bcta\b|\bcontinue\b/i, selectors: [".lg-btn", ".lg-btn *", ".lg-range-stepper-btn"] },
  { noun: /\b(field|input)s?\b/i, selectors: [".lg-input", ".lg-field", ".lg-field *"] },
  { noun: /\blabels?\b/i, selectors: [".lg-label"] },
  { noun: /\bheadlines?\b|\bdisplay\b/i, selectors: [".lg-headline"] },
];

/**
 * The elements an operator text names, and the nouns that named them.
 *
 * A matched noun is CONSUMED from the working text before the shorter nouns are
 * tried, which is what makes the longest-first ordering real: "category label"
 * names the category strip and must NOT also drag in `.lg-label`, or accent
 * would be silently permitted to paint the field label.
 */
function targetsFor(operatorText: string): { selectors: string[]; nouns: string[] } {
  const selectors = new Set<string>();
  const nouns: string[] = [];
  let remaining = operatorText;
  for (const entry of NOUN_TARGETS) {
    if (!entry.noun.test(remaining)) continue;
    nouns.push(entry.noun.source);
    for (const sel of entry.selectors) selectors.add(sel);
    remaining = remaining.replace(
      new RegExp(entry.noun.source, entry.noun.flags.includes("g") ? entry.noun.flags : `${entry.noun.flags}g`),
      " ",
    );
  }
  return { selectors: [...selectors].sort(), nouns };
}

// ---------------------------------------------------------------------------
// PAGE-WIDE LABELS — where the "and nothing else" half does not apply.
//
// A control labelled with a page-wide noun ("body text") is SUPPOSED to reach
// every surface of that kind; asking it not to would be asking it to be a
// different control. For those keys the ON-TARGET half still binds — they must
// still move the layer they name — and the OFF-TARGET half is declared
// inapplicable HERE, by name, rather than being quietly satisfied by a target
// set so wide it can never fail. The set is pinned below.
// ---------------------------------------------------------------------------
const PAGE_WIDE_NOUNS: ReadonlyArray<{ noun: RegExp; reason: string }> = [
  {
    noun: /\bbody text\b/i,
    reason:
      "The page's whole text layer. `palette.text_primary` ('Text — body text, input text') is the page text COLOUR and `typography.size` ('Body text size') is the page text SCALE; both are meant to move the back link, the headline, the field and both button kinds at once. There is no element they could be 'mis-targeted' onto.",
  },
];

/** true ⇒ this control's label names a page-wide layer, not one element. */
function isPageWide(operatorText: string): boolean {
  return PAGE_WIDE_NOUNS.some((n) => n.noun.test(operatorText));
}

// ---------------------------------------------------------------------------
// OUT OF COVERAGE — named, with the reason, and PINNED as an exact set.
//
// R3's rule is about a control that names a surface. A control whose label
// names NO element — a page-wide scale or a page-wide font — has no target for
// this invariant to check, and pretending otherwise is the precise over-claim
// the P8-3 review falsified once already. These keys stay fully covered by §4
// (they must still move SOMETHING visible); they are simply outside THIS leg.
// ---------------------------------------------------------------------------
const LABEL_TARGET_OUT_OF_COVERAGE: ReadonlyArray<{ key: string; reason: string }> = [
  {
    key: "typography.body",
    reason:
      "Labelled 'Typography Body font (paragraphs)'. A page-wide font default names no single element — it is SUPPOSED to reach every body surface (measured: the scope root, the Continue pill and the answer buttons). There is no off-target for it to have.",
  },
  {
    key: "scales.spacing",
    reason:
      "Labelled 'Scales Spacing'. A global density scale; 'Spacing' names no element and the key deliberately moves margins/gaps across the frame, the slot, the back link and both button kinds.",
  },
  {
    key: "scales.radius",
    reason:
      "Labelled 'Scales Corners'. The GLOBAL radius scale (the per-component tiers are button_defaults.radius / card_defaults.radius, both of which ARE covered here). 'Corners' names no element.",
  },
  {
    key: "scales.shadow",
    reason:
      "Labelled 'Scales Shadows'. The GLOBAL shadow scale (the per-component tier card_defaults.shadow IS covered here). 'Shadows' names no element.",
  },
  // OWNER 2026-08-23 — the nine px axes. Out of coverage for the SAME reason
  // scales.spacing is: they are deliberately multi-surface. The owner asked for
  // "the layout itself and also the sections' components on it", and an answer
  // button and an input field share this design's box vocabulary (§10.4 "the
  // SHARED SIZE LANGUAGE"), so one number is SUPPOSED to move both — a control
  // that moved only one of them would be the half-configured look the request
  // exists to prevent. Each is still swept for DEADness by §2 (every one of the
  // nine measured alive), and each is proven role-neutral by
  // leadgen-p8-f4-component-scope.test.ts, so nothing is parked here.
  {
    key: "button_defaults.min_height_px",
    reason:
      "Labelled 'Buttons - Size & spacing in pixels - Height', whose own help line says 'they share one look, so a number here moves both'. It writes primaryButton.minHeight AND input.minHeight by design; 'Height' names a dimension, not one element, so there is no single on-target for it to have.",
  },
  {
    key: "button_defaults.padding_px",
    reason:
      "Labelled 'Buttons - Size & spacing in pixels - Padding'. Writes the button's paddingY/paddingX and the field's padding together, the shared control look the panel's own help line promises. 'Padding' names a property, not an element.",
  },
  {
    key: "button_defaults.border_width_px",
    reason:
      "Labelled 'Buttons - Size & spacing in pixels - Border thickness'. The answer button and the field box ALREADY read one border token (styles.ts: .lg-btn.lg-btn-answer and .lg-input both consume input.border), so a single-surface version of this control cannot exist without splitting that token.",
  },
  {
    key: "button_defaults.radius_px",
    reason:
      "Labelled 'Buttons - Size & spacing in pixels - Corner radius'. Writes the button, the field and the icon/image answer CARD — the three shapes an answer can take; leaving the card behind would make one answer family ignore the axis.",
  },
  {
    key: "button_defaults.gap_px",
    reason:
      "Labelled 'Buttons - Size & spacing in pixels - Space between'. The owner's 'Margins (in px)' for components: the answer grid's gap at both breakpoints AND the card's inter-component stack floor, so ONE control moves every gap he can see. Exactly the multi-surface shape scales.spacing is excluded for.",
  },
  {
    key: "card_defaults.margin_px",
    reason:
      "Labelled 'Cards - Size & spacing in pixels - Margin'. The vertical space AROUND the question card — a relationship between the card and its neighbours rather than a property of one element, so the off-target leg has nothing to compare against.",
  },
  {
    key: "card_defaults.padding_px",
    reason:
      "Labelled 'Cards - Size & spacing in pixels - Padding'. Writes questionCard's desktop AND mobile padding (one number means one number at both breakpoints); 'Padding' names a property, not an element.",
  },
  {
    key: "card_defaults.border_width_px",
    reason:
      "Labelled 'Cards - Size & spacing in pixels - Border thickness'. Rewrites the width channel of questionCard.border and cardPanel.border — the card family, the same pair card_defaults.border_role already writes (that key IS covered here, because a colour role names a surface; a thickness does not).",
  },
  {
    key: "card_defaults.radius_px",
    reason:
      "Labelled 'Cards - Size & spacing in pixels - Corner radius'. Writes questionCard.borderRadius and content.cardRadius, the same pair card_defaults.radius writes; the px axis is the finer-grained sibling of a covered key, not a new target.",
  },
];

// The key families this leg does not enumerate at all, each with its reason.
// Named so no reader infers coverage that is not here.
const LABEL_TARGET_EXCLUDED_FAMILIES: ReadonlyArray<{ family: string; reason: string }> = [
  {
    family: "ThemeRecord roles.* / extra_roles.*",
    reason:
      "The SAME FunnelTokenRole layer as palette.*, re-authored through the record tier: THEME_RECORD_ROLE_TO_TOKEN_ROLE and THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE map every one of them onto a token role the palette legs below drive directly, and §1b already proves the record tier survives the preset->inline fork. Their own labels live in ui-theme-manager.ts, audited against the same used_by phrases by leadgen-p8-m2-role-usedby.test.ts (I4).",
  },
  {
    family: "ThemeRecord controls / typography / button_style / spacing",
    reason:
      "The record tier's non-role keys. `controls` is driven per-value by §1 and §1b; the rest have no rail control of their own (the record editor is the standalone Themes manager page, a different admin surface with its own labels).",
  },
  {
    family: "inline theme_json dyn.* (C-34, the funnel's own saved-theme style settings)",
    reason:
      "Authored in the Studio's saved-theme rows (the dyn group registrations' own labels), not the Themes rail this leg parses. Each key's on-target proof is the dyn leg above: proveDynPaint requires the change to land on the probe's named visitor surface and property (DYN_THEME_PROBES target/property) on a dyn-engine page, and dyn.answer_messages is proven by its served timer value; C-37 is proven by the classic byte-identity leg.",
  },
  {
    family: "EffectiveFrameConfig group keys",
    reason:
      "The Templates tab's controls (frameSelect/frameCheck/frameInput in quotes-tabs/funnel.ts), not the Themes rail's. §4 sweeps them for DEADness; a label→target leg for them is a separate admin surface and is NOT claimed here.",
  },
];

// ---------------------------------------------------------------------------
// THE ROLE PAGES — each colour role measured on a page that CONTAINS the
// surface its own "Used by:" line names (review MINOR-3).
//
// `nodes`/`frame` are the page shape that surface needs; `unreachable`, when
// present, states why this static resolver cannot see the role's own surface
// and what the entry proves instead. Every entry is checked against the LIVE
// ROLE_META text below: if a role's operator text stops containing the noun
// this entry was built for, the entry is stale and the suite says so.
// ---------------------------------------------------------------------------

const CATEGORY_NODE = { type: "CategoryLabel", question_id: "sw_cat", props: { text: "Probe category" } };
const BADGE_NODE = { type: "ReassuranceBadge", question_id: "sw_badge", props: { text: "Probe reassurance" } };
const SUCCESS_NODE = { type: "SuccessState", question_id: "sw_success", props: { heading: "Done", message: "Probe" } };
const LABELLED_FIELD_NODE = {
  type: "FreeTextQuestion",
  question_id: "sw_labelled",
  question_key: "swl",
  internal_field: "swl",
  props: { label: "Probe field label" },
};
const STEPPER_NODE = {
  type: "NumberRangeQuestion",
  question_id: "sw_range",
  question_key: "swr",
  internal_field: "swr",
  answer_type: "number",
  props: { slider_type: "stepper", min: 0, max: 10, step: 1 },
};

// Every role page hides the progress bar. That is the point of MINOR-3: the
// progress fill reads whichever role `progress.color_role` selects, so leaving
// it on lets EVERY role prove itself on one surface that belongs to none of
// them. Switched off, a role has to paint its own.
const ROLE_PAGE_FRAME_BASE: Record<string, unknown> = { progress: { style: "hidden" } };

interface RolePage {
  role: string;
  /** A noun the role's LIVE operator text must still contain for this entry to be current. */
  expects: RegExp;
  nodes?: LeadgenComponentNode[];
  frame?: Record<string, unknown>;
  unreachable?: string;
}

const ROLE_PAGES: readonly RolePage[] = [
  {
    role: "brand_primary",
    expects: /\bbutton/i,
    nodes: [STEPPER_NODE as unknown as LeadgenComponentNode],
    // "focus ring" is a `:focus-visible` selector — the helper treats every
    // pseudo as non-matching (limitations banner), so the ring cannot be the
    // proof. The stepper's +/- buttons are the role's real RESTING consumer.
  },
  {
    role: "brand_secondary",
    expects: /\bgradient|secondary emphasis\b/i,
    frame: { background: { role: "page_background", style: "brand_gradient" } },
  },
  { role: "accent", expects: /\bcategory label\b/i, nodes: [CATEGORY_NODE as unknown as LeadgenComponentNode] },
  {
    role: "success",
    expects: /\breassurance\b|\bvalid states\b/i,
    nodes: [BADGE_NODE as unknown as LeadgenComponentNode, SUCCESS_NODE as unknown as LeadgenComponentNode],
  },
  {
    role: "error",
    expects: /\bvalidation errors\b/i,
    unreachable:
      "The role's only consumer is `.lg-input[aria-invalid=\"true\"]` — a state the RUNTIME island sets when a visitor submits an invalid answer, never present in server-rendered output, which is all this resolver sees. FALLBACK: the role is still swept by §4 (it must move SOMETHING visible) and its label claim is proven at stylesheet-declaration level by leadgen-p8-m2-role-usedby.test.ts's S3.11 I2 leg against that exact selector. What would close it here: a driven funnel with a failed validation, screenshotted (E6) — the conductor's lane, not this one.",
  },
  { role: "page_background", expects: /\bframe background\b/i },
  { role: "card_background", expects: /\bcards?\b/i },
  {
    role: "surface_wash",
    expects: /\brange-slider focus ring\b/i,
    unreachable:
      "The role's only consumer is `.lg-range-radial:focus-within .lg-range-radial-outer` — a pseudo-class selector, and every pseudo is deliberately treated as NON-MATCHING here (helper limitations banner), so no page shape can make it register. FALLBACK: §4 still requires the role to move something visible, and leadgen-p8-m2-role-usedby.test.ts's S3.11 I2 leg proves the declaration really carries the role's value. What would close it here: a driven funnel, the dial keyboard-focused, screenshotted (E6).",
  },
  { role: "border", expects: /\bcards?\b|\b(field|input)s?\b/i },
  { role: "text_primary", expects: /\bbody text\b|\binput text\b/i },
  {
    role: "text_muted",
    expects: /\blabels?\b|\bdisclosure\b/i,
    nodes: [LABELLED_FIELD_NODE as unknown as LeadgenComponentNode],
    frame: { disclosure: { enabled: true, location: "footer", link_label: "Disclosure", text: "Probe disclosure copy" } },
  },
  { role: "button_primary_bg", expects: /\bcontinue\b|\bcta\b|\bbutton/i },
  { role: "button_primary_text", expects: /\bcontinue\b|\bcta\b|\bbutton/i },
  {
    role: "button_secondary_bg",
    expects: /\bbenefit bar\b|\bdisclosure bar\b/i,
    frame: {
      benefit_bar: { enabled: true, items: [{ icon: "check", text: "Fast" }], placement: "below_unit" },
      disclosure: { enabled: true, location: "top_bar", link_label: "Disclosure", text: "Probe disclosure copy" },
    },
  },
];

function rolePageFor(role: string): RolePage | undefined {
  return ROLE_PAGES.find((p) => p.role === role);
}

/** The page a key is measured on: its labelled surfaces present, progress off. */
function labelledPage(key: string, value: unknown): SweepPage {
  const role = key.startsWith("palette.") ? (key.split(".")[1] as string) : null;
  const page = role === null ? undefined : rolePageFor(role);
  return sweepPage({
    theme: setDotted({}, key, value) as ThemeJson,
    hoveredButton: key === "button_defaults.hover",
    nodes: page?.nodes === undefined ? undefined : [...SWEEP_NODES, ...page.nodes],
    frame: deepMerge(structuredClone(ROLE_PAGE_FRAME_BASE), structuredClone(page?.frame ?? {})),
  });
}

/** The operator text a key's control is rendered under, or null if it has none. */
function operatorTextFor(key: string): string | null {
  if (key.startsWith("palette.")) return roleOperatorText(key.split(".")[1] as string);
  if (key === "button_defaults.hover") {
    const row = CATALOGUE.find(entry => entry.id === "part-defaults")?.controls.find(c => c.id === "part-defaults/buttons/hover-and-pressed-colour");
    return row ? row.tab + " " + row.label : null;
  }
  return RAIL_LABELS.get(key) ?? null;
}

interface LabelVerdict {
  key: string;
  operatorText: string;
  selectors: string[];
  onTarget: string[];
  offTarget: string[];
  /** The same off-target coordinates WITHOUT the structural path — the shape a
   * residual is pinned by, so an unrelated node moving on the probe page does
   * not invalidate a residual while the element+property identity is unchanged. */
  offTargetShapes: string[];
}

function labelVerdict(spec: KeySpec): LabelVerdict {
  const operatorText = operatorTextFor(spec.key) as string;
  const { selectors } = targetsFor(operatorText);
  const { onTarget, offTarget } = classifyDiffByTarget(
    labelledPage(spec.key, spec.values[0]),
    labelledPage(spec.key, spec.values[1]),
    selectors,
  );
  return {
    key: spec.key,
    operatorText,
    selectors,
    onTarget: onTarget.map(describeCoord),
    offTarget: [...new Set(offTarget.map(describeCoord))].sort(),
    offTargetShapes: [...new Set(offTarget.map(coordShape))].sort(),
  };
}

/** `"input.lg-input background"` — describeCoord minus the structural path. */
function coordShape(c: DiffCoord): string {
  const where = c.classes.length === 0 ? c.tag : `${c.tag}.${c.classes.join(".")}`;
  return `${where} ${c.prop}`;
}

// The keys this leg claims: every inline theme_json key that has a rail control
// (or, for a colour role, a live ROLE_META entry) AND whose operator text names
// at least one element. Derived, then PINNED, so the set can never shrink
// quietly.
const LABEL_TARGET_KEYS: KeySpec[] = INLINE_KEYS.filter((k) => {
  const text = operatorTextFor(k.key);
  if (text === null) return false;
  if (LABEL_TARGET_OUT_OF_COVERAGE.some((o) => o.key === k.key)) return false;
  const role = k.key.startsWith("palette.") ? (k.key.split(".")[1] as string) : null;
  if (role !== null && rolePageFor(role)?.unreachable !== undefined) return false;
  return targetsFor(text).selectors.length > 0;
});

// ---------------------------------------------------------------------------
// THE RESIDUALS — off-target coordinates that exist at THIS HEAD, each a
// LABEL UNDER-CLAIM in a file this slice does not own, reported not hidden.
//
// This is NOT an allowlist of keys: it is a list of exact `element [path]
// property` coordinates. Every OTHER off-target coordinate on the same key —
// including the whole-frame flood the P8-3 review measured — still fails.
// Each entry is re-checked above and fails if it stops being produced.
//
// EMPTY (R2 P8-3 FIX ROUND F8). The one entry this list ever carried —
// `palette.card_background -> input.lg-input background` — is CLOSED, not
// deleted-and-forgotten: shared.ts's ROLE_META (+ ui-theme-manager.ts's
// converged copy) widened "question card, answer cards" to "…, input
// fields", which the NOUN_TARGETS glossary's `/\b(field|input)s?\b/i` entry
// maps onto `.lg-input` — so the coordinate now lands in `onTarget`, not
// `offTarget`, and this leg proves the label covers the paint instead of
// exempting it. Measured empty by hand: emptying this array and re-running
// `OFF TARGET` (below) produces `stray: []`, not a re-appearance of the old
// coordinate — see this slice's report for the raw before/after counts.
// ---------------------------------------------------------------------------
const LABEL_TARGET_RESIDUALS: ReadonlyArray<{ key: string; coords: readonly string[]; reason: string }> = [];

/** The two probe values §4 drives a key with (so a residual re-check matches). */
function keyValues(key: string): readonly unknown[] {
  const spec = INLINE_KEYS.find((k) => k.key === key);
  if (spec === undefined) throw new Error(`no enumerated inline key "${key}"`);
  return spec.values;
}

describe("R2 P8-3 F6 — a control moves the element its OWN LABEL names (the MIS-TARGET branch of R3)", () => {
  it("the label side is read from the REAL admin source and covers every rail control", () => {
    // Calibration: if the parse silently found nothing, every claim below is
    // vacuous. These are keys the Themes rail demonstrably offers.
    expect(RAIL_LABELS.size, "rail controls parsed out of quotes-tabs/themes.ts").toBeGreaterThanOrEqual(18);
    for (const key of ["card_defaults.background_role", "button_defaults.casing", "field_defaults.min_height"]) {
      expect(RAIL_LABELS.get(key), `${key} has an operator-facing label`).toBeTruthy();
    }
    // …and every colour role the rail renders has live label + used_by text.
    expect(ROLE_META.length).toBe(14);
    for (const r of ROLE_META) expect(roleOperatorText(r.role)?.trim().length ?? 0).toBeGreaterThan(8);
  });

  it("every ROLE PAGE is still current — the noun it was built for is still in the role's LIVE text", () => {
    for (const page of ROLE_PAGES) {
      const text = roleOperatorText(page.role);
      expect(text, `ROLE_PAGES names a role the rail no longer has: ${page.role}`).not.toBeNull();
      expect(
        page.expects.test(text as string),
        `ROLE_PAGES entry for "${page.role}" was built for ${page.expects} but its LIVE operator text is now ` +
          `"${text as string}" — the page shape it builds may no longer be the surface the label names.`,
      ).toBe(true);
    }
    // Every rail role has an entry: a role with no page would silently skip.
    expect(ROLE_PAGES.map((p) => p.role).sort()).toEqual(ROLE_META.map((r) => r.role).sort());
  });

  it("the out-of-coverage list is PINNED, reasoned, and never a place to park a mis-target", () => {
    for (const entry of LABEL_TARGET_OUT_OF_COVERAGE) {
      expect(entry.reason.trim().length, `${entry.key} states why it has no target`).toBeGreaterThan(120);
      // The claim is "this label names NO element" — checked, not asserted.
      const text = operatorTextFor(entry.key);
      expect(text, `${entry.key} still has a rail control`).not.toBeNull();
      expect(
        targetsFor(text as string).selectors,
        `${entry.key} claims its label names no element, but the glossary now finds one`,
      ).toEqual([]);
    }
    expect(LABEL_TARGET_OUT_OF_COVERAGE.map((o) => o.key).sort()).toEqual([
      // OWNER 2026-08-23 — the nine px axes (see their reasons above).
      "button_defaults.border_width_px",
      "button_defaults.gap_px",
      "button_defaults.min_height_px",
      "button_defaults.padding_px",
      "button_defaults.radius_px",
      "card_defaults.border_width_px",
      "card_defaults.margin_px",
      "card_defaults.padding_px",
      "card_defaults.radius_px",
      "scales.radius",
      "scales.shadow",
      "scales.spacing",
      "typography.body",
    ]);
    // …and the page-wide set, where only the OFF-TARGET half is inapplicable.
    for (const n of PAGE_WIDE_NOUNS) expect(n.reason.trim().length).toBeGreaterThan(120);
    expect(LABEL_TARGET_KEYS.filter((k) => isPageWide(operatorTextFor(k.key) as string)).map((k) => k.key).sort()).toEqual([
      "palette.text_primary",
      "typography.size",
    ]);
    for (const f of LABEL_TARGET_EXCLUDED_FAMILIES) expect(f.reason.trim().length).toBeGreaterThan(120);
    // FULL-Y3: 3 -> 4 with the C-34 inline dyn.* family.
    expect(LABEL_TARGET_EXCLUDED_FAMILIES.length).toBe(4);
    // Roles whose own surface this static resolver cannot reach: named, with
    // the fallback stated. Two, both pseudo/runtime — never "not wired yet".
    const unreachable = ROLE_PAGES.filter((p) => p.unreachable !== undefined);
    expect(unreachable.map((p) => p.role).sort()).toEqual(["error", "surface_wash"]);
    for (const p of unreachable) expect((p.unreachable as string).trim().length).toBeGreaterThan(200);
  });

  it("the covered key set is PINNED — a key cannot leave this leg quietly", () => {
    // eslint-disable-next-line no-console
    console.log(
      `[F6 label->target] covered=${LABEL_TARGET_KEYS.length} ` +
        `out-of-coverage=${LABEL_TARGET_OUT_OF_COVERAGE.length} ` +
        `unreachable-roles=${ROLE_PAGES.filter((p) => p.unreachable !== undefined).length} ` +
        `of inline theme_json=${INLINE_KEYS.length}`,
    );
    expect(LABEL_TARGET_KEYS.map((k) => k.key).sort()).toEqual([
      "button_defaults.background_role",
      "button_defaults.casing",
      "button_defaults.fill",
      "button_defaults.hover",
      "button_defaults.layout",
      "button_defaults.min_height",
      "button_defaults.radius",
      "button_defaults.selected",
      "button_defaults.text_role",
      "card_defaults.background_role",
      "card_defaults.border_role",
      "card_defaults.radius",
      "card_defaults.shadow",
      "field_defaults.min_height",
      "palette.accent",
      "palette.border",
      "palette.brand_primary",
      "palette.brand_secondary",
      "palette.button_primary_bg",
      "palette.button_primary_text",
      "palette.button_secondary_bg",
      "palette.card_background",
      "palette.page_background",
      "palette.success",
      "palette.text_muted",
      "palette.text_primary",
      "typography.display",
      "typography.display_size",
      "typography.size",
    ]);
    // L8a-44 copies these saved field settings on the first rail edit. They
    // have visible-paint probes above. A new rail control needs a label target here.
    const copied = flattenTokens(inlineThemeFromPreset(SWEEP_RECORD_BASE()));
    const carriedWithoutControl = INLINE_KEYS.map(k => k.key).filter(key =>
      copied.has(key) && operatorTextFor(key) === null && offeredIn(key).length === 0);
    expect(carriedWithoutControl.sort()).toEqual([ // contract dead-controls guard, L8a-INT6-1
      "field_defaults.focus_role", "field_defaults.label", "field_defaults.look",
    ]);
    // The v2 Body font picker links whole-page typography. Compare every
    // visible coordinate with an explicit body choice for two heading fonts.
    const linkedKey = "typography.body_follows_heading";
    expect(CATALOGUE.find(e => e.id === "theme-fonts")?.controls.find(c => c.id === "theme-fonts/fonts/body-font")?.label)
      .toBe("Body font");
    for (const display of ["roboto", "lexend"] as const) {
      const page = (body: "roboto" | "lexend" | "poppins", linked?: boolean) => visibleFingerprint(sweepPage({
        theme: { version: 1, typography: { display, body, body_follows_heading: linked } },
      }));
      expect(page("poppins", true)).toBe(page(display));
      expect(page("poppins", true)).not.toBe(page("poppins", false));
    }
    const accounted = new Set<string>([
      linkedKey,
      ...LABEL_TARGET_KEYS.map((k) => k.key),
      ...LABEL_TARGET_OUT_OF_COVERAGE.map((o) => o.key),
      ...ROLE_PAGES.filter((p) => p.unreachable !== undefined).map((p) => `palette.${p.role}`),
      ...carriedWithoutControl,
      // FULL-Y3: the C-34 inline dyn.* keys, each accounted by the proof that covers it in the dyn leg:
      // a DYN_THEME_PROBES surface (paint on target) or the answer-message timer value.
      ...INLINE_KEYS.filter(k => k.group === "dyn" && (DYN_THEME_PROBES[k.key.slice(4)] !== undefined || k.key === P15_TIMER_KEY))
        .map(k => k.key),
    ]);
    expect(INLINE_KEYS.filter((k) => !accounted.has(k.key)).map((k) => k.key)).toEqual([]);
  });

  // MINOR-3 — each key, including every colour role, proves itself on a surface
  // its OWN label names. The progress bar is switched off on every role page.
  it("ON TARGET — every covered key moves the element its label names", { timeout: 120_000 }, () => {
    const silent: string[] = [];
    for (const spec of LABEL_TARGET_KEYS) {
      const v = labelVerdict(spec);
      if (v.onTarget.length === 0) silent.push(`${v.key} (label "${v.operatorText}" -> ${v.selectors.join(", ")})`);
    }
    expect(silent, "keys that move nothing on the surface their own label names").toEqual([]);
  });

  // MINOR-2 — and moves nothing else. RESIDUALS are pinned coordinate-exactly
  // below, so this stays red for any NEW off-target.
  it("OFF TARGET — no covered key moves an element its label does not name", { timeout: 120_000 }, () => {
    const stray: string[] = [];
    for (const spec of LABEL_TARGET_KEYS) {
      const v = labelVerdict(spec);
      if (isPageWide(v.operatorText)) continue; // declared inapplicable, pinned above
      const tolerated = new Set(
        LABEL_TARGET_RESIDUALS.filter((r) => r.key === v.key).flatMap((r) => r.coords),
      );
      for (const coord of v.offTargetShapes) if (!tolerated.has(coord)) stray.push(`${v.key} -> ${coord}`);
    }
    expect(stray, "keys painting a visible element their own operator label does not name").toEqual([]);
  });

  it("every residual is coordinate-exact, reasoned, and STILL REAL (a stale one fails here)", () => {
    for (const r of LABEL_TARGET_RESIDUALS) {
      expect(r.reason.trim().length, `residual ${r.key} states why`).toBeGreaterThan(120);
      const v = labelVerdict({ group: r.key.split(".")[0] as string, key: r.key, values: keyValues(r.key) });
      for (const coord of r.coords) {
        expect(
          v.offTargetShapes,
          `residual "${r.key} -> ${coord}" is no longer produced — delete it instead of carrying a dead exemption`,
        ).toContain(coord);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// 6b. THE LABEL→TARGET INVARIANT'S OWN PROOF — it goes RED on a MIS-TARGET.
//
// §4's red-proof could only ever demonstrate the DEAD case (its injected rule
// names a selector the page renders no element for). These legs inject the
// shape that actually shipped: a REAL declaration change on a REAL, VISIBLE,
// WRONG element — and require the leg to name the guilty key.
// ---------------------------------------------------------------------------

/**
 * A distinct, deterministic colour per probe VALUE, so an injected sabotage
 * rule really differs between the two renders (the key's own values are role
 * NAMES like "error"/"success", not colours).
 */
function probeHexFor(value: string): string {
  let n = 0;
  for (const ch of value) n = (n * 31 + ch.charCodeAt(0)) % 0xff_ff_ff;
  return `#${n.toString(16).padStart(6, "0")}`;
}

/** The off-target coordinates a key produces when `sabotage` rewrites its sheet. */
function offTargetUnder(key: string, sabotage: (css: string, value: string) => string): string[] {
  const text = operatorTextFor(key) as string;
  const { selectors } = targetsFor(text);
  const [a, b] = keyValues(key) as [string, string];
  const page = (value: string): SweepPage => {
    const real = labelledPage(key, value);
    return { css: sabotage(real.css, value), html: real.html };
  };
  return [...new Set(classifyDiffByTarget(page(a), page(b), selectors).offTarget.map(describeCoord))].sort();
}

describe("R2 P8-3 F6 — the label→target leg itself goes RED on a MIS-TARGETED key", () => {
  it("MIS-TARGET: 'Card background' also flooding the frame background is caught and NAMED", () => {
    // The exact shape the P8-3 review measured live: the card control reaching
    // the whole-page background. Injected as a REAL rule on the REAL rendered
    // page, carrying the key's OWN value — nothing hand-built on the markup
    // side, and `.lg-frame-background` is an element the page really renders.
    const stray = offTargetUnder("card_defaults.background_role", (css, value) =>
      withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-frame-background{background:${probeHexFor(String(value))} !important}`),
    );
    expect(stray.length, "the mis-target is reported").toBeGreaterThan(0);
    expect(stray.join(" | ")).toContain("lg-frame-background");
    // The label "Cards Card background" names the card, so the FRAME is the
    // wrong element — while the card itself is still correctly on target.
    expect(targetsFor(operatorTextFor("card_defaults.background_role") as string).selectors).toContain(
      ".lg-question-card",
    );
    // …and unsabotaged, the SAME key is clean: the leg is discriminating.
    expect(labelVerdict(INLINE_KEYS.find((k) => k.key === "card_defaults.background_role") as KeySpec).offTarget).toEqual(
      [],
    );
  });

  it("MIS-TARGET: a FIELD control reaching the headline is caught and NAMED", () => {
    // A second, different mis-target so the leg is not tuned to one selector:
    // "Fields Field height" moving the headline's box.
    const stray = offTargetUnder("field_defaults.min_height", (css, value) =>
      withExtraRule(css, `${DEFAULT_FUNNEL_SCOPE} .lg-headline{padding-top:${String(value).length * 3}px}`),
    );
    expect(stray.join(" | ")).toContain("lg-headline");
    expect(labelVerdict(INLINE_KEYS.find((k) => k.key === "field_defaults.min_height") as KeySpec).offTarget).toEqual([]);
  });

  it("SILENT ON ITS OWN SURFACE: deleting accent's category-label consumer is caught", () => {
    // Review MINOR-3, verbatim: "palette.accent's category-label consumer could
    // be deleted and the guard would stay green." Deleting it from the REAL
    // sheet must now make the ON-TARGET leg report accent silent.
    const spec = INLINE_KEYS.find((k) => k.key === "palette.accent") as KeySpec;
    expect(labelVerdict(spec).onTarget.length, "accent paints its own category label today").toBeGreaterThan(0);
    // The consumer is DELETED the way it exists. The category label is painted
    // TWICE by the real product — renderCategoryLabel writes the accent as an
    // INLINE `color` on the element (components/presets.ts) and the sheet
    // carries a `.lg-category{color:…}` rule — so "deleted" means both, removed
    // from the REAL artifacts. A real page minus its real consumer; nothing is
    // hand-built on either side. (Removing only one leaves the other painting,
    // which is itself measured below.)
    const withoutConsumer = (value: unknown): SweepPage => {
      const real = labelledPage("palette.accent", value);
      const html = real.html.replace(
        /(<div class="lg-category"[^>]*style="[^"]*?)color:[^;"]*;?/,
        (_m, before: string) => before,
      );
      const css = real.css
        .split("\n")
        .filter((line) => !line.startsWith(`${DEFAULT_FUNNEL_SCOPE} .lg-category{`))
        .join("\n");
      expect(html, "the category label's inline colour really was removed").not.toBe(real.html);
      expect(css, "the category label's stylesheet rule really was removed").not.toBe(real.css);
      return { css, html };
    };
    const { selectors } = targetsFor(operatorTextFor("palette.accent") as string);
    const { onTarget } = classifyDiffByTarget(
      withoutConsumer(spec.values[0]),
      withoutConsumer(spec.values[1]),
      selectors,
    );
    expect(onTarget.map(describeCoord), "accent with its labelled consumer deleted is SILENT").toEqual([]);
  });

  it("the progress bar is OFF on every role page — no role can borrow another's surface", () => {
    const { html } = labelledPage("palette.accent", "#112233");
    expect(html).not.toContain("lg-progress-fill");
    // …and with it off, the universal-consumer proof really is gone: a role
    // whose own labelled surface is absent from the page paints nothing.
    const bare = (v: string): SweepPage =>
      sweepPage({ theme: { palette: { accent: v } } as ThemeJson, frame: structuredClone(ROLE_PAGE_FRAME_BASE) });
    expect(visibleDiffAnyViewport(bare("#112233"), bare("#AA5566"))).toEqual([]);
  });
});
