// L1 for the one save plan (look/save.ts; draw-api v1 §2–§4 planLookSave / lookSaveRequests). Owner: "the sections
// are, in the CMS logic, a designless card, and the theme define the design language" — every look value is stored in
// one place: a save writes the new key and clears the old fields mapped to it, in the same save (CONTRACT §6 rule 2).
// Pure tables on synthetic rows (role answer_card) + the two real headline rows: each scope; exact value, preset chip
// (its option's keys), reset (null), an existing control (value row, preset row, a value row's options); a desktop
// row; quote-area owners never cleared; owns/clears paths; refused keys, values, parts and controls; request URLs and
// bodies. Engine safety (F2): clearing removes only the leaf — an emptied props.dyn / dyn.<group> stays {}. On sqlite
// (committed production-config fixture) the plan's requests go to the real admin handlers and the funnel's engine
// decision is the same before and after.
// `describe("planted")`: a planner that does not clear, a preset chip split over two roles and a request builder
// that deletes emptied containers are each caught by the same tables.
import "../src/admin/leadgen/inspector/binder";
import { describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { sectionRowToApi } from "../src/admin/leadgen/sections-handlers";
import { sectionRevision } from "../src/admin/leadgen/section-revision";
import admin from "../src/admin/router";
import { PART_LOOK_TYPES, lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import {
  lookSavePlanner, lookSaveRequests, planLookSave,
  type LookChanges, type LookSaveInput, type LookSavePlan, type LookSaveRequest,
} from "../src/public/leadgen/look/save";
import { ctxCapture, makeKvStub, settle } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv } from "./helpers/x06-a2-sqlite";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

type Obj = Record<string, unknown>;
type Planner = (i: LookSaveInput) => LookSavePlan;
type Requester = (p: LookSavePlan) => LookSaveRequest[];
const LG = "/api/admin/leadgen";
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

// ---- synthetic rows (role answer_card, part-choice) ----
function row(control: string, owner: string, path: string, extra: Partial<MapRow> & { valueMap?: MapRow["binding"]["valueMap"]; owns?: string[]; clears?: string[] } = {}): MapRow {
  const { valueMap = [], owns, clears, ...rest } = extra;
  return {
    control, entry: "part-choice", kind: "look", look_kind: "value", role: "answer_card", look: [], options: {},
    desktop: false, why: "", owner: "S2", ...rest,
    binding: { owner, path, valueMap, ...(owns && { owns }), ...(clears && { clears }) },
  };
}
const ROWS: MapRow[] = [
  row("t/corners-px", "part", "props.dyn.card_look.radius_px", { look: ["box.corners.all"], clears: ["props.dyn.card_look.corners_legacy"] }),
  row("t/corners", "part", "design_overrides.corners", {
    look_kind: "preset", look: ["box.corners.all"],
    valueMap: [{ option: "Square", stored: "sharp" }, { option: "Pill", stored: "pill" }, { option: "Wash", stored: true, path: "props.dyn.choice_look.wash" }],
    options: { sharp: { "box.corners.all": 0 }, pill: { "box.corners.all": 999, "box.fill.colour": "surface_wash" } },
  }),
  row("t/pad-desktop", "part", "props.dyn.card_look.pad_desktop", { look: ["box.pad.top"], desktop: true }),
  row("t/weight", "part", "design_overrides.weight", { look: ["text.weight"], options: { semi_bold: { "text.weight": 600 } } }),
  row("t/shadow", "part", "props.dyn.shadow_px", { look: ["box.shadow.blur"], owns: ["props.dyn.shadow_note"] }),
  row("t/progress-fill", "quote-area:progress", "props.dyn.card_look.fill", { look: ["box.fill.colour"] }),
  row("t/theme-radius", "theme", "dyn.card_look.radius_px", { entry: "part-defaults", look: ["box.corners.all"] }),
  row("t/theme-headline-px", "theme", "typography.headline_px", { entry: "theme-fonts", look: ["text.size"] }),
  row("t/theme-name", "theme", "name", { entry: "theme-fonts", look: ["box.shadow.x"] }),
  row("t/funnel-card", "funnel-theme", "card_defaults.radius_px", { entry: "part-defaults", look: ["box.corners.all"] }),
  row("t/frame-card", "frame", "section_slot.card", { entry: "theme-frame", look: ["box.fill.colour"] }),
  row("t/section-popup", "section", "dyn.popup_part.corners", { entry: "part-popup", look: ["box.corners.all"] }),
  row("t/engine-leaf", "part", "props.dyn", { look: ["box.shadow.y"] }),
  row("t/behaviour", "part", "props.dyn.card_look.trigger", { kind: "behaviour", look_kind: "", role: "", why: "when it plays" }),
];
const headlineRows = MAP_ROWS.filter(r => r.entry === "part-headline" && r.kind === "look");
const ALL_ROWS: MapRow[] = [...ROWS, ...MAP_ROWS];

// Parts that draw the test roles (the G1 role files list no elements yet).
const DRAWS: Readonly<Record<string, readonly { role: string }[]>> = {
  "part-choice": [{ role: "answer_card" }], "part-headline": [{ role: "headline" }],
};
const testPlanner = lookSavePlanner({ declareElements: p => DRAWS[p] ?? [] });

// ---- records ----
const THEME = {
  id: "t1", name: "T", typography: { headline_font: "Inter", body_font: "Inter", base_px: 16, headline_px: 32 },
  dyn: { card_look: { radius_px: 12 } }, looks: { answer_card: { "box.shadow.blur": 4 } },
};
const FUNNEL_INLINE = {
  theme: { dyn: { card_look: { radius_px: 12 } }, card_defaults: { radius_px: 10, shadow: "soft" }, engine: "dyn" },
  frame: { section_slot: { card: true, max_width_px: 600 } },
};
const FUNNEL_DYN_ONLY = { theme: { dyn: { card_look: { radius_px: 12 } } }, frame: {} };
const FUNNEL_REF = { theme: { theme_id: "t1", looks: { headline: { "text.size": 30 } } }, frame: null };
const CARD = {
  type: "ButtonAnswerGroup", question_id: "q1",
  props: { dyn: { card_look: { radius_px: 12, corners_legacy: "x", fill: "accent", pad_desktop: 18 }, choice_look: { wash: true }, shadow_px: 3, shadow_note: "n" }, choices: [] },
  design_overrides: { corners: "pill", weight: "bold" }, look: { answer_card: { "box.shadow.blur": 4 } },
};
const HEADLINE = { type: "QuestionHeadline", props: { dyn: { title_appearance: { size_px: 20 } } }, design_overrides: { featureColor: "accent" } };
const LONE = { type: "ButtonAnswerGroup", question_id: "q2", props: { dyn: { shadow_px: 3 } }, look: { answer_card: { "box.shadow.blur": 5 } } };
// A part whose stored preset option ("pill") also draws a fill; one that already stores a new fill key.
const PILL = { type: "ButtonAnswerGroup", question_id: "q3", design_overrides: { corners: "pill" } };
const PILL_FILL = { type: "ButtonAnswerGroup", question_id: "q4", design_overrides: { corners: "pill" }, look: { answer_card: { "box.fill.colour": "accent" } } };
const components = (swap: Readonly<Record<string, Obj>> = {}) => [
  { type: "Stack", children: [swap.card ?? CARD, swap.headline ?? HEADLINE] }, { type: "Spacer" }, swap.lone ?? LONE,
  swap.pill ?? PILL, swap.pillFill ?? PILL_FILL,
];
const SECTION = { public_id: "s1", dyn: { popup_part: { corners: "round" } }, content_json: { components: components() } };
const part = (nodePath: number[]) => ({ section: SECTION, node: {}, nodePath });
/** An input from its scope fields and its edit ({ role, changes } or { control }). */
const input = (base: Obj, i: Obj): LookSaveInput => ({ ...base, ...i }) as unknown as LookSaveInput;
const theme = (i: Obj) => input({ scope: "theme", targetId: "t1", current: THEME, rows: ROWS }, i);
const funnel = (current: unknown, i: Obj) => input({ scope: "funnel", targetId: "f 1", current, rows: ROWS }, i);
const onPart = (nodePath: number[], i: Obj, rows: readonly MapRow[] = ROWS) =>
  input({ scope: "part", targetId: "s1", current: part(nodePath), rows }, i);

/** The section body with `node` (the card at [0,0] unless given) replaced. */
function sectionBody(node: Obj, extra: Obj = {}, at = "card"): Obj {
  return { content_json: { components: components({ [at]: node }) }, ...extra };
}
const CARD_CLEARED = {
  ...CARD,
  // 4.3b: the emptied option group choice_look is removed at part scope (the part validators refuse {}).
  props: { dyn: { card_look: { fill: "accent", pad_desktop: 18 }, shadow_px: 3, shadow_note: "n" }, choices: [] },
  design_overrides: { weight: "bold" },
};
const CORNER_CLEARS = [
  "part props.dyn.card_look.radius_px", "part props.dyn.card_look.corners_legacy", "part design_overrides.corners",
  "part props.dyn.choice_look.wash", "section dyn.popup_part.corners",
];

interface Case {
  name: string;
  input: LookSaveInput;
  planner?: Planner;
  refused?: RegExp;
  looks?: Obj;
  clear?: string[];
  requests?: LookSaveRequest[];
  /** Containers that must still be objects in request `[index]`'s body after the clear. */
  keep?: [number, string][];
  /** 4.3b: part option groups the clear empties are removed from the request body. */
  gone?: [number, string][];
}

const CASES: Case[] = [
  // theme scope
  { name: "theme exact", input: theme({ role: "answer_card", changes: { "box.corners.all": 8 } }),
    looks: { answer_card: { "box.corners.all": 8 } }, clear: ["theme dyn.card_look.radius_px"],
    requests: [{ method: "PATCH", url: `${LG}/themes/t1`, body: { looks: { answer_card: { "box.corners.all": 8 } }, dyn: { card_look: {} } } }],
    keep: [[0, "dyn.card_look"]] },
  { name: "theme reset (group field → null)", input: theme({ role: "answer_card", changes: { "text.size": null } }),
    looks: { answer_card: { "text.size": null } }, clear: ["theme typography.headline_px"],
    requests: [{ method: "PATCH", url: `${LG}/themes/t1`, body: { looks: { answer_card: { "text.size": null } }, typography: { headline_px: null } } }] },
  { name: "theme: a field outside the setting groups is refused", input: theme({ role: "answer_card", changes: { "box.shadow.x": 2 } }), refused: /theme save can't remove "name"/ },
  { name: "theme: a part's old field is not the theme's", input: theme({ role: "answer_card", changes: { "box.pad.top@desktop": 4 } }),
    looks: { answer_card: { "box.pad.top@desktop": 4 } }, clear: [] },
  { name: "theme: a part control is refused", input: theme({ control: { id: "t/corners-px", value: 8 } }), refused: /kept on the part, not on the theme/ },
  // funnel scope
  { name: "funnel exact: inline dyn + funnel-theme field → whole theme_json", input: funnel(FUNNEL_INLINE, { role: "answer_card", changes: { "box.corners.all": 8 } }),
    looks: { answer_card: { "box.corners.all": 8 } }, clear: ["theme dyn.card_look.radius_px", "funnel-theme card_defaults.radius_px"],
    requests: [{ method: "PUT", url: `${LG}/funnels/f%201/theme`, body: { theme_json: {
      dyn: { card_look: {} }, card_defaults: { shadow: "soft" }, engine: "dyn", looks: { answer_card: { "box.corners.all": 8 } } } } }],
    keep: [[0, "theme_json.dyn.card_look"]] },
  { name: "funnel exact: last field of an inline dyn.<group> → group stays {}", input: funnel(FUNNEL_DYN_ONLY, { role: "answer_card", changes: { "box.corners.all": 8 } }),
    clear: ["theme dyn.card_look.radius_px"],
    requests: [{ method: "PUT", url: `${LG}/funnels/f%201/theme`, body: { looks: { answer_card: { "box.corners.all": 8 } }, dyn: { card_look: {} } } }],
    keep: [[0, "dyn.card_look"]] },
  { name: "funnel preset chip: frame field cleared by the frame PUT", input: funnel(FUNNEL_INLINE, { role: "answer_card", changes: { "box.corners.all": 999, "box.fill.colour": "surface_wash" } }),
    looks: { answer_card: { "box.corners.all": 999, "box.fill.colour": "surface_wash" } },
    clear: ["theme dyn.card_look.radius_px", "funnel-theme card_defaults.radius_px", "frame section_slot.card"],
    requests: [
      { method: "PUT", url: `${LG}/funnels/f%201/theme`, body: { theme_json: {
        dyn: { card_look: {} }, card_defaults: { shadow: "soft" }, engine: "dyn", looks: { answer_card: { "box.corners.all": 999, "box.fill.colour": "surface_wash" } } } } },
      { method: "PUT", url: `${LG}/funnels/f%201/frame`, body: { frame_config_json: { section_slot: { max_width_px: 600 } } } },
    ] },
  { name: "funnel on a saved theme: {looks} only, nothing to clear", input: funnel(FUNNEL_REF, { role: "headline", changes: { "text.size": null } }),
    clear: [], requests: [{ method: "PUT", url: `${LG}/funnels/f%201/theme`, body: { looks: { headline: { "text.size": null } } } }] },
  { name: "funnel: a saved theme's non-dyn field is not the funnel's", input: funnel({ theme: { typography: { headline_px: 30 } }, frame: {} }, { role: "answer_card", changes: { "text.size": 30 } }),
    clear: [] },
  // part scope: new panel
  { name: "part exact clears the old field (value, preset, valueMap path, clears, section)", input: onPart([0, 0], { role: "answer_card", changes: { "box.corners.all": 8 } }),
    looks: { answer_card: { "box.corners.all": 8, "box.fill.colour": "surface_wash" } }, clear: CORNER_CLEARS,
    requests: [{ method: "PATCH", url: `${LG}/sections/s1`, body: sectionBody(
      { ...CARD_CLEARED, look: { answer_card: { "box.shadow.blur": 4, "box.corners.all": 8, "box.fill.colour": "surface_wash" } } }, { dyn: { popup_part: {} } }) }],
    keep: [[0, "dyn.popup_part"]], gone: [[0, "content_json.components.0.children.0.props.dyn.choice_look"]] },
  { name: "part preset chip = its option's keys, one role", input: onPart([0, 0], { role: "answer_card", changes: { "box.corners.all": 999, "box.fill.colour": "surface_wash" } }),
    looks: { answer_card: { "box.corners.all": 999, "box.fill.colour": "surface_wash" } }, clear: CORNER_CLEARS },
  { name: "part reset (null) removes the key and clears", input: onPart([0, 0], { role: "answer_card", changes: { "box.corners.all": null } }),
    looks: { answer_card: { "box.corners.all": null, "box.fill.colour": "surface_wash" } }, clear: CORNER_CLEARS,
    requests: [{ method: "PATCH", url: `${LG}/sections/s1`, body: sectionBody(
      { ...CARD_CLEARED, look: { answer_card: { "box.shadow.blur": 4, "box.fill.colour": "surface_wash" } } }, { dyn: { popup_part: {} } }) }] },
  { name: "part reset of the last key removes look; last field under props.dyn → props.dyn stays {}", input: onPart([2], { role: "answer_card", changes: { "box.shadow.blur": null } }),
    clear: ["part props.dyn.shadow_px"],
    requests: [{ method: "PATCH", url: `${LG}/sections/s1`, body: sectionBody(
      { type: "ButtonAnswerGroup", question_id: "q2", props: { dyn: {} } }, {}, "lone") }],
    keep: [[0, "content_json.components.2.props.dyn"]] },
  { name: "part: owns paths are cleared too", input: onPart([0, 0], { role: "answer_card", changes: { "box.shadow.blur": 6 } }),
    looks: { answer_card: { "box.shadow.blur": 6 } }, clear: ["part props.dyn.shadow_px", "part props.dyn.shadow_note"] },
  { name: "part: quote-area owner never cleared (the preset's corners carried, so its other rows clear too)", input: onPart([0, 0], { role: "answer_card", changes: { "box.fill.colour": "accent" } }),
    looks: { answer_card: { "box.fill.colour": "accent", "box.corners.all": 999 } }, clear: CORNER_CLEARS },
  { name: "part desktop key clears the desktop row only", input: onPart([0, 0], { role: "answer_card", changes: { "box.pad.top@desktop": 20 } }),
    clear: ["part props.dyn.card_look.pad_desktop"] },
  { name: "part mobile key leaves the desktop row", input: onPart([0, 0], { role: "answer_card", changes: { "box.pad.top": 20 } }), clear: [] },
  // part scope: existing controls (they write through their row)
  { name: "control value row (another row's preset fill carried)", input: onPart([0, 0], { control: { id: "t/corners-px", value: 8 } }),
    looks: { answer_card: { "box.corners.all": 8, "box.fill.colour": "surface_wash" } }, clear: CORNER_CLEARS },
  { name: "control preset row: option key → its keys", input: onPart([0, 0], { control: { id: "t/corners", value: "pill" } }),
    looks: { answer_card: { "box.corners.all": 999, "box.fill.colour": "surface_wash" } }, clear: CORNER_CLEARS },
  { name: "carry-over: the stored option's other key keeps drawing", input: onPart([3], { role: "answer_card", changes: { "box.corners.all": 8 } }),
    looks: { answer_card: { "box.corners.all": 8, "box.fill.colour": "surface_wash" } }, clear: ["part design_overrides.corners", "section dyn.popup_part.corners"],
    requests: [{ method: "PATCH", url: `${LG}/sections/s1`, body: sectionBody(
      { ...PILL, design_overrides: {}, look: { answer_card: { "box.corners.all": 8, "box.fill.colour": "surface_wash" } } }, { dyn: { popup_part: {} } }, "pill") }] },
  { name: "carry-over: not where a new key is already stored", input: onPart([4], { role: "answer_card", changes: { "box.corners.all": 8 } }),
    looks: { answer_card: { "box.corners.all": 8 } }, clear: ["part design_overrides.corners", "section dyn.popup_part.corners"] },
  { name: "carry-over: a reset carries too", input: onPart([3], { role: "answer_card", changes: { "box.corners.all": null } }),
    looks: { answer_card: { "box.corners.all": null, "box.fill.colour": "surface_wash" } }, clear: ["part design_overrides.corners", "section dyn.popup_part.corners"] },
  { name: "carry-over: not from the control being written (its new option replaces the row)", input: onPart([3], { control: { id: "t/corners", value: "sharp" } }),
    looks: { answer_card: { "box.corners.all": 0 } }, clear: ["part design_overrides.corners", "section dyn.popup_part.corners"] },
  { name: "control preset row: unknown option refused", input: onPart([0, 0], { control: { id: "t/corners", value: "round" } }), refused: /not one of the choices/ },
  { name: "control value row through its options", input: onPart([0, 0], { control: { id: "t/weight", value: "semi_bold" } }),
    looks: { answer_card: { "text.weight": 600 } }, clear: ["part design_overrides.weight"] },
  { name: "control value row: a plain value", input: onPart([0, 0], { control: { id: "t/weight", value: 700 } }), looks: { answer_card: { "text.weight": 700 } } },
  { name: "control back to default = reset", input: onPart([0, 0], { control: { id: "t/weight", value: null } }), looks: { answer_card: { "text.weight": null } } },
  { name: "control desktop row → @desktop", input: onPart([0, 0], { control: { id: "t/pad-desktop", value: 16 } }),
    looks: { answer_card: { "box.pad.top@desktop": 16 } }, clear: ["part props.dyn.card_look.pad_desktop"] },
  { name: "control: a behaviour row is refused", input: onPart([0, 0], { control: { id: "t/behaviour", value: "x" } }), refused: /does not set a look value/ },
  { name: "control: unknown control refused", input: onPart([0, 0], { control: { id: "t/nope", value: 1 } }), refused: /not a known control/ },
  // refusals
  { name: "unknown key refused", input: onPart([0, 0], { role: "answer_card", changes: { "box.nope": 1 } }), refused: /"box.nope" is not a known look setting/ },
  { name: "out-of-range value refused", input: theme({ role: "answer_card", changes: { "box.corners.all": 5000 } }), refused: /Corners must be/ },
  { name: "unknown role refused", input: theme({ role: "nope", changes: { "box.corners.all": 4 } }), refused: /"nope" is not a page element/ },
  { name: "custom styling is not a part's", input: onPart([0, 0], { role: "custom_styling", changes: { "box.corners.all": 4 } }), refused: /not a page element/ },
  { name: "a part that does not draw the role refused", input: onPart([1], { role: "answer_card", changes: { "box.corners.all": 4 } }), refused: /does not draw the answer card/ },
  { name: "a node not in the section refused", input: onPart([9], { role: "answer_card", changes: { "box.corners.all": 4 } }), refused: /not found in its section/ },
  { name: "clearing an engine key refused", input: onPart([0, 0], { role: "answer_card", changes: { "box.shadow.y": 2 } }), refused: /decides which page engine/ },
  { name: "nothing to save refused", input: theme({ role: "answer_card", changes: {} }), refused: /Nothing to save/ },
  // the two real headline rows
  { name: "headline exact-size control (real row): last field under title_appearance → the group is removed, props.dyn stays {}",
    input: onPart([0, 1], { control: { id: "part-headline/style/exact-size", value: 24 } }, ALL_ROWS),
    looks: { headline: { "text.size": 24 } }, clear: ["part props.dyn.title_appearance.size_px"],
    requests: [{ method: "PATCH", url: `${LG}/sections/s1`, body: sectionBody(
      { ...HEADLINE, props: { dyn: {} }, look: { headline: { "text.size": 24 } } }, {}, "headline") }],
    keep: [[0, "content_json.components.0.children.1.props.dyn"]], gone: [[0, "content_json.components.0.children.1.props.dyn.title_appearance"]] },
  { name: "headline text-colour control (real row)", input: onPart([0, 1], { control: { id: "part-headline/style/text-colour", value: "brand_primary" } }, ALL_ROWS),
    looks: { headline: { "text.colour": "brand_primary" } }, clear: ["part design_overrides.featureColor"] },
  { name: "headline new-panel exact colour clears featureColor (real row)", input: onPart([0, 1], { role: "headline", changes: { "text.colour": "#112233" } }, ALL_ROWS),
    clear: ["part design_overrides.featureColor"] },
  { name: "headline text-colour: a custom pick own_xxxxxx is #xxxxxx (oldToLook)", input: onPart([0, 1], { control: { id: "part-headline/style/text-colour", value: "own_1a2b3c" } }, ALL_ROWS),
    looks: { headline: { "text.colour": "#1a2b3c" } }, clear: ["part design_overrides.featureColor"] },
  { name: "headline text-colour: a short #rgb is #rrggbb (oldToLook)", input: onPart([0, 1], { control: { id: "part-headline/style/text-colour", value: "#a1F" } }, ALL_ROWS),
    looks: { headline: { "text.colour": "#aa11FF" } } },
  { name: "headline exact-size: a half pixel is kept exactly", input: onPart([0, 1], { control: { id: "part-headline/style/exact-size", value: 18.5 } }, ALL_ROWS),
    looks: { headline: { "text.size": 18.5 } }, clear: ["part props.dyn.title_appearance.size_px"] },
  { name: "headline exact-size: a quarter pixel refused", input: onPart([0, 1], { control: { id: "part-headline/style/exact-size", value: 18.25 } }, ALL_ROWS), refused: /Text size must be a number from 6 to 200 in steps of 0.5/ },
  { name: "shipped planner: theme scope, real rows (the theme's own heading-size row clears its old field)", planner: planLookSave,
    input: { scope: "theme", targetId: "t1", current: THEME, rows: MAP_ROWS, role: "headline", changes: { "text.size": 28 } },
    looks: { headline: { "text.size": 28 } }, clear: ["theme typography.headline_px"],
    requests: [{ method: "PATCH", url: `${LG}/themes/t1`, body: { looks: { headline: { "text.size": 28 } }, typography: { headline_px: null } } }] },
  { name: "shipped planner: a divider never draws the headline", planner: planLookSave,
    input: { scope: "part", targetId: "s1", current: part([1]), rows: MAP_ROWS, role: "headline", changes: { "text.size": 28 } }, refused: /does not draw the headline/ },
];

const at = (v: unknown, path: string) => path.split(".").reduce<unknown>((o, k) => Array.isArray(o) ? o[Number(k)] : isObj(o) ? o[k] : undefined, v);

// ---- what draws: effectiveLook at the scope saved, before and after the plan (an independent apply) ----
const FIELD: Readonly<Record<string, Readonly<Record<string, "node" | "section" | "theme" | "frame">>>> = {
  part: { part: "node", section: "section" }, funnel: { "funnel-theme": "theme", theme: "theme", frame: "frame" }, theme: { theme: "theme" },
};
function removeAt(record: unknown, path: string): void {
  const segs = path.split(".");
  const parent = segs.slice(0, -1).reduce<unknown>((o, k) => isObj(o) ? o[k] : undefined, record);
  if (isObj(parent)) delete parent[segs.at(-1)!];
}
function drawnAt(i: LookSaveInput, role: string, plan?: LookSavePlan): Obj {
  const cur = structuredClone(i.current) as Obj;
  const rec: Record<string, Obj | undefined> = {};
  if (i.scope === "theme") rec.theme = cur;
  else if (i.scope === "funnel") Object.assign(rec, { theme: cur.theme ?? undefined, frame: cur.frame ?? undefined });
  else {
    rec.section = cur.section as Obj;
    let nodes = (rec.section.content_json as Obj).components as Obj[];
    for (const n of cur.nodePath as number[]) { rec.node = nodes[n]; nodes = (rec.node?.children ?? []) as Obj[]; }
  }
  const holder = i.scope === "part" ? rec.node : rec.theme;
  const key = i.scope === "part" ? "look" : "looks";
  for (const c of plan?.clear ?? []) removeAt(rec[FIELD[i.scope]![c.owner]!], c.path);
  for (const [r, values] of Object.entries(plan?.looks ?? {})) {
    const looks = (holder![key] ??= {}) as Obj;
    const kept = (looks[r] ??= {}) as Obj;
    for (const [k, v] of Object.entries(values)) { if (v === null) delete kept[k]; else kept[k] = v; }
  }
  const prop = { part: "node", funnel: "funnelTheme", theme: "savedTheme" }[i.scope];
  return effectiveLook(role, { [prop]: holder?.[key], old: { [i.scope]: { ...rec } }, rows: i.rows } as Parameters<typeof effectiveLook>[1]);
}
const keysOf = (r?: MapRow) => !r ? [] : [...new Set([...r.look, ...Object.values(r.options).flatMap(o => Object.keys(o))])]
  .map(k => r.desktop && !k.endsWith("@desktop") ? `${k}@desktop` : k);

/** Every problem of `planner` + `requester` over the cases (empty = all hold). */
function saveProblems(planner: Planner, requester: Requester, cases: readonly Case[] = CASES): string[] {
  const out: string[] = [];
  for (const c of cases) {
    let plan: LookSavePlan;
    try {
      plan = (c.planner ?? planner)(c.input);
    } catch (e) {
      if (!c.refused) out.push(`${c.name}: refused (${(e as Error).message})`);
      else if (!c.refused.test((e as Error).message)) out.push(`${c.name}: refused with "${(e as Error).message}"`);
      continue;
    }
    if (c.refused) { out.push(`${c.name}: not refused`); continue; }
    const asked = "role" in c.input ? c.input.role : undefined;
    const roles = Object.keys(plan.looks);
    if (roles.length !== 1 || (asked && roles[0] !== asked)) out.push(`${c.name}: writes ${roles.length} roles [${roles.join(", ")}]`);
    if (c.looks) {
      const looks = c.looks;
      if (JSON.stringify(plan.looks) !== JSON.stringify(looks)) out.push(`${c.name}: look changes ${JSON.stringify(plan.looks)}`);
    }
    if (c.clear) {
      const got = plan.clear.map(x => `${x.owner} ${x.path}`);
      const missing = c.clear.filter(x => !got.includes(x));
      const extra = got.filter(x => !c.clear!.includes(x));
      if (missing.length) out.push(`${c.name}: old field not cleared [${missing.join(", ")}]`);
      if (extra.length) out.push(`${c.name}: clears more [${extra.join(", ")}]`);
    }
    // What the user did not touch keeps drawing the same (the control's whole row counts as touched).
    const touched = "control" in c.input ? keysOf(c.input.rows.find(r => r.control === (c.input as { control: { id: string } }).control.id))
      : "changes" in c.input ? Object.keys(c.input.changes) : [];
    const role = "control" in c.input ? c.input.rows.find(r => r.control === (c.input as { control: { id: string } }).control.id)?.role ?? "" : "role" in c.input ? c.input.role : "";
    const [was, now] = [drawnAt(c.input, role), drawnAt(c.input, role, plan)];
    for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
      if (!touched.includes(key) && JSON.stringify(was[key]) !== JSON.stringify(now[key])) {
        out.push(`${c.name}: drawn value changed for ${key} (${JSON.stringify(was[key])} → ${JSON.stringify(now[key])})`);
      }
    }
    let requests: LookSaveRequest[];
    try { requests = requester(plan); } catch (e) { out.push(`${c.name}: no requests (${(e as Error).message})`); continue; }
    if (c.requests) {
      try { expect(requests).toEqual(c.requests); } catch { out.push(`${c.name}: requests ${JSON.stringify(requests)}`); }
    }
    for (const [i, path] of c.keep ?? []) {
      if (!isObj(at(requests[i]?.body, path))) out.push(`${c.name}: emptied container removed (${path})`);
    }
    for (const [i, path] of c.gone ?? []) {
      if (at(requests[i]?.body, path) !== undefined) out.push(`${c.name}: emptied option group kept (${path})`);
    }
  }
  return out;
}

describe("planLookSave / lookSaveRequests tables", () => {
  it(`${CASES.length} cases hold`, () => {
    expect(headlineRows.map(r => [r.control, r.look_kind, r.role, r.look, r.owner])).toEqual([
      ["part-headline/style/look", "preset", "headline", ["box.fill.colour", "text.colour", "size.width", "size.box_sizing", "box.pad.top", "box.pad.right", "box.pad.bottom", "box.pad.left", "box.corners.all", "box.border.sides", "box.border.width", "box.border.style", "box.border.colour"], "S3"],
      ["part-headline/style/size", "preset", "headline", ["text.size"], "S2"],
      ["part-headline/style/exact-size", "value", "headline", ["text.size"], "S2"],
      ["part-headline/style/weight", "preset", "headline", ["text.weight"], "S2"],
      ["part-headline/style/text-colour", "value", "headline", ["text.colour"], "S2"],
      ["part-headline/style/more-placement/space-above-and-below-overrides-the-section-gap", "preset", "headline", ["place.above", "place.below"], "S3"],
      ["part-headline/animation/count-up-from", "motion", "headline", ["motion.count.from"], "S3"],
      ["part-headline/animation/count-up-time", "motion", "headline", ["motion.count.duration_ms"], "S3"],
      ["part-headline/animation/several-numbers", "motion", "headline", ["motion.count.in_turn"], "S3"],
    ]);
    expect(saveProblems(testPlanner, lookSaveRequests)).toEqual([]);
  });

  it("the plan is plain data (JSON round-trip) and the inputs are not changed", () => {
    const before = JSON.stringify(SECTION);
    const plan = testPlanner(onPart([0, 0], { role: "answer_card", changes: { "box.corners.all": 8 } }));
    lookSaveRequests(plan);
    expect(JSON.stringify(SECTION)).toBe(before);
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
    expect(plan).toMatchObject({ scope: "part", targetId: "s1", role: "answer_card", nodePath: [0, 0] });
  });

  it("draw-api §4 If-Match: a part save sends the section revision it opened; theme and funnel saves send none", () => {
    const edit = { role: "answer_card", changes: { "box.corners.all": 8 } };
    expect(lookSaveRequests(testPlanner(onPart([0, 0], edit)))[0]!.headers).toBeUndefined();
    const opened = input({ scope: "part", targetId: "s1", rows: ROWS, current: { section: { ...SECTION, revision: "tag-1" }, nodePath: [0, 0] } }, edit);
    expect(lookSaveRequests(testPlanner(opened))[0]!.headers).toEqual({ "If-Match": "tag-1" });
    const theme = planLookSave({ scope: "theme", targetId: "t1", current: {}, rows: [], role: "headline", changes: { "text.size": 20 } });
    const funnel = planLookSave({ scope: "funnel", targetId: "f1", current: { theme: {}, frame: {} }, rows: [], role: "headline", changes: { "text.size": 20 } });
    expect([...lookSaveRequests(theme), ...lookSaveRequests(funnel)].map(r => r.headers)).toEqual([undefined, undefined]);
  });

  it("draw-api §4 custom_styling (CR-S9-10(1)): one plan for a theme or a funnel, null removes it, never on a part", () => {
    const css = ".lg-headline{letter-spacing:1px}";
    const theme = planLookSave({ scope: "theme", targetId: "t1", current: {}, rows: [], customStyling: css });
    expect(theme).toMatchObject({ scope: "theme", role: "custom_styling", looks: { custom_styling: css }, clear: [] });
    expect(lookSaveRequests(theme)).toEqual([{ method: "PATCH", url: "/api/admin/leadgen/themes/t1", body: { looks: { custom_styling: css } } }]);
    const funnel = planLookSave({ scope: "funnel", targetId: "f1", current: { theme: {}, frame: {} }, rows: [], customStyling: null });
    expect(lookSaveRequests(funnel)).toEqual([{ method: "PUT", url: "/api/admin/leadgen/funnels/f1/theme", body: { looks: { custom_styling: null } } }]);
    expect(() => planLookSave({ scope: "part", targetId: "s1", current: {}, rows: [], customStyling: css })).toThrow("not on a part");
    expect(() => planLookSave({ scope: "theme", targetId: "t1", current: {}, rows: [], customStyling: "x".repeat(20_001) })).toThrow("at most 20000");
  });
});

describe("planted", () => {
  const byName = (name: string) => CASES.filter(c => c.name === name);

  it("a planner copy that does not clear the old field is caught", () => {
    const noClear: Planner = i => ({ ...testPlanner(i), clear: [] });
    expect(saveProblems(testPlanner, lookSaveRequests, byName("part exact clears the old field (value, preset, valueMap path, clears, section)"))).toEqual([]);
    expect(saveProblems(noClear, lookSaveRequests, byName("part exact clears the old field (value, preset, valueMap path, clears, section)"))).toEqual([
      `part exact clears the old field (value, preset, valueMap path, clears, section): old field not cleared [${CORNER_CLEARS.join(", ")}]`,
      expect.stringMatching(/^part exact clears the old field .*: requests /),
      "part exact clears the old field (value, preset, valueMap path, clears, section): emptied container removed (dyn.popup_part)",
      "part exact clears the old field (value, preset, valueMap path, clears, section): emptied option group kept (content_json.components.0.children.0.props.dyn.choice_look)",
    ]);
  });

  it("a copy that writes a preset chip to two keys of different roles is caught", () => {
    const split: Planner = i => {
      const plan = testPlanner(i);
      const [role, values] = Object.entries(plan.looks)[0]!;
      const [first, ...rest] = Object.entries(values as LookChanges);
      return rest.length ? { ...plan, looks: { [role]: Object.fromEntries([first!]), answer_text: Object.fromEntries(rest) } } : plan;
    };
    const chip = byName("part preset chip = its option's keys, one role");
    expect(saveProblems(testPlanner, lookSaveRequests, chip)).toEqual([]);
    expect(saveProblems(split, lookSaveRequests, chip)).toEqual([
      "part preset chip = its option's keys, one role: writes 2 roles [answer_card, answer_text]",
      `part preset chip = its option's keys, one role: look changes {"answer_card":{"box.corners.all":999},"answer_text":{"box.fill.colour":"surface_wash"}}`,
    ]);
  });

  it("a planner that drops the implied (carried) keys is caught by the drawn-values check", () => {
    const dropImplied: Planner = i => {
      const plan = testPlanner(i);
      if (!("changes" in i)) return plan;
      return { ...plan, looks: { [plan.role]: Object.fromEntries(Object.entries((plan.looks as Record<string, LookChanges>)[plan.role]!).filter(([k]) => k in i.changes)) } };
    };
    const carry = byName("carry-over: the stored option's other key keeps drawing");
    expect(saveProblems(testPlanner, lookSaveRequests, carry)).toEqual([]);
    expect(saveProblems(dropImplied, lookSaveRequests, carry).filter(p => p.includes("drawn value changed"))).toEqual([
      `carry-over: the stored option's other key keeps drawing: drawn value changed for box.fill.colour ("surface_wash" → undefined)`,
    ]);
  });

  it("a request builder that deletes emptied containers is caught", () => {
    const prune = (v: unknown): unknown => {
      if (!isObj(v)) return Array.isArray(v) ? v.map(prune) : v;
      const out: Obj = {};
      for (const [k, x] of Object.entries(v)) {
        const p = prune(x);
        if (!(isObj(p) && Object.keys(p).length === 0)) out[k] = p;
      }
      return out;
    };
    const pruning: Requester = plan => lookSaveRequests(plan).map(r => ({ ...r, body: prune(r.body) }));
    const kept = CASES.filter(c => c.keep?.length);
    expect(kept.length).toBeGreaterThanOrEqual(5);
    expect(saveProblems(testPlanner, lookSaveRequests, kept)).toEqual([]);
    const found = saveProblems(testPlanner, pruning, kept).filter(p => p.includes("emptied container removed"));
    expect(found).toHaveLength(kept.reduce((n, c) => n + c.keep!.length, 0));
  });
});

// ---- sqlite: the real handlers store the plan; the engine decision does not move ----

describe("real handlers on sqlite (committed production-config fixture)", () => {
  it("part and funnel saves store the plan, keep emptied engine containers (props.dyn, dyn.<group>), drop emptied part option groups and leave the engine unchanged", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("No external requests")));
    try {
      const db = createDb();
      (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
      const env = makeEnv(db);
      const { kv, store } = makeKvStub();
      env.CACHE = Object.assign(kv, {
        async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
        async list(o?: { prefix?: string }) {
          return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
        },
      });
      store.set("lg-funnel-themes", JSON.stringify(themes));
      const send = async (req: LookSaveRequest) => {
        const { ctx, promises } = ctxCapture();
        const res = await admin.request(req.url, { method: req.method, headers: { "content-type": "application/json", ...req.headers }, body: JSON.stringify(req.body) }, env, ctx);
        await settle(promises);
        return { status: res.status, text: res.ok ? "" : (await res.text()).slice(0, 300) };
      };
      const engine = async (publicId: string) => {
        const res = await admin.request(`${LG}/funnels/${encodeURIComponent(publicId)}/engine`, {}, env, ctxCapture().ctx);
        return (await res.json() as { dyn_engine?: boolean }).dyn_engine;
      };

      // A newer-engine funnel with a headline part.
      const funnels = db.prepare("SELECT id, public_id FROM leadgen_funnels ORDER BY id").all() as { id: number; public_id: string }[];
      let found: { funnel: { id: number; public_id: string }; row: LeadgenSectionRow; nodePath: number[] } | undefined;
      for (const f of funnels) {
        if (found || await engine(f.public_id) !== true) continue;
        const rows = db.prepare(`SELECT DISTINCT s.* FROM leadgen_sections s JOIN leadgen_funnel_variant_sections vs ON vs.section_id = s.id
          JOIN leadgen_funnel_variants v ON v.id = vs.variant_id WHERE v.funnel_id = ? ORDER BY s.id`).all(f.id) as LeadgenSectionRow[];
        for (const row of rows) {
          const comps = (JSON.parse(row.content_json) as { components?: Obj[] }).components ?? [];
          const i = comps.findIndex(n => lookEntryOf(PART_LOOK_TYPES, n) === "part-headline");
          if (i >= 0) { found = { funnel: f, row, nodePath: [i] }; break; }
        }
      }
      expect(found, "a newer-engine funnel with a top-level headline part").toBeDefined();
      const { funnel: f, row, nodePath } = found!;

      // Part: the real exact-size row; its field is the last one under props.dyn.
      const content = JSON.parse(row.content_json) as { components: Obj[] };
      const node = content.components[nodePath[0]!]!;
      node.props = { ...(isObj(node.props) ? node.props : {}), dyn: { title_appearance: { size_px: 20 } } };
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify(content), row.id);
      const before = await engine(f.public_id);
      const readSection = () => sectionRowToApi(db.prepare("SELECT * FROM leadgen_sections WHERE id = ?").get(row.id) as LeadgenSectionRow) as unknown as Obj;
      const section = readSection();
      const partPlan = testPlanner({ scope: "part", targetId: row.public_id, rows: MAP_ROWS,
        current: { section, node: at(section.content_json, `components.${nodePath[0]}`), nodePath },
        control: { id: "part-headline/style/exact-size", value: 24 } });
      expect(partPlan.clear).toEqual([{ owner: "part", path: "props.dyn.title_appearance.size_px", control: "part-headline/style/exact-size" }]);
      for (const req of lookSaveRequests(partPlan)) expect(await send(req)).toEqual({ status: 200, text: "" });
      const saved = at(readSection().content_json, `components.${nodePath[0]}`) as Obj;
      expect(at(saved, "props.dyn")).toEqual({});
      expect(saved.look).toEqual({ headline: { "text.size": 24 } });
      expect(await engine(f.public_id)).toBe(before);

      // draw-api §4 If-Match: a part save names the revision it opened; a save over someone else's newer content_json
      // is refused (412), the same save on the fresh revision goes through.
      const planOn = async (opened: Obj, size: number) => testPlanner({ scope: "part", targetId: row.public_id, rows: MAP_ROWS,
        current: { section: { ...opened, revision: await sectionRevision(opened) }, nodePath },
        control: { id: "part-headline/style/exact-size", value: size } });
      // `section` was read before the save above changed content_json: its revision is stale now.
      const [staleReq] = lookSaveRequests(await planOn(section, 26));
      expect(staleReq!.headers?.["If-Match"]).toBeTruthy();
      expect((await send(staleReq!)).status).toBe(412);
      for (const req of lookSaveRequests(await planOn(readSection(), 26))) expect(await send(req)).toEqual({ status: 200, text: "" });
      expect((at(readSection().content_json, `components.${nodePath[0]}`) as Obj).look).toEqual({ headline: { "text.size": 26 } });

      // 4.3b — a choice part whose only answer-layout field is mapped: clearing it empties props.dyn.choice_look, which the
      // part validator refuses as {} (l2/choice-look.ts:136), so the save removes the group; props.dyn stays.
      let choice: { funnel: { id: number; public_id: string }; row: LeadgenSectionRow; i: number } | undefined;
      for (const g of funnels) {
        if (choice || await engine(g.public_id) !== true) continue;
        const rows = db.prepare(`SELECT DISTINCT s.* FROM leadgen_sections s JOIN leadgen_funnel_variant_sections vs ON vs.section_id = s.id
          JOIN leadgen_funnel_variants v ON v.id = vs.variant_id WHERE v.funnel_id = ? ORDER BY s.id`).all(g.id) as LeadgenSectionRow[];
        for (const r of rows) {
          const comps = (JSON.parse(r.content_json) as { components?: Obj[] }).components ?? [];
          const i = comps.findIndex(n => lookEntryOf(PART_LOOK_TYPES, n) === "part-choice");
          if (i >= 0) { choice = { funnel: g, row: r, i }; break; }
        }
      }
      expect(choice, "a newer-engine funnel with a top-level choice part").toBeDefined();
      const cc = JSON.parse(choice!.row.content_json) as { components: Obj[] };
      const cn = cc.components[choice!.i]!;
      const cprops = isObj(cn.props) ? cn.props : {};
      cn.props = { ...cprops, dyn: { ...(isObj(cprops.dyn) ? cprops.dyn : {}), choice_look: { corner_radius: 6 } } };
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify(cc), choice!.row.id);
      const choiceBefore = await engine(choice!.funnel.public_id);
      const readChoice = () => sectionRowToApi(db.prepare("SELECT * FROM leadgen_sections WHERE id = ?").get(choice!.row.id) as LeadgenSectionRow) as unknown as Obj;
      const cs = readChoice();
      const choicePlan = testPlanner({ scope: "part", targetId: choice!.row.public_id, rows: MAP_ROWS,
        current: { section: cs, node: at(cs.content_json, `components.${choice!.i}`), nodePath: [choice!.i] },
        control: { id: "part-choice/style/corner-radius", value: 10 } });
      expect(choicePlan.clear).toEqual([{ owner: "part", path: "props.dyn.choice_look.corner_radius", control: "part-choice/style/corner-radius" }]);
      const choiceReqs = lookSaveRequests(choicePlan);
      // Planted: the old request (emptied group kept as {}) is refused by today's part validator.
      const oldShape = JSON.parse(JSON.stringify(choiceReqs[0])) as LookSaveRequest;
      ((at(oldShape.body, `content_json.components.${choice!.i}.props.dyn`)) as Obj).choice_look = {};
      const refused = await send(oldShape);
      expect(refused.status).toBe(400);
      expect(refused.text).toContain("Choose at least one answer layout setting");
      for (const req of choiceReqs) expect(await send(req)).toEqual({ status: 200, text: "" });
      const savedChoice = at(readChoice().content_json, `components.${choice!.i}`) as Obj;
      expect(at(savedChoice, "props.dyn.choice_look")).toBeUndefined();
      expect(isObj(at(savedChoice, "props.dyn"))).toBe(true);
      expect(savedChoice.look).toEqual({ answer_card: { "box.corners.all": 10 } });
      expect(await engine(choice!.funnel.public_id)).toBe(choiceBefore);

      // Funnel: an inline theme whose only dyn field is mapped (synthetic row, owner theme) → dyn.shape stays {}.
      db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(JSON.stringify({ dyn: { shape: { radius_px: 12 } } }), f.id);
      const funnelBefore = await engine(f.public_id);
      const shapeRow = row_("t/shape", "theme", "dyn.shape.radius_px", "headline", "text.size");
      const stored = () => JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(f.id) as { theme_json: string }).theme_json) as Obj;
      const funnelPlan = planLookSave({ scope: "funnel", targetId: f.public_id, rows: [...MAP_ROWS, shapeRow],
        current: { theme: stored(), frame: {} }, role: "headline", changes: { "text.size": 26 } });
      expect(funnelPlan.clear).toEqual([{ owner: "theme", path: "dyn.shape.radius_px", control: "t/shape" }]);
      for (const req of lookSaveRequests(funnelPlan)) expect(await send(req)).toEqual({ status: 200, text: "" });
      expect(stored()).toEqual({ dyn: { shape: {} }, looks: { headline: { "text.size": 26 } } });
      expect(await engine(f.public_id)).toBe(funnelBefore);
      console.log(`l1_save_engine part=${String(before)} funnel=${String(funnelBefore)} unchanged=true`);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 60_000);
});

function row_(control: string, owner: string, path: string, role: string, key: string): MapRow {
  return { ...row(control, owner, path, { entry: "part-defaults", look: [key] }), role };
}
